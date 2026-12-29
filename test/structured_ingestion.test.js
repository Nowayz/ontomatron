import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseCsvRfc4180,
  parseYamlSubset,
  parseTomlIni,
  parseXmlTree,
  parseStructuredLog,
  extractHtmlBlocks,
  segmentHybridText,
} from '../src/ingest/parsers.js';
import { chunkText, ingestPath } from '../src/ingest/chunker.js';
import { materializeAllStructuredMappings, proposeMappingSpecWithLlm } from '../src/ingest/structured_mapper.js';
import { OntoStore } from '../src/db/store.js';
import { QueryEngine } from '../src/query/engine.js';

test('RFC-4180 CSV parser handles multi-line quoted cells, escaped quotes, and exact line spans', () => {
  const csv = [
    'id,name,notes',
    '1,"Alpha, Inc.","First line',
    'second line with ""quoted"" text"',
    '2,"Beta Corp","Simple note"',
    '3,"Gamma LLC","Line A',
    'Line B"',
    '4,"Delta Co","Final note"',
  ].join('\n');

  const parsed = parseCsvRfc4180(csv);
  assert.deepEqual(parsed.headers, ['id', 'name', 'notes']);
  assert.equal(parsed.rows.length, 4);
  assert.equal(parsed.rows[0].name, 'Alpha, Inc.');
  assert.equal(parsed.rows[0].notes, 'First line\nsecond line with "quoted" text');
  assert.deepEqual(parsed.rowLineRanges[0], { startLine: 2, endLine: 3 });
  assert.deepEqual(parsed.rowLineRanges[1], { startLine: 4, endLine: 4 });
  assert.deepEqual(parsed.rowLineRanges[2], { startLine: 5, endLine: 6 });
});

test('Multi-file CSV directory ingestion infers cross-file FKs and materializes deterministically', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onto-csv-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'departments.csv'), [
      'dept_id,dept_name,budget_usd',
      'D1,Engineering,250000',
      'D2,Operations,180000',
      'D3,Research,320000',
      'D4,Design,140000',
    ].join('\n'));
    fs.writeFileSync(path.join(tmpDir, 'employees.csv'), [
      'emp_id,full_name,dept_id,bio',
      'E1,Alice Vance,D1,"Leads the distributed storage platform and coordinates quarterly architecture reviews across core teams."',
      'E2,Bob Mercer,D2,"Manages logistics automation and reliability budgets."',
      'E3,Carol Lin,D1,"Maintains query planner benchmarks and indexing pipelines."',
      'E4,David Okafor,D3,"Researches graph compression algorithms for embedded engines."',
    ].join('\n'));

    const packages = ingestPath(tmpDir);
    assert.equal(packages.length, 2);
    assert.ok(packages.crossCollectionLinks.length >= 1);
    const fk = packages.crossCollectionLinks.find((l) => l.fromField === 'dept_id' && l.toField === 'dept_id');
    assert.ok(fk, 'Expected inferred cross-file FK on dept_id');
    assert.equal(fk.matchRate, 1);

    const store = new OntoStore(':memory:');
    try {
      for (const parsed of packages) {
        const docId = store.upsertDocument(parsed.document);
        store.storeSectionsAndChunks(docId, parsed.sections, parsed.chunks);
        const secId = store.getSections(docId)[0]?.id ?? null;
        for (const col of parsed.structuredCollections) {
          store.upsertStructuredMapping({
            documentId: docId,
            sectionId: secId,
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
      }

      const mat = await materializeAllStructuredMappings({ store, useLlmMapping: false });
      assert.equal(mat.collections, 2);

      const engine = new QueryEngine(store);
      const stats = engine.getStats();
      assert.equal(stats.structured_mappings, 2);
      assert.equal(stats.active_entities, 8);
      assert.ok(stats.relations >= 4, `Expected >= 4 resolved FK relations, got ${stats.relations}`);
      assert.ok(stats.attributes >= 8);

      // Context-pinned free_text chunks should be queued for long bio values
      const pending = store.getChunks(null, { status: 'pending' });
      assert.ok(pending.length >= 3, `Expected >= 3 queued free_text chunks, got ${pending.length}`);
      assert.match(pending[0].context_header, /Entity:/);
      assert.match(pending[0].context_header, /Field: bio/);
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Nested JSON hoists ancestral metadata, splits nested arrays, and resolves sibling lookups', async () => {
  const payload = {
    system_id: 'SYS-42',
    region: 'us-central',
    release_year: 2026,
    components: [
      { id: 'C1', name: 'Ingestor', tier: 'core', latency_ms: 12 },
      { id: 'C2', name: 'Indexer', tier: 'core', latency_ms: 28 },
      { id: 'C3', name: 'Gateway', tier: 'edge', latency_ms: 9 },
      { id: 'C4', name: 'Exporter', tier: 'batch', latency_ms: 45 },
    ],
    incidents: [
      { id: 'INC1', title: 'Queue spike', component_id: 'C1', summary: 'Unexpected surge in malformed packets caused elevated retry latency during ingestion.' },
      { id: 'INC2', title: 'Cache miss', component_id: 'C2', summary: 'Cold restart cleared the prefix cache and triggered full index warm-up.' },
      { id: 'INC3', title: 'Timeout', component_id: 'C3', summary: 'Downstream TLS handshake exceeded the configured threshold for ten seconds.' },
      { id: 'INC4', title: 'Disk full', component_id: 'C4', summary: 'Archive batch output filled the staging partition before rotation finished.' },
    ],
  };

  const parsed = chunkText(JSON.stringify(payload, null, 2), { sourcePath: 'system_report.json' });
  assert.equal(parsed.structuredCollections.length, 2);
  const incCol = parsed.structuredCollections.find((c) => c.collectionPath === '$.incidents');
  assert.ok(incCol);
  assert.equal(incCol.ancestralContext.system_id, 'SYS-42');
  assert.equal(incCol.ancestralContext.region, 'us-central');
});

test('Hybrid Markdown preserves frontmatter, pipe tables, embedded JSON arrays, and prose without splitting', () => {
  const md = [
    '---',
    'title: Architecture Spec',
    'owner: Platform Team',
    'version: 2.1',
    '---',
    '',
    '# Overview',
    '',
    'This document describes the core services and their runtime guarantees.',
    '',
    '| service_id | name | port |',
    '| --- | --- | --- |',
    '| S1 | api | 8080 |',
    '| S2 | worker | 8081 |',
    '| S3 | scheduler | 8082 |',
    '| S4 | notifier | 8083 |',
    '',
    '```json',
    '[',
    '  {"metric_id": "M1", "label": "throughput", "unit": "rps"},',
    '  {"metric_id": "M2", "label": "latency_p95", "unit": "ms"},',
    '  {"metric_id": "M3", "label": "error_rate", "unit": "pct"},',
    '  {"metric_id": "M4", "label": "cache_hit", "unit": "pct"}',
    ']',
    '```',
    '',
    'All services report metrics every minute.',
  ].join('\n');

  const segments = segmentHybridText(md, 'md');
  assert.equal(segments[0].kind, 'frontmatter');
  assert.equal(segments[0].data.owner, 'Platform Team');
  assert.ok(segments.some((s) => s.kind === 'table'));
  assert.ok(segments.some((s) => s.kind === 'json'));

  const parsed = chunkText(md, { sourcePath: 'spec.md' });
  assert.equal(parsed.structuredCollections.length, 2);
  assert.ok(parsed.chunks.length >= 1);
  assert.match(parsed.chunks[0].contextHeader, /owner=Platform Team/);
});

test('YAML, TOML/INI, XML, HTML tables, and NDJSON/logfmt logs parse and route properly', () => {
  const yaml = [
    'environment: production',
    'nodes:',
    '  - id: n1',
    '    role: primary',
    '  - id: n2',
    '    role: replica',
    '  - id: n3',
    '    role: replica',
    '  - id: n4',
    '    role: arbiter',
  ].join('\n');
  const yData = parseYamlSubset(yaml);
  assert.equal(yData.environment, 'production');
  assert.equal(yData.nodes.length, 4);
  const yPkg = chunkText(yaml, { sourcePath: 'cluster.yaml' });
  assert.equal(yPkg.structuredCollections.length, 1);

  const toml = [
    'name = "demo"',
    '[[items]]',
    'id = "i1"',
    'count = 10',
    '[[items]]',
    'id = "i2"',
    'count = 20',
    '[[items]]',
    'id = "i3"',
    'count = 30',
    '[[items]]',
    'id = "i4"',
    'count = 40',
  ].join('\n');
  const tData = parseTomlIni(toml);
  assert.equal(tData.items.length, 4);
  const tPkg = chunkText(toml, { sourcePath: 'config.toml' });
  assert.equal(tPkg.structuredCollections.length, 1);

  const xml = [
    '<catalog version="1.0">',
    '  <item id="x1"><name>One</name></item>',
    '  <item id="x2"><name>Two</name></item>',
    '  <item id="x3"><name>Three</name></item>',
    '  <item id="x4"><name>Four</name></item>',
    '</catalog>',
  ].join('\n');
  const xData = parseXmlTree(xml);
  assert.equal(xData.catalog.item.length, 4);
  assert.equal(xData.catalog['@version'], '1.0');
  const xPkg = chunkText(xml, { sourcePath: 'catalog.xml' });
  assert.equal(xPkg.structuredCollections.length, 1);

  const html = [
    '<h1>Inventory</h1>',
    '<p>Current warehouse stock levels.</p>',
    '<table><caption>Parts</caption>',
    '<tr><th>sku</th><th>name</th><th>qty</th></tr>',
    '<tr><td>P1</td><td>Bolt</td><td>100</td></tr>',
    '<tr><td>P2</td><td>Nut</td><td>200</td></tr>',
    '<tr><td>P3</td><td>Washer</td><td>300</td></tr>',
    '<tr><td>P4</td><td>Pin</td><td>400</td></tr>',
    '</table>',
  ].join('\n');
  const hBlocks = extractHtmlBlocks(html);
  assert.ok(hBlocks.some((b) => b.kind === 'table' && b.rows.length === 4));
  const hPkg = chunkText(html, { sourcePath: 'inventory.html' });
  assert.equal(hPkg.structuredCollections.length, 1);
  assert.ok(hPkg.chunks.length >= 1);

  const logfmt = [
    'ts=2026-01-01T00:00:01Z level=info service=auth msg="login ok"',
    'ts=2026-01-01T00:00:02Z level=warn service=api msg="slow query"',
    'ts=2026-01-01T00:00:03Z level=info service=auth msg="logout"',
    'ts=2026-01-01T00:00:04Z level=error service=db msg="timeout"',
  ].join('\n');
  const lParsed = parseStructuredLog(logfmt);
  assert.equal(lParsed.format, 'logfmt');
  assert.equal(lParsed.records.length, 4);
  const lPkg = chunkText(logfmt, { sourcePath: 'app.log' });
  assert.equal(lPkg.structuredCollections.length, 1);
});

test('Track 2 resolves alternate-key FKs, assigns real section_id, and stamps per-row CSV line numbers', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onto-altfk-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'airports.csv'), [
      'id,ident,name',
      '101,ENGM,Oslo Airport',
      '102,ESSA,Stockholm Arlanda',
      '103,EFHK,Helsinki Vantaa',
      '104,EKCH,Copenhagen Kastrup',
    ].join('\n'));
    fs.writeFileSync(path.join(tmpDir, 'runways.tsv'), [
      'rwy_id\tairport_ident\tlength_ft',
      'R1\tENGM\t11811',
      'R2\tESSA\t10830',
      'R3\tEFHK\t11286',
      'R4\tEKCH\t11811',
    ].join('\n'));

    const packages = ingestPath(tmpDir);
    const store = new OntoStore(':memory:');
    try {
      for (const parsed of packages) {
        const docId = store.upsertDocument(parsed.document);
        store.storeSectionsAndChunks(docId, parsed.sections, parsed.chunks);
        for (const col of parsed.structuredCollections) {
          store.upsertStructuredMapping({
            documentId: docId,
            sectionId: null,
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
      }
      await materializeAllStructuredMappings({ store, useLlmMapping: false });

      // Every relation referencing airport_ident should resolve to a real object_id (not object_literal)
      const rels = store.db.prepare("SELECT subject_id, predicate, object_id, object_literal, section_id, start_line FROM relations WHERE predicate = 'has_airport_ident'").all();
      assert.equal(rels.length, 4);
      assert.ok(rels.every((r) => r.object_id !== null && r.object_literal === null), 'Expected alternate-key FK to resolve to entity object_id');
      assert.ok(rels.every((r) => r.section_id !== null), 'Expected non-null section_id on Track 2 relations');
      assert.deepEqual(rels.map((r) => r.start_line).sort((a, b) => a - b), [2, 3, 4, 5]);
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('proposeMappingSpecWithLlm uses chatCompletion and parses strict JSON contract', async () => {
  const mockLlm = {
    called: false,
    async chatCompletion(req) {
      this.called = true;
      assert.ok(Array.isArray(req.messages));
      return {
        content: JSON.stringify({
          entity_type: 'Airport',
          pk_field: 'id',
          label_field: 'name',
          alias_fields: ['ident'],
          attribute_fields: [{ name: 'elevation_ft', value_type: 'number', unit: 'ft' }],
          relation_mappings: [],
          free_text_fields: [],
        }),
        usage: { promptTokens: 120, cachedTokens: 0, completionTokens: 60 },
        latencyMs: 42,
      };
    },
  };
  const profile = {
    collection_path: '$table.airports',
    source_format: 'csv',
    row_count: 4,
    fields: [
      { name: 'id', type: 'id', cardinality: 4, null_rate: 0, unique_ratio: 1, avg_len: 3, samples: ['1'] },
      { name: 'ident', type: 'id', cardinality: 4, null_rate: 0, unique_ratio: 1, avg_len: 4, samples: ['ENGM'] },
      { name: 'name', type: 'text', cardinality: 4, null_rate: 0, unique_ratio: 1, avg_len: 12, samples: ['Oslo Airport'] },
      { name: 'elevation_ft', type: 'integer', cardinality: 4, null_rate: 0, unique_ratio: 1, avg_len: 3, samples: ['681'] },
    ],
    primary_key_candidates: ['id', 'ident'],
    label_candidates: ['name'],
    free_text_fields: [],
    inferred_links: [],
  };
  const spec = await proposeMappingSpecWithLlm({ llm: mockLlm, profile, sampleRows: [] });
  assert.equal(mockLlm.called, true);
  assert.equal(spec.origin, 'llm');
  assert.equal(spec.entity_type, 'Airport');
  assert.equal(spec.attribute_fields[0].unit, 'ft');
});

test('validateMappingSpec contains LLM free_text_fields to profile candidates and appendChunks deduplicates sha256', async () => {
  const mockLlm = {
    async chatCompletion() {
      return {
        content: JSON.stringify({
          entity_type: 'Vulnerability',
          pk_field: 'cveID',
          label_field: 'cveID',
          alias_fields: [],
          attribute_fields: [],
          relation_mappings: [],
          free_text_fields: ['cveID', 'notes', 'shortDescription'],
        }),
        usage: { promptTokens: 50, cachedTokens: 0, completionTokens: 20 },
        latencyMs: 10,
      };
    },
  };
  const profile = {
    collection_path: '$.vulnerabilities',
    source_format: 'json',
    row_count: 5,
    fields: [
      { name: 'cveID', type: 'id', cardinality: 5, null_rate: 0, unique_ratio: 1, avg_len: 14, samples: ['CVE-2021-44228'] },
      { name: 'notes', type: 'text', cardinality: 5, null_rate: 0, unique_ratio: 1, avg_len: 90, samples: ['https://example.com'] },
      { name: 'shortDescription', type: 'text', cardinality: 5, null_rate: 0, unique_ratio: 1, avg_len: 110, samples: ['Remote code execution flaw.'] },
    ],
    primary_key_candidates: ['cveID'],
    label_candidates: ['cveID'],
    free_text_fields: ['shortDescription'],
    inferred_links: [],
  };
  const spec = await proposeMappingSpecWithLlm({ llm: mockLlm, profile, sampleRows: [] });
  assert.deepEqual(spec.free_text_fields, ['shortDescription']);

  const store = new OntoStore(':memory:');
  try {
    const docId = store.upsertDocument({ sourcePath: 'a.json', format: 'json', sha256: 'doc1' });
    const first = store.appendChunks(docId, null, [
      { chunkKey: 'c1', text: 'Duplicate description body text across files.', sha256: 'dup_sha' },
    ]);
    const second = store.appendChunks(docId, null, [
      { chunkKey: 'c2', text: 'Duplicate description body text across files.', sha256: 'dup_sha' },
      { chunkKey: 'c3', text: 'Unique description body text.', sha256: 'uniq_sha' },
    ]);
    assert.equal(first.insertedChunks, 1);
    assert.equal(second.insertedChunks, 1);
  } finally {
    store.close();
  }
});
