import { extractJsonFromText } from '../llm/client.js';
import { lexicalSimilarity, normalizeLabel, semanticSimilarity } from '../scion/similarity.js';

/**
 * Cross-chunk Entity Resolution & Disguise/Alias Consolidation.
 * Pass 1: Deterministic normalization (articles, punctuation, safe titles)
 * Pass 2: Candidate-pair discovery + LLM adjudication under strict JSON contract:
 *         merge | alias_or_disguise | distinct
 */

function stripLeadingArticleAndTitle(name) {
  return normalizeLabel(name)
    .replace(/^(?:the|a|an)\s+/, '')
    .trim();
}

function entityDegreeMap(store) {
  const rows = store.db.prepare(`
    SELECT e.id,
      (SELECT COUNT(*) FROM relations r WHERE r.subject_id = e.id OR r.object_id = e.id) +
      (SELECT COUNT(*) FROM event_arguments ea WHERE ea.entity_id = e.id) +
      (SELECT COUNT(*) FROM entity_attributes a WHERE a.entity_id = e.id) AS deg
    FROM entities e
    WHERE e.merged_into_id IS NULL
  `).all();
  const map = new Map();
  for (const r of rows) map.set(r.id, r.deg);
  return map;
}

export function deterministicMergePass(store, runId) {
  const entities = store.db.prepare(`
    SELECT * FROM entities WHERE merged_into_id IS NULL ORDER BY id ASC
  `).all();
  const deg = entityDegreeMap(store);

  const byStripped = new Map();
  for (const e of entities) {
    const key = `${e.entity_type}|${stripLeadingArticleAndTitle(e.canonical_name)}`;
    if (!byStripped.has(key)) byStripped.set(key, []);
    byStripped.get(key).push(e);
  }

  let merges = 0;
  for (const group of byStripped.values()) {
    if (group.length < 2) continue;
    // Pick canonical target: highest degree, then cleanest (no leading "the "), then longer
    group.sort((a, b) => {
      const dd = (deg.get(b.id) || 0) - (deg.get(a.id) || 0);
      if (dd !== 0) return dd;
      const aThe = /^the\s+/i.test(a.canonical_name) ? 1 : 0;
      const bThe = /^the\s+/i.test(b.canonical_name) ? 1 : 0;
      if (aThe !== bThe) return aThe - bThe;
      return b.canonical_name.length - a.canonical_name.length;
    });
    const target = group[0];
    for (let i = 1; i < group.length; i++) {
      const res = store.mergeEntities({
        runId,
        sourceId: group[i].id,
        targetId: target.id,
        reason: 'deterministic_normalized_match',
        similarityScore: 1.0,
      });
      if (res.merged) merges++;
    }
  }
  return merges;
}

function findCandidatePairs(store, maxPairs = 120) {
  const entities = store.db.prepare(`
    SELECT e.id, e.canonical_name, e.entity_type, e.description,
           (SELECT COUNT(*) FROM relations r WHERE r.subject_id = e.id OR r.object_id = e.id) +
           (SELECT COUNT(*) FROM event_arguments ea WHERE ea.entity_id = e.id) AS deg
    FROM entities e
    WHERE e.merged_into_id IS NULL
      AND e.entity_type IN ('Person', 'Place', 'Organization', 'VesselOrVehicle')
    ORDER BY deg DESC, e.id ASC
    LIMIT 180
  `).all();

  const pairs = [];
  for (let i = 0; i < entities.length; i++) {
    for (let j = i + 1; j < entities.length; j++) {
      const a = entities[i];
      const b = entities[j];
      if (a.entity_type !== b.entity_type) continue;
      if (Math.max(a.deg, b.deg) === 0) continue;

      const na = stripLeadingArticleAndTitle(a.canonical_name);
      const nb = stripLeadingArticleAndTitle(b.canonical_name);
      if (!na || !nb) continue;

      const lex = lexicalSimilarity(na, nb);
      const sem = semanticSimilarity(na, nb);
      const tokenContains = (
        (na.length >= 3 && nb.split(' ').includes(na))
        || (nb.length >= 3 && na.split(' ').includes(nb))
      );

      // Well-known narrative synonym triggers (father/pap, widow/douglas, etc.)
      const sharedHint = (
        (/pap|finn/.test(na) && /pap|finn/.test(nb))
        || (/duke|bilgewater|bridgewater/.test(na) && /duke|bilgewater|bridgewater/.test(nb))
        || (/king|dauphin|louis/.test(na) && /king|dauphin|louis/.test(nb))
        || (/widow/.test(na) && /douglas/.test(nb))
        || (/douglas/.test(na) && /widow/.test(nb))
        || (/huck/.test(na) && /huck/.test(nb))
        || (/tom/.test(na) && /sawyer/.test(nb))
        || (/sawyer/.test(na) && /tom/.test(nb))
      );

      if (lex >= 0.5 || sem >= 0.52 || tokenContains || sharedHint) {
        pairs.push({
          a,
          b,
          score: Number(Math.max(lex, sem, tokenContains ? 0.65 : 0, sharedHint ? 0.62 : 0).toFixed(3)),
        });
      }
    }
  }

  pairs.sort((x, y) => y.score - x.score);
  return pairs.slice(0, maxPairs);
}

const RESOLVE_SYSTEM_PROMPT = `You are a strict entity-resolution judge for a historical/literary system of record.
For each candidate pair of entities, decide whether they refer to the SAME real entity.
Rules:
- "merge": definitely the exact same person/place/organization (e.g., "Huck" and "Huckleberry Finn", "Pap" and "Old Finn", "the widow" and "Widow Douglas", "the duke" and "Duke of Bilgewater"). Choose the fuller/most canonical name as "canonical".
- "alias_or_disguise": one is a false identity, disguise, or alias used by the other (keep them linked as disguise rather than erasing the persona).
- "distinct": DIFFERENT people, places, or groups — when uncertain, ALWAYS choose "distinct"! Never conflate two different characters (e.g., Huck Finn vs Tom Sawyer, or Miss Watson vs Widow Douglas, or Uncle Silas vs Judge Thatcher).

Return ONLY strict JSON:
{"decisions": [{"pair_index": 0, "verdict": "merge|alias_or_disguise|distinct", "canonical": "name of preferred entity", "reason": "short"}]}`;

export async function runEntityResolution({ llm, store, runId, useLlm = true, batchSize = 20, maxPairs = 120 }) {
  const detMerges = deterministicMergePass(store, runId);
  let llmMerges = 0;
  let aliasLinks = 0;
  let distinctCount = 0;

  const pairs = findCandidatePairs(store, maxPairs);
  if (useLlm && llm && pairs.length > 0) {
    for (let start = 0; start < pairs.length; start += batchSize) {
      const batch = pairs.slice(start, start + batchSize);
      const lines = batch.map((p, idx) =>
        `[${idx}] (${p.a.entity_type}) A=#${p.a.id} "${p.a.canonical_name}" [${(p.a.description || '').slice(0, 90)}]  <-->  B=#${p.b.id} "${p.b.canonical_name}" [${(p.b.description || '').slice(0, 90)}] (sim=${p.score})`
      );

      let resp;
      try {
        resp = await llm.chatCompletion({
          messages: [
            { role: 'system', content: RESOLVE_SYSTEM_PROMPT },
            { role: 'user', content: `Adjudicate these ${batch.length} pairs:\n${lines.join('\n')}` },
          ],
          temperature: 0.0,
          max_tokens: 2048,
          reasoning_effort: 'off',
        });
      } catch (err) {
        store.logLlmAttempt({
          runId,
          stage: 'resolution',
          module: 'entity_merge',
          targetId: `batch_${start}`,
          attemptNum: 1,
          parseOk: false,
          contractOk: false,
          fallbackUsed: true,
          fallbackReason: err.message,
          errorMessage: err.message,
        });
        continue;
      }

      const parsed = extractJsonFromText(resp.content);
      const decisions = parsed.ok && Array.isArray(parsed.data?.decisions) ? parsed.data.decisions : null;
      store.logLlmAttempt({
        runId,
        stage: 'resolution',
        module: 'entity_merge',
        targetId: `batch_${start}`,
        attemptNum: 1,
        parseOk: parsed.ok,
        contractOk: !!decisions,
        fallbackUsed: !decisions,
        fallbackReason: decisions ? null : (parsed.error || 'missing_decisions'),
        ...resp.usage,
        latencyMs: resp.latencyMs,
        rawOutput: resp.content,
      });

      if (!decisions) continue;

      for (const d of decisions) {
        const idx = Number(d.pair_index);
        if (!Number.isInteger(idx) || idx < 0 || idx >= batch.length) continue;
        const p = batch[idx];
        const verdict = String(d.verdict || 'distinct').toLowerCase();

        if (verdict === 'merge') {
          const preferB = d.canonical && normalizeLabel(d.canonical) === normalizeLabel(p.b.canonical_name);
          const source = preferB ? p.a : p.b;
          const target = preferB ? p.b : p.a;
          const res = store.mergeEntities({
            runId,
            sourceId: source.id,
            targetId: target.id,
            reason: `llm_resolve: ${d.reason || 'same entity'}`,
            similarityScore: p.score,
          });
          if (res.merged) llmMerges++;
        } else if (verdict === 'alias_or_disguise') {
          const preferB = d.canonical && normalizeLabel(d.canonical) === normalizeLabel(p.b.canonical_name);
          const realEnt = preferB ? p.b : p.a;
          const aliasEnt = preferB ? p.a : p.b;
          store.addAlias({
            entityId: store.resolveEntityId(realEnt.id),
            alias: aliasEnt.canonical_name,
            aliasKind: 'disguise',
            evidenceQuote: `Linked by resolver: ${d.reason || 'disguise/alias'}`,
          });
          aliasLinks++;
        } else {
          distinctCount++;
        }
      }
    }
  }

  store.rebuildEntityAndEventFts();
  return {
    deterministic_merges: detMerges,
    candidate_pairs_checked: pairs.length,
    llm_merges: llmMerges,
    disguise_links: aliasLinks,
    distinct_kept: distinctCount,
  };
}
