import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Format-agnostic, zero-dependency corpus loader and structural chunker.
 * Supports single files or recursive directories across:
 *   .txt, .md, .markdown, .jsonl (SCOPE native), .json, .csv, .tsv, .html, .htm, .log
 * Preserves exact 1-based line numbers and character offsets for provenance grounding.
 */

export const SUPPORTED_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.jsonl', '.json', '.csv', '.tsv', '.html', '.htm', '.log',
]);

const GENERIC_HEADING_RE = /^(?:#{1,6}\s+(.+)|((?:SECTION|ARTICLE|PART|CHAPTER|APPENDIX)\s+(?:[IVXLCDM]+|\d+(?:\.\d+)*|THE\s+LAST)\.?(?:\s*[:.\-—]\s*.*)?))$/i;

function sha256(str) {
  return crypto.createHash('sha256').update(String(str ?? ''), 'utf8').digest('hex');
}

function countWords(text) {
  const m = String(text ?? '').match(/\S+/g);
  return m ? m.length : 0;
}

function detectFormat(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.markdown') return 'md';
  if (ext === '.htm') return 'html';
  return ext.startsWith('.') ? ext.slice(1) : 'txt';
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

function indexLines(rawText) {
  const normalized = String(rawText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const lines = [];
  let cursor = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const text = rawLines[i];
    lines.push({
      lineNo: i + 1,
      text,
      startChar: cursor,
      endChar: cursor + text.length,
    });
    cursor += text.length + 1;
  }
  return { normalized, lines };
}

function packParagraphsIntoChunks(section, paragraphs, { targetWords, maxWords, chunkOffset = 0 }) {
  const chunks = [];
  let bucket = [];
  let bucketWords = 0;
  let subIdx = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    const text = bucket.map((p) => p.text).join('\n\n').trim();
    if (!text) {
      bucket = [];
      bucketWords = 0;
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
      text,
    });
    bucket = [];
    bucketWords = 0;
  };

  for (const para of paragraphs) {
    if (bucket.length > 0 && bucketWords + para.words > maxWords) {
      flush();
    }
    bucket.push(para);
    bucketWords += para.words;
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

function parseGenericPlainText(rawText, { sourcePath, format, targetWords, maxWords }) {
  const { normalized, lines } = indexLines(rawText);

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

  // Detect structural headings (Markdown #, SECTION/ARTICLE/PART/CHAPTER, underlined headings)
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

    // Setext underlined heading (=== or ---)
    if (i + 1 < endIdx && /^[=-]{3,}\s*$/.test(lines[i + 1].text.trim()) && trimmed.length <= 100 && !/[.!?]$/.test(trimmed)) {
      rawHeadings.push({ idx: i, raw: trimmed, label: trimmed, key: normalizeHeadingKey(trimmed) });
    }
  }

  // Deduplicate TOC-like heading blocks generically (short average inter-heading spans before a repeat)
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
          if (tLines.length > 0) tocTitles.set(tocSlice[t].key, tLines.join(' ').slice(0, 180));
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
    const sec = {
      sectionIndex: 1,
      label: 'SECTION 1',
      title: path.basename(sourcePath),
      startLine: lines[startIdx]?.lineNo ?? 1,
      endLine: lines[Math.max(startIdx, endIdx - 1)]?.lineNo ?? 1,
      startChar: lines[startIdx]?.startChar ?? 0,
      endChar: lines[Math.max(startIdx, endIdx - 1)]?.endChar ?? normalized.length,
      wordCount: countWords(bodyText),
    };
    sections.push(sec);
    const packed = packParagraphsIntoChunks(sec, paragraphs, { targetWords, maxWords, chunkOffset: 0 });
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
      const sec = {
        sectionIndex: h + 1,
        label: cur.label,
        title: tocTitles.get(cur.key) || null,
        startLine: lines[cur.idx].lineNo,
        endLine: lines[secEndIdx - 1].lineNo,
        startChar: lines[cur.idx].startChar,
        endChar: lines[secEndIdx - 1].endChar,
        wordCount: countWords(text),
      };
      sections.push(sec);
      const packed = packParagraphsIntoChunks(sec, paragraphs, { targetWords, maxWords, chunkOffset: chunks.length });
      chunks.push(...packed);
      totalWords += packed.reduce((s, c) => s + c.wordCount, 0);
    }
  }

  return {
    document: {
      sourcePath,
      format,
      title: path.basename(sourcePath, path.extname(sourcePath)),
      metadata: { heading_count: headings.length },
      totalLines: lines.length,
      totalWords,
      sha256: sha256(rawText),
    },
    sections,
    chunks,
  };
}

function parseJsonlCorpus(rawText, { sourcePath, targetWords, maxWords }) {
  const { lines } = indexLines(rawText);
  const sections = [];
  const chunks = [];
  let totalWords = 0;
  let secIdx = 0;

  for (const line of lines) {
    const trimmed = line.text.trim();
    if (!trimmed) continue;
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }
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

    const paras = text.split(/\n\s*\n/).filter((p) => p.trim()).map((p) => ({
      startLine: line.lineNo,
      endLine: line.lineNo,
      startChar: line.startChar,
      endChar: line.endChar,
      text: p.trim(),
      words: countWords(p),
    }));
    const packed = packParagraphsIntoChunks(sec, paras, { targetWords, maxWords, chunkOffset: chunks.length });
    chunks.push(...packed);
    totalWords += wc;
  }

  return {
    document: {
      sourcePath,
      format: 'jsonl',
      title: path.basename(sourcePath, path.extname(sourcePath)),
      metadata: { record_count: sections.length },
      totalLines: lines.length,
      totalWords,
      sha256: sha256(rawText),
    },
    sections,
    chunks,
  };
}

function parseJsonCorpus(rawText, { sourcePath, targetWords, maxWords }) {
  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    return parseGenericPlainText(rawText, { sourcePath, format: 'json', targetWords, maxWords });
  }
  if (Array.isArray(data)) {
    const jsonl = data.map((item) => JSON.stringify(
      typeof item === 'object' && item !== null && (item.text || item.content || item.passage || item.body)
        ? item
        : { text: JSON.stringify(item) }
    )).join('\n');
    const out = parseJsonlCorpus(jsonl, { sourcePath, targetWords, maxWords });
    out.document.format = 'json';
    out.document.sha256 = sha256(rawText);
    return out;
  }
  if (data && typeof data === 'object' && (data.text || data.content || data.passage || data.body)) {
    const text = String(data.text ?? data.content ?? data.passage ?? data.body);
    const out = parseGenericPlainText(text, { sourcePath, format: 'json', targetWords, maxWords });
    out.document.title = data.title || out.document.title;
    out.document.sha256 = sha256(rawText);
    return out;
  }
  const readable = Object.entries(data || {}).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n\n');
  return parseGenericPlainText(readable, { sourcePath, format: 'json', targetWords, maxWords });
}

function parseDelimitedLine(line, delimiter) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

function parseCsvCorpus(rawText, { sourcePath, format, targetWords, maxWords }) {
  const delimiter = format === 'tsv' ? '\t' : ',';
  const { lines } = indexLines(rawText);
  const nonEmpty = lines.filter((l) => l.text.trim());
  if (nonEmpty.length < 2) {
    return parseGenericPlainText(rawText, { sourcePath, format, targetWords, maxWords });
  }
  const headers = parseDelimitedLine(nonEmpty[0].text, delimiter);
  const blocks = [];
  for (let i = 1; i < nonEmpty.length; i++) {
    const vals = parseDelimitedLine(nonEmpty[i].text, delimiter);
    const kv = headers
      .map((h, idx) => (vals[idx] ? `${h}: ${vals[idx]}` : null))
      .filter(Boolean)
      .join('; ');
    if (kv) {
      blocks.push({
        startLine: nonEmpty[i].lineNo,
        endLine: nonEmpty[i].lineNo,
        startChar: nonEmpty[i].startChar,
        endChar: nonEmpty[i].endChar,
        text: kv,
        words: countWords(kv),
      });
    }
  }
  const sec = {
    sectionIndex: 1,
    label: 'TABLE',
    title: path.basename(sourcePath),
    startLine: nonEmpty[0].lineNo,
    endLine: nonEmpty[nonEmpty.length - 1].lineNo,
    startChar: nonEmpty[0].startChar,
    endChar: nonEmpty[nonEmpty.length - 1].endChar,
    wordCount: blocks.reduce((s, b) => s + b.words, 0),
  };
  const chunks = packParagraphsIntoChunks(sec, blocks, { targetWords, maxWords, chunkOffset: 0 });
  return {
    document: {
      sourcePath,
      format,
      title: path.basename(sourcePath, path.extname(sourcePath)),
      metadata: { columns: headers, row_count: blocks.length },
      totalLines: lines.length,
      totalWords: sec.wordCount,
      sha256: sha256(rawText),
    },
    sections: [sec],
    chunks,
  };
}

function htmlToStructuredText(html) {
  return String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, '')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => `\n\n${'#'.repeat(Number(lvl))} ${inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}\n\n`)
    .replace(/<\/(p|div|section|article|li|tr|blockquote)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function chunkText(rawText, { sourcePath = '<memory>', format = null, targetWords = 1200, maxWords = 1600 } = {}) {
  const fmt = (format || detectFormat(sourcePath)).toLowerCase();
  if (fmt === 'jsonl') return parseJsonlCorpus(rawText, { sourcePath, targetWords, maxWords });
  if (fmt === 'json') return parseJsonCorpus(rawText, { sourcePath, targetWords, maxWords });
  if (fmt === 'csv' || fmt === 'tsv') return parseCsvCorpus(rawText, { sourcePath, format: fmt, targetWords, maxWords });
  if (fmt === 'html' || fmt === 'htm') {
    const cleaned = htmlToStructuredText(rawText);
    const out = parseGenericPlainText(cleaned, { sourcePath, format: 'md', targetWords, maxWords });
    out.document.format = 'html';
    out.document.sha256 = sha256(rawText);
    return out;
  }
  return parseGenericPlainText(rawText, { sourcePath, format: fmt, targetWords, maxWords });
}

export function chunkFile(filePath, opts = {}) {
  const absPath = path.resolve(filePath);
  const raw = fs.readFileSync(absPath, 'utf8');
  return chunkText(raw, { sourcePath: absPath, format: opts.format, targetWords: opts.targetWords, maxWords: opts.maxWords });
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
 * Returns an array of parsed document packages: [{ document, sections, chunks }].
 */
export function ingestPath(inputPath, opts = {}) {
  const abs = path.resolve(inputPath);
  const stat = fs.statSync(abs);
  if (stat.isDirectory()) {
    const files = walkCorpusFiles(abs);
    if (files.length === 0) {
      throw new Error(`No supported corpus files found in ${abs} (${[...SUPPORTED_EXTENSIONS].join(', ')})`);
    }
    return files.map((f) => chunkFile(f, opts));
  }
  return [chunkFile(abs, opts)];
}
