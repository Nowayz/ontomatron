import { normalizeLabel, semanticSimilarity } from './similarity.js';

/**
 * SCION Stage 2A: Auditable Candidate Space Construction (scion_candidate_package_v1).
 * Supports both 'full' (statistical mining + Hearst hypernyms + pattern predicates +
 * clustering into prototype clusters) and 'lite' (lightweight aggregated candidate mining).
 */

const STOPWORDS = new Set([
  'about', 'after', 'again', 'against', 'along', 'always', 'among', 'another', 'around',
  'because', 'before', 'behind', 'below', 'between', 'could', 'didn', 'does', 'doing',
  'down', 'during', 'every', 'first', 'found', 'going', 'gonna', 'great', 'heard',
  'herself', 'himself', 'however', 'inside', 'into', 'itself', 'just', 'keep', 'kept',
  'know', 'knowed', 'known', 'large', 'last', 'later', 'least', 'left', 'like', 'little',
  'long', 'look', 'looked', 'made', 'make', 'many', 'maybe', 'might', 'more', 'most',
  'much', 'must', 'myself', 'never', 'next', 'night', 'nothing', 'once', 'only', 'other',
  'ought', 'ourselves', 'outside', 'over', 'part', 'people', 'perhaps', 'place', 'pretty',
  'quite', 'rather', 'really', 'reckon', 'right', 'round', 'said', 'same', 'says', 'seen',
  'shall', 'should', 'since', 'some', 'something', 'soon', 'still', 'such', 'sure', 'take',
  'taken', 'tell', 'than', 'that', 'their', 'them', 'then', 'there', 'these', 'they',
  'thing', 'things', 'think', 'this', 'those', 'though', 'thought', 'three', 'through',
  'time', 'told', 'took', 'toward', 'under', 'until', 'upon', 'very', 'want', 'wanted',
  'well', 'went', 'were', 'what', 'when', 'where', 'which', 'while', 'white', 'whole',
  'will', 'with', 'within', 'without', 'word', 'work', 'would', 'year', 'years', 'your',
  'chapter', 'the', 'and', 'but', 'for', 'not', 'you', 'all', 'can', 'had', 'her', 'was',
  'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now',
  'old', 'see', 'two', 'way', 'who', 'boy', 'did', 'its', 'let', 'put', 'say', 'she',
  'too', 'use', 'don', 'ain', 'warn', 'ben', 'uz', 'dat', 'de', 'dem', 'dis', 'en',
  'kase', 'yo', 'ef', 'er', 'fer', 'git', 'jest', 'kinder', 'mighty', 'nuff', 'ole',
  'so', 'no', 'yes', 'oh', 'ah', 'well', 'now', 'here', 'come', 'came', 'good', 'bad',
]);

const ROLE_NOUNS = [
  'judge', 'widow', 'miss', 'mister', 'mr', 'mrs', 'doctor', 'dr', 'colonel', 'col',
  'captain', 'duke', 'king', 'dauphin', 'sheriff', 'preacher', 'parson', 'lawyer',
  'aunt', 'uncle', 'sister', 'brother', 'pap', 'father', 'mother', 'son', 'daughter',
  'slave', 'master', 'overseer', 'merchant', 'undertaker', 'townsmen', 'mob', 'gang',
  'robber', 'thief', 'vigilance committee', 'jury', 'clerk', 'pilot', 'ferryman',
  'watchman', 'farmer', 'neighbor', 'stranger', 'heir', 'orphan', 'ward', 'guardian',
];

const PLACE_NOUNS = [
  'town', 'village', 'city', 'island', 'river', 'bank', 'shore', 'woods', 'forest',
  'cave', 'shanty', 'cabin', 'house', 'farm', 'plantation', 'tavern', 'store',
  'church', 'school', 'jail', 'courthouse', 'camp', 'landing', 'wharf', 'ferry',
  'state', 'county', 'valley', 'territory', 'wreck', 'steamboat', 'raft', 'skiff',
  'canoe', 'flatboat', 'graveyard', 'cellar', 'bedroom', 'parlor', 'kitchen', 'barn',
];

const EVENT_TRIGGER_LEXICON = {
  murder: 'CrimeOrViolence',
  killed: 'CrimeOrViolence',
  shot: 'CrimeOrViolence',
  shoot: 'CrimeOrViolence',
  stolen: 'CrimeOrViolence',
  stole: 'CrimeOrViolence',
  robbed: 'CrimeOrViolence',
  robbers: 'CrimeOrViolence',
  kidnap: 'CrimeOrViolence',
  whipped: 'CrimeOrViolence',
  arrest: 'CrimeOrViolence',
  mob: 'CrimeOrViolence',
  lynch: 'CrimeOrViolence',
  swindle: 'FraudOrScam',
  fraud: 'FraudOrScam',
  cheat: 'FraudOrScam',
  forged: 'FraudOrScam',
  nonesuch: 'FraudOrScam',
  camp: 'CivicOrReligiousGathering',
  meeting: 'CivicOrReligiousGathering',
  funeral: 'CivicOrReligiousGathering',
  auction: 'CivicOrReligiousGathering',
  circus: 'CivicOrReligiousGathering',
  church: 'CivicOrReligiousGathering',
  escape: 'EscapeOrFlight',
  escaped: 'EscapeOrFlight',
  fled: 'EscapeOrFlight',
  hide: 'EscapeOrFlight',
  drift: 'JourneyOrStop',
  drifted: 'JourneyOrStop',
  paddled: 'JourneyOrStop',
  steamboat: 'JourneyOrStop',
  raft: 'JourneyOrStop',
  landed: 'JourneyOrStop',
  reward: 'FinancialTransaction',
  bounty: 'FinancialTransaction',
  dollars: 'FinancialTransaction',
  dollar: 'FinancialTransaction',
  gold: 'FinancialTransaction',
  estate: 'FinancialTransaction',
  interest: 'FinancialTransaction',
  sold: 'FinancialTransaction',
  bought: 'FinancialTransaction',
  money: 'FinancialTransaction',
  judge: 'CustodyOrLegalAction',
  court: 'CustodyOrLegalAction',
  law: 'CustodyOrLegalAction',
  will: 'CustodyOrLegalAction',
  free: 'CustodyOrLegalAction',
  adopt: 'CustodyOrLegalAction',
  sheriff: 'CustodyOrLegalAction',
  jail: 'CustodyOrLegalAction',
  feud: 'FeudOrConflict',
  quarrel: 'FeudOrConflict',
  revenge: 'FeudOrConflict',
  fight: 'FeudOrConflict',
  dead: 'DeathOrDiscovery',
  corpse: 'DeathOrDiscovery',
  drowned: 'DeathOrDiscovery',
  coffin: 'DeathOrDiscovery',
  buried: 'DeathOrDiscovery',
  disguise: 'DeceptionOrDisguise',
  pretend: 'DeceptionOrDisguise',
  pretended: 'DeceptionOrDisguise',
  lied: 'DeceptionOrDisguise',
  swear: 'SocialAgreement',
  oath: 'SocialAgreement',
  promise: 'SocialAgreement',
  promised: 'SocialAgreement',
  bargain: 'SocialAgreement',
  secret: 'SocialAgreement',
};

const RELATION_VERB_PATTERNS = [
  { re: /\b(?:lives?|lived|resides?|resided|stayed|stays)\s+(?:at|in|with|on)\b/gi, label: 'resides_at', domain: 'Person', range: 'Place' },
  { re: /\b(?:went|gone|came|come|traveled|drifted|paddled|rowed|headed|ran)\s+(?:to|toward|into|up|down)\b/gi, label: 'traveled_to', domain: 'Person', range: 'Place' },
  { re: /\b(?:son|daughter|child|boy|girl)\s+of\b/gi, label: 'child_of', domain: 'Person', range: 'Person' },
  { re: /\b(?:father|mother|pap|parent)\s+of\b/gi, label: 'parent_of', domain: 'Person', range: 'Person' },
  { re: /\b(?:aunt|uncle|cousin|brother|sister|wife|husband)\s+of\b/gi, label: 'relative_of', domain: 'Person', range: 'Person' },
  { re: /\b(?:belonged|belongs|owned)\s+(?:to|by)\b/gi, label: 'owns', domain: 'Person', range: 'ObjectOrArtifact' },
  { re: /\b(?:sold)\s+(?:him|her|it|jim|me|them)\s+(?:to|for)\b/gi, label: 'sold_to', domain: 'Person', range: 'Person' },
  { re: /\b(?:reward|bounty)\s+(?:of|for)\b/gi, label: 'posted_bounty_for', domain: 'Organization', range: 'Person' },
  { re: /\b(?:set\s+(?:him|her|jim)\s+free|freed)\b/gi, label: 'freed_by', domain: 'Person', range: 'Person' },
  { re: /\b(?:accused|blamed|suspected)\b/gi, label: 'accuses', domain: 'Person', range: 'Person' },
  { re: /\b(?:fooled|cheated|swindled|deceived|lied\s+to)\b/gi, label: 'deceives', domain: 'Person', range: 'Person' },
  { re: /\b(?:feud|feuding)\s+with\b/gi, label: 'feuds_with', domain: 'Organization', range: 'Organization' },
  { re: /\b(?:member|joined)\s+(?:of|the)?\s*(?:gang|band|mob|church|family|committee)\b/gi, label: 'member_of', domain: 'Person', range: 'Organization' },
  { re: /\b(?:guard|guardian|adopt|adopted|raise|raised|take\s+care\s+of)\b/gi, label: 'guardian_of', domain: 'Person', range: 'Person' },
  { re: /\b(?:named|called\s+himself|called\s+herself|went\s+by\s+the\s+name)\b/gi, label: 'uses_alias', domain: 'Person', range: 'AliasOrPersona' },
  { re: /\b(?:killed|murdered|shot)\b/gi, label: 'killed', domain: 'Person', range: 'Person' },
  { re: /\b(?:stole|robbed|took)\b/gi, label: 'stole_from', domain: 'Person', range: 'Person' },
  { re: /\b(?:interest|trust|kept\s+(?:his|her|my|our)\s+money)\b/gi, label: 'holds_trust_for', domain: 'Person', range: 'FinancialAsset' },
  { re: /\b(?:owed|owes)\b/gi, label: 'owes_to', domain: 'Person', range: 'Person' },
  { re: /\b(?:run\s+away|ran\s+off|escaped)\s+from\b/gi, label: 'escaped_from', domain: 'Person', range: 'Place' },
];

const COMMON_ROLES = [
  'Perpetrator', 'Victim', 'Witness', 'Traveler', 'Vessel', 'Origin', 'Destination',
  'Payer', 'Payee', 'Asset', 'Authority', 'Subject', 'Claimant', 'Deceiver',
  'PersonaUsed', 'Target', 'Deceased', 'Discoverer', 'Location', 'Instrument',
  'FactionA', 'FactionB', 'Casualty', 'Organizer', 'Participants', 'Helper',
];

function snippetAround(text, idx, len = 40, maxChars = 180) {
  const cleaned = text.replace(/\s+/g, ' ');
  const start = Math.max(0, idx - Math.floor(maxChars / 3));
  const end = Math.min(cleaned.length, idx + len + Math.floor(maxChars / 2));
  return cleaned.slice(start, end).trim();
}

function findEvidenceInChunks(chunks, needle, maxEvidence = 3) {
  const ev = [];
  const low = needle.toLowerCase();
  for (const ck of chunks) {
    const text = ck.text || '';
    const pos = text.toLowerCase().indexOf(low);
    if (pos >= 0) {
      ev.push({
        chunk_key: ck.chunk_key || ck.chunkKey || `chunk_${ck.chunk_index || 0}`,
        chapter_label: ck.chapter_label || ck.chapterLabel || null,
        start_line: ck.start_line ?? ck.startLine ?? null,
        match: needle,
        snippet: snippetAround(text, pos, needle.length),
      });
      if (ev.length >= maxEvidence) break;
    }
  }
  return ev;
}

function clusterCandidates(items, labelGetter, prefix, threshold = 0.58) {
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

export function buildCandidatePackage(
  chunks,
  {
    mode = 'full',
    seedHints = null,
    maxEntityCandidates = 45,
    maxRelationCandidates = 36,
    maxEventCandidates = 24,
    maxEvidence = 3,
  } = {}
) {
  const normalizedMode = String(mode).toLowerCase() === 'lite' ? 'lite' : 'full';
  const entityCounts = new Map(); // norm -> { label, count, source }
  const addEnt = (label, count = 1, source = 'text_mined') => {
    const clean = String(label || '').trim();
    const norm = normalizeLabel(clean);
    if (!norm || norm.length < 2 || STOPWORDS.has(norm)) return;
    const prev = entityCounts.get(norm);
    if (prev) {
      prev.count += count;
    } else {
      entityCounts.set(norm, { label: clean, count, source });
    }
  };

  // Seed hints from base ontology (or custom caller hints)
  if (seedHints?.entity_types) {
    for (const et of seedHints.entity_types) {
      addEnt(et.label, 1000, 'base_hint');
    }
  }

  // Mine Hearst-style hypernyms & role/place nouns & capitalized proper phrases
  const eventCounts = new Map(); // norm -> { label, group, count, triggers: Set }
  const relCounts = new Map(); // key -> { label, domain, range, count, evidence: [] }
  const hypernyms = [];

  for (const ck of chunks) {
    const text = ck.text || '';
    const low = text.toLowerCase();

    // 1. Role nouns & place nouns (category-level schema candidates)
    for (const rn of ROLE_NOUNS) {
      const re = new RegExp(`\\b${rn.replace(/\s+/g, '\\s+')}s?\\b`, 'gi');
      const m = low.match(re);
      if (m) addEnt(rn, m.length, 'role_noun_mined');
    }
    for (const pn of PLACE_NOUNS) {
      const re = new RegExp(`\\b${pn}s?\\b`, 'gi');
      const m = low.match(re);
      if (m) addEnt(pn, m.length, 'place_noun_mined');
    }

    // 2. Hearst hypernym patterns (full mode)
    if (normalizedMode === 'full') {
      const hearstRe = /\b([a-z]{3,20})\s+(?:such as|including|or other|and other|like a)\s+([a-z]{3,20})\b/gi;
      let hm;
      while ((hm = hearstRe.exec(text)) !== null) {
        const hyper = hm[1].toLowerCase();
        const hypo = hm[2].toLowerCase();
        if (!STOPWORDS.has(hyper) && !STOPWORDS.has(hypo)) {
          hypernyms.push({ hypernym: hyper, hyponym: hypo, chunk_key: ck.chunk_key || ck.chunkKey });
          addEnt(hyper, 2, 'hearst_hypernym');
        }
      }
    }

    // 3. Capitalized multi-word / proper-noun mentions (sampled salience)
    const propRe = /\b(?:(?:Mr|Mrs|Miss|Aunt|Uncle|Judge|Colonel|Col|Duke|King|Widow|Doctor|Dr|Sister|Brother)\.\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}\b/g;
    let pm;
    while ((pm = propRe.exec(text)) !== null) {
      const phrase = pm[0].trim();
      const words = phrase.split(/\s+/);
      if (words.length === 1 && STOPWORDS.has(phrase.toLowerCase())) continue;
      if (phrase.toUpperCase() === phrase) continue;
      if (words.length >= 2 || phrase.length >= 4) {
        // Count proper phrases in a separate bucket only if frequent (keeps schema compact)
        if (/^(?:Miss|Widow|Judge|Aunt|Uncle|Colonel|Duke|King|Doctor|Sister|Brother)\s/i.test(phrase)) {
          addEnt(phrase, 1, 'titled_entity_mined');
        }
      }
    }

    // 4. Relationship predicate patterns
    for (const pat of RELATION_VERB_PATTERNS) {
      pat.re.lastIndex = 0;
      let rm;
      let hits = 0;
      while ((rm = pat.re.exec(text)) !== null) {
        hits++;
        const key = `${pat.label}|${pat.domain}|${pat.range}`;
        let entry = relCounts.get(key);
        if (!entry) {
          entry = { label: pat.label, domain: pat.domain, range: pat.range, count: 0, source: 'pattern_mined', evidence: [] };
          relCounts.set(key, entry);
        }
        entry.count++;
        if (entry.evidence.length < maxEvidence) {
          entry.evidence.push({
            chunk_key: ck.chunk_key || ck.chunkKey || `chunk_${ck.chunk_index || 0}`,
            chapter_label: ck.chapter_label || ck.chapterLabel || null,
            start_line: ck.start_line ?? ck.startLine ?? null,
            match: rm[0],
            snippet: snippetAround(text, rm.index, rm[0].length),
          });
        }
        if (hits >= 3) break; // keep per-chunk scan bounded
      }
    }

    // 5. Event triggers
    for (const [trig, group] of Object.entries(EVENT_TRIGGER_LEXICON)) {
      const re = new RegExp(`\\b${trig}\\b`, 'gi');
      const m = low.match(re);
      if (m) {
        const key = normalizeLabel(group);
        let ev = eventCounts.get(key);
        if (!ev) {
          ev = { label: group, count: 0, triggers: new Set(), source: 'trigger_mined' };
          eventCounts.set(key, ev);
        }
        ev.count += m.length;
        ev.triggers.add(trig);
      }
    }
  }

  // Merge seed hints for relations & events
  if (seedHints?.relation_types) {
    for (const rt of seedHints.relation_types) {
      const key = `${rt.label}|${rt.domain}|${rt.range}`;
      if (!relCounts.has(key)) {
        relCounts.set(key, {
          label: rt.label,
          domain: rt.domain,
          range: rt.range,
          count: 100,
          source: 'base_hint',
          evidence: findEvidenceInChunks(chunks, rt.label.replace(/_/g, ' '), 1),
        });
      }
    }
  }
  if (seedHints?.event_types) {
    for (const ev of seedHints.event_types) {
      const key = normalizeLabel(ev.label);
      if (!eventCounts.has(key)) {
        eventCounts.set(key, {
          label: ev.label,
          count: 100,
          triggers: new Set(ev.triggers || []),
          source: 'base_hint',
        });
      }
    }
  }

  // Rank and slice candidates
  const entities = [...entityCounts.values()]
    .sort((a, b) => (a.source === 'base_hint' ? -1 : b.source === 'base_hint' ? 1 : b.count - a.count))
    .slice(0, maxEntityCandidates)
    .map((item, i) => ({
      id: `ent_${String(i + 1).padStart(4, '0')}`,
      label: item.label,
      support: item.source === 'base_hint' ? Math.max(1, findEvidenceInChunks(chunks, item.label, maxEvidence).length) : item.count,
      source: item.source,
      evidence: findEvidenceInChunks(chunks, item.label, maxEvidence),
    }));

  const relationships = [...relCounts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, maxRelationCandidates)
    .map((item, i) => ({
      id: `rel_${String(i + 1).padStart(4, '0')}`,
      rel_type: item.label,
      domain: item.domain,
      range: item.range,
      support: item.count,
      source: item.source,
      evidence: item.evidence.slice(0, maxEvidence),
    }));

  const events = [...eventCounts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, maxEventCandidates)
    .map((item, i) => {
      const trigs = [...item.triggers];
      let evList = [];
      for (const t of trigs.slice(0, 3)) {
        const hits = findEvidenceInChunks(chunks, t, 1);
        evList.push(...hits);
        if (evList.length >= maxEvidence) break;
      }
      return {
        id: `evt_${String(i + 1).padStart(4, '0')}`,
        event_type: item.label,
        support: item.count,
        triggers: trigs.slice(0, 12),
        source: item.source,
        evidence: evList.slice(0, maxEvidence),
      };
    });

  const roles = COMMON_ROLES.map((role, i) => ({
    id: `role_${String(i + 1).padStart(4, '0')}`,
    role,
    source: 'default_role',
    evidence: findEvidenceInChunks(chunks, role, 1),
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
    'Candidate package (strict SCION contract: you may ONLY select, conservatively rename, merge, or filter items linked to these candidate IDs/clusters):',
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
    const ev = r.evidence?.[0]?.chunk_key || r.source;
    lines.push(`- ${r.id}: ${r.domain} --${r.rel_type}--> ${r.range} (support=${r.support}${clu}, ev=${ev})`);
  }
  lines.push('', '[events]');
  for (const ev of pkg.events || []) {
    const clu = ev.cluster_id ? `, cluster=${ev.cluster_id}` : '';
    const tr = (ev.triggers || []).slice(0, 6).join(', ');
    lines.push(`- ${ev.id}: ${ev.event_type} (support=${ev.support}, triggers=[${tr}]${clu})`);
  }
  lines.push('', '[roles]');
  lines.push((pkg.roles || []).map((r) => `${r.id}:${r.role}`).join(', '));

  const out = lines.join('\n');
  return out.length <= maxChars ? out : `${out.slice(0, maxChars)}\n...[truncated]`;
}

/**
 * Deterministic mining-only fallback schema (used when LLM JSON parsing fails
 * or post-filtering leaves an empty schema despite non-empty candidates).
 */
export function candidatePackageToFallbackSchema(pkg) {
  const entity_types = (pkg.entities || [])
    .filter((e) => e.source === 'base_hint' || e.support >= 5)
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
    .slice(0, 26)
    .map((r) => ({
      id: r.id,
      label: r.rel_type,
      domain: r.domain,
      range: r.range,
      description: `Candidate relation mined from corpus (${r.source}).`,
      from_candidates: [r.id],
      evidence: (r.evidence || []).slice(0, 2).map((x) => `${x.chunk_key}: ${x.snippet}`),
      origin: 'fallback_mining',
    }));

  const defaultRoles = (pkg.roles || []).slice(0, 6).map((r) => ({
    role: r.role,
    description: `Event argument role (${r.role}).`,
    required: false,
    evidence: [],
  }));

  const event_types = (pkg.events || [])
    .slice(0, 14)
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
