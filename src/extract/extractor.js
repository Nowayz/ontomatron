import { bindArgs, normalizeKey } from '../db/store.js';
import { extractJsonFromText } from '../llm/client.js';
import { normalizeLabel } from '../scion/similarity.js';

/**
 * Schema-driven Instance Extraction with:
 * - Byte-stable system prompt (maximizes strix-qwen4 Radix Prefix Cache hits!)
 * - Deterministic quote grounding (smart-quote/dash/whitespace normalized -> exact 1-based line numbers)
 * - Deterministic contract validation + 1 targeted critique/repair pass on failure
 * - Explicit epistemic status (observed_fact, hearsay, lie_or_disguise, superstition, plan_or_intent)
 */

const VALID_EPISTEMIC = new Set([
  'observed_fact', 'hearsay', 'lie_or_disguise', 'superstition', 'plan_or_intent',
]);

export function normalizeForQuoteMatch(text) {
  return String(text ?? '')
    .replace(/[\u2018\u2019'`]/g, "'")
    .replace(/[\u201C\u201D"]/g, '"')
    .replace(/[\u2013\u2014—–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Locates a quote inside a chunk and computes exact 1-based line range from chunk.start_line.
 */
export function groundQuoteInChunk(quote, chunkText, chunkStartLine = 1, chunkEndLine = null) {
  const cleanQuote = String(quote ?? '').trim();
  if (!cleanQuote) {
    return { verified: false, startLine: chunkStartLine, endLine: chunkEndLine ?? chunkStartLine };
  }

  // Exact line-by-line normalized search
  const normQuote = normalizeForQuoteMatch(cleanQuote);
  if (normQuote.length < 4) {
    return { verified: false, startLine: chunkStartLine, endLine: chunkEndLine ?? chunkStartLine };
  }

  const lines = String(chunkText ?? '').split('\n');
  // Build normalized concatenated buffer + map of character offsets -> line index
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

  // Full quote match
  const exact = findRange(normQuote);
  if (exact) return exact;

  // Fallback: check leading 45 chars (handles ellipses or slight tail truncation)
  if (normQuote.length > 45) {
    const prefixHit = findRange(normQuote.slice(0, 45).trim());
    if (prefixHit) return prefixHit;
  }

  return { verified: false, startLine: chunkStartLine, endLine: chunkEndLine ?? chunkStartLine };
}

export function buildExtractionSystemPrompt(schema) {
  const entTypes = (schema.entity_types || [])
    .filter((e) => e.status !== 'demoted_extension' && e.status !== 'deprecated')
    .map((e) => `${e.label}`)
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
    'You are Ontomatron, a high-precision municipal/historical knowledge-graph extractor.',
    'Extract a structured system-of-record snapshot from the provided book passage strictly using the active ontology below.',
    '',
    `ENTITY TYPES: ${entTypes}`,
    `RELATION TYPES: ${relTypes}`,
    `EVENT TYPES: ${evtTypes}`,
    '',
    'EPISTEMIC STATUS (required on facts/relations/events/ledger):',
    '- observed_fact: directly happens or stated as true in narrative.',
    '- hearsay: rumored, assumed by townsfolk, or reported secondhand.',
    '- lie_or_disguise: deliberate lie, false identity, alias, or tall tale.',
    '- superstition: omen, ghost belief, folk sign, or charm.',
    '- plan_or_intent: proposed plan or threat not yet executed.',
    '',
    'RULES:',
    '1. Capture ALL named People (and key unnamed role-holders like "the new judge", "a watchman"), Aliases/Disguises (mark alias_kind="disguise" or "false_identity"!), Places, Organizations (families, gangs, mobs, committees, churches), Vessels, Notable Objects, Financial Assets, and Time cues.',
    '2. Record EVERY dollar amount, bounty, estate, trust, interest, sale, gift, or theft in "ledger".',
    '3. Keep "quote" SHORT (6-15 words), copied VERBATIM from the passage.',
    '4. Only attach an alias to the person it actually refers to (never attach someone else\'s name/title like "pap" to Huck).',
    '5. Reuse canonical names from the Known Entities list when clearly the same entity.',
    '6. Do NOT hallucinate facts outside the passage. Be thorough yet concise.',
    '7. Return ONLY valid JSON matching the schema below. No markdown prose outside JSON.',
    '',
    'JSON SCHEMA:',
    '{',
    '  "entities": [{"name": "string", "type": "EntityType", "subtype": "optional", "description": "short", "legal_status": "optional", "aliases": [{"alias": "string", "kind": "nickname|title|disguise|false_identity|spelling_variant|descriptor"}], "quote": "verbatim"}],',
    '  "attributes": [{"entity": "name", "key": "age|occupation|status|amount|origin|role", "value": "string", "numeric_value": null, "unit": null, "time_ref": null, "epistemic": "observed_fact", "quote": "verbatim"}],',
    '  "relations": [{"subject": "name", "predicate": "relation_label", "object": "name", "time_ref": null, "epistemic": "observed_fact", "quote": "verbatim"}],',
    '  "events": [{"type": "EventType", "title": "short title", "summary": "1 sentence", "location": "place or null", "time_expr": "relative time cue or null", "epistemic": "observed_fact", "outcome": "short or null", "arguments": [{"role": "Role", "entity": "name or null", "literal": "optional"}], "quote": "verbatim"}],',
    '  "ledger": [{"entry_type": "trust|bounty|estate|sale|theft|gift|income|debt|proceeds|fee", "amount": 0, "currency": "USD", "description": "string", "payer": "optional", "payee": "optional", "holder": "optional", "subject": "optional", "location": "optional", "time_ref": null, "epistemic": "observed_fact", "quote": "verbatim"}],',
    '  "schema_patches": []',
    '}',
  ].join('\n');
}

function buildUserPrompt(chunk, roster) {
  const rosterLines = roster.length > 0
    ? roster.map((r) => `- ${r.canonical_name} (${r.entity_type}${r.aliases ? `; aliases: ${r.aliases}` : ''})`).join('\n')
    : '(none yet)';

  return [
    `KNOWN ENTITIES (reuse exact names when referring to the same entity):\n${rosterLines}`,
    '',
    `PASSAGE: ${chunk.chapter_label}${chunk.chapter_title ? ` — ${chunk.chapter_title}` : ''} (lines ${chunk.start_line}-${chunk.end_line}, chunk ${chunk.chunk_key})`,
    '---',
    chunk.text,
    '---',
    'Extract the JSON record now.',
  ].join('\n');
}

function canonicalizeEntityType(rawType, schema) {
  const norm = normalizeLabel(rawType);
  for (const et of schema.entity_types || []) {
    if (normalizeLabel(et.label) === norm) return et.label;
  }
  if (/person|human|character|people|man|woman|boy|girl|slave|official/.test(norm)) return 'Person';
  if (/alias|persona|disguise|false/.test(norm)) return 'AliasOrPersona';
  if (/place|location|town|city|island|river|state|house|cabin|farm|land|building|room|wreck/.test(norm)) return 'Place';
  if (/org|group|family|gang|band|mob|church|committee|court|troupe|household/.test(norm)) return 'Organization';
  if (/vessel|boat|raft|skiff|canoe|ship|steamboat|ferry|vehicle|wagon/.test(norm)) return 'VesselOrVehicle';
  if (/money|asset|trust|estate|bounty|fund|currency|reward|property/.test(norm)) return 'FinancialAsset';
  if (/time|date|season|duration|year/.test(norm)) return 'TimeReference';
  if (/claim|rumor|superstition|omen|lie|story/.test(norm)) return 'ClaimOrRumor';
  return 'ObjectOrArtifact';
}

function canonicalizeEpistemic(raw) {
  const norm = String(raw || 'observed_fact').toLowerCase().trim();
  if (VALID_EPISTEMIC.has(norm)) return norm;
  if (/rumor|hearsay|gossip|secondhand/.test(norm)) return 'hearsay';
  if (/lie|disguise|false|fake|pretend|alias/.test(norm)) return 'lie_or_disguise';
  if (/superstit|omen|ghost|sign|witch/.test(norm)) return 'superstition';
  if (/plan|intent|threat|promis/.test(norm)) return 'plan_or_intent';
  return 'observed_fact';
}

export function validateExtractionPayload(data, schema) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, reason: 'Root output must be a JSON object' };
  }
  const hasAnyArray = ['entities', 'relations', 'events', 'ledger', 'attributes']
    .some((k) => Array.isArray(data[k]));
  if (!hasAnyArray) {
    return { ok: false, reason: 'Missing required arrays (entities/relations/events/ledger)' };
  }

  const entities = Array.isArray(data.entities) ? data.entities.filter((e) => e && e.name) : [];
  const attributes = Array.isArray(data.attributes) ? data.attributes.filter((a) => a && a.entity && a.key) : [];
  const relations = Array.isArray(data.relations) ? data.relations.filter((r) => r && r.subject && r.predicate && r.object) : [];
  const events = Array.isArray(data.events) ? data.events.filter((ev) => ev && (ev.title || ev.summary || ev.type)) : [];
  const ledger = Array.isArray(data.ledger) ? data.ledger.filter((l) => l && (l.description || l.amount !== undefined)) : [];
  const schema_patches = Array.isArray(data.schema_patches) ? data.schema_patches : [];

  if (entities.length === 0 && events.length === 0 && relations.length === 0) {
    return { ok: false, reason: 'Extraction returned zero entities, relations, and events' };
  }

  return {
    ok: true,
    value: { entities, attributes, relations, events, ledger, schema_patches },
    stats: {
      entities: entities.length,
      attributes: attributes.length,
      relations: relations.length,
      events: events.length,
      ledger: ledger.length,
      validTypes: (schema?.entity_types || []).length,
    },
  };
}

function persistChunkExtraction({ store, chunk, payload, schema, runId }) {
  const localTypeMap = new Map();
  const resolveOrCreateEntity = (rawName, fallbackType = 'Person', meta = {}) => {
    const clean = String(rawName || '').trim();
    if (!clean) return null;
    const norm = normalizeKey(clean);
    if (!norm) return null;
    const knownType = meta.type
      ? canonicalizeEntityType(meta.type, schema)
      : (localTypeMap.get(norm) || fallbackType);
    localTypeMap.set(norm, knownType);
    return store.upsertEntity({
      canonicalName: clean,
      entityType: knownType,
      subtype: meta.subtype || null,
      description: meta.description || null,
      legalStatus: meta.legal_status || null,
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
      chapterId: chunk.chapter_id,
      quote: String(quote).trim().slice(0, 400),
      verifiedInChunk: g.verified,
      startLine: g.startLine,
      endLine: g.endLine,
    });
    return g;
  };

  store.withTransaction(() => {
    // 1. Entities & aliases/disguises
    for (const e of payload.entities) {
      const entityId = resolveOrCreateEntity(e.name, 'Person', e);
      if (!entityId) continue;
      if (e.quote) trackProv('entities', entityId, e.quote);

      if (Array.isArray(e.aliases)) {
        for (const a of e.aliases) {
          const aliasText = typeof a === 'string' ? a : a?.alias;
          const aliasKind = typeof a === 'object' ? (a?.kind || 'nickname') : 'nickname';
          if (!aliasText || normalizeKey(aliasText) === normalizeKey(e.name)) continue;
          store.addAlias({
            entityId,
            alias: aliasText,
            aliasKind,
            contextChapterId: chunk.chapter_id,
            chunkId: chunk.id,
            evidenceQuote: e.quote || null,
          });
          // Also materialize false identities / disguises as AliasOrPersona nodes linked via uses_alias
          if (aliasKind === 'disguise' || aliasKind === 'false_identity') {
            const personaId = store.upsertEntity({
              canonicalName: aliasText,
              entityType: 'AliasOrPersona',
              description: `False identity/disguise used by ${e.name} in ${chunk.chapter_label}`,
              firstChunkId: chunk.id,
            });
            if (personaId) {
              const g = groundQuoteInChunk(e.quote, chunk.text, chunk.start_line, chunk.end_line);
              store.db.prepare(`
                INSERT INTO relations (subject_id, predicate, object_id, chapter_id, chunk_id, epistemic_status, evidence_quote, start_line, end_line)
                VALUES (?, 'uses_alias', ?, ?, ?, 'lie_or_disguise', ?, ?, ?)
              `).run(...bindArgs([entityId, personaId, chunk.chapter_id, chunk.id, e.quote || null, g.startLine, g.endLine]));
            }
          }
        }
      }
    }

    // 2. Attributes
    const insAttr = store.db.prepare(`
      INSERT INTO entity_attributes (entity_id, attr_key, attr_value, unit_or_currency, numeric_value, chapter_id, chunk_id, time_ref, epistemic_status, evidence_quote, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const a of payload.attributes) {
      const entityId = resolveOrCreateEntity(a.entity, 'Person');
      if (!entityId) continue;
      const g = trackProv('entity_attributes', entityId, a.quote);
      const numVal = typeof a.numeric_value === 'number' && Number.isFinite(a.numeric_value) ? a.numeric_value : null;
      insAttr.run(...bindArgs([
        entityId, String(a.key).trim(), String(a.value ?? '').trim(),
        a.unit || null, numVal, chunk.chapter_id, chunk.id, a.time_ref || null,
        canonicalizeEpistemic(a.epistemic), a.quote || null, g.startLine, g.endLine,
      ]));
    }

    // 3. Relations
    const insRel = store.db.prepare(`
      INSERT INTO relations (subject_id, predicate, object_id, object_literal, time_ref, chapter_id, chunk_id, epistemic_status, evidence_quote, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of payload.relations) {
      const subjId = resolveOrCreateEntity(r.subject, 'Person');
      if (!subjId) continue;
      const pred = normalizeLabel(r.predicate).replace(/\s+/g, '_') || 'related_to';
      let objFallbackType = 'Person';
      if (['resides_at', 'traveled_to', 'located_in', 'upstream_of', 'downstream_of', 'escaped_from'].includes(pred)) {
        objFallbackType = 'Place';
      } else if (pred === 'uses_alias') {
        objFallbackType = 'AliasOrPersona';
      } else if (pred === 'member_of' || pred === 'holds_office_in' || pred === 'feuds_with') {
        objFallbackType = 'Organization';
      } else if (pred === 'holds_trust_for') {
        objFallbackType = 'FinancialAsset';
      } else if (pred === 'owns') {
        objFallbackType = 'ObjectOrArtifact';
      }
      const objId = resolveOrCreateEntity(r.object, objFallbackType);
      const g = groundQuoteInChunk(r.quote, chunk.text, chunk.start_line, chunk.end_line);
      const res = insRel.run(...bindArgs([
        subjId, pred, objId, objId ? null : String(r.object),
        r.time_ref || null, chunk.chapter_id, chunk.id,
        canonicalizeEpistemic(r.epistemic), r.quote || null, g.startLine, g.endLine,
      ]));
      trackProv('relations', Number(res.lastInsertRowid), r.quote);
    }

    // 4. Events & Arguments
    const insEvt = store.db.prepare(`
      INSERT INTO events (event_type, title, summary, location_entity_id, location_text, time_expression, time_order_index, chapter_id, chunk_id, epistemic_status, outcome, evidence_quote, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insArg = store.db.prepare(`
      INSERT INTO event_arguments (event_id, role, entity_id, literal_value, evidence_quote)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (let i = 0; i < payload.events.length; i++) {
      const ev = payload.events[i];
      const locId = ev.location ? resolveOrCreateEntity(ev.location, 'Place') : null;
      const g = groundQuoteInChunk(ev.quote, chunk.text, chunk.start_line, chunk.end_line);
      const timeOrder = chunk.chunk_index * 100 + i;
      const res = insEvt.run(...bindArgs([
        String(ev.type || 'GeneralEvent').trim(),
        String(ev.title || ev.summary || ev.type || 'Event').trim().slice(0, 180),
        ev.summary ? String(ev.summary).trim() : null,
        locId, ev.location || null, ev.time_expr || null, timeOrder,
        chunk.chapter_id, chunk.id, canonicalizeEpistemic(ev.epistemic),
        ev.outcome || null, ev.quote || null, g.startLine, g.endLine,
      ]));
      const eventId = Number(res.lastInsertRowid);
      trackProv('events', eventId, ev.quote);

      if (Array.isArray(ev.arguments)) {
        for (const arg of ev.arguments) {
          if (!arg || !arg.role) continue;
          let argEntId = null;
          if (arg.entity) {
            const roleLow = String(arg.role).toLowerCase();
            const fType = /loc|origin|dest|place/.test(roleLow) ? 'Place'
              : /vessel/.test(roleLow) ? 'VesselOrVehicle'
              : /asset|proceeds/.test(roleLow) ? 'FinancialAsset'
              : /persona/.test(roleLow) ? 'AliasOrPersona'
              : /instrument/.test(roleLow) ? 'ObjectOrArtifact'
              : /faction/.test(roleLow) ? 'Organization'
              : 'Person';
            argEntId = resolveOrCreateEntity(arg.entity, fType);
          }
          insArg.run(...bindArgs([
            eventId, String(arg.role).trim(), argEntId,
            arg.literal ? String(arg.literal) : null,
            ev.quote || null,
          ]));
        }
      }
    }

    // 5. Financial / Bounty / Estate Ledger
    const insLed = store.db.prepare(`
      INSERT INTO ledger_entries (entry_type, amount, currency, description, payer_entity_id, payee_entity_id, holder_entity_id, subject_entity_id, location_entity_id, chapter_id, chunk_id, time_ref, epistemic_status, evidence_quote, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const l of payload.ledger) {
      const numAmt = typeof l.amount === 'number' && Number.isFinite(l.amount)
        ? l.amount
        : (typeof l.amount === 'string' && !Number.isNaN(Number(l.amount.replace(/[,$]/g, '')))
          ? Number(l.amount.replace(/[,$]/g, ''))
          : null);
      const payerId = l.payer ? resolveOrCreateEntity(l.payer, 'Person') : null;
      const payeeId = l.payee ? resolveOrCreateEntity(l.payee, 'Person') : null;
      const holderId = l.holder ? resolveOrCreateEntity(l.holder, 'Person') : null;
      const subjectId = l.subject ? resolveOrCreateEntity(l.subject, 'Person') : null;
      const locId = l.location ? resolveOrCreateEntity(l.location, 'Place') : null;
      const g = groundQuoteInChunk(l.quote, chunk.text, chunk.start_line, chunk.end_line);
      const res = insLed.run(...bindArgs([
        String(l.entry_type || 'transaction').trim(),
        numAmt,
        String(l.currency || 'USD').trim(),
        String(l.description || 'Financial entry').trim(),
        payerId, payeeId, holderId, subjectId, locId,
        chunk.chapter_id, chunk.id, l.time_ref || null,
        canonicalizeEpistemic(l.epistemic), l.quote || null, g.startLine, g.endLine,
      ]));
      trackProv('ledger_entries', Number(res.lastInsertRowid), l.quote);
    }

    // 6. Optional ontology patch proposals (audit trail only; never auto-corrupts active schema)
    for (const p of payload.schema_patches) {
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
  documentId,
  runId,
  maxChapters = null,
  onlyChapter = null,
  maxChunks = null,
  extractEffort = 'off',
  onProgress = null,
}) {
  const activeOnt = store.getActiveOntology();
  if (!activeOnt) {
    throw new Error('No active ontology found in DB. Run `ontomatron induce <file>` first.');
  }
  const schema = activeOnt.schema;
  // Byte-identical across every chunk to maximize strix-qwen4 Radix Prefix Cache!
  const systemPrompt = buildExtractionSystemPrompt(schema);

  let pending = store.getChunks(documentId, {
    status: 'pending',
    maxChapterIndex: maxChapters,
    onlyChapterIndex: onlyChapter,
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
          runId,
          stage: 'extraction',
          module: 'chunk_extract',
          targetId: chunk.chunk_key,
          attemptNum,
          parseOk: false,
          contractOk: false,
          fallbackUsed: false,
          errorMessage: lastError,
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
          runId,
          stage: 'extraction',
          module: 'chunk_extract',
          targetId: chunk.chunk_key,
          attemptNum,
          parseOk: false,
          contractOk: false,
          fallbackUsed: false,
          ...resp.usage,
          latencyMs: resp.latencyMs,
          rawOutput: resp.content,
          errorMessage: lastError,
        });
        attemptUserMsg = `${userPrompt}\n\nPREVIOUS RESPONSE FAILED JSON PARSE (${lastError}). Output ONLY complete, valid JSON matching the exact schema.`;
        continue;
      }

      const validated = validateExtractionPayload(parsed.data, schema);
      if (!validated.ok) {
        lastError = validated.reason;
        store.logLlmAttempt({
          runId,
          stage: 'extraction',
          module: 'chunk_extract',
          targetId: chunk.chunk_key,
          attemptNum,
          parseOk: true,
          contractOk: false,
          fallbackUsed: false,
          ...resp.usage,
          latencyMs: resp.latencyMs,
          rawOutput: resp.content,
          errorMessage: lastError,
        });
        attemptUserMsg = `${userPrompt}\n\nPREVIOUS JSON FAILED VALIDATION (${lastError}). Ensure entities, relations, and events arrays are populated with verbatim quotes.`;
        continue;
      }

      // Persist atomically
      const qStats = persistChunkExtraction({
        store,
        chunk,
        payload: validated.value,
        schema,
        runId,
      });
      totalVerifiedQuotes += qStats.verifiedQuotes;
      totalQuotes += qStats.totalQuotes;

      const status = attemptNum === 1 ? 'extracted' : 'repaired';
      store.updateChunkStatus(chunk.id, status, null);
      store.logLlmAttempt({
        runId,
        stage: 'extraction',
        module: 'chunk_extract',
        targetId: chunk.chunk_key,
        attemptNum,
        parseOk: true,
        contractOk: true,
        fallbackUsed: false,
        ...resp.usage,
        latencyMs: resp.latencyMs,
      });

      if (status === 'extracted') extractedCount++;
      else repairedCount++;
      saved = true;

      if (onProgress) {
        onProgress({
          idx: i + 1,
          total: pending.length,
          chunkKey: chunk.chunk_key,
          chapterLabel: chunk.chapter_label,
          status,
          ...lastMeta,
          counts: validated.stats,
          quoteVerify: qStats.totalQuotes ? `${qStats.verifiedQuotes}/${qStats.totalQuotes}` : '0/0',
        });
      }
      break;
    }

    if (!saved) {
      store.updateChunkStatus(chunk.id, 'fallback', lastError || 'failed_after_retry');
      store.logLlmAttempt({
        runId,
        stage: 'extraction',
        module: 'chunk_extract',
        targetId: chunk.chunk_key,
        attemptNum: 3,
        parseOk: false,
        contractOk: false,
        fallbackUsed: true,
        fallbackReason: lastError || 'failed_after_retry',
        errorMessage: lastError,
      });
      fallbackCount++;
      if (onProgress) {
        onProgress({
          idx: i + 1,
          total: pending.length,
          chunkKey: chunk.chunk_key,
          chapterLabel: chunk.chapter_label,
          status: 'fallback',
          error: lastError,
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
  };
}
