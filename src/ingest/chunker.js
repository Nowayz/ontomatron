import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseCsvRfc4180,
  parseYamlSubset,
  parseTomlIni,
  parseXmlTree,
  parseStructuredLog,
  extractHtmlBlocks,
  segmentHybridText,
} from './parsers.js';
import {
  extractCollectionsFromData,
  profileCollection,
  inferCrossCollectionLinks,
} from './profiler.js';
import {
  decodeBuffer,
  decodeFile,
  ensureWellFormedUnicode,
  utf8ByteLength,
  countUnicodeWords,
  safeTruncate,
  splitOversizedTextSafely,
} from './encoding.js';

/**
 * Format-agnostic, zero-dependency 3-Track Structure-Aware Corpus Loader.
 *
 *   Track 1 — Prose & SCOPE-native JSONL: heading/paragraph chunking with breadcrumb contextHeader.
 *   Track 2 — Structured tables & large embedded collections (>= structuredMinRows): extracted
 *             into `structuredCollections[]` for profiling & deterministic bulk materialization.
 *   Track 3 — Small embedded blocks (< structuredMinRows) & hybrid segments: preserved as atomic
 *             chunks with `contextHeader` carrying ancestral metadata, headers, and FK hints.
 *
 * Supports single files or recursive directories across 16 extensions:
 *   .txt, .md, .markdown, .jsonl, .ndjson, .json, .csv, .tsv,
 *   .html, .htm, .yaml, .yml, .toml, .ini, .xml, .log
 */

export const SUPPORTED_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.jsonl', '.ndjson', '.json', '.csv', '.tsv',
  '.html', '.htm', '.yaml', '.yml', '.toml', '.ini', '.xml', '.log',
]);

const DEFAULT_STRUCTURED_MIN_ROWS = 4;

const GENERIC_HEADING_RE = /^(?:#{1,6}\s+(.+)|((?:SECTION|ARTICLE|PART|CHAPTER|APPENDIX)\s+(?:[IVXLCDM]+|\d+(?:\.\d+)*|THE\s+LAST)\.?(?:\s*[:.\-—]\s*.*)?))$/i;

function sha256(str) {
  return crypto.createHash('sha256').update(String(str ?? ''), 'utf8').digest('hex');
}

function countWords(text) {
  return countUnicodeWords(text);
}

function detectFormat(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.markdown') return 'md';
  if (ext === '.htm') return 'html';
  if (ext === '.yml') return 'yaml';
  if (ext === '.ini') return 'toml';
  return ext.startsWith('.') ? ext.slice(1) : 'txt';
}

function formatContextHeader(baseParts = [], ancestralContext = null) {
  const parts = baseParts.filter(Boolean);
  if (ancestralContext && typeof ancestralContext === 'object') {
    const entries = Object.entries(ancestralContext)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
      .slice(0, 12)
      .map(([k, v]) => `${k}=${safeTruncate(String(v), 80)}`);
    if (entries.length > 0) {
      parts.push(`Context: ${entries.join('; ')}`);
    }
  }
  return parts.length > 0 ? parts.join(' | ') : null;
}

function formatRowsAsAtomicText(rows, headers = null) {
  const cols = headers && headers.length > 0
    ? headers
    : [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return rows.map((r, i) => {
    const kv = cols
      .map((c) => (r[c] !== null && r[c] !== undefined && String(r[c]).trim() !== '' ? `${c}: ${r[c]}` : null))
      .filter(Boolean)
      .join('; ');
    return `[Row ${i + 1}] ${kv}`;
  }).join('\n');
}

function splitParagraphs(lines, startIdx, endIdx) {
  const paragraphs = [];
  let paraStart = -1;
  for (let i = startIdx; i < endIdx; i++) {
    const isBlank = !lines[i].text.trim();
    if (!isBlank && paraStart < 0) {
      paraStart = i;
    } else if (isBlank && paraStart >= 0) {
      const text = lines.slice(paraStart, i).map((l) => l.text).join('\n');
      paragraphs.push({
        startLine: lines[paraStart].lineNo,
        endLine: lines[i - 1].lineNo,
        startChar: lines[paraStart].startChar,
        endChar: lines[i - 1].endChar,
        text,
        words: countWords(text),
      });
      paraStart = -1;
    }
  }
  if (paraStart >= 0) {
    const text = lines.slice(paraStart, endIdx).map((l) => l.text).join('\n');
    paragraphs.push({
      startLine: lines[paraStart].lineNo,
      endLine: lines[endIdx - 1].lineNo,
      startChar: lines[paraStart].startChar,
      endChar: lines[endIdx - 1].endChar,
      text,
      words: countWords(text),
    });
  }
  return paragraphs;
}

function indexLines(rawText, lineOffset = 0) {
  const normalized = String(rawText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const lines = [];
  let cursor = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const text = rawLines[i];
    lines.push({
      lineNo: lineOffset + i + 1,
      text,
      startChar: cursor,
      endChar: cursor + text.length,
    });
    cursor += text.length + 1;
  }
  return { normalized, lines };
}

function packParagraphsIntoChunks(section, paragraphs, { targetWords, maxWords, maxChars = null, maxBytes = null, chunkOffset = 0, contextHeader = null }) {
  const effMaxChars = maxChars ?? Math.max(8000, maxWords * 12);
  const effMaxBytes = maxBytes ?? Math.max(16384, maxWords * 32);

  // Expand any oversized paragraph hierarchically (lines -> sentences -> words -> graphemes)
  const units = [];
  for (const para of paragraphs) {
    const pText = ensureWellFormedUnicode(para.text, { normalize: false });
    const pWords = countWords(pText);
    const pBytes = utf8ByteLength(pText);
    if (pWords > maxWords || pText.length > effMaxChars || pBytes > effMaxBytes) {
      const pieces = splitOversizedTextSafely(pText, {
        maxWords,
        maxChars: effMaxChars,
        maxBytes: effMaxBytes,
        startLine: para.startLine,
        startChar: para.startChar,
      });
      for (const pc of pieces) {
        units.push({
          startLine: pc.startLine,
          endLine: pc.endLine,
          startChar: pc.startChar,
          endChar: pc.endChar,
          text: pc.text,
          words: pc.words,
          chars: pc.text.length,
          bytes: pc.byteLength,
          wasSplit: true,
        });
      }
    } else {
      units.push({
        ...para,
        text: pText,
        words: pWords,
        chars: pText.length,
        bytes: pBytes,
        wasSplit: false,
      });
    }
  }

  const chunks = [];
  let bucket = [];
  let bucketWords = 0;
  let bucketChars = 0;
  let bucketBytes = 0;
  let subIdx = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    const joined = bucket.every((u) => u.wasSplit)
      ? bucket.map((p) => p.text).join('')
      : bucket.map((p) => p.text).join('\n\n');
    const text = joined.trim();
    if (!text) {
      bucket = [];
      bucketWords = 0;
      bucketChars = 0;
      bucketBytes = 0;
      return;
    }
    subIdx++;
    const chunkIndex = chunkOffset + chunks.length + 1;
    chunks.push({
      chunkIndex,
      chunkKey: `s${String(section.sectionIndex).padStart(3, '0')}_p${String(subIdx).padStart(2, '0')}`,
      sectionIndex: section.sectionIndex,
      sectionLabel: section.label,
      sectionTitle: section.title || null,
      startLine: bucket[0].startLine,
      endLine: bucket[bucket.length - 1].endLine,
      startChar: bucket[0].startChar,
      endChar: bucket[bucket.length - 1].endChar,
      wordCount: countWords(text),
      sha256: sha256(text),
      contextHeader: contextHeader || null,
      text,
    });
    bucket = [];
    bucketWords = 0;
    bucketChars = 0;
    bucketBytes = 0;
  };

  for (const para of units) {
    const sepChars = bucket.length > 0 && !para.wasSplit ? 2 : 0;
    if (
      bucket.length > 0 && (
        bucketWords + para.words > maxWords ||
        bucketChars + sepChars + para.chars > effMaxChars ||
        bucketBytes + sepChars + para.bytes > effMaxBytes
      )
    ) {
      flush();
    }
    bucket.push(para);
    bucketWords += para.words;
    bucketChars += sepChars + para.chars;
    bucketBytes += sepChars + para.bytes;
    if (bucketWords >= targetWords && bucket.length > 1) {
      flush();
    }
  }
  flush();
  return chunks;
}

function normalizeHeadingKey(raw) {
  return String(raw || '').trim().replace(/\.$/, '').replace(/\s+/g, ' ').toUpperCase();
}

// ---------------------------------------------------------------------------
// Track 1: Prose chunking with headings + breadcrumb contextHeader
// ---------------------------------------------------------------------------

function chunkPlainProse(rawText, { sourcePath, format, targetWords, maxWords, maxChars = null, maxBytes = null, lineOffset = 0, sectionOffset = 0, chunkOffset = 0, ancestralContext = null }) {
  const { normalized, lines } = indexLines(rawText, lineOffset);
  const docTitle = path.basename(sourcePath, path.extname(sourcePath));

  // Non-invasively strip optional Project Gutenberg envelope markers if present
  let startIdx = 0;
  let endIdx = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (/^\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK/i.test(lines[i].text)) {
      startIdx = i + 1;
    }
    if (/^\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK/i.test(lines[i].text)) {
      endIdx = i;
      break;
    }
  }

  const rawHeadings = [];
  for (let i = startIdx; i < endIdx; i++) {
    const trimmed = lines[i].text.trim();
    if (!trimmed) continue;

    if (format === 'md') {
      const md = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (md) {
        rawHeadings.push({ idx: i, raw: md[2].trim(), label: md[2].trim(), key: normalizeHeadingKey(md[2]) });
        continue;
      }
    }

    const hm = trimmed.match(GENERIC_HEADING_RE);
    if (hm && trimmed.length <= 120) {
      const label = (hm[1] || hm[2] || trimmed).trim().replace(/\.$/, '');
      rawHeadings.push({ idx: i, raw: trimmed, label, key: normalizeHeadingKey(label) });
      continue;
    }

    if (i + 1 < endIdx && /^[=-]{3,}\s*$/.test(lines[i + 1].text.trim()) && trimmed.length <= 100 && !/[.!?]$/.test(trimmed)) {
      rawHeadings.push({ idx: i, raw: trimmed, label: trimmed, key: normalizeHeadingKey(trimmed) });
    }
  }

  let headings = rawHeadings;
  const tocTitles = new Map();
  if (rawHeadings.length >= 4) {
    const seen = new Set();
    let repeatAt = -1;
    for (let i = 0; i < rawHeadings.length; i++) {
      if (seen.has(rawHeadings[i].key)) {
        repeatAt = i;
        break;
      }
      seen.add(rawHeadings[i].key);
    }
    if (repeatAt > 0) {
      const tocSlice = rawHeadings.slice(0, repeatAt);
      let totalNonEmpty = 0;
      for (let t = 0; t < tocSlice.length; t++) {
        const a = tocSlice[t].idx + 1;
        const b = t + 1 < tocSlice.length ? tocSlice[t + 1].idx : rawHeadings[repeatAt].idx;
        let ne = 0;
        for (let k = a; k < Math.min(b, a + 20); k++) {
          if (lines[k].text.trim()) ne++;
        }
        totalNonEmpty += ne;
      }
      if (totalNonEmpty / Math.max(1, tocSlice.length) < 12) {
        for (let t = 0; t < tocSlice.length; t++) {
          const a = tocSlice[t].idx + 1;
          const b = t + 1 < tocSlice.length ? tocSlice[t + 1].idx : rawHeadings[repeatAt].idx;
          const tLines = [];
          for (let k = a; k < b; k++) {
            const tr = lines[k].text.trim();
            if (!tr) {
              if (tLines.length > 0) break;
              continue;
            }
            tLines.push(tr);
          }
          if (tLines.length > 0) tocTitles.set(tocSlice[t].key, safeTruncate(tLines.join(' '), 180));
        }
        headings = rawHeadings.slice(repeatAt);
      }
    }
  }

  const sections = [];
  const chunks = [];
  let totalWords = 0;

  if (headings.length === 0) {
    const paragraphs = splitParagraphs(lines, startIdx, endIdx);
    const bodyText = paragraphs.map((p) => p.text).join('\n\n');
    const secIdx = sectionOffset + 1;
    const sec = {
      sectionIndex: secIdx,
      label: `SECTION ${secIdx}`,
      title: path.basename(sourcePath),
      startLine: lines[startIdx]?.lineNo ?? lineOffset + 1,
      endLine: lines[Math.max(startIdx, endIdx - 1)]?.lineNo ?? lineOffset + 1,
      startChar: lines[startIdx]?.startChar ?? 0,
      endChar: lines[Math.max(startIdx, endIdx - 1)]?.endChar ?? normalized.length,
      wordCount: countWords(bodyText),
    };
    sections.push(sec);
    const ctxHdr = formatContextHeader([`Document: ${docTitle}`, `Section: ${sec.label}`], ancestralContext);
    const packed = packParagraphsIntoChunks(sec, paragraphs, { targetWords, maxWords, maxChars, maxBytes, chunkOffset, contextHeader: ctxHdr });
    chunks.push(...packed);
    totalWords = packed.reduce((s, c) => s + c.wordCount, 0);
  } else {
    for (let h = 0; h < headings.length; h++) {
      const cur = headings[h];
      const nextIdx = h + 1 < headings.length ? headings[h + 1].idx : endIdx;
      let secEndIdx = nextIdx;
      while (secEndIdx > cur.idx + 1 && !lines[secEndIdx - 1].text.trim()) secEndIdx--;
      const paragraphs = splitParagraphs(lines, cur.idx, secEndIdx);
      const text = paragraphs.map((p) => p.text).join('\n\n');
      const secTitle = tocTitles.get(cur.key) || null;
      const sec = {
        sectionIndex: sectionOffset + h + 1,
        label: cur.label,
        title: secTitle,
        startLine: lines[cur.idx].lineNo,
        endLine: lines[secEndIdx - 1].lineNo,
        startChar: lines[cur.idx].startChar,
        endChar: lines[secEndIdx - 1].endChar,
        wordCount: countWords(text),
      };
      sections.push(sec);
      const ctxHdr = formatContextHeader(
        [`Document: ${docTitle}`, `Section: ${sec.label}${secTitle ? ` (${secTitle})` : ''}`],
        ancestralContext,
      );
      const packed = packParagraphsIntoChunks(sec, paragraphs, {
        targetWords,
        maxWords,
        maxChars,
        maxBytes,
        chunkOffset: chunkOffset + chunks.length,
        contextHeader: ctxHdr,
      });
      chunks.push(...packed);
      totalWords += packed.reduce((s, c) => s + c.wordCount, 0);
    }
  }

  return { sections, chunks, totalWords };
}

// ---------------------------------------------------------------------------
// Helper: route extracted collections into Track 2 vs Track 3
// ---------------------------------------------------------------------------

function routeCollections({
  collections,
  ancestralContext,
  sourcePath,
  format,
  structuredMinRows,
  sections,
  chunks,
  structuredCollections,
}) {
  const docTitle = path.basename(sourcePath, path.extname(sourcePath));
  let addedWords = 0;

  for (const col of collections) {
    const profile = profileCollection(col);
    const enriched = { ...col, profile };
    if (col.rows.length >= structuredMinRows) {
      // Track 2: large structured table / embedded array -> profile & bulk materialize
      structuredCollections.push(enriched);
    } else {
      // Track 3: small embedded block -> keep inline as an atomic chunk with ancestral context
      const secIdx = sections.length + 1;
      const label = `BLOCK ${col.collectionPath}`;
      const text = formatRowsAsAtomicText(col.rows);
      const wc = countWords(text);
      const sec = {
        sectionIndex: secIdx,
        label,
        title: `${format.toUpperCase()} block (${col.rows.length} rows)`,
        startLine: col.startLine ?? 1,
        endLine: col.endLine ?? col.startLine ?? 1,
        startChar: 0,
        endChar: text.length,
        wordCount: wc,
      };
      sections.push(sec);
      const ctxHdr = formatContextHeader(
        [`Document: ${docTitle}`, `Format: ${format}`, `Collection: ${col.collectionPath}`],
        { ...ancestralContext, ...(col.ancestralContext || {}) },
      );
      chunks.push({
        chunkIndex: chunks.length + 1,
        chunkKey: `s${String(secIdx).padStart(3, '0')}_p01`,
        sectionIndex: secIdx,
        sectionLabel: label,
        sectionTitle: sec.title,
        startLine: sec.startLine,
        endLine: sec.endLine,
        startChar: 0,
        endChar: text.length,
        wordCount: wc,
        sha256: sha256(text),
        contextHeader: ctxHdr,
        text,
      });
      addedWords += wc;
    }
  }

  return addedWords;
}

function finalizeDocumentPackage({ sourcePath, format, rawText, sections, chunks, structuredCollections, totalWords, extraMetadata = {} }) {
  const lines = String(rawText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  return {
    document: {
      sourcePath,
      format,
      title: path.basename(sourcePath, path.extname(sourcePath)),
      metadata: {
        ...extraMetadata,
        structured_collections: structuredCollections.length,
        chunk_count: chunks.length,
      },
      totalLines: lines.length,
      totalWords,
      sha256: sha256(rawText),
    },
    sections,
    chunks,
    structuredCollections,
  };
}

// ---------------------------------------------------------------------------
// Format-Specific Entry Points
// ---------------------------------------------------------------------------

function parseStructuredDataCorpus(data, { rawText, sourcePath, format, structuredMinRows, extraMetadata = {} }) {
  const sourceName = path.basename(sourcePath);
  const { collections, ancestralContext } = extractCollectionsFromData(data, {
    rootPath: '$',
    sourceName,
    sourceFormat: format,
    startLine: 1,
    endLine: String(rawText ?? '').split('\n').length,
  });

  const sections = [];
  const chunks = [];
  const structuredCollections = [];
  let totalWords = routeCollections({
    collections,
    ancestralContext,
    sourcePath,
    format,
    structuredMinRows,
    sections,
    chunks,
    structuredCollections,
  });

  // If no object arrays existed (e.g. a flat config object), emit one Track 3 atomic key-value chunk
  if (sections.length === 0 && structuredCollections.length === 0) {
    const entries = Object.entries(ancestralContext || {});
    if (entries.length > 0) {
      const text = entries.map(([k, v]) => `${k}: ${v}`).join('\n');
      const wc = countWords(text);
      const sec = {
        sectionIndex: 1,
        label: `${format.toUpperCase()} ROOT`,
        title: sourceName,
        startLine: 1,
        endLine: String(rawText ?? '').split('\n').length,
        startChar: 0,
        endChar: text.length,
        wordCount: wc,
      };
      sections.push(sec);
      chunks.push({
        chunkIndex: 1,
        chunkKey: 's001_p01',
        sectionIndex: 1,
        sectionLabel: sec.label,
        sectionTitle: sec.title,
        startLine: sec.startLine,
        endLine: sec.endLine,
        startChar: 0,
        endChar: text.length,
        wordCount: wc,
        sha256: sha256(text),
        contextHeader: formatContextHeader([`Document: ${path.basename(sourcePath, path.extname(sourcePath))}`, `Format: ${format}`]),
        text,
      });
      totalWords = wc;
    }
  }

  return finalizeDocumentPackage({
    sourcePath,
    format,
    rawText,
    sections,
    chunks,
    structuredCollections,
    totalWords,
    extraMetadata: { ...extraMetadata, ancestral_keys: Object.keys(ancestralContext || {}) },
  });
}

function parseJsonlOrNdjsonCorpus(rawText, { sourcePath, format, targetWords, maxWords, maxChars = null, maxBytes = null, structuredMinRows }) {
  const { lines } = indexLines(rawText);
  const parsedRecords = [];
  let proseCount = 0;

  for (const line of lines) {
    const trimmed = line.text.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const hasProseField = typeof (obj.text ?? obj.content ?? obj.passage ?? obj.body) === 'string' &&
          String(obj.text ?? obj.content ?? obj.passage ?? obj.body).trim().length > 0;
        if (hasProseField) proseCount++;
        parsedRecords.push({ line, obj, hasProseField });
      }
    } catch {
      // skip malformed line
    }
  }

  // If the majority of records are SCOPE-style {id, title?, text|content|passage|body}, use Track 1
  if (parsedRecords.length > 0 && proseCount / parsedRecords.length >= 0.6) {
    const sections = [];
    const chunks = [];
    let totalWords = 0;
    let secIdx = 0;
    const docTitle = path.basename(sourcePath, path.extname(sourcePath));

    for (const { line, obj } of parsedRecords) {
      const text = String(obj.text ?? obj.content ?? obj.passage ?? obj.body ?? '').trim();
      if (!text) continue;
      secIdx++;
      const label = String(obj.id ?? obj.doc_id ?? `REC_${String(secIdx).padStart(4, '0')}`);
      const title = obj.title ? String(obj.title) : null;
      const wc = countWords(text);
      const sec = {
        sectionIndex: secIdx,
        label,
        title,
        startLine: line.lineNo,
        endLine: line.lineNo,
        startChar: line.startChar,
        endChar: line.endChar,
        wordCount: wc,
      };
      sections.push(sec);

      const meta = {};
      for (const [k, v] of Object.entries(obj)) {
        if (['text', 'content', 'passage', 'body', 'id', 'doc_id', 'title'].includes(k)) continue;
        if (v !== null && v !== undefined && typeof v !== 'object') meta[k] = v;
      }
      const ctxHdr = formatContextHeader(
        [`Document: ${docTitle}`, `Record: ${label}${title ? ` (${title})` : ''}`],
        Object.keys(meta).length > 0 ? meta : null,
      );

      const paras = text.split(/\n\s*\n/).filter((p) => p.trim()).map((p) => ({
        startLine: line.lineNo,
        endLine: line.lineNo,
        startChar: line.startChar,
        endChar: line.endChar,
        text: p.trim(),
        words: countWords(p),
      }));
      const packed = packParagraphsIntoChunks(sec, paras, {
        targetWords,
        maxWords,
        maxChars,
        maxBytes,
        chunkOffset: chunks.length,
        contextHeader: ctxHdr,
      });
      chunks.push(...packed);
      totalWords += wc;
    }

    return finalizeDocumentPackage({
      sourcePath,
      format,
      rawText,
      sections,
      chunks,
      structuredCollections: [],
      totalWords,
      extraMetadata: { record_count: sections.length, track: 'prose_jsonl' },
    });
  }

  // Otherwise treat NDJSON / JSONL as structured rows (Track 2 / Track 3)
  const records = parsedRecords.map((r) => r.obj);
  if (records.length > 0) {
    return parseStructuredDataCorpus(records, {
      rawText,
      sourcePath,
      format,
      structuredMinRows,
      extraMetadata: { record_count: records.length, track: 'structured_jsonl' },
    });
  }

  return parseHybridProseCorpus(rawText, { sourcePath, format, targetWords, maxWords, maxChars, maxBytes, structuredMinRows });
}

function parseCsvOrTsvCorpus(rawText, { sourcePath, format, structuredMinRows }) {
  const forcedDelim = format === 'tsv' ? '\t' : null;
  const parsed = parseCsvRfc4180(rawText, forcedDelim);
  if (parsed.headers.length === 0 || parsed.rows.length === 0) {
    return parseHybridProseCorpus(rawText, { sourcePath, format, targetWords: 1200, maxWords: 1600, structuredMinRows });
  }
  const sourceName = path.basename(sourcePath);
  const collection = {
    collectionPath: `$table.${path.basename(sourcePath, path.extname(sourcePath))}`,
    sourceName,
    sourceFormat: format,
    rows: parsed.rows,
    rowCount: parsed.rows.length,
    startLine: parsed.startLine,
    endLine: parsed.endLine,
    rowLineRanges: parsed.rowLineRanges,
    ancestralContext: { delimiter: parsed.delimiter === '\t' ? 'TAB' : parsed.delimiter, columns: parsed.headers.join(', ') },
  };
  const sections = [];
  const chunks = [];
  const structuredCollections = [];
  const totalWords = routeCollections({
    collections: [collection],
    ancestralContext: collection.ancestralContext,
    sourcePath,
    format,
    structuredMinRows,
    sections,
    chunks,
    structuredCollections,
  });
  for (const sc of structuredCollections) {
    if (parsed.rowLineRanges) sc.profile.row_line_ranges = parsed.rowLineRanges;
  }

  return finalizeDocumentPackage({
    sourcePath,
    format,
    rawText,
    sections,
    chunks,
    structuredCollections,
    totalWords,
    extraMetadata: { columns: parsed.headers, row_count: parsed.rows.length, delimiter: parsed.delimiter },
  });
}

function parseHtmlCorpus(rawText, { sourcePath, targetWords, maxWords, maxChars = null, maxBytes = null, structuredMinRows }) {
  const blocks = extractHtmlBlocks(rawText);
  const sections = [];
  const chunks = [];
  const structuredCollections = [];
  let totalWords = 0;
  let tableIdx = 0;
  const sourceName = path.basename(sourcePath);

  for (const block of blocks) {
    if (block.kind === 'table' && block.rows && block.rows.length > 0) {
      tableIdx++;
      const col = {
        collectionPath: `$html_table_${tableIdx}${block.caption ? `(${safeTruncate(block.caption, 32)})` : ''}`,
        sourceName,
        sourceFormat: 'html_table',
        rows: block.rows,
        rowCount: block.rows.length,
        startLine: block.startLine,
        endLine: block.endLine,
        ancestralContext: {
          ...(block.caption ? { table_caption: block.caption } : {}),
          columns: block.headers.join(', '),
        },
      };
      totalWords += routeCollections({
        collections: [col],
        ancestralContext: col.ancestralContext,
        sourcePath,
        format: 'html',
        structuredMinRows,
        sections,
        chunks,
        structuredCollections,
      });
    } else if (block.text && block.text.trim()) {
      const res = chunkPlainProse(block.text, {
        sourcePath,
        format: 'md',
        targetWords,
        maxWords,
        maxChars,
        maxBytes,
        lineOffset: Math.max(0, (block.startLine || 1) - 1),
        sectionOffset: sections.length,
        chunkOffset: chunks.length,
      });
      sections.push(...res.sections);
      chunks.push(...res.chunks);
      totalWords += res.totalWords;
    }
  }

  return finalizeDocumentPackage({
    sourcePath,
    format: 'html',
    rawText,
    sections,
    chunks,
    structuredCollections,
    totalWords,
    extraMetadata: { table_count: tableIdx },
  });
}

function parseHybridProseCorpus(rawText, { sourcePath, format, targetWords, maxWords, maxChars = null, maxBytes = null, structuredMinRows }) {
  const segments = segmentHybridText(rawText, format);
  const sections = [];
  const chunks = [];
  const structuredCollections = [];
  let totalWords = 0;
  let ancestralContext = {};
  let blockIdx = 0;
  const sourceName = path.basename(sourcePath);

  for (const seg of segments) {
    if (seg.kind === 'frontmatter' && seg.data && typeof seg.data === 'object') {
      ancestralContext = { ...ancestralContext, ...seg.data };
      continue;
    }

    if (seg.kind === 'prose') {
      const res = chunkPlainProse(seg.text, {
        sourcePath,
        format,
        targetWords,
        maxWords,
        maxChars,
        maxBytes,
        lineOffset: Math.max(0, (seg.startLine || 1) - 1),
        sectionOffset: sections.length,
        chunkOffset: chunks.length,
        ancestralContext,
      });
      sections.push(...res.sections);
      chunks.push(...res.chunks);
      totalWords += res.totalWords;
      continue;
    }

    // Embedded structured block: table, json, csv, tsv, yaml, toml, xml, jsonl, ndjson
    blockIdx++;
    let collections = [];
    let localCtx = { ...ancestralContext };

    if ((seg.kind === 'table' || seg.kind === 'csv' || seg.kind === 'tsv') && seg.data?.rows) {
      collections = [{
        collectionPath: `$embedded_${seg.kind}_${blockIdx}`,
        sourceName,
        sourceFormat: seg.kind,
        rows: seg.data.rows,
        rowCount: seg.data.rows.length,
        startLine: seg.startLine,
        endLine: seg.endLine,
        ancestralContext: {
          ...ancestralContext,
          columns: (seg.data.headers || []).join(', '),
        },
      }];
    } else if (seg.data && typeof seg.data === 'object') {
      const extracted = extractCollectionsFromData(seg.data, {
        rootPath: `$embedded_${seg.kind}_${blockIdx}`,
        sourceName,
        sourceFormat: seg.kind,
        startLine: seg.startLine,
        endLine: seg.endLine,
        parentContext: ancestralContext,
      });
      collections = extracted.collections;
      localCtx = extracted.ancestralContext;
    }

    if (collections.length > 0) {
      totalWords += routeCollections({
        collections,
        ancestralContext: localCtx,
        sourcePath,
        format: seg.kind,
        structuredMinRows,
        sections,
        chunks,
        structuredCollections,
      });
    } else {
      // Unparseable or flat embedded object -> keep intact as single atomic Track 3 chunk
      const secIdx = sections.length + 1;
      const wc = countWords(seg.text);
      const sec = {
        sectionIndex: secIdx,
        label: `BLOCK_${blockIdx}_${seg.kind.toUpperCase()}`,
        title: `Embedded ${seg.kind.toUpperCase()}`,
        startLine: seg.startLine,
        endLine: seg.endLine,
        startChar: 0,
        endChar: seg.text.length,
        wordCount: wc,
      };
      sections.push(sec);
      chunks.push({
        chunkIndex: chunks.length + 1,
        chunkKey: `s${String(secIdx).padStart(3, '0')}_p01`,
        sectionIndex: secIdx,
        sectionLabel: sec.label,
        sectionTitle: sec.title,
        startLine: sec.startLine,
        endLine: sec.endLine,
        startChar: 0,
        endChar: seg.text.length,
        wordCount: wc,
        sha256: sha256(seg.text),
        contextHeader: formatContextHeader(
          [`Document: ${path.basename(sourcePath, path.extname(sourcePath))}`, `Embedded: ${seg.kind}`],
          ancestralContext,
        ),
        text: seg.text,
      });
      totalWords += wc;
    }
  }

  return finalizeDocumentPackage({
    sourcePath,
    format,
    rawText,
    sections,
    chunks,
    structuredCollections,
    totalWords,
    extraMetadata: {
      segment_count: segments.length,
      embedded_blocks: blockIdx,
      ...(Object.keys(ancestralContext).length > 0 ? { frontmatter: ancestralContext } : {}),
    },
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function chunkText(
  rawInput,
  {
    sourcePath = '<memory>',
    format = null,
    targetWords = 1200,
    maxWords = 1600,
    maxChars = null,
    maxBytes = null,
    structuredMinRows = DEFAULT_STRUCTURED_MIN_ROWS,
    encoding = 'auto',
    normalize = 'NFC',
    allowBinary = false,
    _decoded = null,
  } = {},
) {
  const decoded = _decoded || decodeBuffer(rawInput, { encoding, normalize, allowBinary });
  const rawText = decoded.text;
  const fmt = (format || detectFormat(sourcePath)).toLowerCase();

  let out;
  if (fmt === 'jsonl' || fmt === 'ndjson') {
    out = parseJsonlOrNdjsonCorpus(rawText, { sourcePath, format: fmt, targetWords, maxWords, maxChars, maxBytes, structuredMinRows });
  } else if (fmt === 'json') {
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      out = parseHybridProseCorpus(rawText, { sourcePath, format: 'json', targetWords, maxWords, maxChars, maxBytes, structuredMinRows });
    }
    if (!out) {
      if (data && typeof data === 'object' && !Array.isArray(data) &&
          typeof (data.text ?? data.content ?? data.passage ?? data.body) === 'string' &&
          String(data.text ?? data.content ?? data.passage ?? data.body).length > 200) {
        const text = String(data.text ?? data.content ?? data.passage ?? data.body);
        out = parseHybridProseCorpus(text, { sourcePath, format: 'json', targetWords, maxWords, maxChars, maxBytes, structuredMinRows });
        out.document.title = data.title || out.document.title;
      } else {
        out = parseStructuredDataCorpus(data, { rawText, sourcePath, format: 'json', structuredMinRows });
      }
    }
  } else if (fmt === 'csv' || fmt === 'tsv') {
    out = parseCsvOrTsvCorpus(rawText, { sourcePath, format: fmt, structuredMinRows });
  } else if (fmt === 'yaml' || fmt === 'yml') {
    const data = parseYamlSubset(rawText);
    out = parseStructuredDataCorpus(data, { rawText, sourcePath, format: 'yaml', structuredMinRows });
  } else if (fmt === 'toml' || fmt === 'ini') {
    const data = parseTomlIni(rawText);
    out = parseStructuredDataCorpus(data, { rawText, sourcePath, format: 'toml', structuredMinRows });
  } else if (fmt === 'xml') {
    const data = parseXmlTree(rawText);
    out = parseStructuredDataCorpus(data, { rawText, sourcePath, format: 'xml', structuredMinRows });
  } else if (fmt === 'log') {
    const logParsed = parseStructuredLog(rawText);
    if (logParsed && logParsed.records.length > 0) {
      out = parseStructuredDataCorpus(logParsed.records, {
        rawText,
        sourcePath,
        format: logParsed.format,
        structuredMinRows,
        extraMetadata: { log_parse_rate: Number(logParsed.parseRate.toFixed(3)) },
      });
    } else {
      out = parseHybridProseCorpus(rawText, { sourcePath, format: 'log', targetWords, maxWords, maxChars, maxBytes, structuredMinRows });
    }
  } else if (fmt === 'html' || fmt === 'htm') {
    out = parseHtmlCorpus(rawText, { sourcePath, targetWords, maxWords, maxChars, maxBytes, structuredMinRows });
  } else {
    out = parseHybridProseCorpus(rawText, { sourcePath, format: fmt, targetWords, maxWords, maxChars, maxBytes, structuredMinRows });
  }

  out.document.sha256 = decoded.rawSha256;
  out.document.metadata = {
    ...(out.document.metadata || {}),
    encoding: decoded.encoding,
    encoding_source: decoded.source,
    had_bom: decoded.hadBom,
    had_replacement_chars: decoded.hadReplacementChars,
    replacement_count: decoded.replacementCount,
    byte_length: decoded.byteLength,
  };
  return out;
}

export function chunkFile(filePath, opts = {}) {
  const absPath = path.resolve(filePath);
  const decoded = decodeFile(absPath, {
    encoding: opts.encoding || 'auto',
    normalize: opts.normalize ?? 'NFC',
    allowBinary: opts.allowBinary ?? false,
  });
  return chunkText(decoded.text, {
    sourcePath: absPath,
    format: opts.format,
    targetWords: opts.targetWords,
    maxWords: opts.maxWords,
    maxChars: opts.maxChars ?? null,
    maxBytes: opts.maxBytes ?? null,
    structuredMinRows: opts.structuredMinRows ?? DEFAULT_STRUCTURED_MIN_ROWS,
    _decoded: decoded,
  });
}

function walkCorpusFiles(dirPath) {
  const results = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkCorpusFiles(full));
    } else if (entry.isFile() && SUPPORTED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Ingests either a single file or a directory of supported documents.
 * Runs cross-collection FK inference across ALL structured collections in the batch
 * and attaches `inferred_links` and `lookup_hints` back onto each collection's profile.
 */
export function ingestPath(inputPath, opts = {}) {
  const abs = path.resolve(inputPath);
  const stat = fs.statSync(abs);
  const packages = stat.isDirectory()
    ? (() => {
        const files = walkCorpusFiles(abs);
        if (files.length === 0) {
          throw new Error(`No supported corpus files found in ${abs} (${[...SUPPORTED_EXTENSIONS].join(', ')})`);
        }
        return files.map((f) => chunkFile(f, opts));
      })()
    : [chunkFile(abs, opts)];

  // Cross-file and cross-collection FK inference
  const allCols = [];
  for (const pkg of packages) {
    for (const col of pkg.structuredCollections || []) {
      allCols.push(col);
    }
  }

  if (allCols.length > 0) {
    const { links, referenceLookups } = inferCrossCollectionLinks(allCols);
    for (const col of allCols) {
      const colLinks = links.filter(
        (l) => l.fromCollection === col.collectionPath && l.fromSource === col.sourceName,
      );
      const colIncoming = links.filter(
        (l) => l.toCollection === col.collectionPath && l.toSource === col.sourceName,
      );
      col.profile.inferred_links = colLinks;
      col.profile.incoming_links = colIncoming;
      col.profile.reference_lookups = {};
      for (const ln of colLinks) {
        const key = `${ln.toCollection}.${ln.toField}`;
        if (referenceLookups[key]) {
          col.profile.reference_lookups[ln.fromField] = referenceLookups[key];
        }
      }
    }
    // Attach corpus-level summary on first package for convenience
    packages.crossCollectionLinks = links;
    packages.referenceLookups = referenceLookups;
  }

  return packages;
}
