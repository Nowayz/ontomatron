import assert from 'node:assert/strict';
import test from 'node:test';
import { OntoStore } from '../src/db/store.js';
import { QueryEngine } from '../src/query/engine.js';
import { exportJsonLd, exportTurtle } from '../src/export/exporters.js';
import { loadOntologyFile } from '../src/scion/ontology_loader.js';

test('OntoStore supports domain-agnostic sections, attributes, merges, FTS5, shortest path, RO SQL, and exports', () => {
  const store = new OntoStore(':memory:');
  const engine = new QueryEngine(store);
  const upper = loadOntologyFile('examples/ontologies/general_upper.json');

  const docId = store.upsertDocument({
    sourcePath: '/tmp/services.md',
    format: 'md',
    title: 'Service Architecture',
    metadata: { owner: 'platform' },
    totalLines: 20,
    totalWords: 40,
    sha256: 'abc'.padEnd(64, '0'),
  });
  store.storeSectionsAndChunks(docId, [
    { sectionIndex: 1, label: 'Topology', title: 'Core Services', startLine: 1, endLine: 20, startChar: 0, endChar: 100, wordCount: 20 },
  ], [
    { chunkIndex: 1, chunkKey: 's001_p01', sectionIndex: 1, sectionLabel: 'Topology', startLine: 1, endLine: 20, startChar: 0, endChar: 100, wordCount: 20, sha256: 'def'.padEnd(64, '0'), text: 'API Gateway routes traffic to Auth Service which reads from Postgres DB.' },
  ]);
  store.saveOntologyVersion({ versionName: upper.name, stage: 'induced', schema: upper, setActive: true });

  const gw = store.upsertEntity({ canonicalName: 'API Gateway', entityType: 'Artifact', description: 'Edge proxy' });
  const auth = store.upsertEntity({ canonicalName: 'Auth', entityType: 'Artifact', description: 'Short name' });
  const authFull = store.upsertEntity({ canonicalName: 'Auth Service', entityType: 'Artifact', description: 'Token verifier' });
  const pg = store.upsertEntity({ canonicalName: 'Postgres DB', entityType: 'Artifact', description: 'Primary database' });

  store.db.prepare('INSERT INTO relations (subject_id, predicate, object_id, section_id, chunk_id, epistemic_status) VALUES (?, ?, ?, 1, 1, ?)').run(gw, 'routes_to', auth, 'observed_fact');
  store.db.prepare('INSERT INTO relations (subject_id, predicate, object_id, section_id, chunk_id, epistemic_status) VALUES (?, ?, ?, 1, 1, ?)').run(authFull, 'reads_from', pg, 'observed_fact');
  store.db.prepare('INSERT INTO entity_attributes (entity_id, attr_key, attr_value, value_type, numeric_value, unit, section_id, chunk_id, epistemic_status) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)').run(gw, 'p99_latency', '42 ms', 'number', 42, 'ms', 'observed_fact');

  const merged = store.mergeEntities({ sourceId: auth, targetId: authFull, reason: 'short name', similarityScore: 0.9 });
  assert.equal(merged.merged, true);
  store.rebuildEntityAndEventFts();

  // Shortest path connects API Gateway -> Auth Service -> Postgres DB (2 hops)
  const pathRes = engine.findShortestPath('API Gateway', 'Postgres DB');
  assert.equal(pathRes.found, true);
  assert.equal(pathRes.hops, 2);

  // Attribute numeric/unit query
  const attrs = engine.queryAttributes({ key: 'latency', minValue: 10, unit: 'ms' });
  assert.equal(attrs.length, 1);
  assert.equal(attrs[0].numeric_value, 42);

  // FTS5 search finds merged entity by old alias "Auth"
  const fts = engine.searchAll('Auth');
  assert.ok(fts.entities.some((e) => e.canonical_name === 'Auth Service'));
  assert.equal(fts.chunks.length, 1);

  // Read-only SQL guard
  assert.throws(() => engine.runReadOnlySql('DELETE FROM entities'), /Only read-only/);
  const ro = engine.runReadOnlySql('SELECT COUNT(*) AS c FROM entities WHERE merged_into_id IS NULL');
  assert.equal(ro.rows[0].c, 3);

  // Exports
  const ttl = exportTurtle(store);
  assert.match(ttl, /@prefix onto:/);
  assert.match(ttl, /Auth Service/);
  const jsonld = JSON.parse(exportJsonLd(store));
  assert.ok(Array.isArray(jsonld['@graph']) && jsonld['@graph'].length >= 6);

  store.close();
});
