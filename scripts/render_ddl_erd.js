#!/usr/bin/env node
/**
 * Zero-dependency Graphviz DOT ERD generator that introspects the live
 * Ontomatron SQLite3 database (tables, columns, PK/FK/UQ/NN, FTS5 virtual tables,
 * live row counts, and all foreign-key constraints) and writes a publication-grade
 * dark-themed DDL overview diagram.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2);
const useSchema = args.includes('--schema');
const positional = args.filter((a) => !a.startsWith('--'));
const DB_PATH = useSchema ? ':memory:' : path.resolve(positional[0] || 'data/ontomatron.db');
const OUT_DOT = path.resolve(positional[1] || 'data/ontomatron_ddl_erd.dot');

const DOMAINS = [
  {
    id: 'corpus',
    title: 'CORPUS & CHUNKING',
    headerBg: '#0c4a6e',
    accent: '#38bdf8',
    clusterBg: '#0d1620',
    clusterBorder: '#1e3a5f',
    tables: ['documents', 'sections', 'chunks', 'structured_mappings'],
  },
  {
    id: 'audit',
    title: 'SCION RUN & CONTROLLABILITY AUDIT',
    headerBg: '#78350f',
    accent: '#f59e0b',
    clusterBg: '#17130c',
    clusterBorder: '#523814',
    tables: ['runs', 'candidate_packages', 'llm_attempts'],
  },
  {
    id: 'ontology',
    title: 'GOVERNED ONTOLOGY & OPTIONAL FUSION',
    headerBg: '#4c1d95',
    accent: '#a78bfa',
    clusterBg: '#13101e',
    clusterBorder: '#3b2663',
    tables: [
      'ontology_versions',
      'ontology_entity_types',
      'ontology_relation_types',
      'ontology_event_types',
      'ontology_fusion_logs',
      'ontology_patches',
    ],
  },
  {
    id: 'kg',
    title: 'INSTANCE KNOWLEDGE GRAPH (HYBRID PROPERTY GRAPH + EVENTS)',
    headerBg: '#064e3b',
    accent: '#34d399',
    clusterBg: '#0c1815',
    clusterBorder: '#164538',
    tables: [
      'entities',
      'entity_aliases',
      'entity_merges',
      'entity_attributes',
      'relations',
      'events',
      'event_arguments',
      'provenance',
    ],
  },
  {
    id: 'fts',
    title: 'FTS5 FULL-TEXT INDEXES (MANUAL TX SYNC)',
    headerBg: '#334155',
    accent: '#94a3b8',
    clusterBg: '#12161d',
    clusterBorder: '#334155',
    tables: ['chunks_fts', 'entities_fts', 'events_fts', 'provenance_fts'],
  },
];

const FTS_LINKS = [
  { fts: 'chunks_fts', src: 'chunks', keyCol: 'chunk_id' },
  { fts: 'entities_fts', src: 'entities', keyCol: 'entity_id' },
  { fts: 'events_fts', src: 'events', keyCol: 'event_id' },
  { fts: 'provenance_fts', src: 'provenance', keyCol: 'provenance_id' },
];

const tableToDomain = new Map();
for (const d of DOMAINS) {
  for (const t of d.tables) tableToDomain.set(t, d);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortType(t) {
  const s = String(t || 'TEXT').toUpperCase();
  if (s === 'INTEGER') return 'INT';
  return s;
}

const db = useSchema ? new DatabaseSync(':memory:', {}) : new DatabaseSync(DB_PATH, { readOnly: true });
if (useSchema) {
  db.exec(fs.readFileSync(path.resolve('src/db/schema.sql'), 'utf8'));
}

// Optional dataset metadata for title subtitle
const docRow = useSchema
  ? null
  : (db.prepare('SELECT title, format, total_words, total_lines FROM documents ORDER BY id DESC LIMIT 1').get() || null);

// Discover all real tables and FTS5 virtual tables
const allMaster = db
  .prepare(`SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
  .all();

const ftsNames = new Set(['chunks_fts', 'entities_fts', 'events_fts', 'provenance_fts']);
const tableMeta = new Map();
const allFks = [];

for (const row of allMaster) {
  const name = row.name;
  // Skip internal FTS5 shadow tables (*_data, *_idx, *_content, *_docsize, *_config)
  if (!tableToDomain.has(name)) continue;

  const isFts = ftsNames.has(name);
  const cols = db.prepare(`PRAGMA table_info("${name}")`).all();
  const fks = isFts ? [] : db.prepare(`PRAGMA foreign_key_list("${name}")`).all();
  const rowCount = db.prepare(`SELECT COUNT(*) AS c FROM "${name}"`).get().c;

  // Unique columns (single-column unique indexes)
  const uniqCols = new Set();
  const compUniqs = [];
  if (!isFts) {
    const idxs = db.prepare(`PRAGMA index_list("${name}")`).all();
    for (const idx of idxs) {
      if (!idx.unique) continue;
      const info = db.prepare(`PRAGMA index_info("${idx.name}")`).all();
      if (info.length === 1) uniqCols.add(info[0].name);
      else if (info.length > 1) compUniqs.push(info.map((c) => c.name));
    }
  }

  const fkColMap = new Map();
  for (const fk of fks) {
    fkColMap.set(fk.from, fk);
    allFks.push({
      fromTable: name,
      fromCol: fk.from,
      toTable: fk.table,
      toCol: fk.to || 'id',
      onDelete: String(fk.on_delete || 'NO ACTION').toUpperCase(),
    });
  }

  tableMeta.set(name, { name, isFts, cols, fks, fkColMap, uniqCols, compUniqs, rowCount });
}

db.close();

function renderBadge(label, bg, fg = '#ffffff') {
  return `<FONT POINT-SIZE="8" COLOR="${fg}"><B>${esc(label)}</B></FONT>`;
}

function renderTableNode(meta, domain) {
  const countFmt = Number(meta.rowCount).toLocaleString('en-US');
  const rows = [];

  // Header
  rows.push(
    `<TR><TD COLSPAN="3" BGCOLOR="${domain.headerBg}" CELLPADDING="6" ALIGN="LEFT">` +
      `<TABLE BORDER="0" CELLBORDER="0" CELLSPACING="0" CELLPADDING="0">` +
      `<TR>` +
      `<TD ALIGN="LEFT"><FONT FACE="DejaVu Sans" POINT-SIZE="12" COLOR="#f8fafc"><B>${esc(meta.name)}</B></FONT>${meta.isFts ? '  <FONT POINT-SIZE="8" COLOR="#cbd5e1">[FTS5]</FONT>' : ''}</TD>` +
      `<TD WIDTH="14"></TD>` +
      `<TD ALIGN="RIGHT"><FONT FACE="DejaVu Sans Mono" POINT-SIZE="9" COLOR="${domain.accent}">${countFmt} rows</FONT></TD>` +
      `</TR></TABLE></TD></TR>`
  );

  for (let i = 0; i < meta.cols.length; i++) {
    const col = meta.cols[i];
    const isPk = col.pk > 0;
    const isFk = meta.fkColMap.has(col.name);
    const isUq = meta.uniqCols.has(col.name);
    const isNn = col.notnull === 1;
    const bg = i % 2 === 0 ? '#161b22' : '#1b222c';

    const badges = [];
    if (isPk) badges.push(`<FONT COLOR="#facc15"><B>PK</B></FONT>`);
    if (isFk) badges.push(`<FONT COLOR="${tableToDomain.get(meta.fkColMap.get(col.name).table)?.accent || '#38bdf8'}"><B>FK</B></FONT>`);
    if (isUq) badges.push(`<FONT COLOR="#c084fc"><B>UQ</B></FONT>`);
    if (isNn && !isPk) badges.push(`<FONT COLOR="#94a3b8">NN</FONT>`);
    const badgeHtml = badges.length > 0 ? badges.join(' ') : ' ';

    const colColor = isPk ? '#fde68a' : isFk ? '#e2e8f0' : '#cbd5e1';
    const typeLabel = meta.isFts
      ? (col.name.endsWith('_id') ? 'UNIDX' : 'TEXT')
      : shortType(col.type);

    rows.push(
      `<TR>` +
        `<TD PORT="${esc(col.name)}" BGCOLOR="${bg}" ALIGN="LEFT" CELLPADDING="3"><FONT FACE="DejaVu Sans Mono" POINT-SIZE="9" COLOR="${colColor}">${isPk || isFk ? `<B>${esc(col.name)}</B>` : esc(col.name)}</FONT></TD>` +
        `<TD BGCOLOR="${bg}" ALIGN="RIGHT" CELLPADDING="3"><FONT FACE="DejaVu Sans Mono" POINT-SIZE="8" COLOR="#8b949e">${esc(typeLabel)}</FONT></TD>` +
        `<TD BGCOLOR="${bg}" ALIGN="LEFT" CELLPADDING="3"><FONT FACE="DejaVu Sans Mono" POINT-SIZE="7.5">${badgeHtml}</FONT></TD>` +
      `</TR>`
    );
  }

  // Footnote for composite UNIQUE constraints
  if (meta.compUniqs.length > 0) {
    const uniqTxt = meta.compUniqs.map((c) => `UQ(${c.join(', ')})`).join(' · ');
    rows.push(
      `<TR><TD COLSPAN="3" BGCOLOR="#11161d" ALIGN="LEFT" CELLPADDING="3">` +
        `<FONT FACE="DejaVu Sans Mono" POINT-SIZE="7.5" COLOR="#c084fc">${esc(uniqTxt)}</FONT></TD></TR>`
    );
  }

  const borderStyle = meta.isFts ? 'STYLE="ROUNDED"' : '';
  return `  "${meta.name}" [label=<` +
    `<TABLE BORDER="1" CELLBORDER="0" CELLSPACING="0" COLOR="${domain.accent}" ${borderStyle}>` +
    rows.join('') +
    `</TABLE>>];`;
}

// Group FK counts for title/summary
const fkByTarget = new Map();
for (const fk of allFks) {
  fkByTarget.set(fk.toTable, (fkByTarget.get(fk.toTable) || 0) + 1);
}

const lines = [
  'digraph OntomatronERD {',
  '  graph [',
  '    rankdir=TB,',
  '    bgcolor="#0d1117",',
  '    fontname="DejaVu Sans",',
  '    fontcolor="#f8fafc",',
  '    pad="0.4",',
  '    nodesep="0.34",',
  '    ranksep="0.78",',
  '    splines=true,',
  '    compound=false,',
  '    overlap=false,',
  '    concentrate=false,',
  '    labelloc="t",',
  '    labeljust="l",',
  '    label=<' +
    `<TABLE BORDER="0" CELLBORDER="0" CELLSPACING="0" CELLPADDING="4">` +
    `<TR><TD ALIGN="LEFT"><FONT FACE="DejaVu Sans" POINT-SIZE="28" COLOR="#f8fafc"><B>Ontomatron — SQLite3 DDL &amp; Foreign-Key Architecture</B></FONT></TD></TR>` +
    `<TR><TD ALIGN="LEFT"><FONT FACE="DejaVu Sans" POINT-SIZE="13" COLOR="#94a3b8">` +
    `${docRow ? `Dataset: <B>${esc(docRow.title || 'Corpus')}</B> (${esc(docRow.format || '')}, ${Number(docRow.total_words || 0).toLocaleString('en-US')} words)  ·  ` : 'Universal domain-agnostic schema (src/db/schema.sql)  ·  '}` +
    `20 relational tables  ·  4 FTS5 virtual tables  ·  ${allFks.length} foreign-key constraints  ·  ` +
    `Hub FKs → entities (${fkByTarget.get('entities') || 0}), chunks (${fkByTarget.get('chunks') || 0}), sections (${fkByTarget.get('sections') || 0}), runs (${fkByTarget.get('runs') || 0}), ontology_versions (${fkByTarget.get('ontology_versions') || 0}), documents (${fkByTarget.get('documents') || 0}), events (${fkByTarget.get('events') || 0})` +
    `</FONT></TD></TR>` +
    `<TR><TD HEIGHT="10"></TD></TR>` +
    `</TABLE>>`,
  '  ];',
  '  node [shape=plain, fontname="DejaVu Sans"];',
  '  edge [fontname="DejaVu Sans Mono", fontsize=8.5, arrowsize=0.85, penwidth=1.45];',
  '',
];

// Legend node placed cleanly at top-left
lines.push(
  '  subgraph cluster_legend {',
  '    label=<<FONT POINT-SIZE="10" COLOR="#cbd5e1"><B>LEGEND</B></FONT>>;',
  '    style="rounded,filled";',
  '    color="#30363d";',
  '    fillcolor="#11161d";',
  '    margin=14;',
  '    "__legend__" [label=<',
  '      <TABLE BORDER="0" CELLBORDER="0" CELLSPACING="4" CELLPADDING="2">',
  '        <TR><TD ALIGN="LEFT"><FONT POINT-SIZE="9" COLOR="#facc15"><B>PK</B></FONT> <FONT POINT-SIZE="8.5" COLOR="#cbd5e1">Primary Key</FONT></TD>' +
           '<TD ALIGN="LEFT"><FONT POINT-SIZE="9" COLOR="#38bdf8"><B>FK</B></FONT> <FONT POINT-SIZE="8.5" COLOR="#cbd5e1">Foreign Key</FONT></TD>' +
           '<TD ALIGN="LEFT"><FONT POINT-SIZE="9" COLOR="#c084fc"><B>UQ</B></FONT> <FONT POINT-SIZE="8.5" COLOR="#cbd5e1">Unique</FONT></TD>' +
           '<TD ALIGN="LEFT"><FONT POINT-SIZE="9" COLOR="#94a3b8"><B>NN</B></FONT> <FONT POINT-SIZE="8.5" COLOR="#cbd5e1">NOT NULL</FONT></TD></TR>',
  '        <TR><TD COLSPAN="4" ALIGN="LEFT"><FONT POINT-SIZE="8.5" COLOR="#e2e8f0"><B>──────</B> Solid = ON DELETE CASCADE    <B>- - - -</B> Dashed = ON DELETE SET NULL    <B>······</B> Dotted = FTS5 sync    <B>crow → tee</B> = N : 1</FONT></TD></TR>',
  '        <TR><TD COLSPAN="4" ALIGN="LEFT"><FONT POINT-SIZE="8.5">' +
           '<FONT COLOR="#38bdf8">■</FONT> Corpus &amp; Chunking    ' +
           '<FONT COLOR="#f59e0b">■</FONT> SCION Audit    ' +
           '<FONT COLOR="#a78bfa">■</FONT> Ontology &amp; Fusion    ' +
           '<FONT COLOR="#34d399">■</FONT> Knowledge Graph    ' +
           '<FONT COLOR="#94a3b8">■</FONT> FTS5 Indexes</FONT></TD></TR>',
  '      </TABLE>>];',
  '  }',
  ''
);

// Emit domain clusters
for (const d of DOMAINS) {
  lines.push(`  subgraph cluster_${d.id} {`);
  lines.push(`    label=<<FONT POINT-SIZE="11" COLOR="${d.accent}"><B>${esc(d.title)}</B></FONT>>;`);
  lines.push(`    labelloc="t";`);
  lines.push(`    labeljust="l";`);
  lines.push(`    style="${d.id === 'fts' ? 'rounded,dashed,filled' : 'rounded,filled'}";`);
  lines.push(`    color="${d.clusterBorder}";`);
  lines.push(`    fillcolor="${d.clusterBg}";`);
  lines.push(`    penwidth=1.6;`);
  lines.push(`    margin=18;`);
  for (const tName of d.tables) {
    const meta = tableMeta.get(tName);
    if (!meta) continue;
    lines.push(renderTableNode(meta, d));
  }
  lines.push('  }');
  lines.push('');
}

// Balanced 2-tier poster layout:
// Row 1 (top): Corpus & Chunking | Governed Ontology & Fusion | SCION Audit
// Row 2 (mid): Instance Knowledge Graph (all 9 tables, centered hub = entities)
// Row 3 (bot): FTS5 Full-Text Indexes + Legend
lines.push('  "documents" -> "sections" [style=invis, weight=10];');
lines.push('  "sections" -> "chunks" [style=invis, weight=10];');
lines.push('  "runs" -> "candidate_packages" [style=invis, weight=10];');
lines.push('  "runs" -> "llm_attempts" [style=invis, weight=10];');
lines.push('  "chunks" -> "provenance" [style=invis, weight=15];');
lines.push('  "ontology_entity_types" -> "relations" [style=invis, weight=15];');
lines.push('  "ontology_patches" -> "events" [style=invis, weight=15];');
lines.push('  "entities" -> "entities_fts" [style=invis, weight=12];');
lines.push('  "events" -> "events_fts" [style=invis, weight=12];');
lines.push('  "provenance" -> "provenance_fts" [style=invis, weight=12];');
lines.push('  "__legend__" -> "chunks_fts" [style=invis, weight=2];');
lines.push('  "chunks" -> "__legend__" [style=invis, weight=1];');
lines.push('');

// Emit ALL FK relationships individually (zero dropped FKs!)
// Label every edge whose target receives multiple FKs from the same table OR self-loop OR cross-domain
const pairCounts = new Map();
for (const fk of allFks) {
  const k = `${fk.fromTable}->${fk.toTable}`;
  pairCounts.set(k, (pairCounts.get(k) || 0) + 1);
}

lines.push('  // === Foreign Key Relationships (N:1, crow -> tee) ===');
for (const fk of allFks) {
  const targetDomain = tableToDomain.get(fk.toTable);
  const color = targetDomain?.accent || '#94a3b8';
  const isCascade = fk.onDelete === 'CASCADE';
  const isSelf = fk.fromTable === fk.toTable;
  const style = isCascade ? 'solid' : 'dashed';
  const multi = (pairCounts.get(`${fk.fromTable}->${fk.toTable}`) || 0) > 1;
  const crossDomain = tableToDomain.get(fk.fromTable)?.id !== targetDomain?.id;

  const attrs = [
    `color="${color}${isCascade ? 'cc' : '99'}"`,
    `style="${style}"`,
    `dir="both"`,
    `arrowtail="crow"`,
    `arrowhead="tee"`,
    `penwidth="${isSelf ? '1.8' : isCascade ? '1.5' : '1.15'}"`,
    `tooltip="${fk.fromTable}.${fk.fromCol} -> ${fk.toTable}.${fk.toCol} (ON DELETE ${fk.onDelete})"`,
  ];

  // Add concise label for multi-FK, self-FK, or key structural edges
  if (isSelf || multi || (fk.fromTable === 'events' && fk.fromCol === 'location_entity_id')) {
    attrs.push(`label=" ${fk.fromCol} "`);
    attrs.push(`fontcolor="${color}"`);
    attrs.push(`fontsize="7.5"`);
  }

  // Keep cross-domain back-edges from stretching rank tiers wildly
  if (crossDomain && (fk.toTable === 'documents' || fk.toTable === 'sections' || fk.toTable === 'chunks' || fk.toTable === 'runs')) {
    attrs.push('constraint=false');
  }
  if (fk.toTable === 'entities' && ['events', 'relations', 'event_arguments', 'entity_aliases', 'entity_attributes', 'entity_merges'].includes(fk.fromTable)) {
    attrs.push('constraint=true');
  }
  if (isSelf) {
    attrs.push('constraint=false');
    lines.push(`  "${fk.fromTable}":"${fk.fromCol}":e -> "${fk.toTable}":"${fk.toCol}":e [${attrs.join(', ')}];`);
  } else if (crossDomain && (fk.toTable === 'chunks' || fk.toTable === 'sections') && fk.fromTable !== 'chunks' && fk.fromTable !== 'sections') {
    lines.push(`  "${fk.fromTable}":"${fk.fromCol}":n -> "${fk.toTable}":"${fk.toCol}":s [${attrs.join(', ')}];`);
  } else {
    lines.push(`  "${fk.fromTable}":"${fk.fromCol}" -> "${fk.toTable}":"${fk.toCol}" [${attrs.join(', ')}];`);
  }
}

lines.push('');
lines.push('  // === FTS5 Manual Transaction Sync Links ===');
for (const fl of FTS_LINKS) {
  lines.push(
    `  "${fl.src}":id -> "${fl.fts}":"${fl.keyCol}" [` +
      `color="#94a3b888", style="dotted", dir="forward", arrowhead="vee", ` +
      `penwidth="1.2", label=" FTS sync ", fontcolor="#94a3b8", fontsize="7", constraint=true];`
  );
}

lines.push('}');
lines.push('');

fs.mkdirSync(path.dirname(OUT_DOT), { recursive: true });
fs.writeFileSync(OUT_DOT, lines.join('\n'), 'utf8');
console.log(`Wrote ${OUT_DOT} (${allFks.length} FKs, ${tableMeta.size} tables)`);
