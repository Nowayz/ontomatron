<p align="center">
  <img src="docs/diagrams/hero-banner.svg" width="830" alt="Ontomatron — Domain-agnostic ontology induction, optional fusion, and SQLite3 knowledge graph">
</p>

**Ontomatron** turns *any* unstructured, hybrid, or structured corpus (`.txt`, `.md`, `.markdown`, `.jsonl`, `.ndjson`, `.json`, `.csv`, `.tsv`, `.html`, `.htm`, `.yaml`, `.yml`, `.toml`, `.ini`, `.xml`, `.log`, or recursive directories) into a strict, auditable, queryable **SQLite3 knowledge graph** — with **zero npm dependencies** (`"dependencies": {}` on Node.js v24+ using built-in `node:sqlite`, `node:http`, `node:test`, `node:crypto`, and `fetch`).

Unlike fixed-template extractors, Ontomatron makes **no prior assumptions about your domain or schema shape**:
- **SCOPE & SCION (`arXiv:2607.21610`)** — mines candidate entities, predicates, and event nominalizations purely from the corpus (`full` mode with Hearst hypernyms & semantic clustering, or `lite` mode); induces `O_induced` under strict JSON contracts with deterministic fallback; **optionally** fuses `O_induced ⊕ O_base` using three-gate conservative checks when `--base-ontology` is passed; and evaluates any two schemas with **Literal**, **Fuzzy**, **Continuous** (exact Hungarian assignment), and **Graph** F1.
- **OntoCast-style Knowledge Graph & Provenance** — format-agnostic sectioning & chunking with exact 1-based line offsets, prefix-cache-friendly extraction, **smart-quote-normalized verbatim quote grounding**, **4 universal epistemic statuses** (`observed_fact`, `reported_or_hearsay`, `contested_or_false`, `hypothetical_or_planned`), N-ary event arguments, structured quantitative/qualitative attributes, proposed schema patch logging, and cross-chunk entity resolution preserving alternate labels and acronyms.

---

## Universal Pipeline

<p align="center">
  <img src="docs/diagrams/scion-pipeline.svg" width="830" alt="Ontomatron universal 6-stage SCION and OntoCast pipeline">
</p>

By default, `ontomatron induce <path>` runs **zero-prior induction** (`O_induced` comes strictly from the corpus text and activates directly). When aligning against an existing vocabulary (`.json` or `.ttl`), pass `--base-ontology <file>` to enable Stage 3 conservative fusion.

---

## Optional Conservative Fusion & SCOPE Metrics

<p align="center">
  <img src="docs/diagrams/conservative-fusion.svg" width="830" alt="Optional SCION three-gate conservative fusion and SCOPE 4-metric schema evaluation">
</p>

Instead of silently overwriting a base ontology when an LLM proposes a colliding term, Stage 3 validates **lexical**, **semantic**, *and* **structural** compatibility (`domain`/`range` for relations, role signatures for events). Incompatible polysemous collisions (such as SCION Table 26's `treats(Drug→Disease)` vs `treats(Doctor→Patient)`) are preserved as `demoted_extension` with full conflict audit logs in `ontology_fusion_logs`.

---

## Universal SQLite3 Architecture

<p align="center">
  <img src="docs/diagrams/schema-architecture.svg" width="830" alt="Universal SQLite3 DDL architecture with 21 relational tables, 4 FTS5 virtual tables, and 43 foreign keys">
</p>

<p align="center">
  <a href="docs/diagrams/ddl-erd-full.svg"><strong>Zoom into the full column-level 43-FK Graphviz ERD (SVG)</strong></a>
</p>

Ontomatron uses SQLite3 as a **schema-governed hybrid property graph**:
- **Corpus & structure:** `documents`, `sections`, `chunks` (with `context_header`), and `structured_mappings` (profiled Track 2 tables & embedded collections).
- **Graph core:** `entities` (nodes with `properties_json`) + `relations` (bidirectional indexed edges) + `entity_attributes` (typed key/value/numeric/unit facts).
- **Strict N-ary & audit tables:** `events` + `event_arguments`, `entity_aliases` (unrestricted `alias_kind` for acronyms, variants, titles, code names, disguises), `entity_merges`, `provenance`, `runs`, `candidate_packages`, `llm_attempts`, and `ontology_*`.
- **Full-text search:** 4 FTS5 virtual tables (`chunks_fts`, `entities_fts`, `events_fts`, `provenance_fts`) synced inside SQLite transactions.

---

## Epistemic Integrity & Schema-Aware Q&A

<p align="center">
  <img src="docs/diagrams/epistemic-query-flow.svg" width="830" alt="Universal epistemic statuses and schema-aware tool-grounded QA loop">
</p>

The Q&A agent calls `get_schema` dynamically to discover whatever ontology was induced for your dataset, queries strictly through read-only SQLite tools (`SELECT` / `WITH` only), cites exact `[<section_label>, L###]` lines, and refuses unrecorded facts with `"Not recorded in the dataset."`

---

## Quick Start

Requires **Node.js >= 22.5** (tested on v24.22.3) and an OpenAI-compatible chat completions endpoint (defaults to `http://127.0.0.1:8080/v1`, model `qwen4-35b-a3b`).

```bash
# 1. Run unit tests (zero external dependencies)
npm test

# 2. Inspect 3-track shape, encoding, column profiles, and cross-file FKs (zero LLM calls)
node bin/ontomatron.js profile ./my-corpus

# 3. Zero-prior run on ANY file or directory (16 supported extensions, auto encoding detection)
node bin/ontomatron.js run ./my-corpus --mode full

# 4. Override encoding or enforce strict UTF-8 byte ceiling per chunk when needed
node bin/ontomatron.js induce ./my-corpus --encoding windows-1252 --max-bytes 16384

# 4. Optional: conservatively fuse induced schema with an existing ontology (.json or .ttl)
node bin/ontomatron.js induce ./my-corpus --mode full --base-ontology examples/ontologies/general_upper.json
node bin/ontomatron.js extract
node bin/ontomatron.js resolve
```

### 3-Track Structure-Aware Ingestion

Before chunking, Ontomatron inspects every input file and routes content across three tracks so embedded tables, nested JSON arrays, and cross-record foreign keys are never split mid-object or stripped of prior-record context:

- **Track 1 — Prose & SCOPE-native JSONL:** Sections heading-based text, Markdown prose, and `{ id, title?, text|content|passage }` JSONL records with breadcrumb `context_header`s.
- **Track 2 — Structured Bulk Materialization (`rows >= 4`):** Character-level parsers extract tables and embedded arrays into `structured_mappings`, profile column types/cardinalities/PKs/labels, infer cross-collection & cross-file FKs (value-set inclusion `>= 0.75`), and deterministically materialize `entities`, `entity_aliases`, typed `entity_attributes`, and `relations` directly into SQLite (single transaction, zero LLM tokens per row). Any long `free_text_fields` (`>= 30 chars`) are queued as context-pinned `pending` chunks for Track 3 LLM extraction.
- **Track 3 — Atomic Hybrid Blocks (`rows < 4`):** Small embedded JSON/YAML/TOML/XML/table blocks remain intact inside a single chunk with `context_header` carrying hoisted ancestral metadata (frontmatter, parent object siblings) and headers.
- **Encoding & Boundary Safety:** Every file is decoded through a zero-dep streaming decoder ([`encoding.js`](src/ingest/encoding.js)) supporting BOMs (UTF-32LE/BE, UTF-8, UTF-16LE/BE), BOM-less UTF-16/32, XML/HTML charset declarations, strict UTF-8, damaged/mixed UTF-8 mojibake guards, and legacy encodings (Windows-1252, Shift-JIS, EUC-JP, GB18030, Big5, EUC-KR, Windows-1251, KOI8-R, Windows-1250, Macintosh). Oversized blocks split hierarchically across lines → sentences → words → grapheme clusters without ever bisecting a multi-byte sequence, UTF-16 surrogate pair, combining mark, or ZWJ emoji.

Use `--no-llm-map` on `extract` for purely deterministic Track 2 mapping, or `--skip-structured` to skip Track 2 materialization.

### Supported Input Formats (16 extensions)
| Format | How Ontomatron Parses & Routes It |
|---|---|
| `.jsonl` / `.ndjson` | SCOPE-style prose records → Track 1; structured object records → Track 2/3 |
| `.json` | Hoists scalar/object siblings as `ancestralContext`, splits nested object arrays via `_parent_ref` |
| `.csv` / `.tsv` | RFC-4180 character-level state machine (multi-line quoted cells, `""` escapes, delimiter auto-detect `,`/`\t`/`;`) |
| `.yaml` / `.yml` | Zero-dep YAML subset parser (mappings, sequences, nested blocks, inline arrays/maps) + frontmatter extraction |
| `.toml` / `.ini` | `[section]`, `[a.b]`, `[[array_of_tables]]`, and typed `key = value` pairs |
| `.xml` | Zero-dep recursive tree parser (`@attr`, `#text`, repeated sibling tags lifted to arrays) |
| `.html` / `.htm` | Extracts `<table>` elements into Track 2/3 while converting surrounding headings/prose to Markdown |
| `.log` | Auto-detects NDJSON or `logfmt` when `>= 70%` of non-empty lines parse; falls back to hybrid prose |
| `.md` / `.markdown` / `.txt` | Hybrid block segmenter: YAML frontmatter, fenced data blocks, Markdown pipe tables, and balanced JSON objects/arrays (`>= 3` lines or `>= 100` chars) are never split mid-structure |

## Querying, Evaluation, Exports & Explorer UI

```bash
# Inspect corpus, induced/fused schema, entities, relations, events, attributes & paths
node bin/ontomatron.js status
node bin/ontomatron.js schema
node bin/ontomatron.js entities --type Artifact --limit 30
node bin/ontomatron.js dossier "Auth Service"
node bin/ontomatron.js relations --predicate routes_to
node bin/ontomatron.js events --section 1
node bin/ontomatron.js attributes --key latency --min 10 --unit ms
node bin/ontomatron.js path "API Gateway" "Postgres DB"
node bin/ontomatron.js search "failover"
node bin/ontomatron.js audit

# Evaluate any predicted schema against any gold/reference schema (JSON or TTL)
node bin/ontomatron.js eval-scope --pred induced --gold path/to/gold.json

# Tool-grounded Q&A + custom competency-question benchmark runner
node bin/ontomatron.js ask "Which components depend on Postgres DB?"
node bin/ontomatron.js bench --questions ./questions.json --out data/report.md

# Interoperable exports (RDF Turtle, JSON-LD, SCOPE JSON)
node bin/ontomatron.js export --format turtle --out data/graph.ttl
node bin/ontomatron.js export --format jsonld --out data/graph.jsonld
node bin/ontomatron.js export --format scope  --out data/schema_scope.json

# Launch zero-dep HTTP API + embedded Explorer UI (http://127.0.0.1:3030)
npm start
```

## Worked Example: *Adventures of Huckleberry Finn*

To stress-test Ontomatron on a large, messy, entity-dense text (`109,898 words`, `43 sections`, dialect, aliases/disguises, nested scams, and rumors), see [`examples/huck_finn/`](examples/huck_finn/):
- [`examples/huck_finn/questions.json`](examples/huck_finn/questions.json) — 15 competency questions (including multi-hop path & out-of-record boundary check)
- [`examples/huck_finn/report.md`](examples/huck_finn/report.md) — full **15 / 15 PASS** benchmark transcript (**95.0%** verbatim quote verification across `3,342` quotes, `94.3%` parse/contract success, `GraphF1 = 0.8930`)

An optional domain-neutral upper ontology sample is provided at [`examples/ontologies/general_upper.json`](examples/ontologies/general_upper.json).

## Regenerating Diagrams

All README SVGs are calibrated to GitHub's desktop `.markdown-body` column width (**`830px`** native `viewBox`):

```bash
npm run docs:svgs   # Regenerates all 5 calibrated 830px SVGs in docs/diagrams/
npm run docs:erd    # Regenerates full Graphviz DOT ERD (pass --schema for empty DDL)
```

## Repository Layout

```text
bin/ontomatron.js            CLI entrypoint
scripts/build_readme_svgs.js Zero-dep 830px GitHub-calibrated SVG generator
scripts/render_ddl_erd.js    SQLite3 schema/DB → Graphviz DOT ERD generator
src/config.js                Centralized config (env vars + CLI flags)
src/db/schema.sql            Universal SQLite3 DDL (20 tables, 4 FTS5, 40 FKs)
src/db/store.js              Transactional store, FTS sync, merges, telemetry
src/ingest/chunker.js        Format-agnostic loader (txt/md/jsonl/json/csv/html/dir)
src/llm/client.js            OpenAI-compatible client + defensive JSON extractor
src/scion/                   Zero-prior candidate mining, induction, loader, fusion, audit
src/scope/evaluator.js       Literal / Fuzzy / Continuous / Graph F1 evaluator
src/extract/                 Schema-driven prefix-cache extractor + entity resolver
src/query/                   SQL/FTS5/BFS engine, 9-tool QA agent, generic benchmark runner
src/export/exporters.js      RDF Turtle (.ttl), JSON-LD, and SCOPE JSON exporters
src/server/http_server.js    Zero-dep HTTP API + embedded Explorer UI
docs/diagrams/               5 calibrated 830px SVGs + zoomable full 40-FK SVG
examples/                    Optional upper ontology & worked case study (huck_finn)
test/                        Built-in node:test suite (zero deps)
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
| `ONTOMATRON_QA_EFFORT` | `low` | Reasoning effort for tool-grounded Q&A |
| `ONTOMATRON_PORT` | `3030` | HTTP server port |

## License

[MIT](LICENSE)
