import crypto from 'node:crypto';
import { normalizeKey, bindArgs } from '../db/store.js';
import { safeTruncate } from './encoding.js';

/**
 * Declarative Mapping & Zero-Token Deterministic Bulk Materializer (Track 2).
 *
 * Maps profiled structured collections (CSV/TSV, JSON arrays, YAML, TOML, XML,
 * HTML tables, NDJSON, logfmt) directly into SQLite `entities`, `entity_aliases`,
 * `entity_attributes`, `relations`, and `provenance` — without sending rows to an LLM.
 *
 * Any long `free_text_fields` (>= 30 chars) are queued as context-pinned `pending`
 * chunks for Track 3 LLM extraction.
 */

const UNIT_SUFFIXES = [
  ['_ms', 'ms'],
  ['_sec', 's'],
  ['_seconds', 's'],
  ['_usd', 'USD'],
  ['_eur', 'EUR'],
  ['_gbp', 'GBP'],
  ['_kg', 'kg'],
  ['_km', 'km'],
  ['_pct', '%'],
  ['_percent', '%'],
  ['_bytes', 'bytes'],
  ['_kb', 'KB'],
  ['_mb', 'MB'],
  ['_gb', 'GB'],
];

const ALIAS_NAME_RE = /(?:alias|abbr|symbol|sku|slug|handle|short_name|code)/i;

function sha256(str) {
  return crypto.createHash('sha256').update(String(str ?? ''), 'utf8').digest('hex');
}

function deriveEntityTypeFromPath(collectionPath) {
  const raw = String(collectionPath || 'Record')
    .replace(/^\$(?:table|embedded_[a-z]+|html_table_\d*)?\.?/i, '')
    .replace(/\[\]\./g, '_')
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!raw) return 'Record';
  const last = raw.split('_').filter(Boolean).pop() || 'Record';
  const singular = last.length > 3 && last.endsWith('s') && !last.endsWith('ss')
    ? last.slice(0, -1)
    : last;
  return singular.charAt(0).toUpperCase() + singular.slice(1);
}

function detectUnitFromFieldName(fieldName) {
  const low = String(fieldName || '').toLowerCase();
  for (const [suffix, unit] of UNIT_SUFFIXES) {
    if (low.endsWith(suffix)) return unit;
  }
  return null;
}

function derivePredicate(fromField, toCollection) {
  const cleaned = String(fromField || '')
    .replace(/^_/, '')
    .replace(/(?:_id|Id|_key|_code|_ref|_uuid)$/, '')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  if (cleaned) return `has_${cleaned}`;
  const target = deriveEntityTypeFromPath(toCollection).toLowerCase();
  return `references_${target}`;
}

export function buildDeterministicMappingSpec(profile, inferredLinks = null) {
  const fields = profile.fields || [];
  const fieldNames = new Set(fields.map((f) => f.name));
  const pkField = (profile.primary_key_candidates || []).find((f) => fieldNames.has(f)) || null;
  const labelField = (profile.label_candidates || []).find((f) => fieldNames.has(f))
    || pkField
    || fields[0]?.name
    || null;

  const freeTextFields = (profile.free_text_fields || []).filter((f) => fieldNames.has(f) && f !== labelField);
  const freeTextSet = new Set(freeTextFields);

  const aliasFields = [];
  if (pkField && pkField !== labelField) aliasFields.push(pkField);
  for (const f of fields) {
    if (f.name === labelField || f.name === pkField || f.name === '_parent_ref') continue;
    if (freeTextSet.has(f.name)) continue;
    if (ALIAS_NAME_RE.test(f.name) && f.avg_len <= 40) {
      aliasFields.push(f.name);
    }
  }

  const links = inferredLinks ?? profile.inferred_links ?? [];
  const relationMappings = [];
  const fkFieldSet = new Set();
  for (const ln of links) {
    if (ln.fromCollection && ln.fromCollection !== profile.collection_path) continue;
    if (!fieldNames.has(ln.fromField)) continue;
    fkFieldSet.add(ln.fromField);
    relationMappings.push({
      source_field: ln.fromField,
      target_collection: ln.toCollection,
      target_field: ln.toField,
      predicate: derivePredicate(ln.fromField, ln.toCollection),
      is_self_ref: Boolean(ln.isSelfRef),
    });
  }

  const attributeFields = [];
  for (const f of fields) {
    if (f.name === labelField || freeTextSet.has(f.name)) continue;
    if (f.name === '_parent_ref' && fkFieldSet.has(f.name)) continue;
    attributeFields.push({
      name: f.name,
      value_type: f.type === 'integer' || f.type === 'float' ? 'number' : (f.type || 'string'),
      unit: detectUnitFromFieldName(f.name),
    });
  }

  return {
    origin: 'deterministic',
    entity_type: deriveEntityTypeFromPath(profile.collection_path),
    pk_field: pkField,
    label_field: labelField,
    alias_fields: aliasFields,
    attribute_fields: attributeFields,
    relation_mappings: relationMappings,
    free_text_fields: freeTextFields,
  };
}

function validateMappingSpec(spec, profile, inferredLinks) {
  if (!spec || typeof spec !== 'object') return { ok: false, reason: 'not an object' };
  const fieldNames = new Set((profile.fields || []).map((f) => f.name));
  if (!spec.entity_type || typeof spec.entity_type !== 'string') {
    return { ok: false, reason: 'missing entity_type' };
  }
  if (spec.pk_field && !fieldNames.has(spec.pk_field)) {
    return { ok: false, reason: `unknown pk_field: ${spec.pk_field}` };
  }
  if (spec.label_field && !fieldNames.has(spec.label_field)) {
    return { ok: false, reason: `unknown label_field: ${spec.label_field}` };
  }
  const checkArr = (arr, key) => {
    if (!arr) return true;
    if (!Array.isArray(arr)) return false;
    for (const item of arr) {
      const name = typeof item === 'string' ? item : (item?.name || item?.source_field);
      if (!name || !fieldNames.has(name)) return { ok: false, reason: `unknown field in ${key}: ${name}` };
    }
    return true;
  };
  for (const key of ['alias_fields', 'attribute_fields', 'relation_mappings', 'free_text_fields']) {
    const res = checkArr(spec[key], key);
    if (res !== true) return res && typeof res === 'object' ? res : { ok: false, reason: `invalid ${key}` };
  }
  // Ensure any inferred FK links missing from LLM output are preserved
  const existingRels = new Set((spec.relation_mappings || []).map((r) => `${r.source_field}->${r.target_collection}.${r.target_field}`));
  const mergedRels = [...(spec.relation_mappings || [])];
  for (const ln of (inferredLinks || profile.inferred_links || [])) {
    if (ln.fromCollection && ln.fromCollection !== profile.collection_path) continue;
    const k = `${ln.fromField}->${ln.toCollection}.${ln.toField}`;
    if (!existingRels.has(k) && fieldNames.has(ln.fromField)) {
      mergedRels.push({
        source_field: ln.fromField,
        target_collection: ln.toCollection,
        target_field: ln.toField,
        predicate: derivePredicate(ln.fromField, ln.toCollection),
        is_self_ref: Boolean(ln.isSelfRef),
      });
    }
  }
  const normalizedAttrs = (spec.attribute_fields || []).map((a) => (
    typeof a === 'string'
      ? { name: a, value_type: 'string', unit: detectUnitFromFieldName(a) }
      : { name: a.name, value_type: a.value_type || 'string', unit: a.unit ?? detectUnitFromFieldName(a.name) }
  ));

  return {
    ok: true,
    spec: {
      origin: 'llm',
      entity_type: spec.entity_type.trim(),
      pk_field: spec.pk_field || null,
      label_field: spec.label_field || spec.pk_field || null,
      alias_fields: spec.alias_fields || [],
      attribute_fields: normalizedAttrs,
      relation_mappings: mergedRels,
      free_text_fields: spec.free_text_fields || [],
    },
  };
}

/**
 * Proposes a declarative mapping spec using ONLY the compact profile + <=5 sample rows.
 * Falls back cleanly to `buildDeterministicMappingSpec` on any error or invalid field name.
 */
export async function proposeMappingSpecWithLlm({
  llm,
  store = null,
  runId = null,
  profile,
  sampleRows = [],
  inferredLinks = null,
  activeSchema = null,
}) {
  const det = buildDeterministicMappingSpec(profile, inferredLinks);
  if (!llm) return det;

  const compactProfile = {
    collection_path: profile.collection_path,
    source_format: profile.source_format,
    row_count: profile.row_count,
    ancestral_context: profile.ancestral_context || {},
    fields: (profile.fields || []).map((f) => ({
      name: f.name,
      type: f.type,
      cardinality: f.cardinality,
      null_rate: f.null_rate,
      unique_ratio: f.unique_ratio,
      avg_len: f.avg_len,
      samples: f.samples,
    })),
    primary_key_candidates: profile.primary_key_candidates,
    label_candidates: profile.label_candidates,
    free_text_fields: profile.free_text_fields,
  };
  const schemaHint = activeSchema
    ? {
        entity_types: (activeSchema.entity_types || []).map((e) => e.label).slice(0, 30),
        relation_types: (activeSchema.relation_types || []).map((r) => r.label).slice(0, 30),
      }
    : null;

  const systemPrompt = [
    'You are a schema mapping engine for a domain-agnostic knowledge graph.',
    'Given a structural column profile, at most 5 sample rows, inferred foreign keys, and an optional active ontology,',
    'output STRICT JSON describing how to deterministically map rows into entities, aliases, attributes, relations, and free-text fields.',
    'Only reference field names that exist verbatim in `profile.fields`.',
    'Required JSON shape:',
    '{"entity_type":"string","pk_field":"string|null","label_field":"string|null","alias_fields":["string"],"attribute_fields":[{"name":"string","value_type":"string|number|boolean|date","unit":"string|null"}],"relation_mappings":[{"source_field":"string","target_collection":"string","target_field":"string","predicate":"string"}],"free_text_fields":["string"]}',
  ].join('\n');

  const userPrompt = JSON.stringify({
    profile: compactProfile,
    sample_rows: (sampleRows || []).slice(0, 5),
    inferred_links: inferredLinks ?? profile.inferred_links ?? [],
    active_ontology: schemaHint,
  }, null, 2);

  const started = Date.now();
  try {
    const resp = await llm.chatJson({
      system: systemPrompt,
      user: userPrompt,
      temperature: 0,
      maxTokens: 1500,
    });
    const parsed = resp.data;
    const valid = validateMappingSpec(parsed, profile, inferredLinks);
    if (store) {
      store.logLlmAttempt({
        runId,
        stage: 'ingest',
        module: 'structured_mapper',
        targetId: profile.collection_path,
        attemptNum: 1,
        parseOk: Boolean(parsed),
        contractOk: valid.ok,
        fallbackUsed: !valid.ok,
        fallbackReason: valid.ok ? null : valid.reason,
        promptTokens: resp.usage?.prompt_tokens || 0,
        cachedTokens: resp.usage?.cached_tokens || 0,
        completionTokens: resp.usage?.completion_tokens || 0,
        latencyMs: Date.now() - started,
        rawOutput: resp.raw,
        errorMessage: valid.ok ? null : valid.reason,
      });
    }
    return valid.ok ? valid.spec : det;
  } catch (err) {
    if (store) {
      store.logLlmAttempt({
        runId,
        stage: 'ingest',
        module: 'structured_mapper',
        targetId: profile.collection_path,
        attemptNum: 1,
        parseOk: false,
        contractOk: false,
        fallbackUsed: true,
        fallbackReason: err.message,
        latencyMs: Date.now() - started,
        errorMessage: err.message,
      });
    }
    return det;
  }
}

function parseNumericValue(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const s = String(raw ?? '').trim().replace(/,/g, '');
  if (/^-?\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Deterministically materializes a single `structured_mappings` row into SQLite
 * inside a single transaction, and appends context-pinned `pending` chunks for
 * any `free_text_fields` values >= 30 characters.
 */
export function materializeStructuredCollection({
  store,
  mappingRow,
  mappingSpec,
  lookupMaps = {},
  runId = null,
}) {
  const profile = typeof mappingRow.profile_json === 'string'
    ? JSON.parse(mappingRow.profile_json)
    : (mappingRow.profile_json || {});
  const records = typeof mappingRow.records_json === 'string'
    ? JSON.parse(mappingRow.records_json)
    : (mappingRow.records_json || []);
  const spec = mappingSpec || buildDeterministicMappingSpec(profile);
  const collectionPath = mappingRow.collection_path;
  const ancestralContext = profile.ancestral_context || {};

  const pkField = spec.pk_field;
  const labelField = spec.label_field || pkField;
  const entityType = spec.entity_type || 'Record';
  const aliasFields = spec.alias_fields || [];
  const attrFields = spec.attribute_fields || [];
  const relMappings = spec.relation_mappings || [];
  const freeTextFields = spec.free_text_fields || [];

  const rowEntityIds = [];
  const freeTextChunks = [];
  let entityCount = 0;
  let attrCount = 0;
  let relCount = 0;

  if (!lookupMaps[collectionPath]) lookupMaps[collectionPath] = new Map();
  if (pkField) {
    const pkKey = `${collectionPath}.${pkField}`;
    if (!lookupMaps[pkKey]) lookupMaps[pkKey] = new Map();
  }

  store.withTransaction(() => {
    const findEntity = store.db.prepare(
      'SELECT id FROM entities WHERE normalized_name = ? AND entity_type = ?',
    );
    const insEntity = store.db.prepare(`
      INSERT INTO entities (canonical_name, normalized_name, entity_type, description, properties_json, confidence)
      VALUES (?, ?, ?, ?, ?, 0.98)
    `);
    const insAlias = store.db.prepare(`
      INSERT OR IGNORE INTO entity_aliases (entity_id, alias, normalized_alias, alias_kind, evidence_quote)
      VALUES (?, ?, ?, ?, ?)
    `);
    const insAttr = store.db.prepare(`
      INSERT INTO entity_attributes (entity_id, attr_key, attr_value, value_type, numeric_value, unit, epistemic_status, evidence_quote, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, 'observed_fact', ?, ?, ?)
    `);
    const insRel = store.db.prepare(`
      INSERT INTO relations (subject_id, predicate, object_id, object_literal, epistemic_status, confidence, evidence_quote, start_line, end_line)
      VALUES (?, ?, ?, ?, 'observed_fact', 0.95, ?, ?, ?)
    `);
    const insProv = store.db.prepare(`
      INSERT INTO provenance (record_table, record_id, quote, verified_in_chunk, start_line, end_line)
      VALUES (?, ?, ?, 1, ?, ?)
    `);

    // Pass 1: entities, aliases, attributes, provenance
    for (let i = 0; i < records.length; i++) {
      const row = records[i];
      if (!row || typeof row !== 'object') {
        rowEntityIds.push(null);
        continue;
      }

      const rawLabel = (labelField && row[labelField] !== null && row[labelField] !== undefined && String(row[labelField]).trim() !== '')
        ? String(row[labelField]).trim()
        : (pkField && row[pkField] !== null && row[pkField] !== undefined ? String(row[pkField]).trim() : `${entityType} #${i + 1}`);
      const normName = normalizeKey(rawLabel);
      if (!normName) {
        rowEntityIds.push(null);
        continue;
      }

      let entityId;
      const existing = findEntity.get(normName, entityType);
      if (existing) {
        entityId = existing.id;
      } else {
        const res = insEntity.run(...bindArgs([
          rawLabel,
          normName,
          entityType,
          ancestralContext && Object.keys(ancestralContext).length > 0
            ? `From ${collectionPath}`
            : null,
          JSON.stringify({ collection_path: collectionPath, source_format: mappingRow.source_format }),
        ]));
        entityId = Number(res.lastInsertRowid);
        entityCount++;
      }

      rowEntityIds.push(entityId);
      if (pkField && row[pkField] !== null && row[pkField] !== undefined) {
        const pkStr = String(row[pkField]).trim();
        lookupMaps[collectionPath].set(pkStr, entityId);
        lookupMaps[`${collectionPath}.${pkField}`].set(pkStr, entityId);
      }

      const quoteSnippet = safeTruncate(`${collectionPath}[${i}]: ${rawLabel}`, 240);
      insProv.run(...bindArgs(['structured_mappings', mappingRow.id, quoteSnippet, mappingRow.start_line ?? 1, mappingRow.end_line ?? 1]));

      for (const af of aliasFields) {
        const val = row[af];
        if (val === null || val === undefined || String(val).trim() === '') continue;
        const aliasStr = String(val).trim();
        const normAlias = normalizeKey(aliasStr);
        if (!normAlias || normAlias === normName) continue;
        insAlias.run(...bindArgs([entityId, aliasStr, normAlias, af === pkField ? 'source_id' : 'alias', `${af}=${aliasStr}`]));
      }

      for (const attr of attrFields) {
        const val = row[attr.name];
        if (val === null || val === undefined || String(val).trim() === '') continue;
        const valStr = String(val).trim();
        const numVal = parseNumericValue(val);
        insAttr.run(...bindArgs([
          entityId,
          attr.name,
          valStr,
          numVal !== null ? 'number' : (attr.value_type || 'string'),
          numVal,
          attr.unit ?? null,
          `${attr.name}=${valStr}`,
          mappingRow.start_line ?? 1,
          mappingRow.end_line ?? 1,
        ]));
        attrCount++;
      }

      // Queue long free_text_fields as context-pinned pending chunks (outside tx)
      for (const tf of freeTextFields) {
        const val = row[tf];
        if (val === null || val === undefined) continue;
        const txt = String(val).trim();
        if (txt.length < 30) continue;
        const ctxParts = [
          `Entity: ${rawLabel} (${entityType})`,
          pkField && row[pkField] !== undefined ? `${pkField}=${row[pkField]}` : null,
          `Collection: ${collectionPath}`,
          `Field: ${tf}`,
        ].filter(Boolean);
        const ancEntries = Object.entries(ancestralContext)
          .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
          .slice(0, 6)
          .map(([k, v]) => `${k}=${safeTruncate(String(v), 60)}`);
        if (ancEntries.length > 0) ctxParts.push(`Context: ${ancEntries.join('; ')}`);

        freeTextChunks.push({
          chunkKey: `sm${mappingRow.id}_r${i}_${normalizeKey(tf).replace(/\s+/g, '_')}`,
          sectionLabel: `STRUCT ${entityType}`,
          startLine: mappingRow.start_line ?? 1,
          endLine: mappingRow.end_line ?? 1,
          wordCount: txt.split(/\s+/).filter(Boolean).length,
          sha256: sha256(txt),
          contextHeader: ctxParts.join(' | '),
          text: txt,
        });
      }
    }

    // Pass 2: resolve foreign-key relations (supports cross-collection and self-FKs)
    for (let i = 0; i < records.length; i++) {
      const subjectId = rowEntityIds[i];
      if (!subjectId) continue;
      const row = records[i];
      for (const rm of relMappings) {
        const rawFk = row[rm.source_field];
        if (rawFk === null || rawFk === undefined || String(rawFk).trim() === '') continue;
        const fkStr = String(rawFk).trim();
        const targetMap = lookupMaps[`${rm.target_collection}.${rm.target_field}`] || lookupMaps[rm.target_collection];
        const objectId = targetMap ? targetMap.get(fkStr) : null;
        if (objectId && objectId !== subjectId) {
          insRel.run(...bindArgs([
            subjectId,
            rm.predicate || derivePredicate(rm.source_field, rm.target_collection),
            objectId,
            null,
            `${rm.source_field}=${fkStr} -> ${rm.target_collection}.${rm.target_field}`,
            mappingRow.start_line ?? 1,
            mappingRow.end_line ?? 1,
          ]));
          relCount++;
        } else if (!objectId) {
          insRel.run(...bindArgs([
            subjectId,
            rm.predicate || derivePredicate(rm.source_field, rm.target_collection),
            null,
            fkStr,
            `${rm.source_field}=${fkStr}`,
            mappingRow.start_line ?? 1,
            mappingRow.end_line ?? 1,
          ]));
          relCount++;
        }
      }
    }
  });

  let queuedChunks = 0;
  if (freeTextChunks.length > 0) {
    const res = store.appendChunks(mappingRow.document_id, mappingRow.section_id, freeTextChunks);
    queuedChunks = res.insertedChunks;
  }

  store.updateStructuredMapping(mappingRow.id, {
    mapping: spec,
    materializedRows: records.length,
    status: 'materialized',
  });

  return {
    mappingId: mappingRow.id,
    collectionPath,
    entityType,
    rows: records.length,
    entitiesCreated: entityCount,
    attributesCreated: attrCount,
    relationsCreated: relCount,
    freeTextChunksQueued: queuedChunks,
  };
}

/**
 * Materializes all `profiled` structured_mappings rows in the store,
 * processing target (referenced) collections before referencing collections.
 */
export async function materializeAllStructuredMappings({
  store,
  llm = null,
  runId = null,
  useLlmMapping = true,
  activeSchema = null,
}) {
  const rows = store.getStructuredMappings({ status: 'profiled' });
  if (rows.length === 0) return { collections: 0, results: [] };

  // Order so referenced target collections materialize before referencing collections
  const targetCounts = new Map();
  for (const r of rows) {
    const p = JSON.parse(r.profile_json || '{}');
    for (const ln of (p.inferred_links || [])) {
      targetCounts.set(ln.toCollection, (targetCounts.get(ln.toCollection) || 0) + 1);
    }
  }
  const ordered = [...rows].sort((a, b) => (targetCounts.get(b.collection_path) || 0) - (targetCounts.get(a.collection_path) || 0));

  const lookupMaps = {};
  const results = [];
  for (const row of ordered) {
    const profile = JSON.parse(row.profile_json || '{}');
    const records = JSON.parse(row.records_json || '[]');
    const spec = (useLlmMapping && llm)
      ? await proposeMappingSpecWithLlm({
          llm,
          store,
          runId,
          profile,
          sampleRows: records.slice(0, 5),
          inferredLinks: profile.inferred_links || [],
          activeSchema,
        })
      : buildDeterministicMappingSpec(profile, profile.inferred_links || []);

    const res = materializeStructuredCollection({
      store,
      mappingRow: row,
      mappingSpec: spec,
      lookupMaps,
      runId,
    });
    results.push(res);
  }

  return { collections: results.length, results };
}
