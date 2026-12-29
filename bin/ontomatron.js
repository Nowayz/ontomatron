#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { OntoStore } from '../src/db/store.js';
import { ingestPath } from '../src/ingest/chunker.js';
import { decodeFile } from '../src/ingest/encoding.js';
import { LlmClient } from '../src/llm/client.js';
import { loadOntologyFile } from '../src/scion/ontology_loader.js';
import { buildCandidatePackage } from '../src/scion/candidates.js';
import { runScionInduction } from '../src/scion/induction.js';
import { fuseOntologies } from '../src/scion/fusion.js';
import { writeRunArtifacts } from '../src/scion/audit.js';
import { evaluateScope } from '../src/scope/evaluator.js';
import { runExtraction } from '../src/extract/extractor.js';
import { runEntityResolution } from '../src/extract/resolver.js';
import { QueryEngine } from '../src/query/engine.js';
import { askGraph } from '../src/query/qa_agent.js';
import { runCompetencyBenchmark } from '../src/query/benchmark.js';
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

async function cmdInduce(cfg, store, llm, inputPath, flags) {
  if (!inputPath) throw new Error('Usage: ontomatron induce <file|dir> [--mode full|lite] [--base-ontology <file.json|.ttl>]');
  const mode = flags.mode === 'lite' ? 'lite' : cfg.scionMode;
  const runId = makeRunId('induce');

  console.log(`[ontomatron] Ingesting ${inputPath}...`);
  const packages = ingestPath(inputPath, {
    targetWords: cfg.chunkTargetWords,
    maxWords: cfg.chunkMaxWords,
    maxBytes: cfg.chunkMaxBytes,
    encoding: cfg.encoding,
  });

  let primaryDocId = null;
  let totalSections = 0;
  let totalChunks = 0;
  let totalWords = 0;
  const structuredProfiles = [];
  const pendingStructured = [];

  for (const parsed of packages) {
    const docId = store.upsertDocument(parsed.document);
    if (primaryDocId === null) primaryDocId = docId;
    store.storeSectionsAndChunks(docId, parsed.sections, parsed.chunks);
    totalSections += parsed.sections.length;
    totalChunks += parsed.chunks.length;
    totalWords += parsed.document.totalWords;

    const docSections = store.getSections(docId);
    const defaultSecId = docSections[0]?.id ?? null;
    for (const col of (parsed.structuredCollections || [])) {
      pendingStructured.push({ docId, defaultSecId, col });
      structuredProfiles.push(col.profile);
    }
  }
  console.log(`[ontomatron] Corpus: ${packages.length} document(s) | ${totalSections} sections | ${totalChunks} chunks | ${structuredProfiles.length} structured collection(s) | ${totalWords} words`);

  // Optional user-supplied base ontology (O_base); ZERO prior ontology assumed by default!
  const baseOntPath = flags['base-ontology'] || null;
  let baseOntology = null;
  let baseVersionId = null;
  if (baseOntPath) {
    baseOntology = loadOntologyFile(baseOntPath);
    baseVersionId = store.saveOntologyVersion({
      runId: null,
      versionName: baseOntology.name,
      stage: 'base',
      schema: baseOntology,
      notes: `User-supplied base ontology from ${baseOntPath}`,
    });
    console.log(`[ontomatron] Loaded optional base ontology "${baseOntology.name}" (${baseOntology.entity_types.length} classes, ${baseOntology.relation_types.length} relations, ${baseOntology.event_types.length} events)`);
  }

  store.createRun({ id: runId, documentId: primaryDocId, command: 'induce', scionMode: mode, model: cfg.model, config: { mode, baseOntology: baseOntPath } });

  for (const { docId, defaultSecId, col } of pendingStructured) {
    store.upsertStructuredMapping({
      runId,
      documentId: docId,
      sectionId: defaultSecId,
      collectionPath: col.collectionPath,
      sourceFormat: col.sourceFormat,
      rowCount: col.rowCount,
      startLine: col.startLine,
      endLine: col.endLine,
      profile: col.profile,
      records: col.rows,
      status: 'profiled',
    });
  }

  // Stage 2A: SCION zero-prior candidate mining across all ingested chunks + Track 2 structured profiles
  const dbChunks = store.getAllChunks();
  console.log(`[ontomatron] SCION Stage 2A: Mining candidate package (mode=${mode}, seedHints=${baseOntology ? 'base' : 'none'}, structuredProfiles=${structuredProfiles.length}) across ${dbChunks.length} chunks...`);
  const pkg = buildCandidatePackage(dbChunks, { mode, seedHints: baseOntology, structuredProfiles });
  store.saveCandidatePackage({ runId, documentId: primaryDocId, mode, pkg });
  console.log(`[ontomatron] Candidates: ${pkg.entities.length} entities, ${pkg.relationships.length} relations, ${pkg.events.length} events, ${pkg.roles.length} roles (hypernyms=${pkg.diagnostics.hypernym_count})`);

  // Stage 2B: Contract-constrained LLM induction (with optional stakeholder lens)
  const persona = flags.persona ? String(flags.persona) : null;
  let lensQuestions = [];
  if (flags['lens-questions']) {
    const qRaw = decodeFile(path.resolve(String(flags['lens-questions']))).text;
    const qParsed = JSON.parse(qRaw);
    if (Array.isArray(qParsed)) lensQuestions = qParsed;
  }
  console.log(`[ontomatron] SCION Stage 2B: Contract-constrained induction via ${cfg.model}${persona ? ' (with persona lens)' : ''}...`);
  const corpusSummary = `Corpus: ${packages.length} document(s), ${totalSections} sections, ${totalWords} words, ${structuredProfiles.length} structured collection(s).`;
  const { inducedSchema, controllability } = await runScionInduction({
    llm, store, runId, pkg, corpusSummary, schemaEffort: flags.effort || cfg.schemaEffort,
    persona, competencyQuestions: lensQuestions,
  });
  const inducedVersionId = store.saveOntologyVersion({
    runId,
    versionName: inducedSchema.name,
    stage: 'induced',
    schema: inducedSchema,
    setActive: !baseOntology,
    notes: `SCION-${mode} zero-prior induced ontology`,
  });
  console.log(`[ontomatron] Induced: ${inducedSchema.entity_types.length} entity types, ${inducedSchema.relation_types.length} relations, ${inducedSchema.event_types.length} events | parseOk(ont=${controllability.modules.ontology.parse_ok}, evt=${controllability.modules.events.parse_ok})`);

  let fusionSummary = null;
  let activeSchema = inducedSchema;
  let scopeEval = null;
  let fusionLogs = [];

  if (baseOntology) {
    console.log('[ontomatron] SCION Stage 3: Conservative ontology fusion (lexical + semantic + structural)...');
    const fusion = fuseOntologies(baseOntology, inducedSchema);
    const fusedVersionId = store.saveOntologyVersion({
      runId,
      versionName: `fused_${runId}`,
      stage: 'fused',
      schema: fusion.fusedSchema,
      setActive: true,
      notes: 'Active fused ontology (O_fusion = O_base ⊕ O_induced)',
    });
    store.logFusionDecisions({ runId, baseVersionId, inducedVersionId, fusedVersionId, logs: fusion.logs });
    fusionSummary = fusion.summary;
    fusionLogs = fusion.logs;
    activeSchema = fusion.fusedSchema;
    scopeEval = {
      induced_vs_base: evaluateScope(inducedSchema, baseOntology),
      fused_vs_base: evaluateScope(fusion.fusedSchema, baseOntology),
    };
    console.log(`[ontomatron] Fusion: merged=${fusion.summary.merged}, hierarchy=${fusion.summary.hierarchy_added}, inserted=${fusion.summary.inserted_extension}, demoted=${fusion.summary.demoted_extension}`);
    console.log(`[ontomatron] SCOPE (fused vs base): LitF1=${scopeEval.fused_vs_base.literal.f1} FuzzyF1=${scopeEval.fused_vs_base.fuzzy.f1} ContF1=${scopeEval.fused_vs_base.continuous.f1} GraphF1=${scopeEval.fused_vs_base.graph.f1}`);
  } else {
    console.log('[ontomatron] No --base-ontology supplied: activated zero-prior O_induced directly.');
  }

  const manifest = {
    run_id: runId,
    command: 'induce',
    scion_mode: mode,
    model: cfg.model,
    documents: packages.length,
    section_count: totalSections,
    chunk_count: totalChunks,
    total_words: totalWords,
    base_ontology: baseOntPath,
    controllability,
    fusion_summary: fusionSummary,
    scope_self_eval: scopeEval,
  };
  const artifacts = {
    'run_manifest.json': manifest,
    'candidate_package.json': pkg,
    'induced_schema.json': inducedSchema,
    'active_schema.json': activeSchema,
    'controllability_stats.json': controllability,
  };
  if (fusionSummary) artifacts['fusion_audit.json'] = { summary: fusionSummary, logs: fusionLogs };
  if (scopeEval) artifacts['scope_self_eval.json'] = scopeEval;

  const out = writeRunArtifacts(cfg.runsDir, runId, artifacts);
  store.finishRun(runId, 'completed', manifest);
  console.log(`[ontomatron] Run artifacts written to ${out.dir}`);
  return { documentId: primaryDocId, runId };
}

async function cmdExtract(cfg, store, llm, flags) {
  const docs = store.listDocuments();
  if (docs.length === 0) throw new Error('No corpus ingested yet. Run `ontomatron induce <path>` first.');
  const runId = makeRunId('extract');
  store.createRun({ id: runId, documentId: docs[0].id, command: 'extract', scionMode: cfg.scionMode, model: cfg.model, config: flags });

  const maxSections = flags['max-sections'] ? Number(flags['max-sections']) : null;
  const onlySection = flags.section ? Number(flags.section) : null;
  const maxChunks = flags['max-chunks'] ? Number(flags['max-chunks']) : null;

  console.log(`[ontomatron] Starting resumable extraction (run=${runId}, effort=${flags.effort || cfg.extractEffort})...`);
  const summary = await runExtraction({
    llm,
    store,
    documentId: flags.doc ? Number(flags.doc) : null,
    runId,
    maxSections,
    onlySection,
    maxChunks,
    extractEffort: flags.effort || cfg.extractEffort,
    skipStructured: Boolean(flags['skip-structured']),
    useLlmMapping: !flags['no-llm-map'],
    onProgress: (p) => {
      if (p.status === 'fallback') {
        console.log(`  [${p.idx}/${p.total}] ${p.chunkKey} (${p.sectionLabel}) -> FALLBACK (${p.error})`);
      } else {
        const hit = p.promptTokens ? ((p.cachedTokens / p.promptTokens) * 100).toFixed(0) : '0';
        console.log(`  [${p.idx}/${p.total}] ${p.chunkKey} (${p.sectionLabel}) -> ${p.status} | ${(p.latencyMs / 1000).toFixed(1)}s | cache=${hit}% | E=${p.counts.entities} R=${p.counts.relations} Ev=${p.counts.events} A=${p.counts.attributes} | quotes=${p.quoteVerify}`);
      }
    },
  });
  store.finishRun(runId, 'completed', summary);
  console.log('[ontomatron] Extraction complete:', JSON.stringify(summary));
}

async function cmdResolve(cfg, store, llm, flags) {
  const docs = store.listDocuments();
  const runId = makeRunId('resolve');
  store.createRun({ id: runId, documentId: docs[0]?.id || null, command: 'resolve', scionMode: cfg.scionMode, model: cfg.model, config: flags });
  const summary = await runEntityResolution({
    llm, store, runId,
    useLlm: !flags['no-llm'],
    maxPairs: flags['max-pairs'] ? Number(flags['max-pairs']) : 120,
  });
  store.finishRun(runId, 'completed', summary);
  console.log('[ontomatron] Resolution complete:', JSON.stringify(summary, null, 2));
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
    encoding: flags.encoding,
    chunkMaxBytes: flags['max-bytes'] ? Number(flags['max-bytes']) : null,
  });

  if (command === 'help' || flags.help) {
    console.log(`Ontomatron — Domain-Agnostic SCOPE/SCION Knowledge Graph System of Record (Zero Deps, SQLite3)

Commands:
  profile <file|dir> [--min-rows N] [--encoding ENC] [--max-bytes N]  Inspect 3-track shape, encoding, profiles & FKs (zero LLM)
  induce <file|dir> [--mode full|lite] [--base-ontology <file>]      Ingest corpus + zero-prior SCION induction (+ optional fusion)
         [--persona "<text>"] [--lens-questions <file.json>]
         [--encoding ENC] [--max-bytes N]
  extract [--max-sections N] [--section N] [--max-chunks N]         Resumable schema-driven extraction (+ Track 2 materialize)
          [--skip-structured] [--no-llm-map]
  resolve [--no-llm] [--max-pairs N]                                Cross-chunk entity resolution & alias linking
  run <file|dir> [--mode full|lite] [--base-ontology <file>]        Full pipeline: induce -> extract -> resolve
  status                                                            Corpus, graph, provenance, and controllability stats
  schema [--stage base|induced|fused]                               Inspect ontology schema
  entities [--type T] [--q STR]                                     List active entities
  dossier <name|id>                                                 Full entity dossier (aliases, attrs, rels, events)
  relations [--subject X] [--predicate P] [--object Y]              Query typed relations
  events [--section N] [--entity X] [--type T] [--q STR]            Query events & N-ary arguments
  attributes [--entity X] [--key K] [--min N] [--max N] [--unit U]  Query structured attributes
  path <from> <to> [--depth N]                                      Shortest multi-hop relationship path
  search <query>                                                    FTS5 search across entities, events, chunks, quotes
  audit                                                             SCION controllability & fusion audit logs
  eval-scope --pred <file|stage> --gold <file|stage>                Compute SCOPE Literal/Fuzzy/Continuous/Graph F1
  export --format turtle|jsonld|scope [--out file]                  Export knowledge graph or schema
  ask "<question>"                                                  Tool-grounded Q&A over SQLite knowledge graph
  bench --questions <file.json> [--out report.md]                   Run custom competency-question benchmark suite
  serve [--port 3030]                                               Start zero-dep HTTP API + Explorer UI`);
    return;
  }

  if (command === 'profile') {
    const inputPath = args[0];
    if (!inputPath) throw new Error('Usage: ontomatron profile <file|dir> [--min-rows N] [--encoding ENC] [--max-bytes N]');
    const packages = ingestPath(inputPath, {
      targetWords: cfg.chunkTargetWords,
      maxWords: cfg.chunkMaxWords,
      maxBytes: cfg.chunkMaxBytes,
      encoding: cfg.encoding,
      structuredMinRows: flags['min-rows'] ? Number(flags['min-rows']) : 4,
    });
    const report = {
      documents: packages.map((p) => ({
        source_path: p.document.sourcePath,
        format: p.document.format,
        encoding: p.document.metadata?.encoding || 'unknown',
        encoding_source: p.document.metadata?.encoding_source || 'unknown',
        had_bom: Boolean(p.document.metadata?.had_bom),
        sections: p.sections.length,
        track_1_and_3_chunks: p.chunks.length,
        track_2_collections: (p.structuredCollections || []).map((c) => ({
          collection_path: c.collectionPath,
          source_format: c.sourceFormat,
          row_count: c.rowCount,
          primary_key_candidates: c.profile.primary_key_candidates,
          label_candidates: c.profile.label_candidates,
          free_text_fields: c.profile.free_text_fields,
          ancestral_context: c.profile.ancestral_context,
          fields: c.profile.fields.map((f) => ({ name: f.name, type: f.type, cardinality: f.cardinality, null_rate: f.null_rate })),
        })),
      })),
      cross_collection_links: packages.crossCollectionLinks || [],
    };
    console.log(JSON.stringify(report, null, 2));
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
        const ont = flags.stage ? store.getOntologyByStage(flags.stage) : store.getActiveOntology();
        console.log(JSON.stringify(ont ? { version: ont.version_name, stage: ont.stage, ...ont.schema } : null, null, 2));
        break;
      }
      case 'entities':
        console.log(JSON.stringify(engine.listEntities({ type: flags.type, q: flags.q, limit: flags.limit || 50 }), null, 2));
        break;
      case 'dossier':
        console.log(JSON.stringify(engine.getDossier(args.join(' ')), null, 2));
        break;
      case 'relations':
        console.log(JSON.stringify(engine.queryRelations({ subject: flags.subject, predicate: flags.predicate, object: flags.object, epistemic: flags.epistemic, limit: flags.limit || 100 }), null, 2));
        break;
      case 'events':
        console.log(JSON.stringify(engine.queryEvents({ section: flags.section, entity: flags.entity, eventType: flags.type, q: flags.q, limit: flags.limit || 80 }), null, 2));
        break;
      case 'attributes':
        console.log(JSON.stringify(engine.queryAttributes({ entity: flags.entity, key: flags.key, minValue: flags.min, maxValue: flags.max, unit: flags.unit, limit: flags.limit || 150 }), null, 2));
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
        const loadArg = (val) => {
          if (!val) return null;
          if (fs.existsSync(path.resolve(val))) return loadOntologyFile(val);
          return store.getOntologyByStage(val)?.schema || null;
        };
        const pred = loadArg(flags.pred || 'induced');
        const gold = loadArg(flags.gold || 'base');
        if (!pred || !gold) throw new Error(`Could not resolve pred=${flags.pred || 'induced'} or gold=${flags.gold || 'base'} (pass a stage name or .json/.ttl file path).`);
        console.log(JSON.stringify(evaluateScope(pred, gold), null, 2));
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
        const out = await askGraph({ llm, engine, question: q, effort: flags.effort || cfg.qaEffort });
        console.log(out.answer);
        console.log(`\n[tools=${out.toolCalls.length}, steps=${out.steps}, latency=${(out.latencyMs / 1000).toFixed(1)}s]`);
        break;
      }
      case 'bench': {
        const qPath = flags.questions;
        if (!qPath) throw new Error('Usage: ontomatron bench --questions <questions.json> [--out report.md]');
        const questions = JSON.parse(decodeFile(path.resolve(qPath)).text);
        const bench = await runCompetencyBenchmark({
          llm, engine, questions,
          title: flags.title || `Ontomatron Benchmark (${path.basename(qPath)})`,
          effort: flags.effort || cfg.qaEffort,
          onProgress: (r) => {
            console.log(`  [${r.idx}/${r.total}] ${r.id} ${r.title || ''}: ${r.passed ? 'PASS' : 'CHECK'} (tools=${r.tool_calls}, cite=${r.has_citation}, ${(r.latency_ms / 1000).toFixed(1)}s)`);
          },
        });
        console.log(`[ontomatron] Benchmark: ${bench.passed}/${bench.total} passed`);
        if (flags.out) writeOrPrint(bench.markdown, flags.out);
        break;
      }
      case 'serve':
        await startHttpServer({ store, engine, llm, host: cfg.host, port: cfg.port, qaEffort: cfg.qaEffort });
        return;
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
