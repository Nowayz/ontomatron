/**
 * Zero-dependency lexical/semantic similarity and exact Hungarian assignment
 * (Kuhn-Munkres) for SCION fusion & SCOPE schema-graph similarity metrics.
 */

export function normalizeLabel(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/([\p{Ll}\p{Lo}\p{N}])(\p{Lu})/gu, '$1 $2')
    .toLowerCase()
    .replace(/[_\-\/\.]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenSet(value) {
  const norm = normalizeLabel(value);
  if (!norm) return new Set();
  return new Set(norm.split(' ').filter(Boolean));
}

export function tokenOverlap(a, b) {
  const ta = tokenSet(a);
  const tb = tokenSet(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  return inter / Math.max(ta.size, tb.size);
}

export function lexicalSimilarity(a, b) {
  const na = normalizeLabel(a);
  const nb = normalizeLabel(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1.0;

  // Check singular/plural minor match
  if (na + 's' === nb || nb + 's' === na || na + 'es' === nb || nb + 'es' === na) {
    return 0.94;
  }

  const ta = tokenSet(na);
  const tb = tokenSet(nb);
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  const dice = (2 * inter) / (ta.size + tb.size);
  const overlap = inter / Math.max(ta.size, tb.size);
  return Math.max(dice, overlap * 0.95);
}

/**
 * Builds a deterministic L2-normalized sparse embedding vector combining
 * word unigrams, word bigrams, and character 3-grams/4-grams.
 */
export function textVector(label) {
  const norm = normalizeLabel(label);
  const vec = new Map();
  if (!norm) return vec;

  const words = norm.split(' ').filter(Boolean);
  for (const w of words) {
    vec.set(`w:${w}`, (vec.get(`w:${w}`) || 0) + 1.0);
    // Light stem proxy (handles plural/verb inflections cleanly)
    const stem = w.length > 3 ? w.replace(/(ing|tion|ment|ness|able|ible|ies|ied|ed|es|s)$/, '') : w;
    if (stem) {
      vec.set(`s:${stem}`, (vec.get(`s:${stem}`) || 0) + 1.2);
    }
    if (w.length > 4 && w.endsWith('e')) {
      vec.set(`s:${w.slice(0, -1)}`, (vec.get(`s:${w.slice(0, -1)}`) || 0) + 0.8);
    }
  }
  for (let i = 0; i + 1 < words.length; i++) {
    const bg = `${words[i]}_${words[i + 1]}`;
    vec.set(`b:${bg}`, (vec.get(`b:${bg}`) || 0) + 0.4);
  }
  const compact = `^${norm.replace(/\s+/g, '_')}$`;
  const chars = [...compact];
  for (let n = 3; n <= 4; n++) {
    for (let i = 0; i + n <= chars.length; i++) {
      const g = chars.slice(i, i + n).join('');
      vec.set(`c${n}:${g}`, (vec.get(`c${n}:${g}`) || 0) + 0.75);
    }
  }

  let normSq = 0;
  for (const v of vec.values()) normSq += v * v;
  const inv = normSq > 0 ? 1 / Math.sqrt(normSq) : 0;
  if (inv > 0) {
    for (const [k, v] of vec.entries()) vec.set(k, v * inv);
  }
  return vec;
}

export function cosineVec(va, vb) {
  if (!va.size || !vb.size) return 0;
  const [small, big] = va.size <= vb.size ? [va, vb] : [vb, va];
  let dot = 0;
  for (const [k, v] of small.entries()) {
    const bv = big.get(k);
    if (bv !== undefined) dot += v * bv;
  }
  return Math.max(0, Math.min(1, dot));
}

export function semanticSimilarity(a, b) {
  const na = normalizeLabel(a);
  const nb = normalizeLabel(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1.0;
  return cosineVec(textVector(na), textVector(nb));
}

/**
 * Exact Hungarian (Kuhn-Munkres) maximum-weight assignment for an R x C matrix.
 * Returns { totalWeight, pairs: Array<[row, col, weight]> }.
 */
export function linearSumAssignmentMax(matrix) {
  const rows = matrix.length;
  if (rows === 0) return { totalWeight: 0, pairs: [] };
  const cols = matrix[0].length;
  if (cols === 0) return { totalWeight: 0, pairs: [] };

  // Algorithm requires n <= m; if rows > cols, transpose and flip back.
  if (rows > cols) {
    const transposed = Array.from({ length: cols }, (_, c) =>
      Array.from({ length: rows }, (_, r) => matrix[r][c])
    );
    const res = linearSumAssignmentMax(transposed);
    return {
      totalWeight: res.totalWeight,
      pairs: res.pairs.map(([c, r, w]) => [r, c, w]),
    };
  }

  let maxVal = 0;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      if (matrix[i][j] > maxVal) maxVal = matrix[i][j];
    }
  }

  // Convert max-weight to min-cost (1-indexed for standard potential formulation)
  const n = rows;
  const m = cols;
  const u = new Float64Array(n + 1);
  const v = new Float64Array(m + 1);
  const p = new Int32Array(m + 1);
  const way = new Int32Array(m + 1);

  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(m + 1).fill(Infinity);
    const used = new Uint8Array(m + 1);

    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (!used[j]) {
          const cost = maxVal - matrix[i0 - 1][j - 1];
          const cur = cost - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const pairs = [];
  let totalWeight = 0;
  for (let j = 1; j <= m; j++) {
    if (p[j] !== 0) {
      const r = p[j] - 1;
      const c = j - 1;
      const w = matrix[r][c];
      pairs.push([r, c, w]);
      totalWeight += w;
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  return { totalWeight, pairs };
}
