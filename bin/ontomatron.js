#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { OntoStore } from '../src/db/store.js';
import { chunkBookFile } from '../src/ingest/chunker.js';
import { LlmClient } from '../src/llm/client.js';
import { BASE_ONTOLOGY } from '../src/scion/base_ontology.js';
import { buildCandidatePackage } from '../src/scion/candidates.js';
import { runScionInduction } from '../src/scion/induction.js';
import { fuseOntologies } from '../src/scion/fusion.js';
import { writeRunArtifacts } from '../src/scion/audit.js';
import { evaluateScope } from '../src/scope/evaluator.js';
import { runExtraction } from '../src/extract/extractor.js';
import { runEntityResolution } from '../src/extract/resolver.js';
import { QueryEngine } from '../src/query/engine.js';
import { askMayor } from '../src/query/mayor_qa.js';
import { runMayorBenchmark } from '../src/query/competency.js';
import { exportJsonLd, exportScopeSchema, exportTurtle } from '../src/export/exporters.js';
import { startHttpServer } from '../src/server/http_server.js';

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith('--')) {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(tok);
    }
  }
  return { command: positionals[0] || 'help', args: positionals.slice(1), flags };
}

function makeRunId(prefix) {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const rand = crypto.randomBytes(2).toString('hex');
  return `${prefix}_${ts}_${rand}`;
}

async function cmdInduce(cfg, store, llm, filePath, flags) {
  if (!filePath) throw new Error('Usage: ontomatron induce <book.txt> [--mode full|lite]');
  const mode = flags.mode === 'lite' ? 'lite' : cfg.scionMode;
  const runId = makeRunId('induce');

  console.log(`[ontomatron] Chunking ${filePath}...`);
  const parsed = chunkBookFile(filePath, {
    targetWords: cfg.chunkTargetWords,
    maxWords: cfg.chunkMaxWords,
  });

  const documentId = store.upsertDocument(parsed.document);
  const stored = store.storeChaptersAndChunks(documentId, parsed.chapters, parsed.chunks);
  console.log(`[ontomatron] Corpus: "${parsed.document.title}" | ${parsed.chapters.length} chapters | ${parsed.chunks.length} chunks | ${parsed.document.totalWords} words (reused=${stored.reused})`);

  store.createRun({ id: runId, documentId, command: 'induce', scionMode: mode, model: cfg.model, config: { mode } });

  // Ensure base ontology version exists
  let baseRow = store.getOntologyByStage('base');
  let baseVersionId;
  if (!baseRow) {
    baseVersionId = store.saveOntologyVersion({
      runId,
      versionName: BASE_ONTOLOGY.name,
      stage: 'base',
      schema: BASE_ONTOLOGY,
      notes: 'Seed municipal/narrative base ontology package (O_base)',
    });
  } else {
    baseVersionId = baseRow.id;
  }

  // Stage 2A: SCION candidate space construction
  const dbChunks = store.getChunks(documentId);
  console.log(`[ontomatron] SCION Stage 2A: Mining candidate package (mode=${mode}) across ${dbChunks.length} chunks...`);
  const pkg = buildCandidatePackage(dbChunks, { mode, seedHints: BASE_ONTOLOGY });
  store.saveCandidatePackage({ runId, documentId, mode, pkg });
  console.log(`[ontomatron] Candidates: ${pkg.entities.length} entities, ${pkg.relationships.length} relations, ${pkg.events.length} events, ${pkg.roles.length} roles (hypernyms=${pkg.diagnostics.hypernym_count})`);

  // Stage 2B: Contract-constrained LLM induction
  console.log(`[ontomatron] SCION Stage 2B: Contract-constrained induction via ${cfg.model}...`);
  const { inducedSchema, controllability } = await runScionInduction({
    llm,
    store,
    runId,
    pkg,
    documentMeta: parsed.document,
    schemaEffort: flags.effort || cfg.schemaEffort,
  });
  const inducedVersionId = store.saveOntologyVersion({
    runId,
    versionName: inducedSchema.name,
    stage: 'induced',
    schema: inducedSchema,
    notes: `SCION-${mode} induced ontology`,
  });
  console.log(`[ontomatron] Induced: ${inducedSchema.entity_types.length} entity types, ${inducedSchema.relation_types.length} relations, ${inducedSchema.event_types.length} events | parseOk(ont=${controllability.modules.ontology.parse_ok}, evt=${controllability.modules.events.parse_ok})`);

  // Stage 3: Conservative ontology fusion
  console.log(`[ontomatron] SCION Stage 3: Conservative ontology fusion (lexical + semantic + structural)...`);
  const fusion = fuseOntologies(BASE_ONTOLOGY, inducedSchema);
  const fusedVersionId = store.saveOntologyVersion({
    runId,
    versionName: `fused_${runId}`,
    stage: 'fused',
    schema: fusion.fusedSchema,
    setActive: true,
    notes: 'Active fused ontology (O_fusion)',
  });
  store.logFusionDecisions({ runId, baseVersionId, inducedVersionId, fusedVersionId, logs: fusion.logs });
  console.log(`[ontomatron] Fusion: merged=${fusion.summary.merged}, hierarchy=${fusion.summary.hierarchy_added}, inserted=${fusion.summary.inserted_extension}, demoted=${fusion.summary.demoted_extension} (conflict_rate=${fusion.summary.conflict_rate})`);

  // SCOPE self-evaluation against O_base
  const scopeInduced = evaluateScope(inducedSchema, BASE_ONTOLOGY);
  const scopeFused = evaluateScope(fusion.fusedSchema, BASE_ONTOLOGY);

  const manifest = {
    run_id: runId,
    command: 'induce',
    scion_mode: mode,
    model: cfg.model,
    document: parsed.document,
    chapter_count: parsed.chapters.length,
    chunk_count: parsed.chunks.length,
    controllability,
    fusion_summary: fusion.summary,
    scope_self_eval: { induced_vs_base: scopeInduced, fused_vs_base: scopeFused },
  };
  const artifacts = writeRunArtifacts(cfg.runsDir, runId, {
    'run_manifest.json': manifest,
    'candidate_package.json': pkg,
    'induced_schema.json': inducedSchema,
    'fused_schema.json': fusion.fusedSchema,
    'controllability_stats.json': controllability,
    'fusion_audit.json': { summary: fusion.summary, logs: fusion.logs },
    'scope_self_eval.json': manifest.scope_self_eval,
  });

  store.finishRun(runId, 'completed', manifest);
  console.log(`[ontomatron] Run artifacts written to ${artifacts.dir}`);
  console.log(`[ontomatron] SCOPE (fused vs base): LitF1=${scopeFused.literal.f1} FuzzyF1=${scopeFused.fuzzy.f1} ContF1=${scopeFused.continuous.f1} GraphF1=${scopeFused.graph.f1}`);
  return { documentId, runId };
}

async function cmdExtract(cfg, store, llm, flags) {
  const doc = store.getLatestDocument();
  if (!doc) throw new Error('No document ingested yet. Run `ontomatron induce <file>` first.');
  const runId = makeRunId('extract');
  store.createRun({ id: runId, documentId: doc.id, command: 'extract', scionMode: cfg.scionMode, model: cfg.model, config: flags });

  const maxChapters = flags['max-chapters'] ? Number(flags['max-chapters']) : null;
  const onlyChapter = flags.chapter ? Number(flags.chapter) : null;
  const maxChunks = flags['max-chunks'] ? Number(flags['max-chunks']) : null;

  console.log(`[ontomatron] Starting resumable extraction (run=${runId}, effort=${flags.effort || cfg.extractEffort})...`);
  const summary = await runExtraction({
    llm,
    store,
    documentId: doc.id,
    runId,
    maxChapters,
    onlyChapter,
    maxChunks,
    extractEffort: flags.effort || cfg.extractEffort,
    onProgress: (p) => {
      if (p.status === 'fallback') {
        console.log(`  [${p.idx}/${p.total}] ${p.chunkKey} (${p.chapterLabel}) -> FALLBACK (${p.error})`);
      } else {
        const hit = p.promptTokens ? ((p.cachedTokens / p.promptTokens) * 100).toFixed(0) : '0';
        console.log(`  [${p.idx}/${p.total}] ${p.chunkKey} (${p.chapterLabel}) -> ${p.status} | ${(p.latencyMs / 1000).toFixed(1)}s | cache=${hit}% | E=${p.counts.entities} R=${p.counts.relations} Ev=${p.counts.events} L=${p.counts.ledger} | quotes=${p.quoteVerify}`);
      }
    },
  });
  store.finishRun(runId, 'completed', summary);
  console.log(`[ontomatron] Extraction complete:`, JSON.stringify(summary));
}

async function cmdResolve(cfg, store, llm, flags) {
  const doc = store.getLatestDocument();
  const runId = makeRunId('resolve');
  store.createRun({ id: runId, documentId: doc?.id || null, command: 'resolve', scionMode: cfg.scionMode, model: cfg.model, config: flags });
  const summary = await runEntityResolution({
    llm,
    store,
    runId,
    useLlm: !flags['no-llm'],
    maxPairs: flags['max-pairs'] ? Number(flags['max-pairs']) : 120,
  });
  store.finishRun(runId, 'completed', summary);
  console.log(`[ontomatron] Resolution complete:`, JSON.stringify(summary, null, 2));
}

function writeOrPrint(content, outPath) {
  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(path.resolve(outPath), content, 'utf8');
    console.log(`[ontomatron] Wrote ${path.resolve(outPath)} (${content.length} bytes)`);
  } else {
    process.stdout.write(content);
  }
}

async function main() {
  const { command, args, flags } = parseArgs(process.argv.slice(2));
  const cfg = loadConfig({
    dbPath: flags.db,
    llmBaseUrl: flags['llm-url'],
    model: flags.model,
    scionMode: flags.mode,
    port: flags.port,
    host: flags.host,
  });

  if (command === 'help' || flags.help) {
    console.log(`Ontomatron — Auditable Ontology & Knowledge Graph System of Record (SCOPE/SCION + SQLite3)

Commands:
  induce <file.txt> [--mode full|lite]        Ingest book + run SCION stages 1-3 (candidates, induction, fusion)
  extract [--max-chapters N] [--chapter N]    Resumable schema-driven extraction with quote grounding
  resolve [--no-llm] [--max-pairs N]          Cross-chunk entity resolution & disguise/alias linking
  run <file.txt> [--mode full|lite]           Full pipeline: induce -> extract -> resolve
  status                                      Print corpus, graph, provenance, and controllability stats
  schema [--stage base|induced|fused]         Inspect ontology schema
  entities [--type T] [--q STR]               List active entities
  dossier <name|id>                           Show full entity dossier (aliases, relations, events, ledger)
  timeline [--chapter N] [--entity X] [--q]   Show chronological event log
  ledger [--type T] [--entity X]              Show financial/bounty/estate ledger
  places [--q STR]                            Show regional gazetteer
  path <from> <to>                            Shortest multi-hop relationship path
  search <query>                              FTS5 search across entities, events, chunks, and quotes
  audit                                       Print SCION controllability & fusion audit logs
  eval-scope [--pred fused] [--gold base]     Compute SCOPE Literal/Fuzzy/Continuous/Graph F1
  export --format turtle|jsonld|scope [--out] Export knowledge graph or schema
  ask "<question>"                            Ask the Mayor's System of Record (tool-grounded Q&A)
  mayor-bench [--out report.md]               Run the 15-check Mayor's Competency Benchmark
  serve [--port 3030]                         Start zero-dep HTTP API + Explorer UI`);
    return;
  }

  const store = new OntoStore(cfg.dbPath);
  const engine = new QueryEngine(store);
  const llm = new LlmClient(cfg);

  try {
    switch (command) {
      case 'induce':
        await cmdInduce(cfg, store, llm, args[0], flags);
        break;
      case 'extract':
        await cmdExtract(cfg, store, llm, flags);
        break;
      case 'resolve':
        await cmdResolve(cfg, store, llm, flags);
        break;
      case 'run':
        await cmdInduce(cfg, store, llm, args[0], flags);
        await cmdExtract(cfg, store, llm, flags);
        await cmdResolve(cfg, store, llm, flags);
        break;
      case 'status':
        console.log(JSON.stringify(engine.getStats(), null, 2));
        break;
      case 'schema': {
        const stage = flags.stage || 'fused';
        const ont = store.getOntologyByStage(stage) || store.getActiveOntology();
        console.log(JSON.stringify(ont ? { version: ont.version_name, stage: ont.stage, ...ont.schema } : null, null, 2));
        break;
      }
      case 'entities':
        console.log(JSON.stringify(engine.listEntities({ type: flags.type, q: flags.q, limit: flags.limit || 50 }), null, 2));
        break;
      case 'dossier':
        console.log(JSON.stringify(engine.getDossier(args.join(' ')), null, 2));
        break;
      case 'timeline':
        console.log(JSON.stringify(engine.getTimeline({ chapter: flags.chapter, entity: flags.entity, eventType: flags.type, q: flags.q, limit: flags.limit || 80 }), null, 2));
        break;
      case 'ledger':
        console.log(JSON.stringify(engine.getLedger({ entryType: flags.type, entity: flags.entity, limit: flags.limit || 150 }), null, 2));
        break;
      case 'places':
        console.log(JSON.stringify(engine.getGazetteer({ q: flags.q, limit: flags.limit || 100 }), null, 2));
        break;
      case 'path':
        console.log(JSON.stringify(engine.findShortestPath(args[0], args[1], Number(flags.depth || 5)), null, 2));
        break;
      case 'search':
        console.log(JSON.stringify(engine.searchAll(args.join(' '), Number(flags.limit || 15)), null, 2));
        break;
      case 'audit': {
        const fusion = store.db.prepare('SELECT item_kind, mapping_type, decision, lexical_score, semantic_score, structural_ok, conflict_reason FROM ontology_fusion_logs ORDER BY id ASC').all();
        console.log(JSON.stringify({ controllability: store.getControllabilitySummary(), fusion_logs: fusion }, null, 2));
        break;
      }
      case 'eval-scope': {
        const predStage = flags.pred || 'induced';
        const goldStage = flags.gold || 'base';
        const pred = store.getOntologyByStage(predStage);
        const gold = goldStage === 'base' ? { schema: BASE_ONTOLOGY } : store.getOntologyByStage(goldStage);
        if (!pred || !gold) throw new Error(`Missing ontology for stage pred=${predStage} or gold=${goldStage}`);
        console.log(JSON.stringify(evaluateScope(pred.schema, gold.schema), null, 2));
        break;
      }
      case 'export': {
        const fmt = String(flags.format || 'turtle').toLowerCase();
        const content = fmt === 'jsonld' ? exportJsonLd(store)
          : fmt === 'scope' ? exportScopeSchema(store, flags.stage || 'fused')
            : exportTurtle(store);
        writeOrPrint(content, flags.out);
        break;
      }
      case 'ask': {
        const q = args.join(' ');
        if (!q) throw new Error('Usage: ontomatron ask "<question>"');
        const out = await askMayor({ llm, engine, question: q, effort: flags.effort || cfg.qaEffort });
        console.log(out.answer);
        console.log(`\n[tools=${out.toolCalls.length}, steps=${out.steps}, latency=${(out.latencyMs / 1000).toFixed(1)}s]`);
        break;
      }
      case 'mayor-bench': {
        const bench = await runMayorBenchmark({
          llm,
          engine,
          effort: flags.effort || cfg.qaEffort,
          onProgress: (r) => {
            console.log(`  [${r.idx}/${r.total}] ${r.id} ${r.title}: ${r.passed ? 'PASS' : 'CHECK'} (tools=${r.tool_calls}, cite=${r.has_citation}, ${(r.latency_ms / 1000).toFixed(1)}s)`);
          },
        });
        console.log(`[ontomatron] Mayor Benchmark: ${bench.passed}/${bench.total} passed`);
        if (flags.out) {
          writeOrPrint(bench.markdown, flags.out);
        }
        break;
      }
      case 'serve':
        await startHttpServer({ store, engine, llm, host: cfg.host, port: cfg.port, qaEffort: cfg.qaEffort });
        return; // keep event loop alive
      default:
        throw new Error(`Unknown command: ${command}. Run with --help for usage.`);
    }
  } finally {
    if (command !== 'serve') store.close();
  }
}

main().catch((err) => {
  console.error(`[ontomatron] ERROR: ${err.message}`);
  process.exit(1);
});
