<p align="center">
  <img src="docs/diagrams/hero-banner.svg" width="830" alt="Ontomatron — Zero-dependency auditable ontology induction, conservative fusion, and SQLite3 system of record">
</p>

**Ontomatron** turns long unstructured books into a strict, auditable, queryable **SQLite3 system of record** — with **zero npm dependencies** (`"dependencies": {}` on Node.js v24+ using built-in `node:sqlite`, `node:http`, `node:test`, `node:crypto`, and `fetch`).

It combines:
- **SCOPE & SCION (`arXiv:2607.21610`)** — evidence-linked candidate space mining (`full` mode with Hearst hypernyms & prototype clustering, or `lite` mode), contract-constrained ontology & event-schema induction with deterministic fallback, **three-gate conservative ontology fusion**, run manifests, controllability telemetry, and **4-metric SCOPE schema-graph evaluation** (*Literal*, *Fuzzy*, *Continuous* via exact Hungarian assignment, and *Graph* F1).
- **OntoCast-style Knowledge Graph & Provenance** — Gutenberg-aware chapter/paragraph chunking with exact 1-based line offsets, prefix-cache-friendly extraction, **smart-quote-normalized verbatim quote grounding**, **5 enforced epistemic statuses** (`observed_fact`, `hearsay`, `lie_or_disguise`, `superstition`, `plan_or_intent`), N-ary event arguments, a dedicated financial/bounty/estate ledger, and cross-chunk entity resolution that preserves disguises/aliases.

---

## Architecture Pipeline

<p align="center">
  <img src="docs/diagrams/scion-pipeline.svg" width="830" alt="Ontomatron 6-stage SCION and OntoCast pipeline diagram">
</p>

All LLM calls execute sequentially (friendly to single-GPU local servers such as [`strix-qwen4`](https://github.com/Nowayz/strix-qwen4)). During Stage 4 extraction, the `system` prompt holding the active `O_fusion` schema stays **byte-identical** across every chunk so local Radix Prefix Caching reuses it cleanly.

---

## Conservative Fusion & SCOPE Metrics

<p align="center">
  <img src="docs/diagrams/conservative-fusion.svg" width="830" alt="SCION three-gate conservative fusion and live SCOPE 4-metric evaluation">
</p>

Instead of silently overwriting a base ontology when an LLM proposes a conflicting edge, Stage 3 validates **lexical**, **semantic**, *and* **structural** compatibility (`domain`/`range` for relations, role signatures for events). Incompatible polysemous collisions (such as SCION Table 26's `treats(Drug→Disease)` vs `treats(Doctor→Patient)`) are preserved as `demoted_extension` with full conflict audit trails in `ontology_fusion_logs`.

---

## SQLite3 System-of-Record Architecture

<p align="center">
  <img src="docs/diagrams/schema-architecture.svg" width="830" alt="Ontomatron SQLite3 DDL architecture covering 21 tables, 4 FTS5 virtual tables, and 47 foreign keys">
</p>

<p align="center">
  <a href="docs/diagrams/ddl-erd-full.svg"><strong>Zoom into the full column-level 47-FK Graphviz ERD (SVG)</strong></a>
</p>

Rather than dumping unvalidated triples into a schemaless graph DB, Ontomatron uses SQLite3 as a **schema-governed hybrid property graph**:
- **Graph core:** `entities` (nodes) + `relations` (bidirectional indexed edges) + `entity_attributes` (properties).
- **Strict N-ary domain tables:** `events` + `event_arguments`, `ledger_entries` (5 FKs → `entities`), `entity_aliases` (disguises & false identities), `entity_merges` (immutable merge audit trail), and `provenance`.
- **Full-text search:** 4 FTS5 virtual tables (`chunks_fts`, `entities_fts`, `events_fts`, `provenance_fts`) synced inside SQLite transactions.

---

## Epistemic Integrity & Tool-Grounded Q&A

<p align="center">
  <img src="docs/diagrams/epistemic-query-flow.svg" width="830" alt="Enforced epistemic statuses, verbatim quote verification, and tool-grounded Mayor QA loop">
</p>

Every extracted fact is tagged with its truth status (`observed_fact`, `hearsay`, `lie_or_disguise`, `superstition`, or `plan_or_intent`) so lies and rumors are never silently blended with verified narrative facts.

---

## Benchmark Results: *Adventures of Huckleberry Finn* (`76-0.txt`)

Run end-to-end against local `strix-qwen4` (`qwen4-35b-a3b`, lossless `UD-Q8_K_XL`) with zero manual edits to the database:

| Metric | Result |
|---|---|
| Corpus parsed | **43 chapters**, **99 chunks**, **109,898 words** (exact 1-based line offsets, TOC deduplicated) |
| Chunk extraction status | **96 extracted**, **3 repaired**, **0 pending**, **0 fallbacks** |
| Active entities & aliases | **650 active entities** (**285 aliases/disguises**, **22 audited merges**) |
| Graph & domain records | **838 relations** · **497 attributes** · **468 events** (**1,756 args**) · **125 ledger entries** |
| Verbatim quote grounding | **3,174 / 3,342 (95.0%)** verified verbatim inside source chunks |
| Extraction controllability | **99 / 105 (94.3%)** parse & contract success · **31.1%** Radix Prefix Cache hit rate |
| SCION fusion (`O_fusion` vs `O_base`) | **35 merged**, **11 extensions**, **0 conflicts** |
| SCOPE self-eval | `LitF1=0.8696` · `FuzzyF1=0.8696` · `ContF1=0.8696` · **`GraphF1=0.8930`** |
| Mayor's Competency Benchmark | **15 / 15 PASS** (Q01–Q14 cited + Q15 honest out-of-record refusal) — [full report](docs/mayor_report.md) |

---

## Quick Start

Requires **Node.js >= 22.5** (tested on v24.22.3) and an OpenAI-compatible chat completions endpoint (defaults to local `strix-qwen4` at `http://127.0.0.1:8080/v1`, model `qwen4-35b-a3b`).

```bash
# 1. Run unit tests (zero external dependencies)
npm test

# 2. Download sample text (Project Gutenberg #76)
curl -fSL -o 76-0.txt https://www.gutenberg.org/files/76/76-0.txt

# 3. Run full pipeline: SCION induce -> resumable extract -> entity resolve
node bin/ontomatron.js run 76-0.txt --mode full
```

Or run each phase independently:

```bash
node bin/ontomatron.js induce 76-0.txt --mode full
node bin/ontomatron.js extract                       # resumable; optional --max-chapters N
node bin/ontomatron.js resolve                       # deterministic + LLM pair adjudication
```

## Querying, Exports & Explorer UI

```bash
# Inspect DB stats, ontology, dossiers, timeline, ledger, gazetteer, paths & FTS5 search
node bin/ontomatron.js status
node bin/ontomatron.js schema --stage fused
node bin/ontomatron.js entities --type Person --limit 30
node bin/ontomatron.js dossier "Huckleberry Finn"
node bin/ontomatron.js timeline --chapter 6
node bin/ontomatron.js ledger
node bin/ontomatron.js places
node bin/ontomatron.js path "Widow Douglas" "Aunt Sally Phelps"
node bin/ontomatron.js search "bounty"
node bin/ontomatron.js audit
node bin/ontomatron.js eval-scope --pred fused --gold base

# Tool-grounded Mayor Q&A + 15-check competency benchmark
node bin/ontomatron.js ask "What happened to the six thousand dollars?"
node bin/ontomatron.js mayor-bench --out data/mayor_report.md

# Interoperable exports (RDF Turtle, JSON-LD, SCOPE JSON)
node bin/ontomatron.js export --format turtle --out data/ontomatron.ttl
node bin/ontomatron.js export --format jsonld --out data/ontomatron.jsonld
node bin/ontomatron.js export --format scope  --out data/ontomatron_scope.json

# Launch zero-dep HTTP API + embedded Explorer UI (http://127.0.0.1:3030)
npm start
```

## Regenerating Diagrams

All README SVGs are generated cleanly at GitHub's desktop `.markdown-body` width (**`830px`** native `viewBox`):

```bash
npm run docs:svgs   # Regenerates all 5 calibrated 830px SVGs in docs/diagrams/
npm run docs:erd    # Regenerates full Graphviz DOT ERD from data/ontomatron.db
```

## Repository Layout

```text
bin/ontomatron.js            CLI entrypoint
scripts/build_readme_svgs.js Zero-dep 830px GitHub-calibrated SVG generator
scripts/render_ddl_erd.js    Live SQLite3 → Graphviz DOT ERD generator
src/config.js                Centralized config (env vars + CLI flags)
src/db/schema.sql            SQLite3 DDL (21 tables, 4 FTS5 indexes, 47 FKs)
src/db/store.js              Transactional store, FTS sync, merges, telemetry
src/ingest/chunker.js        Gutenberg-aware chapter/paragraph chunker
src/llm/client.js            OpenAI-compatible client + defensive JSON extractor
src/scion/                   Candidate mining, induction, conservative fusion, audit
src/scope/evaluator.js       Literal / Fuzzy / Continuous / Graph F1 evaluator
src/extract/                 Prefix-cache extractor + entity/disguise resolver
src/query/                   SQL/FTS5/BFS engine, Mayor Q&A tools, 15-check bench
src/export/exporters.js      RDF Turtle (.ttl), JSON-LD, and SCOPE exporters
src/server/http_server.js    Zero-dep HTTP API + embedded Explorer UI
docs/diagrams/               5 calibrated 830px SVGs + zoomable full 47-FK SVG
docs/mayor_report.md         Full 15/15 Mayor's Competency Benchmark transcript
test/                        Built-in node:test suite
```

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `ONTOMATRON_DB` | `./data/ontomatron.db` | SQLite database path |
| `ONTOMATRON_RUNS_DIR` | `./data/runs` | SCION run artifact directory |
| `ONTOMATRON_LLM_URL` | `http://127.0.0.1:8080/v1` | OpenAI-compatible base URL |
| `ONTOMATRON_MODEL` | `qwen4-35b-a3b` | Model ID |
| `ONTOMATRON_SCION_MODE` | `full` | `full` (clustered + Hearst) or `lite` |
| `ONTOMATRON_EXTRACT_EFFORT` | `off` | Reasoning effort for chunk extraction |
| `ONTOMATRON_SCHEMA_EFFORT` | `low` | Reasoning effort for SCION induction |
| `ONTOMATRON_QA_EFFORT` | `low` | Reasoning effort for Mayor Q&A |
| `ONTOMATRON_PORT` | `3030` | HTTP server port |

## License

[MIT](LICENSE)
