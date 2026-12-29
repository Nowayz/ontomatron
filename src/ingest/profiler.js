/**
 * Zero-LLM structural profiler and cross-collection foreign-key inferencer.
 * Works generically across JSON, CSV, TSV, YAML, TOML, XML, HTML tables, and structured logs.
 */

const ID_NAME_RE = /(?:^id$|_id$|Id$|_key$|_code$|_uuid$|_ref$|^code$|^uuid$|^pk$|^ident$|_ident$|^iso_|^cca[23]$|^ccn3$|^cveid$|^sku$|^iata|^icao)/i;
const LABEL_NAME_RE = /(?:name|title|label|display|summary|heading|caption)/i;
const DATE_VAL_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const URL_VAL_RE = /^https?:\/\/\S+$/i;
const EMAIL_VAL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isObjectArray(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return false;
  let objCount = 0;
  for (const item of arr) {
    if (isPlainObject(item)) objCount++;
  }
  return objCount > 0 && objCount / arr.length >= 0.7;
}

function flattenScalars(obj, prefix = '', out = {}) {
  if (!isPlainObject(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v === null || v === undefined) {
      out[fullKey] = null;
    } else if (Array.isArray(v)) {
      if (isObjectArray(v)) {
        // Handled separately as child collections
        continue;
      }
      if (v.every((x) => x === null || typeof x !== 'object')) {
        out[fullKey] = v.join(', ');
      } else {
        out[fullKey] = JSON.stringify(v);
      }
    } else if (isPlainObject(v)) {
      const subKeys = Object.keys(v);
      if (subKeys.length <= 8 && subKeys.every((sk) => !isObjectArray(v[sk]))) {
        flattenScalars(v, fullKey, out);
      } else {
        // Flatten scalar children and let caller recurse for arrays of objects
        for (const [sk, sv] of Object.entries(v)) {
          if (!isObjectArray(sv)) {
            if (isPlainObject(sv)) flattenScalars(sv, `${fullKey}.${sk}`, out);
            else if (Array.isArray(sv)) out[`${fullKey}.${sk}`] = sv.every((x) => typeof x !== 'object') ? sv.join(', ') : JSON.stringify(sv);
            else out[`${fullKey}.${sk}`] = sv;
          }
        }
      }
    } else {
      out[fullKey] = v;
    }
  }
  return out;
}

function guessParentRefKey(flatRow, fallbackIndex) {
  for (const k of Object.keys(flatRow)) {
    if (ID_NAME_RE.test(k) && flatRow[k] !== null && flatRow[k] !== undefined && String(flatRow[k]).trim() !== '') {
      return String(flatRow[k]).trim();
    }
  }
  return `row_${fallbackIndex + 1}`;
}

/**
 * Recursively extracts all array-of-objects collections from arbitrary parsed data.
 * Hoists sibling scalar/small-object metadata into ancestralContext.
 * Splits nested object arrays into child collections linked via `_parent_ref`.
 */
export function extractCollectionsFromData(
  data,
  {
    rootPath = '$',
    sourceName = null,
    sourceFormat = 'json',
    startLine = 1,
    endLine = 1,
    parentContext = {},
  } = {},
) {
  const collections = [];
  const ancestralContext = { ...parentContext };

  const collectFromObjectArray = (arr, colPath, ctx, parentPath = null) => {
    const rows = [];
    const childBuckets = new Map();

    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (!isPlainObject(item)) continue;
      const flat = flattenScalars(item);
      if (item._parent_ref !== undefined) {
        flat._parent_ref = item._parent_ref;
      }
      const refId = guessParentRefKey(flat, i);
      rows.push(flat);

      const walkNested = (node, prefix) => {
        for (const [k, v] of Object.entries(node)) {
          const childKey = prefix ? `${prefix}.${k}` : k;
          if (isObjectArray(v)) {
            if (!childBuckets.has(childKey)) childBuckets.set(childKey, []);
            const bucket = childBuckets.get(childKey);
            for (const childItem of v) {
              if (isPlainObject(childItem)) {
                bucket.push({ ...childItem, _parent_ref: refId });
              }
            }
          } else if (isPlainObject(v)) {
            walkNested(v, childKey);
          }
        }
      };
      walkNested(item, '');
    }

    if (rows.length > 0) {
      collections.push({
        collectionPath: colPath,
        sourceName,
        sourceFormat,
        rows,
        rowCount: rows.length,
        startLine,
        endLine,
        ancestralContext: { ...ctx },
        ...(parentPath ? { parentPath } : {}),
      });
    }

    for (const [childKey, childRows] of childBuckets.entries()) {
      collectFromObjectArray(childRows, `${colPath}[].${childKey}`, ctx, colPath);
    }
  };

  if (Array.isArray(data)) {
    if (isObjectArray(data)) {
      collectFromObjectArray(data, rootPath, ancestralContext);
    }
    return { collections, ancestralContext };
  }

  if (isPlainObject(data)) {
    // Pass 1: hoist scalar & non-object-array siblings into ancestralContext
    const objectArrayEntries = [];
    const walkObj = (node, prefix) => {
      for (const [k, v] of Object.entries(node)) {
        const keyPath = prefix ? `${prefix}.${k}` : k;
        if (isObjectArray(v)) {
          objectArrayEntries.push([keyPath, v]);
        } else if (isPlainObject(v)) {
          // Check if this object contains any object arrays deep down
          const subKeys = Object.keys(v);
          const hasNestedArr = subKeys.some((sk) => isObjectArray(v[sk]) || (isPlainObject(v[sk]) && Object.values(v[sk]).some(isObjectArray)));
          if (hasNestedArr) {
            walkObj(v, keyPath);
          } else {
            flattenScalars(v, keyPath, ancestralContext);
          }
        } else if (Array.isArray(v)) {
          if (v.length <= 12 && v.every((x) => typeof x !== 'object')) {
            ancestralContext[keyPath] = v.join(', ');
          }
        } else if (v !== null && v !== undefined && String(v).trim() !== '') {
          ancestralContext[keyPath] = v;
        }
      }
    };
    walkObj(data, '');

    // Pass 2: extract each embedded array-of-objects with the full hoisted ancestralContext
    for (const [keyPath, arr] of objectArrayEntries) {
      const fullPath = rootPath === '$' ? `$.${keyPath}` : `${rootPath}.${keyPath}`;
      collectFromObjectArray(arr, fullPath, ancestralContext);
    }
  }

  return { collections, ancestralContext };
}

function inferValueType(values) {
  let ints = 0;
  let floats = 0;
  let bools = 0;
  let dates = 0;
  let urls = 0;
  let emails = 0;
  let strings = 0;
  const total = values.length;
  if (total === 0) return 'null';

  for (const v of values) {
    if (typeof v === 'boolean') {
      bools++;
      continue;
    }
    if (typeof v === 'number') {
      if (Number.isInteger(v)) ints++;
      else floats++;
      continue;
    }
    const s = String(v).trim();
    if (s === 'true' || s === 'false') {
      bools++;
    } else if (/^-?\d+$/.test(s) && s.length < 15) {
      ints++;
    } else if (/^-?\d+\.\d+$/.test(s)) {
      floats++;
    } else if (DATE_VAL_RE.test(s)) {
      dates++;
    } else if (URL_VAL_RE.test(s)) {
      urls++;
    } else if (EMAIL_VAL_RE.test(s)) {
      emails++;
    } else {
      strings++;
    }
  }

  if (bools / total >= 0.85) return 'boolean';
  if ((ints + floats) / total >= 0.85) return floats > 0 ? 'float' : 'integer';
  if (dates / total >= 0.8) return 'date';
  if (urls / total >= 0.8) return 'url';
  if (emails / total >= 0.8) return 'email';
  return strings > 0 ? 'text' : 'mixed';
}

/**
 * Profiles a single extracted collection without any LLM calls.
 */
export function profileCollection(collection) {
  const rows = collection.rows || [];
  const rowCount = rows.length;
  const fieldSet = new Set();
  for (const r of rows) {
    if (isPlainObject(r)) {
      for (const k of Object.keys(r)) fieldSet.add(k);
    }
  }
  const fields = [];
  const pkCandidates = [];
  const labelCandidates = [];
  const freeTextFields = [];

  for (const name of fieldSet) {
    const nonNull = [];
    const distinct = new Set();
    let totalLen = 0;
    let maxLen = 0;
    let spaceCount = 0;

    for (const r of rows) {
      const v = r[name];
      if (v === null || v === undefined || String(v).trim() === '') continue;
      const s = String(v).trim();
      nonNull.push(v);
      distinct.add(s);
      totalLen += s.length;
      if (s.length > maxLen) maxLen = s.length;
      if (/\s/.test(s)) spaceCount++;
    }

    const nullRate = rowCount > 0 ? Number(((rowCount - nonNull.length) / rowCount).toFixed(4)) : 1;
    const cardinality = distinct.size;
    const uniqueRatio = nonNull.length > 0 ? Number((cardinality / nonNull.length).toFixed(4)) : 0;
    const avgLen = nonNull.length > 0 ? Number((totalLen / nonNull.length).toFixed(1)) : 0;
    const inferredType = inferValueType(nonNull);
    const samples = [...distinct].slice(0, 5);

    const cleanName = String(name).replace(/^@/, '');
    const hasNameHint = ID_NAME_RE.test(cleanName);
    const isEnum = inferredType === 'text' && cardinality >= 2 && cardinality <= Math.min(12, Math.max(3, Math.floor(rowCount * 0.5))) && avgLen <= 32;
    const finalType = isEnum ? 'enum' : (hasNameHint && uniqueRatio >= 0.8 ? 'id' : inferredType);

    fields.push({
      name,
      type: finalType,
      cardinality,
      null_rate: nullRate,
      unique_ratio: uniqueRatio,
      avg_len: avgLen,
      max_len: maxLen,
      samples,
    });

    const isPkEligibleType = !['float', 'boolean', 'date', 'url', 'email'].includes(inferredType);
    if (name !== '_parent_ref' && isPkEligibleType && nullRate <= 0.05 && uniqueRatio >= 0.95 && avgLen <= 64 && nonNull.length >= 2) {
      pkCandidates.push({
        name,
        score: (hasNameHint ? 2 : 0) + uniqueRatio - (avgLen / 200),
      });
    } else if (name !== '_parent_ref' && isPkEligibleType && hasNameHint && nullRate <= 0.1 && uniqueRatio >= 0.8 && avgLen <= 64) {
      pkCandidates.push({
        name,
        score: 1 + uniqueRatio,
      });
    }

    if (name !== '_parent_ref' && (inferredType === 'text' || isEnum) && avgLen >= 2 && avgLen <= 60 && nullRate <= 0.25 && uniqueRatio >= 0.3) {
      labelCandidates.push({
        name,
        score: (LABEL_NAME_RE.test(cleanName) ? 3 : 0) + uniqueRatio - (Math.abs(avgLen - 18) / 60),
      });
    }

    let urlLikeCount = 0;
    for (const v of nonNull) {
      if (/https?:\/\//i.test(String(v))) urlLikeCount++;
    }
    const urlLikeRatio = nonNull.length > 0 ? urlLikeCount / nonNull.length : 0;

    const isShortTitleLike = LABEL_NAME_RE.test(cleanName) && avgLen < 100;
    if (
      inferredType === 'text' &&
      !isShortTitleLike &&
      urlLikeRatio < 0.4 &&
      uniqueRatio >= 0.5 &&
      avgLen >= 60 &&
      spaceCount / Math.max(1, nonNull.length) >= 0.6
    ) {
      freeTextFields.push(name);
    }
  }

  pkCandidates.sort((a, b) => b.score - a.score);
  labelCandidates.sort((a, b) => b.score - a.score);

  return {
    collection_path: collection.collectionPath,
    source_name: collection.sourceName || null,
    source_format: collection.sourceFormat || 'unknown',
    row_count: rowCount,
    start_line: collection.startLine ?? 1,
    end_line: collection.endLine ?? 1,
    ancestral_context: collection.ancestralContext || {},
    parent_path: collection.parentPath || null,
    fields,
    primary_key_candidates: pkCandidates.map((c) => c.name),
    label_candidates: labelCandidates.map((c) => c.name),
    free_text_fields: freeTextFields,
  };
}

/**
 * Infers cross-collection and self-referencing foreign keys by value-set inclusion (>= 0.75).
 * Works across all collections from all files in a corpus.
 */
export function inferCrossCollectionLinks(collections, { minInclusion = 0.75, minOverlap = 2 } = {}) {
  const profiled = collections.map((col) => ({
    col,
    profile: col.profile || profileCollection(col),
    valueSets: new Map(),
  }));

  for (const item of profiled) {
    for (const field of item.profile.fields) {
      const set = new Set();
      for (const r of item.col.rows) {
        const v = r[field.name];
        if (v !== null && v !== undefined) {
          const s = String(v).trim();
          if (s !== '' && s.length <= 64) set.add(s);
        }
      }
      item.valueSets.set(field.name, set);
    }
  }

  const links = [];
  const referenceLookups = {};

  for (const target of profiled) {
    const pkFields = target.profile.primary_key_candidates
      .filter((pf) => {
        const fObj = target.profile.fields.find((f) => f.name === pf);
        return !fObj || fObj.avg_len <= 32;
      })
      .slice(0, 6);
    const labelField = target.profile.label_candidates[0] || pkFields[0] || null;
    if (pkFields.length === 0) continue;

    for (const toField of pkFields) {
      const toSet = target.valueSets.get(toField);
      if (!toSet || toSet.size < minOverlap) continue;

      let matchedAsTarget = false;
      for (const source of profiled) {
        const isSameCol = source.col.collectionPath === target.col.collectionPath && source.col.sourceName === target.col.sourceName;

        for (const srcFieldObj of source.profile.fields) {
          const fromField = srcFieldObj.name;
          if (isSameCol && fromField === toField) continue;
          // Skip likely free-text or boolean/float fields
          if (['boolean', 'float', 'date', 'url', 'email'].includes(srcFieldObj.type)) continue;
          if (srcFieldObj.avg_len > 64) continue;

          const fromSet = source.valueSets.get(fromField);
          if (!fromSet || fromSet.size < minOverlap) continue;

          // Ignore tiny trivial numeric sets like {0, 1} unless field name explicitly hints at a key
          if (fromSet.size <= 2 && !ID_NAME_RE.test(fromField) && fromField !== '_parent_ref') continue;

          let overlap = 0;
          for (const val of fromSet) {
            if (toSet.has(val)) overlap++;
          }
          if (overlap < minOverlap) continue;

          const inclusion = overlap / fromSet.size;
          if (inclusion >= minInclusion) {
            // Avoid spurious self-links when target PK is just the label column
            if (isSameCol && fromField === labelField && !ID_NAME_RE.test(fromField)) continue;
            links.push({
              fromCollection: source.col.collectionPath,
              fromSource: source.col.sourceName || null,
              fromField,
              toCollection: target.col.collectionPath,
              toSource: target.col.sourceName || null,
              toField,
              matchRate: Number(inclusion.toFixed(4)),
              overlapCount: overlap,
              isSelfRef: isSameCol,
            });
            matchedAsTarget = true;
          }
        }
      }

      if (matchedAsTarget && labelField && target.col.rows.length <= 500) {
        const entries = {};
        for (const r of target.col.rows) {
          const pkVal = r[toField];
          const lblVal = r[labelField];
          if (pkVal !== null && pkVal !== undefined && String(pkVal).trim() !== '' && lblVal !== null && lblVal !== undefined) {
            entries[String(pkVal).trim()] = String(lblVal).trim();
          }
        }
        const lookupKey = `${target.col.collectionPath}.${toField}`;
        referenceLookups[lookupKey] = {
          collectionPath: target.col.collectionPath,
          sourceName: target.col.sourceName || null,
          pkField: toField,
          labelField,
          entries,
        };
      }
    }
  }

  // Deduplicate exact link tuples keeping highest matchRate
  const dedup = new Map();
  for (const ln of links) {
    const k = `${ln.fromSource || ''}:${ln.fromCollection}.${ln.fromField}->${ln.toSource || ''}:${ln.toCollection}.${ln.toField}`;
    const prev = dedup.get(k);
    if (!prev || ln.matchRate > prev.matchRate) dedup.set(k, ln);
  }

  return {
    links: [...dedup.values()].sort((a, b) => b.matchRate - a.matchRate || b.overlapCount - a.overlapCount),
    referenceLookups,
  };
}
