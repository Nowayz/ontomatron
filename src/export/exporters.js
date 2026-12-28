import { schemaToEdges } from '../scope/evaluator.js';

/**
 * Interoperable exports: RDF Turtle (.ttl), JSON-LD (.jsonld), and SCOPE schema JSON.
 */

function iriSlug(str) {
  return String(str ?? 'item')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'item';
}

function ttlStr(str) {
  return `"${String(str ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"`;
}

export function exportTurtle(store) {
  const db = store.db;
  const activeOnt = store.getActiveOntology();
  const schema = activeOnt?.schema || { entity_types: [], relation_types: [], event_types: [] };

  const lines = [
    '@prefix onto: <http://ontomatron.local/ontology/> .',
    '@prefix res:  <http://ontomatron.local/resource/> .',
    '@prefix prov: <http://www.w3.org/ns/prov#> .',
    '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .',
    '@prefix owl:  <http://www.w3.org/2002/07/owl#> .',
    '@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .',
    '',
    '# === Ontology Classes ===',
  ];

  for (const et of schema.entity_types || []) {
    if (et.status === 'demoted_extension') continue;
    lines.push(`onto:${iriSlug(et.label)} a owl:Class ; rdfs:label ${ttlStr(et.label)}${et.description ? ` ; rdfs:comment ${ttlStr(et.description)}` : ''} .`);
  }

  lines.push('', '# === Ontology Relations ===');
  for (const rt of schema.relation_types || []) {
    if (rt.status === 'demoted_extension') continue;
    lines.push(`onto:${iriSlug(rt.label)} a owl:ObjectProperty ; rdfs:label ${ttlStr(rt.label)} ; rdfs:domain onto:${iriSlug(rt.domain)} ; rdfs:range onto:${iriSlug(rt.range)} .`);
  }

  lines.push('', '# === Event Classes ===');
  for (const ev of schema.event_types || []) {
    if (ev.status === 'demoted_extension') continue;
    lines.push(`onto:Event_${iriSlug(ev.label)} a owl:Class ; rdfs:subClassOf onto:Event ; rdfs:label ${ttlStr(ev.label)} .`);
  }

  lines.push('', '# === Active Entities ===');
  const entities = db.prepare('SELECT * FROM entities WHERE merged_into_id IS NULL ORDER BY id ASC').all();
  for (const e of entities) {
    lines.push(`res:e${e.id} a onto:${iriSlug(e.entity_type)} ; rdfs:label ${ttlStr(e.canonical_name)}${e.description ? ` ; rdfs:comment ${ttlStr(e.description)}` : ''} .`);
  }

  lines.push('', '# === Relations ===');
  const rels = db.prepare(`
    SELECT r.*, ch.label AS chapter_label
    FROM relations r LEFT JOIN chapters ch ON ch.id = r.chapter_id
    WHERE r.object_id IS NOT NULL ORDER BY r.id ASC
  `).all();
  for (const r of rels) {
    lines.push(`res:e${r.subject_id} onto:${iriSlug(r.predicate)} res:e${r.object_id} .`);
  }

  lines.push('', '# === Events & Provenance ===');
  const events = db.prepare(`
    SELECT ev.*, ch.label AS chapter_label
    FROM events ev LEFT JOIN chapters ch ON ch.id = ev.chapter_id
    ORDER BY ev.time_order_index ASC
  `).all();
  for (const ev of events) {
    const parts = [
      `a onto:Event_${iriSlug(ev.event_type)}`,
      `rdfs:label ${ttlStr(ev.title)}`,
      `onto:epistemicStatus ${ttlStr(ev.epistemic_status)}`,
    ];
    if (ev.chapter_label) parts.push(`prov:hadPrimarySource ${ttlStr(`${ev.chapter_label}:${ev.start_line || 0}`)}`);
    if (ev.evidence_quote) parts.push(`prov:value ${ttlStr(ev.evidence_quote)}`);
    lines.push(`res:ev${ev.id} ${parts.join(' ; ')} .`);
  }

  return `${lines.join('\n')}\n`;
}

export function exportJsonLd(store) {
  const db = store.db;
  const activeOnt = store.getActiveOntology();
  const entities = db.prepare('SELECT * FROM entities WHERE merged_into_id IS NULL ORDER BY id ASC').all();
  const aliases = db.prepare('SELECT * FROM entity_aliases ORDER BY entity_id, id').all();
  const rels = db.prepare(`
    SELECT r.*, ch.label AS chapter_label
    FROM relations r LEFT JOIN chapters ch ON ch.id = r.chapter_id
    ORDER BY r.id ASC
  `).all();
  const events = db.prepare(`
    SELECT ev.*, ch.label AS chapter_label
    FROM events ev LEFT JOIN chapters ch ON ch.id = ev.chapter_id
    ORDER BY ev.time_order_index ASC
  `).all();
  const ledger = db.prepare(`
    SELECT l.*, ch.label AS chapter_label
    FROM ledger_entries l LEFT JOIN chapters ch ON ch.id = l.chapter_id
    ORDER BY l.id ASC
  `).all();

  const aliasMap = new Map();
  for (const a of aliases) {
    if (!aliasMap.has(a.entity_id)) aliasMap.set(a.entity_id, []);
    aliasMap.get(a.entity_id).push({ alias: a.alias, kind: a.alias_kind });
  }

  const graph = [
    ...entities.map((e) => ({
      '@id': `res:e${e.id}`,
      '@type': `onto:${iriSlug(e.entity_type)}`,
      'rdfs:label': e.canonical_name,
      description: e.description || undefined,
      legalStatus: e.legal_status || undefined,
      aliases: aliasMap.get(e.id) || undefined,
    })),
    ...rels.filter((r) => r.object_id).map((r) => ({
      '@id': `res:rel${r.id}`,
      '@type': 'prov:Association',
      subject: `res:e${r.subject_id}`,
      predicate: `onto:${iriSlug(r.predicate)}`,
      object: `res:e${r.object_id}`,
      epistemicStatus: r.epistemic_status,
      chapter: r.chapter_label,
      startLine: r.start_line,
      quote: r.evidence_quote,
    })),
    ...events.map((ev) => ({
      '@id': `res:ev${ev.id}`,
      '@type': `onto:Event_${iriSlug(ev.event_type)}`,
      'rdfs:label': ev.title,
      summary: ev.summary,
      location: ev.location_entity_id ? `res:e${ev.location_entity_id}` : ev.location_text,
      timeExpression: ev.time_expression,
      epistemicStatus: ev.epistemic_status,
      chapter: ev.chapter_label,
      startLine: ev.start_line,
      quote: ev.evidence_quote,
    })),
    ...ledger.map((l) => ({
      '@id': `res:led${l.id}`,
      '@type': 'onto:LedgerEntry',
      entryType: l.entry_type,
      amount: l.amount,
      currency: l.currency,
      description: l.description,
      chapter: l.chapter_label,
      startLine: l.start_line,
      quote: l.evidence_quote,
    })),
  ];

  return JSON.stringify({
    '@context': {
      onto: 'http://ontomatron.local/ontology/',
      res: 'http://ontomatron.local/resource/',
      prov: 'http://www.w3.org/ns/prov#',
      rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
    },
    ontologyVersion: activeOnt?.version_name || null,
    '@graph': graph,
  }, null, 2);
}

export function exportScopeSchema(store, stage = 'fused') {
  const ont = store.getOntologyByStage(stage) || store.getActiveOntology();
  if (!ont) return JSON.stringify({ entity_types: [], relation_types: [], event_types: [], edges: [] }, null, 2);
  return JSON.stringify({
    version_name: ont.version_name,
    stage: ont.stage,
    ...ont.schema,
    edges: schemaToEdges(ont.schema),
  }, null, 2);
}
