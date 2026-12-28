import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCandidatePackage, candidatePackageToFallbackSchema } from '../src/scion/candidates.js';
import { constrainEventsToCandidates, constrainOntologyToCandidates } from '../src/scion/induction.js';

const SAMPLE_CHUNKS = [
  {
    chunk_key: 's001_p01',
    section_label: 'Clinical Study A',
    start_line: 1,
    text: 'Biomarkers such as HbA1c and fasting glucose are monitored by Endocrinology Clinic. Metformin reduced glucose levels and delayed disease progression during administration.',
  },
  {
    chunk_key: 's002_p01',
    section_label: 'Platform Postmortem',
    start_line: 12,
    text: 'Components such as Redis and Kafka are operated by Platform SRE. The failover completed after detection of latency spikes and triggered deployment rollback.',
  },
];

test('buildCandidatePackage mines candidates purely from text with zero seed ontology', () => {
  const fullPkg = buildCandidatePackage(SAMPLE_CHUNKS, { mode: 'full', seedHints: null });
  assert.equal(fullPkg.schema, 'scion_candidate_package_v1');
  assert.equal(fullPkg.mode, 'full');
  assert.equal(fullPkg.diagnostics.clustered, true);
  assert.ok(fullPkg.entities.length > 0);
  assert.ok(fullPkg.entities[0].cluster_id.startsWith('clu_ent_'));
  assert.ok(fullPkg.hypernyms.length >= 2, `Expected Hearst hypernyms, got ${fullPkg.hypernyms.length}`);
  assert.ok(fullPkg.relationships.length > 0);
  assert.ok(fullPkg.events.length > 0);

  const litePkg = buildCandidatePackage(SAMPLE_CHUNKS, { mode: 'lite', seedHints: null });
  assert.equal(litePkg.mode, 'lite');
  assert.equal(litePkg.diagnostics.clustered, false);
  assert.equal(litePkg.entities[0].cluster_id, undefined);
});

test('constrainOntologyToCandidates and constrainEventsToCandidates reject hallucinated items', () => {
  const pkg = buildCandidatePackage(SAMPLE_CHUNKS, { mode: 'full', seedHints: null });
  const ontRes = constrainOntologyToCandidates({
    entity_types: [
      { label: 'Biomarker', from_candidates: [pkg.entities[0].id], description: 'Measured indicator' },
      { label: 'AlienSpaceship', from_candidates: ['nonexistent_999'], description: 'Hallucinated' },
    ],
    relation_types: [
      { label: 'monitored_by', domain: 'Biomarker', range: 'Clinic', from_candidates: [pkg.relationships[0].id] },
      { label: 'teleports_to', domain: 'Alien', range: 'Galaxy', from_candidates: ['rel_9999'] },
    ],
  }, pkg);

  assert.equal(ontRes.entity_types.length, 1);
  assert.equal(ontRes.diagnostics.rejected_entities, 1);
  assert.equal(ontRes.relation_types.length, 1);
  assert.equal(ontRes.diagnostics.rejected_relations, 1);

  const evtRes = constrainEventsToCandidates({
    event_types: [
      { label: 'DeploymentRollback', from_candidates: [pkg.events[0].id], roles: [{ role: 'Agent' }] },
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
