import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCandidatePackage, candidatePackageToFallbackSchema } from '../src/scion/candidates.js';
import { constrainEventsToCandidates, constrainOntologyToCandidates } from '../src/scion/induction.js';
import { BASE_ONTOLOGY } from '../src/scion/base_ontology.js';

const SAMPLE_CHUNKS = [
  {
    chunk_key: 'ch01_p01',
    chapter_label: 'CHAPTER I',
    start_line: 390,
    text: 'Judge Thatcher kept the six thousand dollars at interest for Huck. Widow Douglas lived at the town house with Miss Watson. The boys planned a gang of robbers.',
  },
  {
    chunk_key: 'ch05_p01',
    chapter_label: 'CHAPTER V',
    start_line: 1044,
    text: 'Pap Finn threatened the judge and ran away from the cabin. The sheriff offered a reward of two hundred dollars for murder.',
  },
];

test('buildCandidatePackage supports full (clustered) and lite modes with evidence pointers', () => {
  const fullPkg = buildCandidatePackage(SAMPLE_CHUNKS, { mode: 'full', seedHints: BASE_ONTOLOGY });
  assert.equal(fullPkg.schema, 'scion_candidate_package_v1');
  assert.equal(fullPkg.mode, 'full');
  assert.equal(fullPkg.diagnostics.clustered, true);
  assert.ok(fullPkg.entities.length > 0);
  assert.ok(fullPkg.entities[0].cluster_id.startsWith('clu_ent_'));
  assert.ok(fullPkg.relationships.length > 0);
  assert.ok(fullPkg.events.length > 0);

  const litePkg = buildCandidatePackage(SAMPLE_CHUNKS, { mode: 'lite', seedHints: BASE_ONTOLOGY });
  assert.equal(litePkg.mode, 'lite');
  assert.equal(litePkg.diagnostics.clustered, false);
  assert.equal(litePkg.entities[0].cluster_id, undefined);
});

test('constrainOntologyToCandidates and constrainEventsToCandidates reject hallucinated items', () => {
  const pkg = buildCandidatePackage(SAMPLE_CHUNKS, { mode: 'full', seedHints: BASE_ONTOLOGY });
  const ontRes = constrainOntologyToCandidates({
    entity_types: [
      { label: 'Person', from_candidates: [pkg.entities[0].id], description: 'Human' },
      { label: 'AlienSpaceship', from_candidates: ['nonexistent_999'], description: 'Hallucinated' },
    ],
    relation_types: [
      { label: 'resides_at', domain: 'Person', range: 'Place', from_candidates: [pkg.relationships[0].id] },
      { label: 'teleports_to', domain: 'Alien', range: 'Galaxy', from_candidates: ['rel_9999'] },
    ],
  }, pkg);

  assert.equal(ontRes.entity_types.length, 1);
  assert.equal(ontRes.diagnostics.rejected_entities, 1);
  assert.equal(ontRes.relation_types.length, 1);
  assert.equal(ontRes.diagnostics.rejected_relations, 1);

  const evtRes = constrainEventsToCandidates({
    event_types: [
      { label: 'CrimeOrViolence', from_candidates: [pkg.events[0].id], roles: [{ role: 'Perpetrator' }] },
      { label: 'QuantumTimeWarp', from_candidates: ['evt_9999'], roles: [{ role: 'Pilot' }] },
    ],
  }, pkg);
  assert.equal(evtRes.event_types.length, 1);
  assert.equal(evtRes.diagnostics.rejected_events, 1);

  const fb = candidatePackageToFallbackSchema(pkg);
  assert.ok(fb.entity_types.length > 0);
  assert.ok(fb.relation_types.length > 0);
  assert.ok(fb.event_types.length > 0);
});
