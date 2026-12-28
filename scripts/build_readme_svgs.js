#!/usr/bin/env node
/**
 * Generates 5 pure SVG 1.1 architecture diagrams calibrated to GitHub's
 * desktop repository README `.markdown-body` column width (830px native viewBox).
 *
 * GitHub width math:
 *   1280px .container-xl (1216px inner) - 296px sidebar - 24px gutter
 *   = 896px .Layout-main - 64px padding (32px L/R) - 2px border = 830px content width.
 *
 * Zero dependencies. No <script>, no <foreignObject>, no external fonts.
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('docs/diagrams');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SANS = "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapSvg(height, defs, body) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 830 ${height}" width="830" height="${height}" role="img">
  <defs>
    <marker id="arr-sky" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#38bdf8"/>
    </marker>
    <marker id="arr-amber" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#f59e0b"/>
    </marker>
    <marker id="arr-purple" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#a78bfa"/>
    </marker>
    <marker id="arr-green" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#34d399"/>
    </marker>
    <marker id="arr-slate" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#94a3b8"/>
    </marker>
    ${defs}
  </defs>
  <rect x="0.75" y="0.75" width="828.5" height="${height - 1.5}" rx="12" fill="#0d1117" stroke="#30363d" stroke-width="1.5"/>
  ${body}
</svg>
`;
}

// ---------------------------------------------------------------------------
// 1. Hero Banner (830 x 200)
// ---------------------------------------------------------------------------
function buildHeroBanner() {
  const defs = `
    <linearGradient id="hero-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0d1726"/>
      <stop offset="55%" stop-color="#0d1117"/>
      <stop offset="100%" stop-color="#131024"/>
    </linearGradient>
    <radialGradient id="glow-l" cx="0.14" cy="0.22" r="0.55">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glow-r" cx="0.88" cy="0.28" r="0.52">
      <stop offset="0%" stop-color="#a78bfa" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="#a78bfa" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="accent-bar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="50%" stop-color="#a78bfa"/>
      <stop offset="100%" stop-color="#34d399"/>
    </linearGradient>
  `;

  const pills = [
    { val: '0 npm deps', lbl: 'Node.js v24 + node:sqlite', color: '#38bdf8' },
    { val: 'Any Format', lbl: 'txt · md · jsonl · csv · html', color: '#34d399' },
    { val: 'Zero-Prior SCION', lbl: 'Schema induced from text', color: '#f59e0b' },
    { val: '20 Tables · 40 FKs', lbl: 'Hybrid graph + 4 FTS5', color: '#a78bfa' },
    { val: 'Open Exports', lbl: 'Turtle · JSON-LD · SQL', color: '#4ade80' },
  ];

  const pillW = 148;
  const pillGap = 11;
  const startX = 24;
  const pillXml = pills.map((p, i) => {
    const x = startX + i * (pillW + pillGap);
    return `
      <rect x="${x}" y="128" width="${pillW}" height="52" rx="8" fill="#161b22" stroke="#30363d" stroke-width="1"/>
      <rect x="${x}" y="128" width="${pillW}" height="3" rx="1.5" fill="${p.color}"/>
      <text x="${x + pillW / 2}" y="151" text-anchor="middle" font-family="${SANS}" font-size="13" font-weight="700" fill="${p.color}">${esc(p.val)}</text>
      <text x="${x + pillW / 2}" y="168" text-anchor="middle" font-family="${SANS}" font-size="9.5" fill="#8b949e">${esc(p.lbl)}</text>
    `;
  }).join('');

  const body = `
    <rect x="1.5" y="1.5" width="827" height="197" rx="11" fill="url(#hero-bg)"/>
    <rect x="1.5" y="1.5" width="827" height="197" rx="11" fill="url(#glow-l)"/>
    <rect x="1.5" y="1.5" width="827" height="197" rx="11" fill="url(#glow-r)"/>
    <rect x="24" y="24" width="6" height="80" rx="3" fill="url(#accent-bar)"/>

    <g opacity="0.55" transform="translate(690, 22)">
      <line x1="22" y1="22" x2="72" y2="12" stroke="#38bdf8" stroke-width="1.5" stroke-opacity="0.6"/>
      <line x1="22" y1="22" x2="54" y2="56" stroke="#a78bfa" stroke-width="1.5" stroke-opacity="0.6"/>
      <line x1="72" y1="12" x2="104" y2="42" stroke="#34d399" stroke-width="1.5" stroke-opacity="0.6"/>
      <line x1="54" y1="56" x2="104" y2="42" stroke="#f59e0b" stroke-width="1.5" stroke-opacity="0.6"/>
      <line x1="54" y1="56" x2="18" y2="78" stroke="#34d399" stroke-width="1.5" stroke-opacity="0.6"/>
      <circle cx="22" cy="22" r="7" fill="#0c4a6e" stroke="#38bdf8" stroke-width="2"/>
      <circle cx="72" cy="12" r="6" fill="#4c1d95" stroke="#a78bfa" stroke-width="2"/>
      <circle cx="54" cy="56" r="8" fill="#064e3b" stroke="#34d399" stroke-width="2"/>
      <circle cx="104" cy="42" r="6" fill="#78350f" stroke="#f59e0b" stroke-width="2"/>
      <circle cx="18" cy="78" r="5" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/>
    </g>

    <text x="44" y="59" font-family="${SANS}" font-size="36" font-weight="800" letter-spacing="1.5" fill="#f8fafc">ONTOMATRON</text>
    <text x="44" y="83" font-family="${SANS}" font-size="13.5" font-weight="500" fill="#cbd5e1">Domain-Agnostic Ontology Induction, Optional Fusion &amp; SQLite3 Knowledge Graph</text>
    <text x="44" y="103" font-family="${MONO}" font-size="10.5" fill="#8b949e">SCOPE &amp; SCION (arXiv:2607.21610)  ·  OntoCast Provenance  ·  Zero Prior Schema Assumptions</text>

    ${pillXml}
  `;

  return wrapSvg(200, defs, body);
}

// ---------------------------------------------------------------------------
// 2. End-to-End Pipeline (830 x 440)
// ---------------------------------------------------------------------------
function buildScionPipeline() {
  const boxW = 240;
  const boxH = 128;
  const gapX = 29;
  const x0 = 26;
  const y1 = 62;
  const y2 = 226;

  function stageBox(x, y, num, title, accent, hdrBg, lines, tag) {
    const tLines = lines.map((l, idx) =>
      `<text x="${x + 14}" y="${y + 56 + idx * 16}" font-family="${SANS}" font-size="10.1" fill="#cbd5e1">${esc(l)}</text>`
    ).join('');
    return `
      <rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="9" fill="#161b22" stroke="${accent}" stroke-width="1.4"/>
      <path d="M ${x + 9} ${y} H ${x + boxW - 9} Q ${x + boxW} ${y} ${x + boxW} ${y + 9} V ${y + 34} H ${x} V ${y + 9} Q ${x} ${y} ${x + 9} ${y} Z" fill="${hdrBg}"/>
      <circle cx="${x + 20}" cy="${y + 17}" r="10" fill="${accent}"/>
      <text x="${x + 20}" y="${y + 21}" text-anchor="middle" font-family="${SANS}" font-size="11" font-weight="800" fill="#0d1117">${num}</text>
      <text x="${x + 37}" y="${y + 21}" font-family="${SANS}" font-size="11.8" font-weight="700" fill="#f8fafc">${esc(title)}</text>
      ${tLines}
      <rect x="${x + 12}" y="${y + boxH - 25}" width="${boxW - 24}" height="17" rx="4" fill="#0d1117" stroke="#30363d" stroke-width="0.9"/>
      <text x="${x + boxW / 2}" y="${y + boxH - 13.5}" text-anchor="middle" font-family="${MONO}" font-size="8.6" fill="${accent}">${esc(tag)}</text>
    `;
  }

  const body = `
    <text x="26" y="30" font-family="${SANS}" font-size="16" font-weight="700" fill="#f8fafc">Universal End-to-End Pipeline (Any Corpus, Zero Prior Assumptions)</text>
    <text x="26" y="47" font-family="${SANS}" font-size="10.4" fill="#8b949e">Induces the schema from the corpus first; optionally fuses with a user-supplied base ontology (.json or .ttl)</text>

    <!-- Row 1 -->
    ${stageBox(x0, y1, '1', 'Format-Agnostic Loader', '#38bdf8', '#0c4a6e', [
      '• Single file or recursive directory',
      '• txt · md · jsonl · json · csv · html',
      '• Exact 1-based line offsets + SHA-256',
    ], 'documents -> sections -> chunks')}

    ${stageBox(x0 + boxW + gapX, y1, '2', 'Zero-Prior Induction', '#f59e0b', '#78350f', [
      '• Hearst, syntactic & nominal mining',
      '• Full (clustered) or lite mode',
      '• Strict JSON contract + fallback',
    ], 'O_induced from corpus only')}

    ${stageBox(x0 + 2 * (boxW + gapX), y1, '3', 'Optional Fusion', '#a78bfa', '#4c1d95', [
      '• Only if --base-ontology is passed',
      '• Lexical + semantic + structural gate',
      '• Demotes domain/range conflicts',
    ], 'O_induced or O_base (+) O_induced')}

    <line x1="${x0 + boxW}" y1="${y1 + 64}" x2="${x0 + boxW + gapX - 2}" y2="${y1 + 64}" stroke="#38bdf8" stroke-width="2" marker-end="url(#arr-sky)"/>
    <line x1="${x0 + 2 * boxW + gapX}" y1="${y1 + 64}" x2="${x0 + 2 * (boxW + gapX) - 2}" y2="${y1 + 64}" stroke="#f59e0b" stroke-width="2" marker-end="url(#arr-amber)"/>

    <!-- Step-down connector -->
    <path d="M ${x0 + 2 * (boxW + gapX) + boxW / 2} ${y1 + boxH} V ${y1 + boxH + 18} H ${x0 + boxW / 2} V ${y2 - 3}" fill="none" stroke="#a78bfa" stroke-width="2" stroke-dasharray="6,4" marker-end="url(#arr-purple)"/>
    <rect x="315" y="${y1 + boxH + 7}" width="200" height="20" rx="10" fill="#13101e" stroke="#a78bfa" stroke-width="1"/>
    <text x="415" y="${y1 + boxH + 20.5}" text-anchor="middle" font-family="${MONO}" font-size="8.8" font-weight="600" fill="#c4b5fd">Active schema + patch tracking</text>

    <!-- Row 2 -->
    ${stageBox(x0, y2, '4', 'Schema-Driven Extract', '#34d399', '#064e3b', [
      '• Byte-stable system prompt (cache)',
      '• Entities, attrs, relations, events',
      '• Verbatim quote -> line grounding',
    ], 'Resumable · logs novel patches')}

    ${stageBox(x0 + boxW + gapX, y2, '5', 'Entity Resolution', '#34d399', '#064e3b', [
      '• Lexical, semantic & acronym pairs',
      '• Conservative LLM judge (merge/alias)',
      '• Atomic FK re-pointing in SQLite tx',
    ], 'entity_merges + entity_aliases')}

    ${stageBox(x0 + 2 * (boxW + gapX), y2, '6', 'Query, Bench & Export', '#38bdf8', '#0c4a6e', [
      '• FTS5 + BFS paths + Explorer UI',
      '• 9 schema-aware read-only QA tools',
      '• Turtle (.ttl), JSON-LD & SCOPE JSON',
    ], 'Custom --questions JSON bench')}

    <line x1="${x0 + boxW}" y1="${y2 + 64}" x2="${x0 + boxW + gapX - 2}" y2="${y2 + 64}" stroke="#34d399" stroke-width="2" marker-end="url(#arr-green)"/>
    <line x1="${x0 + 2 * boxW + gapX}" y1="${y2 + 64}" x2="${x0 + 2 * (boxW + gapX) - 2}" y2="${y2 + 64}" stroke="#34d399" stroke-width="2" marker-end="url(#arr-green)"/>

    <!-- Audit strip -->
    <rect x="26" y="378" width="778" height="42" rx="8" fill="#11161d" stroke="#523814" stroke-width="1.2" stroke-dasharray="5,3"/>
    <text x="42" y="396" font-family="${SANS}" font-size="10.5" font-weight="700" fill="#f59e0b">AUDITABLE RUN TRAIL (SCION ARTIFACTS &amp; TELEMETRY)</text>
    <text x="42" y="411" font-family="${MONO}" font-size="8.9" fill="#94a3b8">run_manifest.json  ·  candidate_package.json  ·  controllability_stats.json  ·  fusion_audit.json  ·  scope_self_eval.json  ·  llm_attempts</text>

    <line x1="${x0 + boxW / 2}" y1="${y2 + boxH}" x2="${x0 + boxW / 2}" y2="376" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="3,3" marker-end="url(#arr-amber)"/>
    <line x1="${x0 + boxW + gapX + boxW / 2}" y1="${y2 + boxH}" x2="${x0 + boxW + gapX + boxW / 2}" y2="376" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="3,3" marker-end="url(#arr-amber)"/>
    <line x1="${x0 + 2 * (boxW + gapX) + boxW / 2}" y1="${y2 + boxH}" x2="${x0 + 2 * (boxW + gapX) + boxW / 2}" y2="376" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="3,3" marker-end="url(#arr-amber)"/>
  `;

  return wrapSvg(440, '', body);
}

// ---------------------------------------------------------------------------
// 3. Conservative Fusion & SCOPE Metrics (830 x 330)
// ---------------------------------------------------------------------------
function buildConservativeFusion() {
  const metrics = [
    { name: 'Literal F1', sub: 'Exact (head, rel, tail) / (evt, role, ARG)', color: '#38bdf8', bar: 0.72 },
    { name: 'Fuzzy F1 (τ = 0.75)', sub: 'Min(s, p, o) cosine similarity threshold', color: '#f59e0b', bar: 0.80 },
    { name: 'Continuous F1', sub: 'Exact Hungarian max-weight assignment', color: '#a78bfa', bar: 0.86 },
    { name: 'Graph F1', sub: '2-hop neighborhood smooth + Hungarian', color: '#34d399', bar: 0.91 },
  ];

  const barW = 285;
  const metricsXml = metrics.map((m, i) => {
    const y = 100 + i * 48;
    const fillW = Math.round(barW * m.bar);
    return `
      <text x="506" y="${y}" font-family="${SANS}" font-size="11" font-weight="700" fill="#e2e8f0">${esc(m.name)}</text>
      <text x="506" y="${y + 13}" font-family="${SANS}" font-size="9" fill="#8b949e">${esc(m.sub)}</text>
      <rect x="506" y="${y + 19}" width="${barW}" height="10" rx="5" fill="#0d1117" stroke="#30363d" stroke-width="0.9"/>
      <rect x="506" y="${y + 19}" width="${fillW}" height="10" rx="5" fill="${m.color}"/>
    `;
  }).join('');

  const body = `
    <text x="26" y="30" font-family="${SANS}" font-size="16" font-weight="700" fill="#f8fafc">Optional Conservative Fusion &amp; SCOPE Schema-Graph Metrics</text>
    <text x="26" y="47" font-family="${SANS}" font-size="10.4" fill="#8b949e">When aligning O_induced to any base ontology, three gates reject structural collisions; eval-scope compares any two schemas</text>

    <!-- Left Panel: 3-Gate Conservative Fusion -->
    <rect x="24" y="64" width="448" height="244" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1.2"/>
    <text x="40" y="86" font-family="${SANS}" font-size="12" font-weight="700" fill="#a78bfa">3-Gate Fusion Check  (--base-ontology)</text>

    <rect x="40" y="102" width="122" height="48" rx="7" fill="#0d1117" stroke="#38bdf8" stroke-width="1.2"/>
    <text x="101" y="122" text-anchor="middle" font-family="${SANS}" font-size="10.5" font-weight="700" fill="#38bdf8">1. Lexical</text>
    <text x="101" y="137" text-anchor="middle" font-family="${MONO}" font-size="8.6" fill="#94a3b8">Dice / token ≥ 0.85</text>

    <line x1="162" y1="126" x2="184" y2="126" stroke="#a78bfa" stroke-width="1.6" marker-end="url(#arr-purple)"/>

    <rect x="186" y="102" width="122" height="48" rx="7" fill="#0d1117" stroke="#f59e0b" stroke-width="1.2"/>
    <text x="247" y="122" text-anchor="middle" font-family="${SANS}" font-size="10.5" font-weight="700" fill="#f59e0b">2. Semantic</text>
    <text x="247" y="137" text-anchor="middle" font-family="${MONO}" font-size="8.6" fill="#94a3b8">n-gram cos ≥ 0.78</text>

    <line x1="308" y1="126" x2="330" y2="126" stroke="#a78bfa" stroke-width="1.6" marker-end="url(#arr-purple)"/>

    <rect x="332" y="102" width="124" height="48" rx="7" fill="#0d1117" stroke="#34d399" stroke-width="1.2"/>
    <text x="394" y="122" text-anchor="middle" font-family="${SANS}" font-size="10.5" font-weight="700" fill="#34d399">3. Structural</text>
    <text x="394" y="137" text-anchor="middle" font-family="${MONO}" font-size="8.6" fill="#94a3b8">dom/rng &amp; roles ok</text>

    <rect x="40" y="170" width="416" height="54" rx="7" fill="#0c1d17" stroke="#34d399" stroke-width="1.2"/>
    <rect x="52" y="182" width="70" height="19" rx="4" fill="#064e3b"/>
    <text x="87" y="195" text-anchor="middle" font-family="${MONO}" font-size="9" font-weight="700" fill="#4ade80">MERGED</text>
    <text x="132" y="195" font-family="${MONO}" font-size="9.5" fill="#e2e8f0">place_of_birth(Person → Location)</text>
    <text x="52" y="213" font-family="${SANS}" font-size="9.5" fill="#86efac">✓ All 3 gates pass — folded into O_base with provenance preserved.</text>

    <rect x="40" y="236" width="416" height="58" rx="7" fill="#211216" stroke="#f87171" stroke-width="1.2"/>
    <rect x="52" y="248" width="70" height="19" rx="4" fill="#7f1d1d"/>
    <text x="87" y="261" text-anchor="middle" font-family="${MONO}" font-size="9" font-weight="700" fill="#fca5a5">DEMOTED</text>
    <text x="132" y="261" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">treats(Drug→Disease) vs (Doctor→Patient)</text>
    <text x="52" y="280" font-family="${SANS}" font-size="9.5" fill="#fca5a5">✕ domain_range_incompatible → saved as demoted_extension (SCION Table 26).</text>

    <!-- Right Panel: SCOPE Evaluator -->
    <rect x="488" y="64" width="318" height="244" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1.2"/>
    <text x="506" y="86" font-family="${SANS}" font-size="12" font-weight="700" fill="#38bdf8">SCOPE 4-Metric Evaluator</text>
    ${metricsXml}
    <line x1="506" y1="286" x2="790" y2="286" stroke="#30363d" stroke-width="1"/>
    <text x="506" y="300" font-family="${MONO}" font-size="8.6" fill="#94a3b8">ontomatron eval-scope --pred ... --gold ...</text>
  `;

  return wrapSvg(330, '', body);
}

// ---------------------------------------------------------------------------
// 4. Universal SQLite3 Schema Architecture (830 x 520) — 20 tables · 4 FTS5 · 40 FKs
// ---------------------------------------------------------------------------
function buildSchemaArchitecture() {
  function tableCard(x, y, w, name, accent, hdrBg, sub) {
    return `
      <rect x="${x}" y="${y}" width="${w}" height="40" rx="6" fill="#161b22" stroke="${accent}" stroke-width="1.15"/>
      <path d="M ${x + 6} ${y} H ${x + w - 6} Q ${x + w} ${y} ${x + w} ${y + 6} V ${y + 20} H ${x} V ${y + 6} Q ${x} ${y} ${x + 6} ${y} Z" fill="${hdrBg}"/>
      <text x="${x + 8}" y="${y + 13.5}" font-family="${MONO}" font-size="8.9" font-weight="700" fill="#f8fafc">${esc(name)}</text>
      <text x="${x + 8}" y="${y + 33}" font-family="${SANS}" font-size="8.2" fill="#94a3b8">${esc(sub)}</text>
    `;
  }

  const body = `
    <text x="24" y="28" font-family="${SANS}" font-size="16" font-weight="700" fill="#f8fafc">Universal SQLite3 DDL Architecture  (20 Tables · 4 FTS5 · 40 FKs)</text>
    <text x="24" y="45" font-family="${SANS}" font-size="10.2" fill="#8b949e">Domain-agnostic hybrid property-graph core (entities + relations + attributes) paired with N-ary events &amp; SCION audit logs</text>

    <!-- Domain 1: SCION Audit -->
    <rect x="22" y="60" width="382" height="122" rx="9" fill="#17130c" stroke="#523814" stroke-width="1.3"/>
    <text x="34" y="77" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#f59e0b">SCION RUN &amp; CONTROLLABILITY AUDIT  (6 FKs → runs)</text>
    ${tableCard(34, 86, 174, 'runs', '#f59e0b', '#78350f', 'id (PK), command, mode, model')}
    ${tableCard(220, 86, 172, 'llm_attempts', '#f59e0b', '#78350f', 'parse_ok, fallback, cache, ms')}
    ${tableCard(127, 134, 178, 'candidate_packages', '#f59e0b', '#78350f', 'run_id, document_id, pkg JSON')}
    <line x1="208" y1="106" x2="219" y2="106" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="3,2" marker-end="url(#arr-amber)"/>
    <line x1="121" y1="126" x2="170" y2="134" stroke="#f59e0b" stroke-width="1.2" marker-end="url(#arr-amber)"/>

    <!-- Domain 2: Corpus & Chunking -->
    <rect x="422" y="60" width="386" height="122" rx="9" fill="#0d1620" stroke="#1e3a5f" stroke-width="1.3"/>
    <text x="434" y="77" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#38bdf8">CORPUS &amp; CHUNKING  (docs: 4 · sections: 6 · chunks: 7 FKs)</text>
    ${tableCard(434, 86, 112, 'documents', '#38bdf8', '#0c4a6e', 'format, meta JSON')}
    ${tableCard(559, 86, 112, 'sections', '#38bdf8', '#0c4a6e', 'index, label, lines')}
    ${tableCard(684, 86, 112, 'chunks', '#38bdf8', '#0c4a6e', 'status, sha256, lines')}
    <line x1="546" y1="106" x2="558" y2="106" stroke="#38bdf8" stroke-width="1.3" marker-end="url(#arr-sky)"/>
    <line x1="671" y1="106" x2="683" y2="106" stroke="#38bdf8" stroke-width="1.3" marker-end="url(#arr-sky)"/>
    <text x="434" y="152" font-family="${MONO}" font-size="8.3" fill="#7dd3fc">Formats: .txt · .md · .jsonl · .json · .csv · .tsv · .html · .log</text>
    <text x="434" y="168" font-family="${SANS}" font-size="8.4" fill="#8b949e">Single files or recursive directories · idempotent chunk keys</text>
    <line x1="404" y1="106" x2="433" y2="106" stroke="#38bdf8" stroke-width="1.1" stroke-dasharray="3,2" marker-end="url(#arr-sky)"/>

    <!-- Domain 3: Ontology & Fusion -->
    <rect x="22" y="198" width="286" height="222" rx="9" fill="#13101e" stroke="#3b2663" stroke-width="1.3"/>
    <text x="34" y="216" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#a78bfa">ONTOLOGY &amp; FUSION  (7 FKs → versions)</text>
    ${tableCard(34, 226, 262, 'ontology_versions', '#a78bfa', '#4c1d95', 'base · induced · fused · patched (is_active=1)')}
    ${tableCard(34, 274, 126, 'entity_types', '#a78bfa', '#4c1d95', 'label, parent, status')}
    ${tableCard(170, 274, 126, 'relation_types', '#a78bfa', '#4c1d95', 'domain, range, inverse')}
    ${tableCard(34, 322, 126, 'event_types', '#a78bfa', '#4c1d95', 'triggers, roles JSON')}
    ${tableCard(170, 322, 126, 'ontology_patches', '#a78bfa', '#4c1d95', 'novel type/rel log')}
    ${tableCard(34, 370, 262, 'ontology_fusion_logs', '#a78bfa', '#4c1d95', '3 FKs (base/ind/fused) · lex · sem · struct · decision')}
    <line x1="97" y1="266" x2="97" y2="273" stroke="#a78bfa" stroke-width="1.1"/>
    <line x1="233" y1="266" x2="233" y2="273" stroke="#a78bfa" stroke-width="1.1"/>
    <line x1="165" y1="362" x2="165" y2="369" stroke="#a78bfa" stroke-width="1.2"/>

    <!-- Domain 4: Instance Knowledge Graph (8 tables, Hub = entities: 9 FKs) -->
    <rect x="322" y="198" width="486" height="222" rx="9" fill="#0c1815" stroke="#164538" stroke-width="1.3"/>
    <text x="334" y="216" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#34d399">INSTANCE KNOWLEDGE GRAPH  (Hub: entities = 9 FKs · events = 1 FK)</text>

    <rect x="492" y="286" width="146" height="46" rx="8" fill="#064e3b" stroke="#4ade80" stroke-width="2"/>
    <text x="565" y="306" text-anchor="middle" font-family="${MONO}" font-size="11.5" font-weight="800" fill="#f8fafc">entities</text>
    <text x="565" y="322" text-anchor="middle" font-family="${MONO}" font-size="8" fill="#86efac">type, subtype, props JSON</text>
    <path d="M 522 332 C 522 348, 608 348, 608 334" fill="none" stroke="#4ade80" stroke-width="1.3" stroke-dasharray="3,2" marker-end="url(#arr-green)"/>
    <text x="565" y="357" text-anchor="middle" font-family="${MONO}" font-size="7.2" fill="#86efac">self-FK: merged_into_id</text>

    ${tableCard(334, 228, 144, 'relations', '#34d399', '#064e3b', 'subj, obj (2 FKs) · epistemic')}
    ${tableCard(493, 228, 144, 'entity_aliases', '#34d399', '#064e3b', 'alias, kind (unrestricted)')}
    ${tableCard(652, 228, 144, 'entity_attributes', '#34d399', '#064e3b', 'key, val, num, unit, type')}

    ${tableCard(334, 289, 144, 'entity_merges', '#34d399', '#064e3b', 'src, tgt (2 FKs) · audit')}
    ${tableCard(652, 289, 144, 'provenance', '#34d399', '#064e3b', 'record_table/id, verified')}

    ${tableCard(334, 368, 224, 'events', '#34d399', '#064e3b', 'event_type, title, time, loc_id, epistemic, outcome')}
    ${tableCard(574, 368, 222, 'event_arguments', '#34d399', '#064e3b', 'event_id (FK), role, entity_id (FK), literal')}

    <line x1="448" y1="268" x2="508" y2="286" stroke="#34d399" stroke-width="1.2"/>
    <line x1="565" y1="268" x2="565" y2="286" stroke="#34d399" stroke-width="1.3"/>
    <line x1="680" y1="268" x2="622" y2="286" stroke="#34d399" stroke-width="1.2"/>
    <line x1="478" y1="309" x2="492" y2="309" stroke="#34d399" stroke-width="1.4"/>
    <line x1="448" y1="368" x2="506" y2="332" stroke="#34d399" stroke-width="1.1" stroke-dasharray="3,2"/>
    <line x1="640" y1="368" x2="612" y2="332" stroke="#34d399" stroke-width="1.1" stroke-dasharray="3,2"/>
    <line x1="558" y1="388" x2="573" y2="388" stroke="#34d399" stroke-width="1.4" marker-end="url(#arr-green)"/>

    <!-- Domain 5: FTS5 Virtual Tables -->
    <rect x="22" y="434" width="786" height="66" rx="9" fill="#12161d" stroke="#334155" stroke-width="1.3" stroke-dasharray="5,3"/>
    <text x="34" y="451" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#94a3b8">FTS5 FULL-TEXT SEARCH VIRTUAL TABLES  (Dotted manual sync inside SQLite transactions)</text>
    <rect x="34" y="460" width="176" height="28" rx="5" fill="#161b22" stroke="#64748b" stroke-width="1"/>
    <text x="122" y="478" text-anchor="middle" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">chunks_fts</text>
    <rect x="226" y="460" width="176" height="28" rx="5" fill="#161b22" stroke="#64748b" stroke-width="1"/>
    <text x="314" y="478" text-anchor="middle" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">entities_fts</text>
    <rect x="418" y="460" width="176" height="28" rx="5" fill="#161b22" stroke="#64748b" stroke-width="1"/>
    <text x="506" y="478" text-anchor="middle" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">events_fts</text>
    <rect x="610" y="460" width="184" height="28" rx="5" fill="#161b22" stroke="#64748b" stroke-width="1"/>
    <text x="702" y="478" text-anchor="middle" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">provenance_fts</text>

    <line x1="565" y1="420" x2="506" y2="434" stroke="#94a3b8" stroke-width="1.1" stroke-dasharray="2,3"/>
    <line x1="724" y1="329" x2="724" y2="434" stroke="#94a3b8" stroke-width="1.1" stroke-dasharray="2,3" opacity="0.45"/>

    <text x="24" y="512" font-family="${MONO}" font-size="8.6" fill="#8b949e">Legend:  ── Solid = ON DELETE CASCADE    - - Dashed = ON DELETE SET NULL    ··· Dotted = FTS5 sync    * Full column-level 40-FK SVG linked below</text>
  `;

  return wrapSvg(520, '', body);
}

// ---------------------------------------------------------------------------
// 5. Epistemic Integrity & Schema-Aware Q&A (830 x 355)
// ---------------------------------------------------------------------------
function buildEpistemicQueryFlow() {
  const tags = [
    { tag: 'observed_fact', color: '#4ade80', bg: '#0c1d17', text: 'Directly stated as true in source text (e.g., lab metric, API spec)' },
    { tag: 'reported_or_hearsay', color: '#38bdf8', bg: '#0c1926', text: 'Secondhand, attributed, rumored, or unverified claim' },
    { tag: 'contested_or_false', color: '#fb923c', bg: '#22150c', text: 'Disputed, retracted, deceptive, or contradicted statement' },
    { tag: 'hypothetical_or_planned', color: '#94a3b8', bg: '#151920', text: 'Proposed, conditional, or future plan not yet realized' },
  ];

  const tagCards = tags.map((t, i) => {
    const y = 98 + i * 48;
    return `
      <rect x="40" y="${y}" width="366" height="39" rx="6" fill="${t.bg}" stroke="${t.color}" stroke-width="1"/>
      <text x="50" y="${y + 16}" font-family="${MONO}" font-size="9.2" font-weight="700" fill="${t.color}">${esc(t.tag)}</text>
      <text x="50" y="${y + 31}" font-family="${SANS}" font-size="9.3" fill="#cbd5e1">${esc(t.text)}</text>
    `;
  }).join('');

  const tools = [
    'get_schema', 'search_entities', 'get_dossier', 'query_relations',
    'query_events', 'query_attributes', 'find_shortest_path', 'search_text',
  ];
  const toolPills = tools.map((name, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 456 + col * 172;
    const y = 174 + row * 21;
    return `
      <rect x="${x}" y="${y}" width="162" height="16.5" rx="4" fill="#0d1117" stroke="#30363d" stroke-width="0.9"/>
      <text x="${x + 81}" y="${y + 11}" text-anchor="middle" font-family="${MONO}" font-size="8.3" fill="#7dd3fc">${esc(name)}</text>
    `;
  }).join('');

  const body = `
    <text x="24" y="30" font-family="${SANS}" font-size="16" font-weight="700" fill="#f8fafc">Epistemic Integrity &amp; Schema-Aware Tool-Grounded Q&amp;A</text>
    <text x="24" y="47" font-family="${SANS}" font-size="10.2" fill="#8b949e">Every claim stores its truth status + verbatim line provenance; QA inspects the active schema dynamically with zero priors</text>

    <!-- Left Panel: Epistemic Statuses -->
    <rect x="24" y="64" width="398" height="270" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1.2"/>
    <text x="40" y="85" font-family="${SANS}" font-size="12" font-weight="700" fill="#34d399">4 Universal Epistemic Statuses (CHECK enum)</text>
    ${tagCards}
    <text x="40" y="310" font-family="${MONO}" font-size="8.8" fill="#86efac">✓ Every attribute, relation &amp; event links to provenance.quote + L###</text>

    <!-- Right Panel: Tool-Grounded Q&A Loop -->
    <rect x="438" y="64" width="368" height="270" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1.2"/>
    <text x="454" y="85" font-family="${SANS}" font-size="12" font-weight="700" fill="#38bdf8">Tool-Grounded Q&amp;A Loop  (no outside memory)</text>

    <rect x="456" y="96" width="332" height="26" rx="6" fill="#0c4a6e" stroke="#38bdf8" stroke-width="1.1"/>
    <text x="622" y="113" text-anchor="middle" font-family="${SANS}" font-size="10.2" font-weight="700" fill="#f8fafc">User Question  →  OpenAI-Compatible LLM</text>

    <line x1="622" y1="122" x2="622" y2="146" stroke="#38bdf8" stroke-width="1.5" marker-end="url(#arr-sky)"/>
    <text x="632" y="138" font-family="${MONO}" font-size="8.2" fill="#94a3b8">up to 10 steps + synthesis</text>

    <rect x="456" y="148" width="332" height="128" rx="7" fill="#11161d" stroke="#334155" stroke-width="1.1"/>
    <text x="622" y="166" text-anchor="middle" font-family="${SANS}" font-size="9.6" font-weight="700" fill="#cbd5e1">9 Read-Only SQLite Tools (SELECT / WITH only)</text>
    ${toolPills}
    <rect x="542" y="258" width="160" height="14" rx="3.5" fill="#0d1117" stroke="#30363d" stroke-width="0.9"/>
    <text x="622" y="268" text-anchor="middle" font-family="${MONO}" font-size="7.8" fill="#7dd3fc">run_readonly_sql</text>

    <line x1="540" y1="276" x2="540" y2="293" stroke="#34d399" stroke-width="1.4" marker-end="url(#arr-green)"/>
    <line x1="704" y1="276" x2="704" y2="293" stroke="#f59e0b" stroke-width="1.4" marker-end="url(#arr-amber)"/>

    <rect x="456" y="295" width="160" height="27" rx="6" fill="#0c1d17" stroke="#34d399" stroke-width="1.1"/>
    <text x="536" y="312" text-anchor="middle" font-family="${SANS}" font-size="9" font-weight="700" fill="#4ade80">Cited [SECTION, L###]</text>

    <rect x="628" y="295" width="160" height="27" rx="6" fill="#1f170c" stroke="#f59e0b" stroke-width="1.1"/>
    <text x="708" y="312" text-anchor="middle" font-family="${SANS}" font-size="9" font-weight="700" fill="#fcd34d">Not recorded (Guard)</text>
  `;

  return wrapSvg(355, '', body);
}

const files = [
  ['hero-banner.svg', buildHeroBanner()],
  ['scion-pipeline.svg', buildScionPipeline()],
  ['conservative-fusion.svg', buildConservativeFusion()],
  ['schema-architecture.svg', buildSchemaArchitecture()],
  ['epistemic-query-flow.svg', buildEpistemicQueryFlow()],
];

for (const [name, content] of files) {
  const dest = path.join(OUT_DIR, name);
  fs.writeFileSync(dest, content, 'utf8');
  console.log(`Wrote ${dest} (${content.length} bytes)`);
}
