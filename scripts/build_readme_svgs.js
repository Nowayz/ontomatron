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
    <marker id="arr-red" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#f87171"/>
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
    { val: '0 npm deps', lbl: 'Pure Node.js v24 + node:sqlite', color: '#38bdf8' },
    { val: '21 Tables · 47 FKs', lbl: 'Strict DDL + 4 FTS5 Indexes', color: '#34d399' },
    { val: '95.0% Grounded', lbl: '3,174 / 3,342 verbatim quotes', color: '#f59e0b' },
    { val: '0.893 Graph F1', lbl: 'SCOPE 4-metric self-eval', color: '#a78bfa' },
    { val: '15 / 15 PASS', lbl: "Mayor's competency bench", color: '#4ade80' },
  ];

  const pillW = 148;
  const pillGap = 11;
  const startX = 24;
  const pillXml = pills.map((p, i) => {
    const x = startX + i * (pillW + pillGap);
    return `
      <rect x="${x}" y="128" width="${pillW}" height="52" rx="8" fill="#161b22" stroke="#30363d" stroke-width="1"/>
      <rect x="${x}" y="128" width="${pillW}" height="3" rx="1.5" fill="${p.color}"/>
      <text x="${x + pillW / 2}" y="151" text-anchor="middle" font-family="${SANS}" font-size="13.5" font-weight="700" fill="${p.color}">${esc(p.val)}</text>
      <text x="${x + pillW / 2}" y="168" text-anchor="middle" font-family="${SANS}" font-size="9.5" fill="#8b949e">${esc(p.lbl)}</text>
    `;
  }).join('');

  const body = `
    <rect x="1.5" y="1.5" width="827" height="197" rx="11" fill="url(#hero-bg)"/>
    <rect x="1.5" y="1.5" width="827" height="197" rx="11" fill="url(#glow-l)"/>
    <rect x="1.5" y="1.5" width="827" height="197" rx="11" fill="url(#glow-r)"/>
    <rect x="24" y="24" width="6" height="80" rx="3" fill="url(#accent-bar)"/>

    <!-- Subtle decorative node-graph mark on right -->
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
    <text x="44" y="83" font-family="${SANS}" font-size="13.5" font-weight="500" fill="#cbd5e1">Auditable Ontology Induction, Conservative Fusion &amp; SQLite3 System of Record</text>
    <text x="44" y="103" font-family="${MONO}" font-size="10.5" fill="#8b949e">SCOPE &amp; SCION (arXiv:2607.21610)  ·  OntoCast Provenance  ·  Zero-Dep Node.js v24 + Built-in FTS5</text>

    ${pillXml}
  `;

  return wrapSvg(200, defs, body);
}

// ---------------------------------------------------------------------------
// 2. End-to-End SCION Pipeline (830 x 440)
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
      `<text x="${x + 14}" y="${y + 56 + idx * 16}" font-family="${SANS}" font-size="10.2" fill="#cbd5e1">${esc(l)}</text>`
    ).join('');
    return `
      <rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="9" fill="#161b22" stroke="${accent}" stroke-width="1.4"/>
      <path d="M ${x + 9} ${y} H ${x + boxW - 9} Q ${x + boxW} ${y} ${x + boxW} ${y + 9} V ${y + 34} H ${x} V ${y + 9} Q ${x} ${y} ${x + 9} ${y} Z" fill="${hdrBg}"/>
      <circle cx="${x + 20}" cy="${y + 17}" r="10" fill="${accent}"/>
      <text x="${x + 20}" y="${y + 21}" text-anchor="middle" font-family="${SANS}" font-size="11" font-weight="800" fill="#0d1117">${num}</text>
      <text x="${x + 37}" y="${y + 21}" font-family="${SANS}" font-size="12" font-weight="700" fill="#f8fafc">${esc(title)}</text>
      ${tLines}
      <rect x="${x + 12}" y="${y + boxH - 25}" width="${boxW - 24}" height="17" rx="4" fill="#0d1117" stroke="#30363d" stroke-width="0.9"/>
      <text x="${x + boxW / 2}" y="${y + boxH - 13.5}" text-anchor="middle" font-family="${MONO}" font-size="8.8" fill="${accent}">${esc(tag)}</text>
    `;
  }

  const body = `
    <text x="26" y="30" font-family="${SANS}" font-size="16" font-weight="700" fill="#f8fafc">End-to-End Pipeline: SCION Induction + OntoCast-Style Extraction</text>
    <text x="26" y="47" font-family="${SANS}" font-size="10.5" fill="#8b949e">Two-phase architecture calibrated for local OpenAI-compatible LLMs (sequential execution, Radix Prefix Cache reuse)</text>

    <!-- Row 1 -->
    ${stageBox(x0, y1, '1', 'Structural Chunker', '#38bdf8', '#0c4a6e', [
      '• Strips Gutenberg boilerplate & TOC',
      '• Preserves 1-based line/char offsets',
      '• Paragraph-aligned SHA-256 chunks',
    ], '43 chapters · 99 chunks · 109.9k w')}

    ${stageBox(x0 + boxW + gapX, y1, '2', 'Candidate & Induction', '#f59e0b', '#78350f', [
      '• Mines Hearst, verb & event triggers',
      '• Full (clustered) or lite package',
      '• Strict JSON contract + fallback',
    ], '45 ent · 29 rel · 11 evt cands')}

    ${stageBox(x0 + 2 * (boxW + gapX), y1, '3', 'Conservative Fusion', '#a78bfa', '#4c1d95', [
      '• Aligns O_induced onto O_base',
      '• Lexical + semantic + structural gate',
      '• Demotes domain/range conflicts',
    ], '35 merged · 11 ext · 0 conflicts')}

    <!-- Row 1 connectors -->
    <line x1="${x0 + boxW}" y1="${y1 + 64}" x2="${x0 + boxW + gapX - 2}" y2="${y1 + 64}" stroke="#38bdf8" stroke-width="2" marker-end="url(#arr-sky)"/>
    <line x1="${x0 + 2 * boxW + gapX}" y1="${y1 + 64}" x2="${x0 + 2 * (boxW + gapX) - 2}" y2="${y1 + 64}" stroke="#f59e0b" stroke-width="2" marker-end="url(#arr-amber)"/>

    <!-- Step-down connector from Stage 3 to Stage 4 -->
    <path d="M ${x0 + 2 * (boxW + gapX) + boxW / 2} ${y1 + boxH} V ${y1 + boxH + 18} H ${x0 + boxW / 2} V ${y2 - 3}" fill="none" stroke="#a78bfa" stroke-width="2" stroke-dasharray="6,4" marker-end="url(#arr-purple)"/>
    <rect x="330" y="${y1 + boxH + 7}" width="170" height="20" rx="10" fill="#13101e" stroke="#a78bfa" stroke-width="1"/>
    <text x="415" y="${y1 + boxH + 20.5}" text-anchor="middle" font-family="${MONO}" font-size="9" font-weight="600" fill="#c4b5fd">Active O_fusion schema</text>

    <!-- Row 2 -->
    ${stageBox(x0, y2, '4', 'Prefix-Cache Extract', '#34d399', '#064e3b', [
      '• Byte-stable system prompt (cache)',
      '• Entities, disguises, events, ledger',
      '• Verbatim quote → line grounding',
    ], '96 extracted · 3 repaired · 0 fail')}

    ${stageBox(x0 + boxW + gapX, y2, '5', 'Entity Resolution', '#34d399', '#064e3b', [
      '• Deterministic + LLM pair judge',
      '• Atomic FK re-pointing in SQLite tx',
      '• Keeps disguises as AliasOrPersona',
    ], '650 active · 285 aliases · 22 merges')}

    ${stageBox(x0 + 2 * (boxW + gapX), y2, '6', 'Query, Bench & Export', '#38bdf8', '#0c4a6e', [
      '• FTS5 + BFS shortest path + Explorer',
      '• 8 read-only SQL tools for Mayor QA',
      '• Turtle (.ttl), JSON-LD & SCOPE JSON',
    ], '15/15 bench · 95.0% quote verified')}

    <!-- Row 2 connectors -->
    <line x1="${x0 + boxW}" y1="${y2 + 64}" x2="${x0 + boxW + gapX - 2}" y2="${y2 + 64}" stroke="#34d399" stroke-width="2" marker-end="url(#arr-green)"/>
    <line x1="${x0 + 2 * boxW + gapX}" y1="${y2 + 64}" x2="${x0 + 2 * (boxW + gapX) - 2}" y2="${y2 + 64}" stroke="#34d399" stroke-width="2" marker-end="url(#arr-green)"/>

    <!-- Audit strip -->
    <rect x="26" y="378" width="778" height="42" rx="8" fill="#11161d" stroke="#523814" stroke-width="1.2" stroke-dasharray="5,3"/>
    <text x="42" y="396" font-family="${SANS}" font-size="10.5" font-weight="700" fill="#f59e0b">AUDITABLE RUN TRAIL (SCION ARTIFACTS &amp; TELEMETRY)</text>
    <text x="42" y="411" font-family="${MONO}" font-size="9" fill="#94a3b8">run_manifest.json  ·  candidate_package.json  ·  controllability_stats.json  ·  fusion_audit.json  ·  scope_self_eval.json  ·  llm_attempts</text>

    <!-- Dotted taps into audit strip -->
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
    { name: 'Literal F1', sub: 'Exact edge set match', score: 0.8696, color: '#38bdf8' },
    { name: 'Fuzzy F1 (τ = 0.75)', sub: 'Min(s, p, o) similarity threshold', score: 0.8696, color: '#f59e0b' },
    { name: 'Continuous F1', sub: 'Exact Hungarian assignment', score: 0.8696, color: '#a78bfa' },
    { name: 'Graph F1', sub: '2-hop smooth + Hungarian', score: 0.8930, color: '#34d399' },
  ];

  const barW = 285;
  const metricsXml = metrics.map((m, i) => {
    const y = 100 + i * 48;
    const fillW = Math.round(barW * m.score);
    return `
      <text x="506" y="${y}" font-family="${SANS}" font-size="11" font-weight="700" fill="#e2e8f0">${esc(m.name)}</text>
      <text x="${506 + barW}" y="${y}" text-anchor="end" font-family="${MONO}" font-size="11.5" font-weight="700" fill="${m.color}">${m.score.toFixed(4)}</text>
      <text x="506" y="${y + 13}" font-family="${SANS}" font-size="9" fill="#8b949e">${esc(m.sub)}</text>
      <rect x="506" y="${y + 19}" width="${barW}" height="10" rx="5" fill="#0d1117" stroke="#30363d" stroke-width="0.9"/>
      <rect x="506" y="${y + 19}" width="${fillW}" height="10" rx="5" fill="${m.color}"/>
    `;
  }).join('');

  const body = `
    <text x="26" y="30" font-family="${SANS}" font-size="16" font-weight="700" fill="#f8fafc">SCION Conservative Fusion &amp; SCOPE Schema-Graph Metrics</text>
    <text x="26" y="47" font-family="${SANS}" font-size="10.5" fill="#8b949e">Three-gate alignment prevents polysemy corruption by demoting structurally incompatible matches instead of merging them</text>

    <!-- Left Panel: 3-Gate Conservative Fusion -->
    <rect x="24" y="64" width="448" height="244" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1.2"/>
    <text x="40" y="86" font-family="${SANS}" font-size="12" font-weight="700" fill="#a78bfa">3-Gate Fusion Check  (O_induced vs O_base)</text>

    <!-- Gates -->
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

    <!-- Example 1: MERGED -->
    <rect x="40" y="170" width="416" height="54" rx="7" fill="#0c1d17" stroke="#34d399" stroke-width="1.2"/>
    <rect x="52" y="182" width="70" height="19" rx="4" fill="#064e3b"/>
    <text x="87" y="195" text-anchor="middle" font-family="${MONO}" font-size="9" font-weight="700" fill="#4ade80">MERGED</text>
    <text x="132" y="195" font-family="${MONO}" font-size="9.5" fill="#e2e8f0">place_of_birth(Person → Location)</text>
    <text x="52" y="213" font-family="${SANS}" font-size="9.5" fill="#86efac">✓ All 3 gates pass — folded into O_base with provenance preserved.</text>

    <!-- Example 2: DEMOTED -->
    <rect x="40" y="236" width="416" height="58" rx="7" fill="#211216" stroke="#f87171" stroke-width="1.2"/>
    <rect x="52" y="248" width="70" height="19" rx="4" fill="#7f1d1d"/>
    <text x="87" y="261" text-anchor="middle" font-family="${MONO}" font-size="9" font-weight="700" fill="#fca5a5">DEMOTED</text>
    <text x="132" y="261" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">treats(Drug→Disease) vs (Doctor→Patient)</text>
    <text x="52" y="280" font-family="${SANS}" font-size="9.5" fill="#fca5a5">✕ domain_range_incompatible → saved as demoted_extension (SCION Table 26).</text>

    <!-- Right Panel: SCOPE Self-Eval -->
    <rect x="488" y="64" width="318" height="244" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1.2"/>
    <text x="506" y="86" font-family="${SANS}" font-size="12" font-weight="700" fill="#38bdf8">SCOPE Self-Eval (Huck Finn Run)</text>
    ${metricsXml}
    <line x1="506" y1="286" x2="790" y2="286" stroke="#30363d" stroke-width="1"/>
    <text x="506" y="300" font-family="${MONO}" font-size="9" fill="#94a3b8">35 merged  ·  11 extensions  ·  0 conflicts</text>
  `;

  return wrapSvg(330, '', body);
}

// ---------------------------------------------------------------------------
// 4. SQLite3 Schema Architecture (830 x 540)
// ---------------------------------------------------------------------------
function buildSchemaArchitecture() {
  function tableCard(x, y, w, name, count, accent, hdrBg, sub) {
    return `
      <rect x="${x}" y="${y}" width="${w}" height="40" rx="6" fill="#161b22" stroke="${accent}" stroke-width="1.15"/>
      <path d="M ${x + 6} ${y} H ${x + w - 6} Q ${x + w} ${y} ${x + w} ${y + 6} V ${y + 20} H ${x} V ${y + 6} Q ${x} ${y} ${x + 6} ${y} Z" fill="${hdrBg}"/>
      <text x="${x + 7}" y="${y + 13.5}" font-family="${MONO}" font-size="8.6" font-weight="700" fill="#f8fafc">${esc(name)}</text>
      <text x="${x + w - 6}" y="${y + 13.5}" text-anchor="end" font-family="${MONO}" font-size="8" fill="${accent}">${esc(count)}</text>
      <text x="${x + 7}" y="${y + 33}" font-family="${SANS}" font-size="8.2" fill="#94a3b8">${esc(sub)}</text>
    `;
  }

  const body = `
    <text x="24" y="28" font-family="${SANS}" font-size="16" font-weight="700" fill="#f8fafc">SQLite3 System-of-Record Architecture  (21 Tables · 4 FTS5 · 47 FKs)</text>
    <text x="24" y="45" font-family="${SANS}" font-size="10.2" fill="#8b949e">Hybrid property-graph core (entities + relations + attributes) paired with strict N-ary domain tables &amp; SCION audit logs</text>

    <!-- Domain 1: SCION Audit (Top Left) -->
    <rect x="22" y="60" width="382" height="122" rx="9" fill="#17130c" stroke="#523814" stroke-width="1.3"/>
    <text x="34" y="77" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#f59e0b">SCION RUN &amp; CONTROLLABILITY AUDIT  (6 incoming FKs → runs)</text>
    ${tableCard(34, 86, 174, 'runs', '4', '#f59e0b', '#78350f', 'id (PK), command, mode, model')}
    ${tableCard(220, 86, 172, 'llm_attempts', '115', '#f59e0b', '#78350f', 'parse_ok, fallback, cache, ms')}
    ${tableCard(127, 134, 178, 'candidate_packages', '1', '#f59e0b', '#78350f', 'run_id, document_id, pkg JSON')}
    <line x1="208" y1="106" x2="219" y2="106" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="3,2" marker-end="url(#arr-amber)"/>
    <line x1="121" y1="126" x2="170" y2="134" stroke="#f59e0b" stroke-width="1.2" marker-end="url(#arr-amber)"/>

    <!-- Domain 2: Corpus & Chunking (Top Right) -->
    <rect x="422" y="60" width="386" height="122" rx="9" fill="#0d1620" stroke="#1e3a5f" stroke-width="1.3"/>
    <text x="434" y="77" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#38bdf8">CORPUS &amp; CHUNKING  (docs: 4 FKs · chapters: 7 · chunks: 8)</text>
    ${tableCard(434, 86, 112, 'documents', '1', '#38bdf8', '#0c4a6e', 'title, author, sha256')}
    ${tableCard(559, 86, 112, 'chapters', '43', '#38bdf8', '#0c4a6e', 'index, label, lines')}
    ${tableCard(684, 86, 112, 'chunks', '99', '#38bdf8', '#0c4a6e', 'status, sha256, lines')}
    <line x1="546" y1="106" x2="558" y2="106" stroke="#38bdf8" stroke-width="1.3" marker-end="url(#arr-sky)"/>
    <line x1="671" y1="106" x2="683" y2="106" stroke="#38bdf8" stroke-width="1.3" marker-end="url(#arr-sky)"/>
    <text x="434" y="152" font-family="${MONO}" font-size="8.2" fill="#7dd3fc">Resumable key: ch01_p01 … ch43_p01 (1-based line offsets)</text>
    <text x="434" y="168" font-family="${SANS}" font-size="8.4" fill="#8b949e">Cross-domain FKs: runs &amp; candidate_packages → documents.id</text>
    <line x1="404" y1="106" x2="433" y2="106" stroke="#38bdf8" stroke-width="1.1" stroke-dasharray="3,2" marker-end="url(#arr-sky)"/>

    <!-- Domain 3: Governed Ontology & Fusion (Mid Left) -->
    <rect x="22" y="198" width="286" height="238" rx="9" fill="#13101e" stroke="#3b2663" stroke-width="1.3"/>
    <text x="34" y="216" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#a78bfa">ONTOLOGY &amp; FUSION  (7 FKs → versions)</text>
    ${tableCard(34, 226, 262, 'ontology_versions', '3 rows', '#a78bfa', '#4c1d95', 'base · induced · fused (is_active=1)')}
    ${tableCard(34, 276, 126, 'entity_types', '40', '#a78bfa', '#4c1d95', 'label, parent, status')}
    ${tableCard(170, 276, 126, 'relation_types', '80', '#a78bfa', '#4c1d95', 'domain, range, inverse')}
    ${tableCard(34, 326, 126, 'event_types', '29', '#a78bfa', '#4c1d95', 'triggers, roles JSON')}
    ${tableCard(170, 326, 126, 'ontology_patches', '46', '#a78bfa', '#4c1d95', 'proposed patch log')}
    ${tableCard(34, 378, 262, 'ontology_fusion_logs', '46 rows', '#a78bfa', '#4c1d95', '3 FKs (base/ind/fused) · lex · sem · struct · decision')}
    <line x1="97" y1="266" x2="97" y2="275" stroke="#a78bfa" stroke-width="1.1"/>
    <line x1="233" y1="266" x2="233" y2="275" stroke="#a78bfa" stroke-width="1.1"/>
    <line x1="165" y1="366" x2="165" y2="377" stroke="#a78bfa" stroke-width="1.2"/>

    <!-- Domain 4: Instance Knowledge Graph (Mid/Right) -->
    <rect x="322" y="198" width="486" height="238" rx="9" fill="#0c1815" stroke="#164538" stroke-width="1.3"/>
    <text x="334" y="216" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#34d399">INSTANCE KNOWLEDGE GRAPH  (Hub: entities = 14 incoming FKs)</text>

    <!-- Central hub: entities -->
    <rect x="490" y="292" width="150" height="48" rx="8" fill="#064e3b" stroke="#4ade80" stroke-width="2"/>
    <text x="565" y="312" text-anchor="middle" font-family="${MONO}" font-size="11.5" font-weight="800" fill="#f8fafc">entities (672)</text>
    <text x="565" y="328" text-anchor="middle" font-family="${MONO}" font-size="8.2" fill="#86efac">650 active · 22 merged</text>
    <!-- Self-loop cleanly along bottom edge of entities -->
    <path d="M 520 340 C 520 356, 610 356, 610 342" fill="none" stroke="#4ade80" stroke-width="1.3" stroke-dasharray="3,2" marker-end="url(#arr-green)"/>
    <text x="565" y="365" text-anchor="middle" font-family="${MONO}" font-size="7.2" fill="#86efac">self-FK: merged_into_id</text>

    <!-- Surrounding KG tables -->
    ${tableCard(334, 228, 144, 'relations', '838', '#34d399', '#064e3b', 'subj, obj (2 FKs) · epistemic')}
    ${tableCard(493, 228, 144, 'entity_aliases', '285', '#34d399', '#064e3b', 'disguise, nickname, kind')}
    ${tableCard(652, 228, 144, 'entity_attributes', '497', '#34d399', '#064e3b', 'key, value, numeric_value')}

    ${tableCard(334, 296, 144, 'ledger_entries', '125', '#34d399', '#064e3b', '5 FKs → entities · amount')}
    ${tableCard(652, 296, 144, 'entity_merges', '22', '#34d399', '#064e3b', 'src, tgt (2 FKs) · audit')}

    ${tableCard(334, 380, 144, 'events', '468', '#34d399', '#064e3b', 'type, time, loc_id, epistemic')}
    ${tableCard(493, 380, 144, 'event_arguments', '1,756', '#34d399', '#064e3b', 'event_id, role, entity_id')}
    ${tableCard(652, 380, 144, 'provenance', '3,342', '#34d399', '#064e3b', 'record_table/id, verified')}

    <!-- Hub connectors -->
    <line x1="448" y1="268" x2="508" y2="292" stroke="#34d399" stroke-width="1.2"/>
    <line x1="565" y1="268" x2="565" y2="292" stroke="#34d399" stroke-width="1.3"/>
    <line x1="680" y1="268" x2="622" y2="292" stroke="#34d399" stroke-width="1.2"/>
    <line x1="478" y1="316" x2="490" y2="316" stroke="#34d399" stroke-width="1.8"/>
    <line x1="640" y1="316" x2="652" y2="316" stroke="#34d399" stroke-width="1.3"/>
    <line x1="440" y1="380" x2="504" y2="340" stroke="#34d399" stroke-width="1.1" stroke-dasharray="3,2"/>
    <line x1="600" y1="380" x2="600" y2="353" stroke="#34d399" stroke-width="1.1" stroke-dasharray="3,2"/>
    <line x1="478" y1="400" x2="492" y2="400" stroke="#34d399" stroke-width="1.4" marker-end="url(#arr-green)"/>

    <!-- Domain 5: FTS5 Virtual Tables (Bottom) -->
    <rect x="22" y="452" width="786" height="68" rx="9" fill="#12161d" stroke="#334155" stroke-width="1.3" stroke-dasharray="5,3"/>
    <text x="34" y="469" font-family="${SANS}" font-size="9.5" font-weight="700" fill="#94a3b8">FTS5 FULL-TEXT SEARCH VIRTUAL TABLES  (Dotted manual sync inside SQLite transactions)</text>
    <rect x="34" y="478" width="176" height="30" rx="5" fill="#161b22" stroke="#64748b" stroke-width="1"/>
    <text x="122" y="497" text-anchor="middle" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">chunks_fts  (99 rows)</text>
    <rect x="226" y="478" width="176" height="30" rx="5" fill="#161b22" stroke="#64748b" stroke-width="1"/>
    <text x="314" y="497" text-anchor="middle" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">entities_fts  (650 rows)</text>
    <rect x="418" y="478" width="176" height="30" rx="5" fill="#161b22" stroke="#64748b" stroke-width="1"/>
    <text x="506" y="497" text-anchor="middle" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">events_fts  (468 rows)</text>
    <rect x="610" y="478" width="184" height="30" rx="5" fill="#161b22" stroke="#64748b" stroke-width="1"/>
    <text x="702" y="497" text-anchor="middle" font-family="${MONO}" font-size="9.2" fill="#e2e8f0">provenance_fts  (3,342 rows)</text>

    <!-- Dotted sync indicators -->
    <line x1="565" y1="436" x2="506" y2="452" stroke="#94a3b8" stroke-width="1.1" stroke-dasharray="2,3"/>
    <line x1="724" y1="416" x2="702" y2="452" stroke="#94a3b8" stroke-width="1.1" stroke-dasharray="2,3"/>

    <!-- Footer legend -->
    <text x="24" y="532" font-family="${MONO}" font-size="8.6" fill="#8b949e">Legend:  ── Solid = ON DELETE CASCADE    - - Dashed = ON DELETE SET NULL    ··· Dotted = FTS5 sync    * Full column-level 47-FK SVG linked below</text>
  `;

  return wrapSvg(540, '', body);
}

// ---------------------------------------------------------------------------
// 5. Epistemic Integrity & Tool-Grounded Mayor Q&A (830 x 355)
// ---------------------------------------------------------------------------
function buildEpistemicQueryFlow() {
  const tags = [
    { tag: 'observed_fact', color: '#4ade80', bg: '#0c1d17', text: 'Widow Douglas —guardian_of→ Huck  [CH I, L406]' },
    { tag: 'lie_or_disguise', color: '#fb923c', bg: '#22150c', text: 'Huck —uses_alias→ Sarah Williams  [CH XI, L2435]' },
    { tag: 'hearsay', color: '#38bdf8', bg: '#0c1926', text: 'Pap —enemy_of→ Huck ("killed his boy")  [CH XI, L2502]' },
    { tag: 'superstition', color: '#c084fc', bg: '#191124', text: "Jim's hairball omens & witch charms  [CH IV, L994]" },
    { tag: 'plan_or_intent', color: '#94a3b8', bg: '#151920', text: 'Aunt Sally plans to adopt Huck  [CH LAST, L11963]' },
  ];

  const tagCards = tags.map((t, i) => {
    const y = 96 + i * 38;
    return `
      <rect x="40" y="${y}" width="366" height="31" rx="6" fill="${t.bg}" stroke="${t.color}" stroke-width="1"/>
      <text x="50" y="${y + 19}" font-family="${MONO}" font-size="8.8" font-weight="700" fill="${t.color}">${esc(t.tag)}</text>
      <text x="150" y="${y + 19}" font-family="${SANS}" font-size="9.2" fill="#e2e8f0">${esc(t.text)}</text>
    `;
  }).join('');

  const tools = [
    'search_entities', 'get_dossier', 'query_events', 'query_ledger',
    'get_gazetteer', 'find_shortest_path', 'search_text', 'run_readonly_sql',
  ];
  const toolPills = tools.map((name, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 456 + col * 172;
    const y = 178 + row * 23;
    return `
      <rect x="${x}" y="${y}" width="162" height="18" rx="4" fill="#0d1117" stroke="#30363d" stroke-width="0.9"/>
      <text x="${x + 81}" y="${y + 12}" text-anchor="middle" font-family="${MONO}" font-size="8.5" fill="#7dd3fc">${esc(name)}</text>
    `;
  }).join('');

  const body = `
    <text x="24" y="30" font-family="${SANS}" font-size="16" font-weight="700" fill="#f8fafc">Epistemic Integrity &amp; Tool-Grounded Q&amp;A ("Mayor's Archivist")</text>
    <text x="24" y="47" font-family="${SANS}" font-size="10.2" fill="#8b949e">Every fact carries its truth status + verbatim line citation; the Q&amp;A agent answers strictly from read-only SQLite tool calls</text>

    <!-- Left Panel: Epistemic Statuses -->
    <rect x="24" y="64" width="398" height="270" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1.2"/>
    <text x="40" y="85" font-family="${SANS}" font-size="12" font-weight="700" fill="#34d399">5 Enforced Epistemic Statuses (CHECK enum)</text>
    ${tagCards}

    <!-- Verbatim Grounding Bar -->
    <text x="40" y="302" font-family="${SANS}" font-size="10" font-weight="700" fill="#cbd5e1">Verbatim Quote Verification</text>
    <text x="406" y="302" text-anchor="end" font-family="${MONO}" font-size="10" font-weight="700" fill="#4ade80">95.0% (3,174 / 3,342)</text>
    <rect x="40" y="309" width="366" height="10" rx="5" fill="#0d1117" stroke="#30363d" stroke-width="0.9"/>
    <rect x="40" y="309" width="348" height="10" rx="5" fill="#34d399"/>

    <!-- Right Panel: Mayor Q&A Loop -->
    <rect x="438" y="64" width="368" height="270" rx="10" fill="#161b22" stroke="#30363d" stroke-width="1.2"/>
    <text x="454" y="85" font-family="${SANS}" font-size="12" font-weight="700" fill="#38bdf8">Tool-Grounded Q&amp;A Loop  (no outside memory)</text>

    <rect x="456" y="96" width="332" height="26" rx="6" fill="#0c4a6e" stroke="#38bdf8" stroke-width="1.1"/>
    <text x="622" y="113" text-anchor="middle" font-family="${SANS}" font-size="10.2" font-weight="700" fill="#f8fafc">Mayor Question  →  Local LLM (strix-qwen4)</text>

    <line x1="622" y1="122" x2="622" y2="146" stroke="#38bdf8" stroke-width="1.5" marker-end="url(#arr-sky)"/>
    <text x="632" y="138" font-family="${MONO}" font-size="8.2" fill="#94a3b8">up to 10 steps + synthesis</text>

    <rect x="456" y="148" width="332" height="126" rx="7" fill="#11161d" stroke="#334155" stroke-width="1.1"/>
    <text x="622" y="167" text-anchor="middle" font-family="${SANS}" font-size="9.8" font-weight="700" fill="#cbd5e1">8 Read-Only SQLite Tools (SELECT / WITH only)</text>
    ${toolPills}

    <line x1="540" y1="274" x2="540" y2="292" stroke="#34d399" stroke-width="1.4" marker-end="url(#arr-green)"/>
    <line x1="704" y1="274" x2="704" y2="292" stroke="#f59e0b" stroke-width="1.4" marker-end="url(#arr-amber)"/>

    <rect x="456" y="294" width="160" height="28" rx="6" fill="#0c1d17" stroke="#34d399" stroke-width="1.1"/>
    <text x="536" y="311" text-anchor="middle" font-family="${SANS}" font-size="9" font-weight="700" fill="#4ade80">Cited [CH X, L###]  (Q01–14)</text>

    <rect x="628" y="294" width="160" height="28" rx="6" fill="#1f170c" stroke="#f59e0b" stroke-width="1.1"/>
    <text x="708" y="311" text-anchor="middle" font-family="${SANS}" font-size="9" font-weight="700" fill="#fcd34d">Not recorded  (Q15 Guard)</text>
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
