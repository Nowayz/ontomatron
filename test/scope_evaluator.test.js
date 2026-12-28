import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateScope } from '../src/scope/evaluator.js';
import { linearSumAssignmentMax } from '../src/scion/similarity.js';

test('linearSumAssignmentMax solves exact maximum-weight bipartite matching', () => {
  const mat = [
    [10, 1, 1],
    [1, 1, 10],
    [1, 10, 1],
  ];
  const res = linearSumAssignmentMax(mat);
  assert.equal(res.totalWeight, 30);
});

test('evaluateScope scores identical schemas = 1.0, disjoint = 0.0, and near-matches higher on soft metrics', () => {
  const gold = {
    relation_types: [
      { label: 'resides_at', domain: 'Person', range: 'Place' },
      { label: 'parent_of', domain: 'Person', range: 'Person' },
    ],
    event_types: [
      { label: 'CrimeOrViolence', roles: [{ role: 'Perpetrator' }, { role: 'Victim' }] },
    ],
  };

  const identical = evaluateScope(gold, gold);
  assert.equal(identical.literal.f1, 1);
  assert.equal(identical.fuzzy.f1, 1);
  assert.equal(identical.continuous.f1, 1);
  assert.equal(identical.graph.f1, 1);

  const disjoint = {
    relation_types: [{ label: 'orbits', domain: 'Planet', range: 'Star' }],
    event_types: [],
  };
  const dScore = evaluateScope(disjoint, gold);
  assert.equal(dScore.literal.f1, 0);
  assert.equal(dScore.fuzzy.f1, 0);
  assert.ok(dScore.continuous.f1 < 0.2);

  const near = {
    relation_types: [
      { label: 'reside_at', domain: 'Person', range: 'Place' },
      { label: 'parents_of', domain: 'Person', range: 'Person' },
    ],
    event_types: [
      { label: 'CrimeViolence', roles: [{ role: 'Perpetrator' }, { role: 'Victim' }] },
    ],
  };
  const nScore = evaluateScope(near, gold);
  assert.equal(nScore.literal.f1, 0);
  assert.ok(nScore.continuous.f1 > 0.70, `Expected continuous F1 > 0.70, got ${nScore.continuous.f1}`);
  assert.ok(nScore.graph.f1 > 0.75, `Expected graph F1 > 0.75, got ${nScore.graph.f1}`);
});
