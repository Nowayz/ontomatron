import { bindArgs, normalizeKey } from '../db/store.js';
import { extractJsonFromText } from '../llm/client.js';
import { normalizeLabel, semanticSimilarity } from '../scion/similarity.js';
import { materializeAllStructuredMappings } from '../ingest/structured_mapper.js';
import { safeTruncate } from '../ingest/encoding.js';

/**
 * Schema-driven, domain-agnostic Instance Extraction:
 * - Byte-stable system prompt derived dynamically from the active ontology (Radix Prefix Cache friendly!)
 * - Deterministic quote grounding (smart-quote/dash/whitespace normalized -> exact 1-based line numbers)
 * - OntoCast-style patch logging for novel entity types / predicates encountered in text
 * - Universal epistemic statuses (observed_fact, reported_or_hearsay, contested_or_false, hypothetical_or_planned)
 */

const VALID_EPISTEMIC = new Set([
  'observed_fact', 'reported_or_hearsay', 'contested_or_false', 'hypothetical_or_planned',
]);

export function normalizeForQuoteMatch(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/[\u2018\u2019'`]/g, "'")
    .replace(/[\u201C\u201D"]/g, '"')
    .replace(/[\u2013\u2014—–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function groundQuoteInChunk(quote, chunkText, chunkStartLine = 1, chunkEndLine = null) {
  const cleanQuote = String(quote ?? '').trim();
  if (!cleanQuote) {
    return { verified: false, startLine: chunkStartLine, endLine: chunkEndLine ?? chunkStartLine };
  }
  const normQuote = normalizeForQuoteMatch(cleanQuote);
  if (normQuote.length < 4) {
    return { verified: false, startLine: chunkStartLine, endLine: chunkEndLine ?? chunkStartLine };
  }

  const lines = String(chunkText ?? '').split('\n');
  let normBuf = '';
  const lineOffsets = [];
  for (let i = 0; i < lines.length; i++) {
    const start = normBuf.length;
    const nl = normalizeForQuoteMatch(lines[i]);
    if (nl) {
      if (normBuf.length > 0) normBuf += ' ';
      normBuf += nl;
    }
    lineOffsets.push({ lineNo: chunkStartLine + i, start, end: normBuf.length });
  }

  const findRange = (needle) => {
    const pos = normBuf.indexOf(needle);
    if (pos < 0) return null;
    const endPos = pos + needle.length;
    let sLine = chunkStartLine;
    let eLine = chunkStartLine;
    for (const lo of lineOffsets) {
      if (lo.end > pos) {
        sLine = lo.lineNo;
        break;
      }
    }
    for (const lo of lineOffsets) {
      if (lo.start < endPos) eLine = lo.lineNo;
      else break;
    }
    return { verified: true, startLine: sLine, endLine: Math.max(sLine, eLine) };
  };

  const exact = findRange(normQuote);
  if (exact) return exact;
  if (normQuote.length > 45) {
    const prefixHit = findRange(safeTruncate(normQuote, 45).trim());
    if (prefixHit) return prefixHit;
  }
  return { verified: false, startLine: chunkStartLine, endLine: chunkEndLine ?? chunkStartLine };
}

export function buildExtractionSystemPrompt(schema) {
  const entTypes = (schema.entity_types || [])
    .filter((e) => e.status !== 'demoted_extension' && e.status !== 'deprecated')
    .map((e) => e.label)
    .join(', ');

  const relTypes = (schema.relation_types || [])
    .filter((r) => r.status !== 'demoted_extension' && r.status !== 'deprecated')
    .map((r) => `${r.label}(${r.domain}->${r.range})`)
    .join(', ');

  const evtTypes = (schema.event_types || [])
    .filter((e) => e.status !== 'demoted_extension' && e.status !== 'deprecated')
    .map((e) => {
      const roles = (e.roles || []).map((r) => r.role).join('/');
      return `${e.label}[${roles}]`;
    })
    .join('; ');

  return [
    'You are Ontomatron, a schema-driven knowledge-graph extractor.',
    'Extract structured facts from the provided passage strictly using the active ontology below.',
    '',
    `ENTITY TYPES: ${entTypes || '(induce concise PascalCase types as needed)'}`,
    `RELATION TYPES: ${relTypes || '(induce concise snake_case predicates as needed)'}`,
    `EVENT TYPES: ${evtTypes || '(induce concise PascalCase event types with thematic roles as needed)'}`,
    '',
    'EPISTEMIC STATUS (required on attributes, relations, and events):',
    '- observed_fact: stated directly as true in the source text.',
    '- reported_or_hearsay: attributed secondhand, rumored, or unverified claim.',
    '- contested_or_false: disputed, retracted, deceptive, or contradicted statement.',
    '- hypothetical_or_planned: proposed, conditional, or future intent not yet realized.',
    '',
    'RULES:',
    '1. Capture all salient entities, alternate names/aliases/acronyms (attach aliases ONLY to the entity they actually denote), quantitative or qualitative attributes (dates, metrics, amounts, statuses, measurements with numeric_value and unit when applicable), typed relations, and N-ary events with argument roles.',
    '2. Keep "quote" SHORT (6-15 words), copied VERBATIM from the passage.',
    '3. Reuse canonical names from the Known Entities list when clearly referring to the same entity.',
    '4. Do NOT hallucinate facts outside the passage. If a passage requires a new type or predicate not in the active ontology, include it in "schema_patches".',
    '5. Return ONLY valid JSON matching the schema below. No markdown prose outside JSON.',
    '',
    'JSON SCHEMA:',
    '{',
    '  "entities": [{"name": "string", "type": "EntityType", "subtype": "optional", "description": "short", "properties": {}, "aliases": [{"alias": "string", "kind": "alias|acronym|abbreviation|title|variant"}], "quote": "verbatim"}],',
    '  "attributes": [{"entity": "name", "key": "string", "value": "string", "value_type": "string|number|date|currency|status", "numeric_value": null, "unit": null, "time_ref": null, "epistemic": "observed_fact", "quote": "verbatim"}],',
    '  "relations": [{"subject": "name", "predicate": "relation_label", "object": "name", "time_ref": null, "epistemic": "observed_fact", "quote": "verbatim"}],',
    '  "events": [{"type": "EventType", "title": "short title", "summary": "1 sentence", "location": "optional", "time_expr": "optional", "epistemic": "observed_fact", "outcome": "optional", "arguments": [{"role": "Role", "entity": "name or null", "literal": "optional"}], "quote": "verbatim"}],',
    '  "schema_patches": []',
    '}',
  ].join('\n');
}

function buildUserPrompt(chunk, roster) {
  const rosterLines = roster.length > 0
    ? roster.map((r) => `- ${r.canonical_name} (${r.entity_type}${r.aliases ? `; aliases: ${r.aliases}` : ''})`).join('\n')
    : '(none yet)';

  const headerLine = chunk.context_header
    ? `CONTEXT: ${chunk.context_header}\n\n`
    : '';

  return [
    `KNOWN ENTITIES (reuse exact names when referring to the same entity):\n${rosterLines}`,
    '',
    `${headerLine}PASSAGE: ${chunk.section_label}${chunk.section_title ? ` — ${chunk.section_title}` : ''} (lines ${chunk.start_line}-${chunk.end_line}, chunk ${chunk.chunk_key})`,
    '---',
    chunk.text,
    '---',
    'Extract the JSON record now.',
  ].join('\n');
}

function canonicalizeEntityType(rawType, schema) {
  const clean = String(rawType || '').trim();
  if (!clean) return { type: 'Entity', isNovel: false };
  const norm = normalizeLabel(clean);
  const activeTypes = (schema?.entity_types || []).filter((e) => e.status !== 'demoted_extension' && e.status !== 'deprecated');

  for (const et of activeTypes) {
    if (normalizeLabel(et.label) === norm) return { type: et.label, isNovel: false };
  }
  let best = null;
  let bestSim = 0;
  for (const et of activeTypes) {
    const sim = semanticSimilarity(clean, et.label);
    if (sim > bestSim) {
      bestSim = sim;
      best = et;
    }
  }
  if (best && bestSim >= 0.7) {
    return { type: best.label, isNovel: false };
  }
  return { type: clean, isNovel: activeTypes.length > 0 };
}

function canonicalizePredicate(rawPred, schema) {
  const clean = normalizeLabel(rawPred).replace(/\s+/g, '_') || 'related_to';
  const activeRels = (schema?.relation_types || []).filter((r) => r.status !== 'demoted_extension' && r.status !== 'deprecated');

  for (const rt of activeRels) {
    if (normalizeLabel(rt.label) === normalizeLabel(clean)) {
      return { predicate: rt.label, domain: rt.domain || 'Entity', range: rt.range || 'Entity', isNovel: false };
    }
  }
  let best = null;
  let bestSim = 0;
  for (const rt of activeRels) {
    const sim = semanticSimilarity(clean, rt.label);
    if (sim > bestSim) {
      bestSim = sim;
      best = rt;
    }
  }
  if (best && bestSim >= 0.75) {
    return { predicate: best.label, domain: best.domain || 'Entity', range: best.range || 'Entity', isNovel: false };
  }
  return { predicate: clean, domain: 'Entity', range: 'Entity', isNovel: activeRels.length > 0 };
}

function canonicalizeEpistemic(raw) {
  const norm = String(raw || 'observed_fact').toLowerCase().trim();
  if (VALID_EPISTEMIC.has(norm)) return norm;
  if (/rumor|hearsay|report|secondhand|allege/.test(norm)) return 'reported_or_hearsay';
  if (/false|lie|disguise|contest|dispute|retract|fake/.test(norm)) return 'contested_or_false';
  if (/plan|intent|hypo|future|propos|condit|threat/.test(norm)) return 'hypothetical_or_planned';
  return 'observed_fact';
}

export function validateExtractionPayload(data, schema) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, reason: 'Root output must be a JSON object' };
  }
  const hasAnyArray = ['entities', 'relations', 'events', 'attributes']
    .some((k) => Array.isArray(data[k]));
  if (!hasAnyArray) {
    return { ok: false, reason: 'Missing required arrays (entities/relations/events/attributes)' };
  }

  const entities = Array.isArray(data.entities) ? data.entities.filter((e) => e && e.name) : [];
  const attributes = Array.isArray(data.attributes) ? data.attributes.filter((a) => a && a.entity && a.key) : [];
  const relations = Array.isArray(data.relations) ? data.relations.filter((r) => r && r.subject && r.predicate && r.object) : [];
  const events = Array.isArray(data.events) ? data.events.filter((ev) => ev && (ev.title || ev.summary || ev.type)) : [];
  const schema_patches = Array.isArray(data.schema_patches) ? data.schema_patches : [];

  if (entities.length === 0 && events.length === 0 && relations.length === 0) {
    return { ok: false, reason: 'Extraction returned zero entities, relations, and events' };
  }

  return {
    ok: true,
    value: { entities, attributes, relations, events, schema_patches },
    stats: {
      entities: entities.length,
      attributes: attributes.length,
      relations: relations.length,
      events: events.length,
      schema_types: (schema?.entity_types || []).length,
    },
  };
}

function persistChunkExtraction({ store, chunk, payload, schema, runId }) {
  const localTypeMap = new Map();
  const novelPatches = [];

  const resolveOrCreateEntity = (rawName, fallbackType = 'Entity', meta = {}) => {
    const clean = String(rawName || '').trim();
    if (!clean) return null;
    const norm = normalizeKey(clean);
    if (!norm) return null;
    let entityType = localTypeMap.get(norm) || fallbackType;
    if (meta.type) {
      const mapped = canonicalizeEntityType(meta.type, schema);
      entityType = mapped.type;
      if (mapped.isNovel) novelPatches.push({ kind: 'novel_entity_type', label: mapped.type });
    }
    localTypeMap.set(norm, entityType);
    return store.upsertEntity({
      canonicalName: clean,
      entityType,
      subtype: meta.subtype || null,
      description: meta.description || null,
      properties: meta.properties && typeof meta.properties === 'object' ? meta.properties : null,
      firstChunkId: chunk.id,
    });
  };

  let verifiedQuotes = 0;
  let totalQuotes = 0;

  const trackProv = (recordTable, recordId, quote) => {
    if (!quote) return { verified: false, startLine: chunk.start_line, endLine: chunk.end_line };
    const g = groundQuoteInChunk(quote, chunk.text, chunk.start_line, chunk.end_line);
    totalQuotes++;
    if (g.verified) verifiedQuotes++;
    store.addProvenance({
      recordTable,
      recordId,
      chunkId: chunk.id,
      sectionId: chunk.section_id,
      quote: safeTruncate(String(quote).trim(), 400),
      verifiedInChunk: g.verified,
      startLine: g.startLine,
      endLine: g.endLine,
    });
    return g;
  };

  store.withTransaction(() => {
    // 1. Entities & aliases
    for (const e of payload.entities) {
      const entityId = resolveOrCreateEntity(e.name, 'Entity', e);
      if (!entityId) continue;
      if (e.quote) trackProv('entities', entityId, e.quote);

      if (Array.isArray(e.aliases)) {
        for (const a of e.aliases) {
          const aliasText = typeof a === 'string' ? a : a?.alias;
          const aliasKind = typeof a === 'object' ? (a?.kind || 'alias') : 'alias';
          if (!aliasText || normalizeKey(aliasText) === normalizeKey(e.name)) continue;
          store.addAlias({
            entityId,
            alias: aliasText,
            aliasKind,
            contextSectionId: chunk.section_id,
            chunkId: chunk.id,
            evidenceQuote: e.quote || null,
          });
        }
      }
    }

    // 2. Attributes (structured quantitative & qualitative facts)
    const insAttr = store.db.prepare(`
      INSERT INTO entity_attributes (entity_id, attr_key, attr_value, value_type, numeric_value, unit, section_id, chunk_id, time_ref, epistemic_status, evidence_quote, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const a of payload.attributes) {
      const entityId = resolveOrCreateEntity(a.entity, 'Entity');
      if (!entityId) continue;
      const g = trackProv('entity_attributes', entityId, a.quote);
      const numVal = typeof a.numeric_value === 'number' && Number.isFinite(a.numeric_value)
        ? a.numeric_value
        : (typeof a.numeric_value === 'string' && a.numeric_value.trim() !== '' && Number.isFinite(Number(a.numeric_value.replace(/[,$]/g, '')))
          ? Number(a.numeric_value.replace(/[,$]/g, ''))
          : null);
      insAttr.run(...bindArgs([
        entityId,
        String(a.key).trim(),
        String(a.value ?? '').trim(),
        String(a.value_type || (numVal !== null ? 'number' : 'string')).trim(),
        numVal,
        a.unit || null,
        chunk.section_id,
        chunk.id,
        a.time_ref || null,
        canonicalizeEpistemic(a.epistemic),
        a.quote || null,
        g.startLine,
        g.endLine,
      ]));
    }

    // 3. Relations (domain/range inferred dynamically from active schema)
    const insRel = store.db.prepare(`
      INSERT INTO relations (subject_id, predicate, object_id, object_literal, time_ref, section_id, chunk_id, epistemic_status, evidence_quote, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of payload.relations) {
      const predInfo = canonicalizePredicate(r.predicate, schema);
      if (predInfo.isNovel) novelPatches.push({ kind: 'novel_predicate', label: predInfo.predicate });
      const subjId = resolveOrCreateEntity(r.subject, predInfo.domain);
      if (!subjId) continue;
      const objId = resolveOrCreateEntity(r.object, predInfo.range);
      const g = groundQuoteInChunk(r.quote, chunk.text, chunk.start_line, chunk.end_line);
      const res = insRel.run(...bindArgs([
        subjId, predInfo.predicate, objId, objId ? null : String(r.object),
        r.time_ref || null, chunk.section_id, chunk.id,
        canonicalizeEpistemic(r.epistemic), r.quote || null, g.startLine, g.endLine,
      ]));
      trackProv('relations', Number(res.lastInsertRowid), r.quote);
    }

    // 4. Events & N-ary Arguments
    const insEvt = store.db.prepare(`
      INSERT INTO events (event_type, title, summary, location_entity_id, location_text, time_expression, time_order_index, section_id, chunk_id, epistemic_status, outcome, evidence_quote, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insArg = store.db.prepare(`
      INSERT INTO event_arguments (event_id, role, entity_id, literal_value, evidence_quote)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (let i = 0; i < payload.events.length; i++) {
      const ev = payload.events[i];
      const locId = ev.location ? resolveOrCreateEntity(ev.location, 'Location') : null;
      const g = groundQuoteInChunk(ev.quote, chunk.text, chunk.start_line, chunk.end_line);
      const timeOrder = chunk.chunk_index * 100 + i;
      const res = insEvt.run(...bindArgs([
        String(ev.type || 'Event').trim(),
        safeTruncate(String(ev.title || ev.summary || ev.type || 'Event').trim(), 180),
        ev.summary ? String(ev.summary).trim() : null,
        locId, ev.location || null, ev.time_expr || null, timeOrder,
        chunk.section_id, chunk.id, canonicalizeEpistemic(ev.epistemic),
        ev.outcome || null, ev.quote || null, g.startLine, g.endLine,
      ]));
      const eventId = Number(res.lastInsertRowid);
      trackProv('events', eventId, ev.quote);

      if (Array.isArray(ev.arguments)) {
        for (const arg of ev.arguments) {
          if (!arg || !arg.role) continue;
          const argEntId = arg.entity ? resolveOrCreateEntity(arg.entity, 'Entity') : null;
          insArg.run(...bindArgs([
            eventId, String(arg.role).trim(), argEntId,
            arg.literal ? String(arg.literal) : null,
            ev.quote || null,
          ]));
        }
      }
    }

    // 5. OntoCast-style proposed schema patches (logged for review, never silently mutating active schema)
    const seenPatch = new Set();
    for (const p of [...payload.schema_patches, ...novelPatches]) {
      const key = JSON.stringify(p);
      if (seenPatch.has(key)) continue;
      seenPatch.add(key);
      store.logOntologyPatch({
        runId,
        chunkId: chunk.id,
        patchKind: typeof p === 'object' ? (p.kind || 'proposed') : 'proposed',
        payload: p,
        status: 'proposed',
        reason: 'Suggested during chunk extraction',
      });
    }
  });

  return { verifiedQuotes, totalQuotes };
}

export async function runExtraction({
  llm,
  store,
  documentId = null,
  runId,
  maxSections = null,
  onlySection = null,
  maxChunks = null,
  extractEffort = 'off',
  skipStructured = false,
  useLlmMapping = true,
  onProgress = null,
}) {
  const activeOnt = store.getActiveOntology();
  if (!activeOnt) {
    throw new Error('No active ontology found in DB. Run `ontomatron induce <path>` first.');
  }
  const schema = activeOnt.schema;
  const systemPrompt = buildExtractionSystemPrompt(schema);

  // Track 2: Deterministically materialize profiled structured collections before LLM chunk loop
  let structuredSummary = null;
  if (!skipStructured) {
    structuredSummary = await materializeAllStructuredMappings({
      store,
      llm: useLlmMapping ? llm : null,
      runId,
      useLlmMapping,
      activeSchema: schema,
    });
  }

  let pending = store.getChunks(documentId, {
    status: 'pending',
    maxSectionIndex: maxSections,
    onlySectionIndex: onlySection,
  });
  if (maxChunks !== null && maxChunks !== undefined) {
    pending = pending.slice(0, maxChunks);
  }

  let extractedCount = 0;
  let repairedCount = 0;
  let fallbackCount = 0;
  let totalVerifiedQuotes = 0;
  let totalQuotes = 0;

  for (let i = 0; i < pending.length; i++) {
    const chunk = pending[i];
    const roster = store.getTopEntityRoster(80);
    const userPrompt = buildUserPrompt(chunk, roster);

    let attemptUserMsg = userPrompt;
    let saved = false;
    let lastError = null;
    let lastMeta = null;

    for (let attemptNum = 1; attemptNum <= 2; attemptNum++) {
      let resp;
      try {
        resp = await llm.chatCompletion({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: attemptUserMsg },
          ],
          temperature: attemptNum === 1 ? 0.15 : 0.1,
          max_tokens: 8192,
          reasoning_effort: extractEffort,
        });
      } catch (err) {
        lastError = err.message;
        store.logLlmAttempt({
          runId, stage: 'extraction', module: 'chunk_extract',
          targetId: chunk.chunk_key, attemptNum,
          parseOk: false, contractOk: false, fallbackUsed: false, errorMessage: lastError,
        });
        continue;
      }

      lastMeta = {
        latencyMs: resp.latencyMs,
        promptTokens: resp.usage.promptTokens,
        cachedTokens: resp.usage.cachedTokens,
        completionTokens: resp.usage.completionTokens,
      };

      const parsed = extractJsonFromText(resp.content);
      if (!parsed.ok) {
        lastError = parsed.error;
        store.logLlmAttempt({
          runId, stage: 'extraction', module: 'chunk_extract',
          targetId: chunk.chunk_key, attemptNum,
          parseOk: false, contractOk: false, fallbackUsed: false,
          ...resp.usage, latencyMs: resp.latencyMs, rawOutput: resp.content, errorMessage: lastError,
        });
        attemptUserMsg = `${userPrompt}\n\nPREVIOUS RESPONSE FAILED JSON PARSE (${lastError}). Output ONLY complete, valid JSON matching the exact schema.`;
        continue;
      }

      const validated = validateExtractionPayload(parsed.data, schema);
      if (!validated.ok) {
        lastError = validated.reason;
        store.logLlmAttempt({
          runId, stage: 'extraction', module: 'chunk_extract',
          targetId: chunk.chunk_key, attemptNum,
          parseOk: true, contractOk: false, fallbackUsed: false,
          ...resp.usage, latencyMs: resp.latencyMs, rawOutput: resp.content, errorMessage: lastError,
        });
        attemptUserMsg = `${userPrompt}\n\nPREVIOUS JSON FAILED VALIDATION (${lastError}). Ensure entities, relations, and events arrays are populated with verbatim quotes.`;
        continue;
      }

      const qStats = persistChunkExtraction({ store, chunk, payload: validated.value, schema, runId });
      totalVerifiedQuotes += qStats.verifiedQuotes;
      totalQuotes += qStats.totalQuotes;

      const status = attemptNum === 1 ? 'extracted' : 'repaired';
      store.updateChunkStatus(chunk.id, status, null);
      store.logLlmAttempt({
        runId, stage: 'extraction', module: 'chunk_extract',
        targetId: chunk.chunk_key, attemptNum,
        parseOk: true, contractOk: true, fallbackUsed: false,
        ...resp.usage, latencyMs: resp.latencyMs,
      });

      if (status === 'extracted') extractedCount++;
      else repairedCount++;
      saved = true;

      if (onProgress) {
        onProgress({
          idx: i + 1, total: pending.length, chunkKey: chunk.chunk_key,
          sectionLabel: chunk.section_label, status, ...lastMeta,
          counts: validated.stats,
          quoteVerify: qStats.totalQuotes ? `${qStats.verifiedQuotes}/${qStats.totalQuotes}` : '0/0',
        });
      }
      break;
    }

    if (!saved) {
      store.updateChunkStatus(chunk.id, 'fallback', lastError || 'failed_after_retry');
      store.logLlmAttempt({
        runId, stage: 'extraction', module: 'chunk_extract',
        targetId: chunk.chunk_key, attemptNum: 3,
        parseOk: false, contractOk: false, fallbackUsed: true,
        fallbackReason: lastError || 'failed_after_retry', errorMessage: lastError,
      });
      fallbackCount++;
      if (onProgress) {
        onProgress({
          idx: i + 1, total: pending.length, chunkKey: chunk.chunk_key,
          sectionLabel: chunk.section_label, status: 'fallback', error: lastError,
        });
      }
    }
  }

  store.rebuildEntityAndEventFts();
  return {
    processed: pending.length,
    extracted: extractedCount,
    repaired: repairedCount,
    fallback: fallbackCount,
    verified_quotes: totalVerifiedQuotes,
    total_quotes: totalQuotes,
    quote_verification_rate: totalQuotes ? Number((totalVerifiedQuotes / totalQuotes).toFixed(4)) : 0,
    ...(structuredSummary ? { structured_materialized: structuredSummary.collections } : {}),
  };
}
