import { extractJsonFromText } from '../llm/client.js';
import { candidatePackageToFallbackSchema, candidatePackageToPrompt } from './candidates.js';
import { normalizeLabel, tokenOverlap } from './similarity.js';

/**
 * SCION Stage 2B: Contract-Constrained Ontology & Event Schema Induction.
 * Zero hardcoded domain types — induces schema strictly from the mined candidate package.
 */

function matchesAnyCandidateLabel(label, candidates) {
  const norm = normalizeLabel(label);
  if (!norm) return false;
  for (const c of candidates) {
    if (normalizeLabel(c) === norm) return true;
    if (tokenOverlap(label, c) >= 0.75) return true;
  }
  return false;
}

export function constrainOntologyToCandidates(rawObj, pkg) {
  const candEntIds = new Set((pkg.entities || []).flatMap((e) => [e.id, e.cluster_id].filter(Boolean)));
  const candEntLabels = (pkg.entities || []).map((e) => e.label);
  const candRelIds = new Set((pkg.relationships || []).flatMap((r) => [r.id, r.cluster_id].filter(Boolean)));
  const candRelLabels = (pkg.relationships || []).map((r) => r.rel_type);

  const entity_types = [];
  const seenEnt = new Set();
  const rawEnts = Array.isArray(rawObj?.entity_types) ? rawObj.entity_types
    : Array.isArray(rawObj?.entities) ? rawObj.entities : [];

  let rejectedEntities = 0;
  for (const item of rawEnts) {
    const label = typeof item === 'string' ? item.trim() : String(item?.label || '').trim();
    if (!label) continue;
    const norm = normalizeLabel(label);
    if (!norm || seenEnt.has(norm)) continue;
    const fromCands = Array.isArray(item?.from_candidates) ? item.from_candidates.map(String)
      : Array.isArray(item?.from_clusters) ? item.from_clusters.map(String) : [];
    const linked = fromCands.some((id) => candEntIds.has(id)) || matchesAnyCandidateLabel(label, candEntLabels);
    if (!linked) {
      rejectedEntities++;
      continue;
    }
    seenEnt.add(norm);
    entity_types.push({
      id: item?.id || `C${entity_types.length + 1}`,
      label,
      parent_label: item?.parent_label || null,
      description: String(item?.description || '').trim() || `Induced entity type: ${label}`,
      from_candidates: fromCands.filter((id) => candEntIds.has(id)),
      evidence: Array.isArray(item?.evidence) ? item.evidence.map(String).slice(0, 5) : [],
      origin: 'induced',
    });
  }

  const relation_types = [];
  const seenRel = new Set();
  const rawRels = Array.isArray(rawObj?.relation_types) ? rawObj.relation_types
    : Array.isArray(rawObj?.relationships) ? rawObj.relationships : [];

  let rejectedRelations = 0;
  for (const item of rawRels) {
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || item.rel_type || '').trim();
    const domain = String(item.domain || item.head_entity || 'Entity').trim();
    const range = String(item.range || item.tail_entity || 'Entity').trim();
    if (!label) continue;
    const key = `${normalizeLabel(label)}|${normalizeLabel(domain)}|${normalizeLabel(range)}`;
    if (seenRel.has(key)) continue;
    const fromCands = Array.isArray(item.from_candidates) ? item.from_candidates.map(String)
      : Array.isArray(item.from_clusters) ? item.from_clusters.map(String) : [];
    const linked = fromCands.some((id) => candRelIds.has(id)) || matchesAnyCandidateLabel(label, candRelLabels);
    if (!linked) {
      rejectedRelations++;
      continue;
    }
    seenRel.add(key);
    relation_types.push({
      id: item.id || `R${relation_types.length + 1}`,
      label,
      domain,
      range,
      inverse_label: item.inverse_label || null,
      description: String(item.description || '').trim() || `Induced relation: ${domain} ${label} ${range}`,
      from_candidates: fromCands.filter((id) => candRelIds.has(id)),
      evidence: Array.isArray(item.evidence) ? item.evidence.map(String).slice(0, 5) : [],
      origin: 'induced',
    });
  }

  return {
    entity_types,
    relation_types,
    diagnostics: {
      raw_entities: rawEnts.length,
      retained_entities: entity_types.length,
      rejected_entities: rejectedEntities,
      raw_relations: rawRels.length,
      retained_relations: relation_types.length,
      rejected_relations: rejectedRelations,
    },
  };
}

export function constrainEventsToCandidates(rawObj, pkg) {
  const candEvtIds = new Set((pkg.events || []).flatMap((e) => [e.id, e.cluster_id].filter(Boolean)));
  const candEvtLabels = (pkg.events || []).map((e) => e.event_type);
  const candRoleLabels = (pkg.roles || []).map((r) => r.role);

  const event_types = [];
  const seenEvt = new Set();
  const rawEvts = Array.isArray(rawObj?.event_types) ? rawObj.event_types
    : Array.isArray(rawObj?.events) ? rawObj.events : [];

  let rejectedEvents = 0;
  for (const item of rawEvts) {
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || item.event_type || '').trim();
    if (!label) continue;
    const norm = normalizeLabel(label);
    if (!norm || seenEvt.has(norm)) continue;
    const fromCands = Array.isArray(item.from_candidates) ? item.from_candidates.map(String)
      : Array.isArray(item.from_clusters) ? item.from_clusters.map(String) : [];
    const linked = fromCands.some((id) => candEvtIds.has(id)) || matchesAnyCandidateLabel(label, candEvtLabels);
    if (!linked) {
      rejectedEvents++;
      continue;
    }

    const rawRoles = Array.isArray(item.roles) ? item.roles : Array.isArray(item.arguments) ? item.arguments : [];
    const roles = [];
    const seenRole = new Set();
    for (const rr of rawRoles) {
      const rName = typeof rr === 'string' ? rr.trim() : String(rr?.role || rr?.label || '').trim();
      const rNorm = normalizeLabel(rName);
      if (!rNorm || seenRole.has(rNorm)) continue;
      if (candRoleLabels.length === 0 || matchesAnyCandidateLabel(rName, candRoleLabels) || rName.length <= 28) {
        seenRole.add(rNorm);
        roles.push({
          role: rName,
          description: typeof rr === 'object' ? String(rr.description || '').trim() : '',
          required: typeof rr === 'object' ? Boolean(rr.required) : false,
        });
      }
    }

    seenEvt.add(norm);
    event_types.push({
      id: item.id || `E${event_types.length + 1}`,
      label,
      description: String(item.description || '').trim() || `Induced event type: ${label}`,
      triggers: Array.isArray(item.triggers) ? item.triggers.map(String).slice(0, 12)
        : Array.isArray(item.trigger_words) ? item.trigger_words.map(String).slice(0, 12) : [],
      roles,
      from_candidates: fromCands.filter((id) => candEvtIds.has(id)),
      evidence: Array.isArray(item.evidence) ? item.evidence.map(String).slice(0, 5) : [],
      origin: 'induced',
    });
  }

  return {
    event_types,
    diagnostics: {
      raw_events: rawEvts.length,
      retained_events: event_types.length,
      rejected_events: rejectedEvents,
    },
  };
}

const ONTOLOGY_SYSTEM_PROMPT = `You are a disciplined ontology engineer operating under the SCION contract.
Given an evidence-linked candidate package mined from an arbitrary text corpus, induce a clean, compact schema of reusable entity types and typed relation types.
Rules:
1. EVERY output item MUST cite at least one candidate ID or cluster ID in "from_candidates" from the provided package. Do NOT invent ungrounded concepts.
2. Abstract individual mentions into reusable domain CLASSES (PascalCase) and clean snake_case relation labels with appropriate domain and range types drawn from your entity_types.
3. Let the corpus itself determine the schema — do not force an unrelated template onto the domain.
4. Output ONLY strict JSON matching the contract below. No prose, no markdown outside JSON.

Contract:
{
  "entity_types": [
    {"id": "C1", "label": "ClassName", "parent_label": null, "description": "...", "from_candidates": ["ent_0001"], "evidence": ["..."]}
  ],
  "relation_types": [
    {"id": "R1", "label": "relation_name", "domain": "ClassName", "range": "ClassName", "description": "...", "from_candidates": ["rel_0001"], "evidence": ["..."]}
  ]
}`;

const EVENTS_SYSTEM_PROMPT = `You are a disciplined event-schema engineer operating under the SCION contract.
Given an evidence-linked candidate package mined from an arbitrary text corpus, induce a clean, compact set of event types and within-event argument roles.
Rules:
1. EVERY output event type MUST cite at least one candidate ID or cluster ID in "from_candidates" from the provided package.
2. Do NOT emit inter-event temporal or causal edge types in this event schema module.
3. Use concise PascalCase event labels and clear thematic argument role names.
4. Output ONLY strict JSON matching the contract below. No prose, no markdown outside JSON.

Contract:
{
  "event_types": [
    {
      "id": "E1",
      "label": "EventType",
      "description": "...",
      "triggers": ["trigger_word"],
      "from_candidates": ["evt_0001"],
      "evidence": ["..."],
      "roles": [
        {"role": "RoleName", "description": "...", "required": false}
      ]
    }
  ]
}`;

async function runModuleWithContract({ llm, store, runId, moduleName, systemPrompt, userPrompt, effort, validateFn, fallbackFn }) {
  let lastError = null;
  let attemptMsg = userPrompt;

  for (let attemptNum = 1; attemptNum <= 2; attemptNum++) {
    let resp;
    try {
      resp = await llm.chatCompletion({
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: attemptMsg },
        ],
        temperature: 0.1,
        max_tokens: 8192,
        reasoning_effort: effort,
      });
    } catch (err) {
      lastError = `LLM request failed: ${err.message}`;
      store.logLlmAttempt({
        runId, stage: 'induction', module: moduleName, targetId: runId, attemptNum,
        parseOk: false, contractOk: false, fallbackUsed: false, errorMessage: lastError,
      });
      continue;
    }

    const parsed = extractJsonFromText(resp.content);
    if (!parsed.ok) {
      lastError = parsed.error;
      store.logLlmAttempt({
        runId, stage: 'induction', module: moduleName, targetId: runId, attemptNum,
        parseOk: false, contractOk: false, fallbackUsed: false,
        promptTokens: resp.usage.promptTokens, cachedTokens: resp.usage.cachedTokens,
        completionTokens: resp.usage.completionTokens, latencyMs: resp.latencyMs,
        rawOutput: resp.content, errorMessage: lastError,
      });
      attemptMsg = `${userPrompt}\n\nPREVIOUS OUTPUT FAILED JSON PARSE (${lastError}). Return ONLY valid JSON matching the exact contract.`;
      continue;
    }

    const validated = validateFn(parsed.data);
    if (!validated.ok) {
      lastError = validated.reason;
      store.logLlmAttempt({
        runId, stage: 'induction', module: moduleName, targetId: runId, attemptNum,
        parseOk: true, contractOk: false, fallbackUsed: false,
        promptTokens: resp.usage.promptTokens, cachedTokens: resp.usage.cachedTokens,
        completionTokens: resp.usage.completionTokens, latencyMs: resp.latencyMs,
        rawOutput: resp.content, errorMessage: lastError,
      });
      attemptMsg = `${userPrompt}\n\nPREVIOUS OUTPUT FAILED CONTRACT CHECK (${lastError}). Ensure every item links to candidate IDs from the package.`;
      continue;
    }

    store.logLlmAttempt({
      runId, stage: 'induction', module: moduleName, targetId: runId, attemptNum,
      parseOk: true, contractOk: true, fallbackUsed: false,
      promptTokens: resp.usage.promptTokens, cachedTokens: resp.usage.cachedTokens,
      completionTokens: resp.usage.completionTokens, latencyMs: resp.latencyMs,
      rawOutput: resp.content,
    });
    return { result: validated.value, fallbackUsed: false, fallbackReason: null, parseOk: true };
  }

  const fb = fallbackFn();
  store.logLlmAttempt({
    runId, stage: 'induction', module: moduleName, targetId: runId, attemptNum: 3,
    parseOk: false, contractOk: true, fallbackUsed: true,
    fallbackReason: lastError || 'empty_or_invalid_after_retry',
    errorMessage: lastError,
  });
  return { result: fb, fallbackUsed: true, fallbackReason: lastError || 'empty_or_invalid_after_retry', parseOk: false };
}

export async function runScionInduction({
  llm,
  store,
  runId,
  pkg,
  corpusSummary = '',
  schemaEffort = 'low',
  persona = null,
  competencyQuestions = [],
}) {
  const pkgPrompt = candidatePackageToPrompt(pkg);
  const lensLines = [];
  if (persona && String(persona).trim()) {
    lensLines.push(`STAKEHOLDER LENS (advisory — all outputs MUST still link to mined corpus candidate IDs):\nPersona: ${String(persona).trim()}`);
  }
  if (Array.isArray(competencyQuestions) && competencyQuestions.length > 0) {
    const qList = competencyQuestions
      .slice(0, 15)
      .map((q, i) => `${i + 1}. ${typeof q === 'string' ? q : (q.question || q.title || '')}`)
      .filter((l) => l.length > 3);
    if (qList.length > 0) {
      lensLines.push(`Target Competency Questions:\n${qList.join('\n')}`);
    }
  }
  const lensBlock = lensLines.length > 0 ? `${lensLines.join('\n\n')}\n\n` : '';
  const userPrompt = `${corpusSummary ? `${corpusSummary}\n\n` : ''}${lensBlock}${pkgPrompt}`;
  const fallbackSchema = candidatePackageToFallbackSchema(pkg);

  const ontOut = await runModuleWithContract({
    llm, store, runId, moduleName: 'ontology',
    systemPrompt: ONTOLOGY_SYSTEM_PROMPT, userPrompt, effort: schemaEffort,
    validateFn: (data) => {
      const constrained = constrainOntologyToCandidates(data, pkg);
      if (constrained.entity_types.length === 0 && (pkg.entities?.length || 0) > 0) {
        return { ok: false, reason: 'No entity_types remained after candidate constraint filtering' };
      }
      return { ok: true, value: constrained };
    },
    fallbackFn: () => ({
      entity_types: fallbackSchema.entity_types,
      relation_types: fallbackSchema.relation_types,
      diagnostics: { fallback: true },
    }),
  });

  const evtOut = await runModuleWithContract({
    llm, store, runId, moduleName: 'events',
    systemPrompt: EVENTS_SYSTEM_PROMPT, userPrompt, effort: schemaEffort,
    validateFn: (data) => {
      const constrained = constrainEventsToCandidates(data, pkg);
      if (constrained.event_types.length === 0 && (pkg.events?.length || 0) > 0) {
        return { ok: false, reason: 'No event_types remained after candidate constraint filtering' };
      }
      return { ok: true, value: constrained };
    },
    fallbackFn: () => ({
      event_types: fallbackSchema.event_types,
      diagnostics: { fallback: true },
    }),
  });

  const inducedSchema = {
    name: `scion_induced_${runId}`,
    entity_types: ontOut.result.entity_types,
    relation_types: ontOut.result.relation_types,
    event_types: evtOut.result.event_types,
  };

  const controllability = {
    candidate_counts: {
      entities: pkg.entities?.length || 0,
      relationships: pkg.relationships?.length || 0,
      events: pkg.events?.length || 0,
    },
    retained_counts: {
      entities: inducedSchema.entity_types.length,
      relationships: inducedSchema.relation_types.length,
      events: inducedSchema.event_types.length,
    },
    merged_counts: {
      entities: Math.max(0, (pkg.entities?.length || 0) - inducedSchema.entity_types.length),
      relationships: Math.max(0, (pkg.relationships?.length || 0) - inducedSchema.relation_types.length),
      events: Math.max(0, (pkg.events?.length || 0) - inducedSchema.event_types.length),
    },
    modules: {
      ontology: { parse_ok: ontOut.parseOk, fallback_used: ontOut.fallbackUsed, fallback_reason: ontOut.fallbackReason },
      events: { parse_ok: evtOut.parseOk, fallback_used: evtOut.fallbackUsed, fallback_reason: evtOut.fallbackReason },
    },
  };

  return { inducedSchema, controllability };
}
