import assert from 'node:assert/strict';
import test from 'node:test';
import { OntoStore } from '../src/db/store.js';
import { QueryEngine } from '../src/query/engine.js';
import { exportJsonLd, exportTurtle } from '../src/export/exporters.js';
import { BASE_ONTOLOGY } from '../src/scion/base_ontology.js';

test('OntoStore supports entity merge, FTS5 search, shortest path, read-only SQL guard, and RDF/JSON-LD export', () => {
  const store = new OntoStore(':memory:');
  const engine = new QueryEngine(store);

  const docId = store.upsertDocument({
    filePath: '/tmp/test.txt', title: 'Test', author: 'Mark',
    settingNote: 'River', timeNote: 'Past', totalLines: 20, totalWords: 100, sha256: 'abc'.padEnd(64, '0'),
  });
  store.storeChaptersAndChunks(docId, [
    { chapterIndex: 1, label: 'CHAPTER I', title: 'Start', startLine: 1, endLine: 20, startChar: 0, endChar: 100, wordCount: 20 },
  ], [
    { chunkIndex: 1, chunkKey: 'ch01_p01', chapterIndex: 1, chapterLabel: 'CHAPTER I', startLine: 1, endLine: 20, startChar: 0, endChar: 100, wordCount: 20, sha256: 'def'.padEnd(64, '0'), text: 'Widow Douglas cared for Huck Finn and Aunt Sally Phelps knew Tom Sawyer.' },
  ]);
  store.saveOntologyVersion({ versionName: 'base', stage: 'base', schema: BASE_ONTOLOGY, setActive: true });

  const widow = store.upsertEntity({ canonicalName: 'Widow Douglas', entityType: 'Person', description: 'Guardian' });
  const huck = store.upsertEntity({ canonicalName: 'Huck', entityType: 'Person', description: 'Boy' });
  const huckFull = store.upsertEntity({ canonicalName: 'Huckleberry Finn', entityType: 'Person', description: 'Narrator' });
  const tom = store.upsertEntity({ canonicalName: 'Tom Sawyer', entityType: 'Person', description: 'Friend' });
  const sally = store.upsertEntity({ canonicalName: 'Aunt Sally Phelps', entityType: 'Person', description: 'Tom aunt' });

  store.db.prepare('INSERT INTO relations (subject_id, predicate, object_id, chapter_id, chunk_id, epistemic_status) VALUES (?, ?, ?, 1, 1, ?)').run(widow, 'guardian_of', huck, 'observed_fact');
  store.db.prepare('INSERT INTO relations (subject_id, predicate, object_id, chapter_id, chunk_id, epistemic_status) VALUES (?, ?, ?, 1, 1, ?)').run(huckFull, 'companion_of', tom, 'observed_fact');
  store.db.prepare('INSERT INTO relations (subject_id, predicate, object_id, chapter_id, chunk_id, epistemic_status) VALUES (?, ?, ?, 1, 1, ?)').run(tom, 'relative_of', sally, 'observed_fact');

  // Merge Huck -> Huckleberry Finn
  const merged = store.mergeEntities({ sourceId: huck, targetId: huckFull, reason: 'same person', similarityScore: 0.9 });
  assert.equal(merged.merged, true);
  store.rebuildEntityAndEventFts();

  // Path should now connect Widow Douglas -> Huckleberry Finn -> Tom Sawyer -> Aunt Sally Phelps (3 hops)
  const path = engine.findShortestPath('Widow Douglas', 'Aunt Sally Phelps');
  assert.equal(path.found, true);
  assert.equal(path.hops, 3);

  // FTS5 search finds merged entity by old alias "Huck"
  const fts = engine.searchAll('Huck');
  assert.ok(fts.entities.some((e) => e.canonical_name === 'Huckleberry Finn'));
  assert.ok(fts.chunks.length === 1);

  // Read-only SQL guard rejects mutation
  assert.throws(() => engine.runReadOnlySql('DELETE FROM entities'), /Only read-only/);
  const ro = engine.runReadOnlySql('SELECT COUNT(*) AS c FROM entities WHERE merged_into_id IS NULL');
  assert.equal(ro.rows[0].c, 4);

  // Exports
  const ttl = exportTurtle(store);
  assert.match(ttl, /@prefix onto:/);
  assert.match(ttl, /Huckleberry Finn/);
  const jsonld = JSON.parse(exportJsonLd(store));
  assert.ok(Array.isArray(jsonld['@graph']) && jsonld['@graph'].length >= 7);

  store.close();
});
