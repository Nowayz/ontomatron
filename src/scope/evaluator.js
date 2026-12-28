import { cosineVec, linearSumAssignmentMax, normalizeLabel, semanticSimilarity, textVector } from '../scion/similarity.js';

/**
 * SCOPE Schema-Graph Similarity Evaluator (Appendix E of arXiv:2607.21610).
 * Normalizes RE edges as (domain, rel_type, range) and EE edges as (event_type, role, ARG).
 * Computes Literal F1, Fuzzy F1, Continuous F1 (Hungarian), and Graph F1 (2-hop smoothing + Hungarian).
 */

export function schemaToEdges(schema) {
  const edges = [];
  const seen = new Set();
  const push = (s, p, o, kind) => {
    const ns = normalizeLabel(s);
    const np = normalizeLabel(p);
    const no = kind === 'ee' ? 'arg' : normalizeLabel(o);
    if (!ns || !np || !no) return;
    const key = `${kind}|${ns}|${np}|${no}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ s: ns, p: np, o: no, kind, key });
  };

  for (const rt of schema?.relation_types || []) {
    if (rt.status === 'demoted_extension' || rt.status === 'deprecated') continue;
    push(rt.domain || 'entity', rt.label || rt.rel_type, rt.range || 'entity', 're');
  }
  for (const ev of schema?.event_types || []) {
    if (ev.status === 'demoted_extension' || ev.status === 'deprecated') continue;
    for (const r of ev.roles || []) {
      const rName = typeof r === 'string' ? r : r.role;
      push(ev.label || ev.event_type, rName, 'ARG', 'ee');
    }
  }
  return edges;
}

function f1(p, r) {
  return p + r > 0 ? (2 * p * r) / (p + r) : 0;
}

function round4(x) {
  return Number(x.toFixed(4));
}

function edgeSim(e, g) {
  return Math.min(
    semanticSimilarity(e.s, g.s),
    semanticSimilarity(e.p, g.p),
    semanticSimilarity(e.o, g.o)
  );
}

function smoothGraphNodeVectors(edges, iterations = 2, alpha = 0.5) {
  const adj = new Map();
  const addEdge = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
  };
  const nodeLabel = new Map();
  for (const e of edges) {
    const sn = `N:${e.s}`;
    const pn = `P:${e.p}`;
    const on = `N:${e.o}`;
    nodeLabel.set(sn, e.s);
    nodeLabel.set(pn, e.p);
    nodeLabel.set(on, e.o);
    addEdge(sn, pn);
    addEdge(pn, on);
  }

  let vecs = new Map();
  for (const [id, lbl] of nodeLabel.entries()) {
    vecs.set(id, textVector(lbl));
  }

  for (let k = 0; k < iterations; k++) {
    const next = new Map();
    for (const [id, v] of vecs.entries()) {
      const nbrs = adj.get(id);
      if (!nbrs || nbrs.size === 0) {
        next.set(id, v);
        continue;
      }
      const out = new Map();
      for (const [dim, val] of v.entries()) {
        out.set(dim, (out.get(dim) || 0) + alpha * val);
      }
      const weight = (1 - alpha) / nbrs.size;
      for (const nid of nbrs) {
        const nv = vecs.get(nid);
        for (const [dim, val] of nv.entries()) {
          out.set(dim, (out.get(dim) || 0) + weight * val);
        }
      }
      let normSq = 0;
      for (const val of out.values()) normSq += val * val;
      const inv = normSq > 0 ? 1 / Math.sqrt(normSq) : 0;
      if (inv > 0) {
        for (const [dim, val] of out.entries()) out.set(dim, val * inv);
      }
      next.set(id, out);
    }
    vecs = next;
  }

  return [...vecs.entries()].map(([id, vec]) => ({ id, vec }));
}

export function evaluateScope(predSchema, goldSchema, { tau = 0.75, alpha = 0.5, iterations = 2 } = {}) {
  const Epred = schemaToEdges(predSchema);
  const Egold = schemaToEdges(goldSchema);

  if (Epred.length === 0 && Egold.length === 0) {
    const perfect = { precision: 1, recall: 1, f1: 1 };
    return {
      pred_edge_count: 0,
      gold_edge_count: 0,
      literal: perfect,
      fuzzy: perfect,
      continuous: perfect,
      graph: perfect,
    };
  }
  if (Epred.length === 0 || Egold.length === 0) {
    const zero = { precision: 0, recall: 0, f1: 0 };
    return {
      pred_edge_count: Epred.length,
      gold_edge_count: Egold.length,
      literal: zero,
      fuzzy: zero,
      continuous: zero,
      graph: zero,
    };
  }

  // 1. Literal F1
  const goldKeys = new Set(Egold.map((e) => e.key));
  const tpLit = Epred.filter((e) => goldKeys.has(e.key)).length;
  const pLit = tpLit / Epred.length;
  const rLit = tpLit / Egold.length;

  // Similarity matrix for Fuzzy & Continuous F1
  const S = Epred.map((e) => Egold.map((g) => edgeSim(e, g)));

  // 2. Fuzzy F1
  let predHit = 0;
  for (let i = 0; i < Epred.length; i++) {
    let best = 0;
    for (let j = 0; j < Egold.length; j++) if (S[i][j] > best) best = S[i][j];
    if (best >= tau) predHit++;
  }
  let goldHit = 0;
  for (let j = 0; j < Egold.length; j++) {
    let best = 0;
    for (let i = 0; i < Epred.length; i++) if (S[i][j] > best) best = S[i][j];
    if (best >= tau) goldHit++;
  }
  const pFuzzy = predHit / Epred.length;
  const rFuzzy = goldHit / Egold.length;

  // 3. Continuous F1 (Hungarian soft assignment)
  const contAssign = linearSumAssignmentMax(S);
  const pCont = contAssign.totalWeight / Epred.length;
  const rCont = contAssign.totalWeight / Egold.length;

  // 4. Graph F1 (2-hop smoothed node embeddings + Hungarian assignment)
  const nodesPred = smoothGraphNodeVectors(Epred, iterations, alpha);
  const nodesGold = smoothGraphNodeVectors(Egold, iterations, alpha);
  const G = nodesPred.map((np) => nodesGold.map((ng) => cosineVec(np.vec, ng.vec)));
  const graphAssign = linearSumAssignmentMax(G);
  const pGraph = graphAssign.totalWeight / nodesPred.length;
  const rGraph = graphAssign.totalWeight / nodesGold.length;

  return {
    pred_edge_count: Epred.length,
    gold_edge_count: Egold.length,
    tau,
    literal: { precision: round4(pLit), recall: round4(rLit), f1: round4(f1(pLit, rLit)) },
    fuzzy: { precision: round4(pFuzzy), recall: round4(rFuzzy), f1: round4(f1(pFuzzy, rFuzzy)) },
    continuous: { precision: round4(pCont), recall: round4(rCont), f1: round4(f1(pCont, rCont)) },
    graph: { precision: round4(pGraph), recall: round4(rGraph), f1: round4(f1(pGraph, rGraph)) },
  };
}
