import { normalizeLabel, semanticSimilarity } from './similarity.js';
import { safeSliceWindow, safeTruncate } from '../ingest/encoding.js';

/**
 * SCION Stage 2A: Domain-Agnostic Candidate Space Construction (scion_candidate_package_v1).
 * Mines entities, relational predicates, event triggers/nominalizations, and roles PURELY
 * from the input corpus text — zero hardcoded domain lexicons or prior schema assumptions.
 *
 * Modes:
 *  - 'full': Hearst hypernyms, syntactic predicate mining, nominalization mining, and clustering.
 *  - 'lite': Lightweight statistical term/predicate/event mining without clustering.
 *
 * Optional `seedHints` are included ONLY when a user explicitly supplies `--base-ontology`.
 */

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for',
  'with', 'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after',
  'above', 'below', 'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under',
  'again', 'further', 'once', 'here', 'there', 'where', 'why', 'how', 'all', 'any', 'both',
  'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own',
  'same', 'so', 'than', 'too', 'very', 'can', 'will', 'just', 'should', 'now', 'is', 'are',
  'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'would',
  'could', 'might', 'must', 'shall', 'may', 'this', 'that', 'these', 'those', 'it', 'its',
  'he', 'him', 'his', 'she', 'her', 'hers', 'we', 'us', 'our', 'ours', 'they', 'them',
  'their', 'theirs', 'you', 'your', 'yours', 'who', 'whom', 'whose', 'which', 'what',
  'while', 'because', 'since', 'until', 'unless', 'although', 'though', 'also', 'however',
  'therefore', 'thus', 'many', 'much', 'several', 'often', 'sometimes', 'always', 'never',
  'still', 'well', 'even', 'back', 'like', 'one', 'two', 'three', 'first', 'second', 'last',
  'new', 'old', 'good', 'bad', 'great', 'little', 'long', 'small', 'large', 'high', 'low',
  'said', 'says', 'made', 'make', 'used', 'using', 'found', 'given', 'taken', 'known',
  'based', 'within', 'without', 'along', 'across', 'toward', 'towards', 'around', 'among',
  'whether', 'either', 'neither', 'every', 'another', 'next', 'other', 'others', 'something',
  'nothing', 'everything', 'anything', 'someone', 'anyone', 'everyone', 'part', 'time',
  'year', 'years', 'day', 'days', 'way', 'ways', 'case', 'cases', 'fact', 'point', 'thing',
  'things', 'number', 'example', 'group', 'kind', 'type', 'form', 'level', 'end', 'side',
]);

// Domain-agnostic linguistic thematic roles (Fillmore/PropBank/VerbNet style)
const GENERIC_THEMATIC_ROLES = [
  'Agent', 'Patient', 'Target', 'Theme', 'Recipient', 'Source', 'Destination',
  'Location', 'Time', 'Instrument', 'Cause', 'Outcome', 'Participant',
];

const EVENT_SUFFIX_RE = /^[a-z]{4,}(?:tion|ation|ition|ment|ance|ence|sis|ure|al)$/;
const PREP_SET = new Set(['of', 'in', 'at', 'to', 'from', 'with', 'by', 'for', 'into', 'onto', 'over', 'under', 'between', 'against', 'through']);

function snippetAround(text, idx, len = 30, maxChars = 180) {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ');
  const start = Math.max(0, idx - Math.floor(maxChars / 3));
  const end = Math.min(cleaned.length, idx + len + Math.floor(maxChars / 2));
  return safeSliceWindow(cleaned, start, end).trim();
}

function findEvidenceInChunks(chunks, needle, maxEvidence = 3) {
  const ev = [];
  const low = String(needle || '').toLowerCase();
  if (!low) return ev;
  for (const ck of chunks) {
    const text = ck.text || '';
    const pos = text.toLowerCase().indexOf(low);
    if (pos >= 0) {
      ev.push({
        chunk_key: ck.chunk_key || ck.chunkKey || `chunk_${ck.chunk_index || 0}`,
        section_label: ck.section_label || ck.sectionLabel || null,
        start_line: ck.start_line ?? ck.startLine ?? null,
        match: needle,
        snippet: snippetAround(text, pos, needle.length),
      });
      if (ev.length >= maxEvidence) break;
    }
  }
  return ev;
}

function clusterCandidates(items, labelGetter, prefix, threshold = 0.56) {
  const clusters = [];
  const assignment = new Map();
  for (const item of items) {
    const label = labelGetter(item);
    let bestCluster = null;
    let bestSim = 0;
    for (const clu of clusters) {
      const sim = semanticSimilarity(label, clu.prototype);
      if (sim > bestSim) {
        bestSim = sim;
        bestCluster = clu;
      }
    }
    if (bestCluster && bestSim >= threshold) {
      bestCluster.members.push(label);
      assignment.set(item.id, bestCluster.id);
    } else {
      const id = `clu_${prefix}_${String(clusters.length + 1).padStart(3, '0')}`;
      clusters.push({ id, prototype: label, members: [label] });
      assignment.set(item.id, id);
    }
  }
  return { clusters, assignment };
}

function cleanPhrase(phrase) {
  return String(phrase || '').replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '').trim();
}

function isGoodCandidateWord(w) {
  const low = String(w || '').toLowerCase();
  return low.length >= 3 && !STOPWORDS.has(low) && /^[a-z][a-z0-9'-]*$/i.test(low);
}

export function buildCandidatePackage(
  chunks,
  {
    mode = 'full',
    seedHints = null,
    structuredProfiles = [],
    maxEntityCandidates = 50,
    maxRelationCandidates = 40,
    maxEventCandidates = 28,
    maxEvidence = 3,
  } = {}
) {
  const normalizedMode = String(mode).toLowerCase() === 'lite' ? 'lite' : 'full';
  const entityMap = new Map(); // norm -> { label, count, docSet, source, evidence }
  const relMap = new Map();    // norm -> { label, count, docSet, source, evidence }
  const evtMap = new Map();    // norm -> { label, count, docSet, triggers: Set, source, evidence }
  const hypernyms = [];

  const addTerm = (map, label, chunk, source, weight = 1, extra = {}) => {
    const clean = cleanPhrase(label);
    const norm = normalizeLabel(clean);
    if (!norm || norm.length < 3) return;
    if (STOPWORDS.has(norm)) return;
    const key = chunk?.chunk_key || chunk?.chunkKey || `c_${chunk?.chunk_index || 0}`;
    let entry = map.get(norm);
    if (!entry) {
      entry = { label: clean, count: 0, docSet: new Set(), source, evidence: [], ...extra };
      map.set(norm, entry);
    }
    entry.count += weight;
    entry.docSet.add(key);
    if (extra.trigger && entry.triggers) entry.triggers.add(extra.trigger);
  };

  // Optional caller-provided seed hints ONLY when explicitly passed (--base-ontology)
  if (seedHints?.entity_types) {
    for (const et of seedHints.entity_types) {
      addTerm(entityMap, et.label, null, 'base_hint', 500);
    }
  }
  if (seedHints?.relation_types) {
    for (const rt of seedHints.relation_types) {
      const norm = normalizeLabel(rt.label);
      if (!norm) continue;
      relMap.set(norm, {
        label: rt.label,
        domain: rt.domain || null,
        range: rt.range || null,
        count: 500,
        docSet: new Set(['base']),
        source: 'base_hint',
        evidence: findEvidenceInChunks(chunks, rt.label.replace(/_/g, ' '), 1),
      });
    }
  }
  if (seedHints?.event_types) {
    for (const ev of seedHints.event_types) {
      const norm = normalizeLabel(ev.label);
      if (!norm) continue;
      evtMap.set(norm, {
        label: ev.label,
        count: 500,
        docSet: new Set(['base']),
        triggers: new Set(ev.triggers || []),
        source: 'base_hint',
        evidence: [],
      });
    }
  }

  // Optional structured collection profiles (Track 2) -> zero-LLM schema candidate hints
  if (Array.isArray(structuredProfiles) && structuredProfiles.length > 0) {
    for (const prof of structuredProfiles) {
      const colName = String(prof.collection_path || '')
        .replace(/^\$(?:table|embedded_[a-z]+|html_table_\d*)?\.?/i, '')
        .replace(/\[\]\./g, ' ')
        .replace(/\([^)]*\)/g, '')
        .replace(/[_.-]+/g, ' ')
        .trim();
      const evSnippet = {
        chunk_key: `struct:${prof.source_name || prof.collection_path}`,
        section_label: `${prof.source_name || 'structured'} :: ${prof.collection_path}`,
        start_line: prof.start_line ?? 1,
        match: colName || prof.collection_path,
        snippet: `Collection ${prof.collection_path} (${prof.row_count} rows, format=${prof.source_format}); fields=[${(prof.fields || []).slice(0, 12).map((f) => f.name).join(', ')}]`,
      };
      if (colName && colName.length >= 2) {
        addTerm(entityMap, colName, null, 'structured_schema', 20 + Math.min(20, prof.row_count || 0), { evidence: [evSnippet] });
      }
      // Key categorical/enum/date/relational fields contribute domain-neutral candidates for all-structured corpora
      for (const f of (prof.fields || [])) {
        const cleanF = String(f.name || '').replace(/^@/, '');
        if (f.type === 'enum' && cleanF.length >= 3 && cleanF.length <= 28) {
          addTerm(entityMap, cleanF.replace(/[_.]+/g, ' '), null, 'structured_schema', 6, {
            evidence: [{ ...evSnippet, match: cleanF, snippet: `Field ${f.name} (enum, samples=[${(f.samples || []).slice(0, 4).join(', ')}])` }],
          });
        }
        if (f.type === 'date' && cleanF.length >= 3 && cleanF.length <= 32) {
          const evLabel = cleanF.replace(/[_.]+/g, '_').toLowerCase();
          addTerm(evtMap, evLabel, null, 'structured_schema', 10, {
            triggers: new Set([cleanF]),
            trigger: cleanF,
            evidence: [{ ...evSnippet, match: cleanF, snippet: `Date/timestamp field ${f.name} (samples=[${(f.samples || []).slice(0, 4).join(', ')}])` }],
          });
        }
      }
      for (const ln of (prof.inferred_links || [])) {
        const pred = String(ln.fromField || '')
          .replace(/^@/, '')
          .replace(/^_/, '')
          .replace(/(?:_id|Id|_key|_code|_ref|_uuid|_ident)$/, '')
          .replace(/[^a-zA-Z0-9_]+/g, '_')
          .toLowerCase();
        if (pred && pred.length >= 2) {
          const domName = String(ln.fromCollection || '').replace(/^\$(?:table|embedded_[a-z]+)?\.?/i, '').replace(/[_.-]+/g, ' ').trim() || null;
          const rngName = String(ln.toCollection || '').replace(/^\$(?:table|embedded_[a-z]+)?\.?/i, '').replace(/[_.-]+/g, ' ').trim() || null;
          addTerm(relMap, `has_${pred}`, null, 'structured_schema', 18, {
            domain: domName,
            range: rngName,
            evidence: [{ ...evSnippet, match: ln.fromField, snippet: `Inferred FK ${ln.fromCollection}.${ln.fromField} -> ${ln.toCollection}.${ln.toField} (match=${ln.matchRate})` }],
          });
        }
      }
    }
  }

  for (const ck of chunks) {
    const text = ck.text || '';

    // 1. Hearst-style hypernym patterns (full mode) — purely syntactic!
    if (normalizedMode === 'full') {
      const hearstPatterns = [
        /\b([a-zA-Z][a-zA-Z0-9-]{2,24})\s+(?:such as|including|especially)\s+([a-zA-Z][a-zA-Z0-9-]{2,24})\b/g,
        /\b([a-zA-Z][a-zA-Z0-9-]{2,24})\s+(?:is|are|was|were)\s+(?:a|an)\s+(?:type|kind|form|class|member|example)?\s*(?:of\s+)?([a-zA-Z][a-zA-Z0-9-]{2,24})\b/g,
        /\b([a-zA-Z][a-zA-Z0-9-]{2,24})\s+and\s+other\s+([a-zA-Z][a-zA-Z0-9-]{2,24})\b/g,
      ];
      for (let pIdx = 0; pIdx < hearstPatterns.length; pIdx++) {
        const re = hearstPatterns[pIdx];
        let hm;
        while ((hm = re.exec(text)) !== null) {
          const hyper = (pIdx === 0 ? hm[1] : hm[2]).toLowerCase();
          const hypo = (pIdx === 0 ? hm[2] : hm[1]).toLowerCase();
          if (isGoodCandidateWord(hyper) && isGoodCandidateWord(hypo)) {
            hypernyms.push({
              hypernym: hyper,
              hyponym: hypo,
              chunk_key: ck.chunk_key || ck.chunkKey || null,
            });
            addTerm(entityMap, hyper, ck, 'hearst_hypernym', 3);
            addTerm(entityMap, hypo, ck, 'hearst_hyponym', 1);
          }
        }
      }
    }

    // 2. Capitalized entity phrases & acronyms (domain-neutral)
    const capRe = /\b(?:[A-Z][a-zA-Z0-9'-]+(?:\s+[A-Z][a-zA-Z0-9'-]+){0,3}|[A-Z]{2,6})\b/g;
    let cm;
    while ((cm = capRe.exec(text)) !== null) {
      const phrase = cleanPhrase(cm[0]);
      if (phrase.length < 2) continue;
      if (phrase.split(/\s+/).length === 1 && STOPWORDS.has(phrase.toLowerCase())) continue;
      addTerm(entityMap, phrase, ck, 'capitalized_term', 1);
    }

    // 3. Domain-neutral frequent content nouns & syntactic relation/event candidates
    const words = text.toLowerCase().match(/\b[a-z][a-z0-9'-]+\b/g) || [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (!isGoodCandidateWord(w)) continue;

      // Event candidate: nominalizations (-tion, -ment, -ance, -ence, -sis, -ure)
      if (EVENT_SUFFIX_RE.test(w)) {
        addTerm(evtMap, w, ck, 'nominalization_mined', 1, { triggers: new Set([w]), trigger: w });
      } else if (/(?:ed|ing)$/.test(w) && w.length >= 6 && normalizedMode === 'full') {
        addTerm(evtMap, w, ck, 'action_verb_mined', 0.5, { triggers: new Set([w]), trigger: w });
      }

      // Relation predicate candidate: syntactic "<word> <prep>" and "<verb>ed by" patterns
      const next = words[i + 1];
      if (next && PREP_SET.has(next)) {
        if (w.length >= 4 && !/^(?:part|kind|type|sort|most|some|many|each|much|rest|side|half)$/.test(w)) {
          const pat = `${w}_${next}`;
          if (/(?:ed|es|s|ing)$/.test(w) || next === 'of' || next === 'by' || next === 'to' || next === 'with') {
            addTerm(relMap, pat, ck, 'predicate_pattern_mined', 1);
          }
        }
      }
      if (w.length >= 5 && isGoodCandidateWord(w)) {
        // Track salient unigram concept candidates in full mode
        if (normalizedMode === 'full' && !/(?:ly|ed|ing)$/.test(w)) {
          addTerm(entityMap, w, ck, 'salient_term', 0.35);
        }
      }
    }
  }

  const rankEntries = (map, limit) => [...map.values()]
    .map((e) => ({
      ...e,
      score: e.source === 'base_hint'
        ? 1e6 + e.count
        : Number((e.count * (1 + Math.log1p(e.docSet.size))).toFixed(2)),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  const entities = rankEntries(entityMap, maxEntityCandidates).map((item, i) => ({
    id: `ent_${String(i + 1).padStart(4, '0')}`,
    label: item.label,
    support: Math.round(item.count),
    doc_freq: item.docSet.size,
    source: item.source,
    evidence: findEvidenceInChunks(chunks, item.label, maxEvidence),
  }));

  const relationships = rankEntries(relMap, maxRelationCandidates).map((item, i) => ({
    id: `rel_${String(i + 1).padStart(4, '0')}`,
    rel_type: item.label,
    domain: item.domain || null,
    range: item.range || null,
    support: Math.round(item.count),
    doc_freq: item.docSet.size,
    source: item.source,
    evidence: item.evidence?.length ? item.evidence : findEvidenceInChunks(chunks, item.label.replace(/_/g, ' '), maxEvidence),
  }));

  const events = rankEntries(evtMap, maxEventCandidates).map((item, i) => {
    const trigs = [...(item.triggers || [])].slice(0, 8);
    return {
      id: `evt_${String(i + 1).padStart(4, '0')}`,
      event_type: item.label,
      support: Math.round(item.count),
      doc_freq: item.docSet.size,
      triggers: trigs,
      source: item.source,
      evidence: findEvidenceInChunks(chunks, trigs[0] || item.label, maxEvidence),
    };
  });

  const roles = GENERIC_THEMATIC_ROLES.map((role, i) => ({
    id: `role_${String(i + 1).padStart(4, '0')}`,
    role,
    source: 'generic_role',
    evidence: [],
  }));

  let clusters = { entities: [], relationships: [], events: [] };
  if (normalizedMode === 'full') {
    const ec = clusterCandidates(entities, (x) => x.label, 'ent', 0.56);
    for (const e of entities) e.cluster_id = ec.assignment.get(e.id);
    const rc = clusterCandidates(relationships, (x) => x.rel_type, 'rel', 0.58);
    for (const r of relationships) r.cluster_id = rc.assignment.get(r.id);
    const evc = clusterCandidates(events, (x) => x.event_type, 'evt', 0.55);
    for (const ev of events) ev.cluster_id = evc.assignment.get(ev.id);
    clusters = { entities: ec.clusters, relationships: rc.clusters, events: evc.clusters };
  }

  return {
    schema: 'scion_candidate_package_v1',
    mode: normalizedMode,
    source: 'corpus_text',
    entities,
    relationships,
    events,
    roles,
    clusters,
    hypernyms: hypernyms.slice(0, 40),
    diagnostics: {
      chunk_count: chunks.length,
      entity_count: entities.length,
      relationship_count: relationships.length,
      event_count: events.length,
      role_count: roles.length,
      clustered: normalizedMode === 'full',
      hypernym_count: hypernyms.length,
    },
  };
}

export function candidatePackageToPrompt(pkg, maxChars = 7500) {
  const lines = [
    'Candidate package (strict SCION contract: you may ONLY select, abstract into clean schema types, merge, or filter items linked to these candidate IDs/clusters):',
    '',
    '[entities]',
  ];
  for (const e of pkg.entities || []) {
    const clu = e.cluster_id ? `, cluster=${e.cluster_id}` : '';
    const ev = e.evidence?.[0]?.chunk_key || e.source;
    lines.push(`- ${e.id}: ${e.label} (support=${e.support}, source=${e.source}${clu}, ev=${ev})`);
  }
  lines.push('', '[relationships]');
  for (const r of pkg.relationships || []) {
    const clu = r.cluster_id ? `, cluster=${r.cluster_id}` : '';
    const sig = r.domain && r.range ? `${r.domain} --${r.rel_type}--> ${r.range}` : r.rel_type;
    lines.push(`- ${r.id}: ${sig} (support=${r.support}${clu})`);
  }
  lines.push('', '[events]');
  for (const ev of pkg.events || []) {
    const clu = ev.cluster_id ? `, cluster=${ev.cluster_id}` : '';
    const tr = (ev.triggers || []).slice(0, 5).join(', ');
    lines.push(`- ${ev.id}: ${ev.event_type} (support=${ev.support}, triggers=[${tr}]${clu})`);
  }
  lines.push('', '[roles]');
  lines.push((pkg.roles || []).map((r) => `${r.id}:${r.role}`).join(', '));

  const out = lines.join('\n');
  return out.length <= maxChars ? out : `${safeTruncate(out, maxChars)}\n...[truncated]`;
}

/**
 * Deterministic mining-only fallback schema (used when LLM JSON parsing fails
 * or post-filtering leaves an empty schema despite non-empty candidates).
 */
export function candidatePackageToFallbackSchema(pkg) {
  const entity_types = (pkg.entities || [])
    .slice(0, 15)
    .map((e) => ({
      id: e.id,
      label: e.label.replace(/\s+/g, '_'),
      description: `Candidate entity class mined from corpus (${e.source}).`,
      from_candidates: [e.id],
      evidence: (e.evidence || []).slice(0, 2).map((x) => `${x.chunk_key}: ${x.snippet}`),
      origin: 'fallback_mining',
    }));

  const relation_types = (pkg.relationships || [])
    .slice(0, 24)
    .map((r) => ({
      id: r.id,
      label: r.rel_type,
      domain: r.domain || 'Entity',
      range: r.range || 'Entity',
      description: `Candidate relation mined from corpus (${r.source}).`,
      from_candidates: [r.id],
      evidence: (r.evidence || []).slice(0, 2).map((x) => `${x.chunk_key}: ${x.snippet}`),
      origin: 'fallback_mining',
    }));

  const defaultRoles = (pkg.roles || []).slice(0, 5).map((r) => ({
    role: r.role,
    description: `Thematic argument role (${r.role}).`,
    required: false,
  }));

  const event_types = (pkg.events || [])
    .slice(0, 12)
    .map((ev) => ({
      id: ev.id,
      label: ev.event_type,
      description: `Candidate event type mined from corpus (${ev.source}).`,
      triggers: (ev.triggers || []).slice(0, 8),
      roles: defaultRoles,
      from_candidates: [ev.id],
      evidence: (ev.evidence || []).slice(0, 2).map((x) => `${x.chunk_key}: ${x.snippet}`),
      origin: 'fallback_mining',
    }));

  return { entity_types, relation_types, event_types };
}
