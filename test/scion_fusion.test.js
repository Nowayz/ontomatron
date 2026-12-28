import assert from 'node:assert/strict';
import test from 'node:test';
import { fuseOntologies } from '../src/scion/fusion.js';

test('SCION fusion merges compatible items, adds extensions, and demotes structural conflicts (Table 26)', () => {
  const base = {
    name: 'base_test',
    entity_types: [
      { label: 'Doctor', description: 'Physician' },
      { label: 'Patient', description: 'Sick person' },
      { label: 'Drug', description: 'Medication' },
      { label: 'Disease', description: 'Illness' },
      { label: 'Person', description: 'Human' },
      { label: 'Location', description: 'Place' },
    ],
    relation_types: [
      { label: 'place_of_birth', domain: 'Person', range: 'Location' },
      { label: 'treats', domain: 'Doctor', range: 'Patient' },
    ],
    event_types: [
      {
        label: 'DataBreach',
        triggers: ['breach'],
        roles: [{ role: 'Victim' }, { role: 'Attacker' }],
      },
    ],
  };

  const induced = {
    entity_types: [
      { label: 'Doctor', description: 'Medical practitioner' },
      { label: 'RiverBoat', description: 'Steamboat vessel' },
    ],
    relation_types: [
      // Compatible merge
      { label: 'place_of_birth', domain: 'Person', range: 'Location' },
      // Structural conflict: MUST be demoted, NOT merged!
      { label: 'treats', domain: 'Drug', range: 'Disease' },
      // Unmatched extension
      { label: 'navigates', domain: 'Person', range: 'RiverBoat' },
    ],
    event_types: [
      {
        label: 'DataBreach',
        triggers: ['leak'],
        roles: [{ role: 'Victim' }, { role: 'Attacker' }],
      },
    ],
  };

  const res = fuseOntologies(base, induced);
  const birthLog = res.logs.find((l) => l.item_kind === 'relation_type' && l.induced_item.label === 'place_of_birth');
  assert.equal(birthLog.decision, 'merged');
  assert.equal(birthLog.structural_ok, true);

  const treatsLog = res.logs.find((l) => l.item_kind === 'relation_type' && l.induced_item.label === 'treats');
  assert.equal(treatsLog.decision, 'demoted_extension');
  assert.equal(treatsLog.structural_ok, false);
  assert.match(treatsLog.conflict_reason, /domain_range_incompatible/);

  const navLog = res.logs.find((l) => l.item_kind === 'relation_type' && l.induced_item.label === 'navigates');
  assert.equal(navLog.decision, 'inserted_extension');

  const breachLog = res.logs.find((l) => l.item_kind === 'event_type' && l.induced_item.label === 'DataBreach');
  assert.equal(breachLog.decision, 'merged');

  // Verify base treats(Doctor->Patient) remains intact and demoted copy is tagged demoted_extension
  const baseTreats = res.fusedSchema.relation_types.find((r) => r.label === 'treats' && r.domain === 'Doctor');
  const demotedTreats = res.fusedSchema.relation_types.find((r) => r.label === 'treats' && r.domain === 'Drug');
  assert.equal(baseTreats.status, 'active');
  assert.equal(demotedTreats.status, 'demoted_extension');
});
