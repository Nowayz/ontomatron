import { lexicalSimilarity, normalizeLabel, semanticSimilarity } from './similarity.js';

/**
 * SCION Stage 3: Conservative Ontology Fusion (Appendix D.5 & Appendix G).
 * Checks: (1) lexical similarity, (2) semantic vector similarity, (3) structural compatibility.
 * Structural conflicts (e.g., incompatible domain/range like treats(Drug->Disease) vs
 * treats(Doctor->Patient)) are NEVER silently merged: they are preserved as demoted_extension
 * with an explicit conflict_reason and full provenance audit log.
 */

const EQUIV_LEX_THRESHOLD = 0.85;
const EQUIV_SEM_THRESHOLD = 0.78;
const RELATED_SEM_THRESHOLD = 0.56;

function buildEntityTypeMap(entityTypes) {
  const map = new Map();
  for (const et of entityTypes || []) {
    map.set(normalizeLabel(et.label), et);
  }
  return map;
}

function typesCompatible(typeA, typeB, entityMap) {
  const na = normalizeLabel(typeA);
  const nb = normalizeLabel(typeB);
  if (!na || !nb) return true;
  if (na === nb) return true;
  if (na === 'entity' || nb === 'entity' || na === 'arg' || nb === 'arg') return true;
  if (semanticSimilarity(na, nb) >= 0.82) return true;

  // Check declared subtype hierarchy
  const ea = entityMap.get(na);
  if (ea?.parent_label && normalizeLabel(ea.parent_label) === nb) return true;
  const eb = entityMap.get(nb);
  if (eb?.parent_label && normalizeLabel(eb.parent_label) === na) return true;

  return false;
}

function roleSignatureCompatible(inducedRoles, baseRoles) {
  const ir = (inducedRoles || []).map((r) => normalizeLabel(typeof r === 'string' ? r : r.role)).filter(Boolean);
  const br = (baseRoles || []).map((r) => normalizeLabel(typeof r === 'string' ? r : r.role)).filter(Boolean);
  if (ir.length === 0 || br.length === 0) return { ok: true, overlap: 0 };

  let matched = 0;
  for (const r1 of ir) {
    if (br.some((r2) => r1 === r2 || semanticSimilarity(r1, r2) >= 0.72)) {
      matched++;
    }
  }
  const overlap = matched / Math.min(ir.length, br.length);
  return { ok: overlap >= 0.4, overlap };
}

export function fuseOntologies(baseOntology, inducedOntology) {
  const entityMap = buildEntityTypeMap([
    ...(baseOntology.entity_types || []),
    ...(inducedOntology.entity_types || []),
  ]);

  const fusedEntities = (baseOntology.entity_types || []).map((e) => ({
    ...e,
    origin: e.origin || 'base',
    status: 'active',
    synonyms: [...(e.synonyms || [])],
    evidence: [...(e.evidence || [])],
  }));
  const fusedRelations = (baseOntology.relation_types || []).map((r) => ({
    ...r,
    origin: r.origin || 'base',
    status: 'active',
    evidence: [...(r.evidence || [])],
  }));
  const fusedEvents = (baseOntology.event_types || []).map((ev) => ({
    ...ev,
    origin: ev.origin || 'base',
    status: 'active',
    triggers: [...(ev.triggers || [])],
    roles: (ev.roles || []).map((r) => ({ ...r })),
    evidence: [...(ev.evidence || [])],
  }));

  const logs = [];
  let mergedCount = 0;
  let hierarchyCount = 0;
  let insertedCount = 0;
  let demotedCount = 0;

  // 1. Fuse Entity Types
  for (const ind of inducedOntology.entity_types || []) {
    let best = null;
    let bestLex = 0;
    let bestSem = 0;
    for (const base of fusedEntities) {
      const lex = lexicalSimilarity(ind.label, base.label);
      const sem = semanticSimilarity(ind.label, base.label);
      if (Math.max(lex, sem) > Math.max(bestLex, bestSem)) {
        best = base;
        bestLex = lex;
        bestSem = sem;
      }
    }

    if (best && (bestLex >= EQUIV_LEX_THRESHOLD || bestSem >= EQUIV_SEM_THRESHOLD)) {
      if (normalizeLabel(ind.label) !== normalizeLabel(best.label)) {
        if (!best.synonyms.includes(ind.label)) best.synonyms.push(ind.label);
      }
      if (ind.evidence?.length) {
        best.evidence.push(...ind.evidence.filter((x) => !best.evidence.includes(x)).slice(0, 3));
      }
      mergedCount++;
      logs.push({
        item_kind: 'entity_type',
        induced_item: ind,
        base_item: best,
        mapping_type: 'equivalent',
        decision: 'merged',
        lexical_score: Number(bestLex.toFixed(4)),
        semantic_score: Number(bestSem.toFixed(4)),
        structural_ok: true,
        conflict_reason: null,
        evidence: ind.evidence || [],
      });
    } else if (best && bestSem >= RELATED_SEM_THRESHOLD) {
      const ext = {
        ...ind,
        parent_label: ind.parent_label || best.label,
        origin: 'induced_extension',
        status: 'active',
      };
      fusedEntities.push(ext);
      entityMap.set(normalizeLabel(ext.label), ext);
      hierarchyCount++;
      logs.push({
        item_kind: 'entity_type',
        induced_item: ind,
        base_item: best,
        mapping_type: 'narrower',
        decision: 'hierarchy_added',
        lexical_score: Number(bestLex.toFixed(4)),
        semantic_score: Number(bestSem.toFixed(4)),
        structural_ok: true,
        conflict_reason: null,
        evidence: ind.evidence || [],
      });
    } else {
      const ext = { ...ind, origin: 'induced_extension', status: 'active' };
      fusedEntities.push(ext);
      entityMap.set(normalizeLabel(ext.label), ext);
      insertedCount++;
      logs.push({
        item_kind: 'entity_type',
        induced_item: ind,
        base_item: null,
        mapping_type: 'unmatched',
        decision: 'inserted_extension',
        lexical_score: Number(bestLex.toFixed(4)),
        semantic_score: Number(bestSem.toFixed(4)),
        structural_ok: true,
        conflict_reason: null,
        evidence: ind.evidence || [],
      });
    }
  }

  // 2. Fuse Relation Types (strict domain/range structural check!)
  for (const ind of inducedOntology.relation_types || []) {
    let best = null;
    let bestLex = 0;
    let bestSem = 0;
    let bestStruct = false;

    for (const base of fusedRelations.filter((r) => r.origin === 'base')) {
      const lex = lexicalSimilarity(ind.label, base.label);
      const sem = semanticSimilarity(ind.label, base.label);
      const structOk = typesCompatible(ind.domain, base.domain, entityMap)
        && typesCompatible(ind.range, base.range, entityMap);
      // Rank primarily by label similarity, break ties with structural compatibility
      const score = Math.max(lex, sem) + (structOk ? 0.05 : 0);
      const curBest = Math.max(bestLex, bestSem) + (bestStruct ? 0.05 : 0);
      if (score > curBest) {
        best = base;
        bestLex = lex;
        bestSem = sem;
        bestStruct = structOk;
      }
    }

    const labelMatched = best && (bestLex >= EQUIV_LEX_THRESHOLD || bestSem >= EQUIV_SEM_THRESHOLD);
    if (labelMatched && bestStruct) {
      if (ind.evidence?.length) {
        best.evidence.push(...ind.evidence.filter((x) => !best.evidence.includes(x)).slice(0, 3));
      }
      mergedCount++;
      logs.push({
        item_kind: 'relation_type',
        induced_item: ind,
        base_item: best,
        mapping_type: 'equivalent',
        decision: 'merged',
        lexical_score: Number(bestLex.toFixed(4)),
        semantic_score: Number(bestSem.toFixed(4)),
        structural_ok: true,
        conflict_reason: null,
        evidence: ind.evidence || [],
      });
    } else if (labelMatched && !bestStruct) {
      // SCION conservative rejection (Table 26): NEVER merge domain/range-incompatible relations!
      const demoted = { ...ind, origin: 'induced_demoted', status: 'demoted_extension' };
      fusedRelations.push(demoted);
      demotedCount++;
      logs.push({
        item_kind: 'relation_type',
        induced_item: ind,
        base_item: best,
        mapping_type: 'equivalent',
        decision: 'demoted_extension',
        lexical_score: Number(bestLex.toFixed(4)),
        semantic_score: Number(bestSem.toFixed(4)),
        structural_ok: false,
        conflict_reason: `domain_range_incompatible: induced(${ind.domain}->${ind.range}) vs base(${best.domain}->${best.range})`,
        evidence: ind.evidence || [],
      });
    } else {
      const ext = { ...ind, origin: 'induced_extension', status: 'active' };
      fusedRelations.push(ext);
      insertedCount++;
      logs.push({
        item_kind: 'relation_type',
        induced_item: ind,
        base_item: best && bestSem >= RELATED_SEM_THRESHOLD ? best : null,
        mapping_type: best && bestSem >= RELATED_SEM_THRESHOLD ? 'related' : 'unmatched',
        decision: 'inserted_extension',
        lexical_score: Number(bestLex.toFixed(4)),
        semantic_score: Number(bestSem.toFixed(4)),
        structural_ok: true,
        conflict_reason: null,
        evidence: ind.evidence || [],
      });
    }
  }

  // 3. Fuse Event Types (role-signature compatibility check!)
  for (const ind of inducedOntology.event_types || []) {
    let best = null;
    let bestLex = 0;
    let bestSem = 0;
    for (const base of fusedEvents.filter((e) => e.origin === 'base')) {
      const lex = lexicalSimilarity(ind.label, base.label);
      const sem = semanticSimilarity(ind.label, base.label);
      if (Math.max(lex, sem) > Math.max(bestLex, bestSem)) {
        best = base;
        bestLex = lex;
        bestSem = sem;
      }
    }

    const labelMatched = best && (bestLex >= EQUIV_LEX_THRESHOLD || bestSem >= EQUIV_SEM_THRESHOLD);
    if (labelMatched) {
      const roleCheck = roleSignatureCompatible(ind.roles, best.roles);
      if (roleCheck.ok) {
        // Merge triggers & additive roles
        for (const t of ind.triggers || []) {
          if (!best.triggers.includes(t)) best.triggers.push(t);
        }
        const existingRoleNorms = new Set(best.roles.map((r) => normalizeLabel(r.role)));
        for (const r of ind.roles || []) {
          if (!existingRoleNorms.has(normalizeLabel(r.role))) {
            best.roles.push(r);
            existingRoleNorms.add(normalizeLabel(r.role));
          }
        }
        if (ind.evidence?.length) {
          best.evidence.push(...ind.evidence.filter((x) => !best.evidence.includes(x)).slice(0, 3));
        }
        mergedCount++;
        logs.push({
          item_kind: 'event_type',
          induced_item: ind,
          base_item: best,
          mapping_type: 'equivalent',
          decision: 'merged',
          lexical_score: Number(bestLex.toFixed(4)),
          semantic_score: Number(bestSem.toFixed(4)),
          structural_ok: true,
          conflict_reason: null,
          evidence: ind.evidence || [],
        });
      } else {
        const demoted = { ...ind, origin: 'induced_demoted', status: 'demoted_extension' };
        fusedEvents.push(demoted);
        demotedCount++;
        logs.push({
          item_kind: 'event_type',
          induced_item: ind,
          base_item: best,
          mapping_type: 'equivalent',
          decision: 'demoted_extension',
          lexical_score: Number(bestLex.toFixed(4)),
          semantic_score: Number(bestSem.toFixed(4)),
          structural_ok: false,
          conflict_reason: `role_signature_incompatible (overlap=${roleCheck.overlap.toFixed(2)})`,
          evidence: ind.evidence || [],
        });
      }
    } else {
      const ext = { ...ind, origin: 'induced_extension', status: 'active' };
      fusedEvents.push(ext);
      insertedCount++;
      logs.push({
        item_kind: 'event_type',
        induced_item: ind,
        base_item: null,
        mapping_type: 'unmatched',
        decision: 'inserted_extension',
        lexical_score: Number(bestLex.toFixed(4)),
        semantic_score: Number(bestSem.toFixed(4)),
        structural_ok: true,
        conflict_reason: null,
        evidence: ind.evidence || [],
      });
    }
  }

  return {
    fusedSchema: {
      name: `${baseOntology.name}_fused`,
      entity_types: fusedEntities,
      relation_types: fusedRelations,
      event_types: fusedEvents,
    },
    logs,
    summary: {
      total_induced_items: logs.length,
      merged: mergedCount,
      hierarchy_added: hierarchyCount,
      inserted_extension: insertedCount,
      demoted_extension: demotedCount,
      conflict_rate: logs.length ? Number((demotedCount / logs.length).toFixed(4)) : 0,
      accept_rate: logs.length ? Number(((mergedCount + hierarchyCount) / logs.length).toFixed(4)) : 0,
    },
  };
}
