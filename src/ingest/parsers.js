/**
 * Zero-dependency multi-format structured data parsers and hybrid block segmenter.
 * Supports: RFC-4180 CSV/TSV/semicolon, YAML subset + frontmatter, TOML/INI,
 * XML tree, NDJSON/logfmt logs, HTML <table> extraction, and hybrid prose+data segmentation.
 */

import { ensureWellFormedUnicode } from './encoding.js';

function normalizeNewlines(raw) {
  return ensureWellFormedUnicode(raw, { normalize: false }).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function codePointToChar(cp) {
  if (Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) {
    return String.fromCodePoint(cp);
  }
  return '\uFFFD';
}

function decodeXmlEntities(str) {
  return String(str ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => codePointToChar(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => codePointToChar(parseInt(h, 16)));
}

function coerceScalar(raw) {
  const s = String(raw ?? '').trim();
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true' || s === 'TRUE') return true;
  if (s === 'false' || s === 'FALSE') return false;
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const inner = s.slice(1, -1);
    return s.startsWith('"')
      ? inner.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      : inner.replace(/''/g, "'");
  }
  if (/^-?\d+$/.test(s) && s.length < 16) return Number(s);
  if (/^-?\d+\.\d+(?:[eE][+-]?\d+)?$/.test(s)) return Number(s);
  return s;
}

function splitInlineTopLevel(str, sep = ',') {
  const out = [];
  let cur = '';
  let quote = null;
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && quote === '"' && i + 1 < str.length) {
        cur += str[++i];
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '[' || ch === '{') {
      depth++;
      cur += ch;
    } else if (ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === sep && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim() !== '' || out.length > 0) out.push(cur.trim());
  return out;
}

function stripInlineComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < line.length) {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

// ---------------------------------------------------------------------------
// 1. RFC-4180 CSV / TSV / Semicolon Parser (multi-line quoted cells + exact lines)
// ---------------------------------------------------------------------------

export function detectDelimiter(rawText) {
  const text = normalizeNewlines(rawText);
  const candidates = [',', '\t', ';'];
  const counts = { ',': [], '\t': [], ';': [] };
  let inQuotes = false;
  let lineCount = 0;
  const lineCounts = { ',': 0, '\t': 0, ';': 0 };

  for (let i = 0; i < text.length && lineCount < 15; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') i++;
      else if (ch === '"') inQuotes = false;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === '\n') {
      for (const c of candidates) {
        if (lineCounts[c] > 0) counts[c].push(lineCounts[c]);
        lineCounts[c] = 0;
      }
      lineCount++;
    } else if (lineCounts[ch] !== undefined) {
      lineCounts[ch]++;
    }
  }
  for (const c of candidates) {
    if (lineCounts[c] > 0) counts[c].push(lineCounts[c]);
  }

  let best = ',';
  let bestScore = -1;
  for (const c of candidates) {
    const arr = counts[c];
    if (arr.length === 0) continue;
    const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
    const consistent = arr.filter((v) => v === arr[0]).length / arr.length;
    const score = avg * (0.5 + 0.5 * consistent);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

export function parseCsvRfc4180(rawText, delimiter = null) {
  const text = normalizeNewlines(rawText);
  const delim = delimiter || detectDelimiter(text);
  const records = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let lineNo = 1;
  let rowStartLine = 1;
  let fieldStarted = false;

  const pushRow = (endLine) => {
    row.push(field);
    field = '';
    fieldStarted = false;
    const nonEmpty = row.some((c) => c.trim() !== '');
    if (nonEmpty) {
      records.push({ cells: row.map((c) => c.trim()), startLine: rowStartLine, endLine });
    }
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        if (ch === '\n') lineNo++;
        field += ch;
      }
    } else if (ch === '"' && (!fieldStarted || field.trim() === '')) {
      if (!fieldStarted && row.length === 0) rowStartLine = lineNo;
      fieldStarted = true;
      inQuotes = true;
      field = '';
    } else if (ch === delim) {
      if (!fieldStarted && row.length === 0) rowStartLine = lineNo;
      fieldStarted = true;
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      pushRow(lineNo);
      lineNo++;
      rowStartLine = lineNo;
    } else {
      if (!fieldStarted && row.length === 0) rowStartLine = lineNo;
      fieldStarted = true;
      field += ch;
    }
  }
  if (fieldStarted || field !== '' || row.length > 0) {
    pushRow(lineNo);
  }

  if (records.length === 0) {
    return { headers: [], rows: [], delimiter: delim, startLine: 1, endLine: lineNo, rowLineRanges: [] };
  }

  const rawHeaders = records[0].cells;
  const seen = new Map();
  const headers = rawHeaders.map((h, idx) => {
    const base = (h || `col_${idx + 1}`).trim();
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}_${n}`;
  });

  const rows = [];
  const rowLineRanges = [];
  for (let r = 1; r < records.length; r++) {
    const rec = records[r];
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const val = rec.cells[c] ?? '';
      obj[headers[c]] = val;
    }
    rows.push(obj);
    rowLineRanges.push({ startLine: rec.startLine, endLine: rec.endLine });
  }

  return {
    headers,
    rows,
    delimiter: delim,
    startLine: records[0].startLine,
    endLine: records[records.length - 1].endLine,
    rowLineRanges,
  };
}

// ---------------------------------------------------------------------------
// 2. YAML Subset Parser + Frontmatter Extractor
// ---------------------------------------------------------------------------

function parseYamlValue(raw) {
  const s = stripInlineComment(String(raw ?? '')).trim();
  if (s === '') return null;
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitInlineTopLevel(inner, ',').map(parseYamlValue);
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return {};
    const obj = {};
    for (const part of splitInlineTopLevel(inner, ',')) {
      const colon = part.indexOf(':');
      if (colon > 0) {
        const k = part.slice(0, colon).trim().replace(/^['"]|['"]$/g, '');
        const v = part.slice(colon + 1).trim();
        obj[k] = parseYamlValue(v);
      }
    }
    return obj;
  }
  return coerceScalar(s);
}

function splitYamlKeyValue(trimmed) {
  let quote = null;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < trimmed.length) i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ':' && (i + 1 === trimmed.length || /\s/.test(trimmed[i + 1]))) {
      const key = trimmed.slice(0, i).trim().replace(/^['"]|['"]$/g, '');
      const val = trimmed.slice(i + 1).trim();
      return { key, val };
    }
  }
  return null;
}

export function parseYamlSubset(rawText) {
  const text = normalizeNewlines(rawText);
  const rawLines = text.split('\n');
  const tokens = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---' || trimmed === '...') continue;
    const indent = line.length - line.trimStart().length;
    tokens.push({ indent, trimmed, raw: line, lineNo: i });
  }
  if (tokens.length === 0) return {};

  let pos = 0;

  const parseBlockScalar = (parentIndent, style) => {
    const lines = [];
    let baseIndent = -1;
    while (pos < tokens.length && tokens[pos].indent > parentIndent) {
      if (baseIndent < 0) baseIndent = tokens[pos].indent;
      lines.push(tokens[pos].raw.slice(baseIndent));
      pos++;
    }
    return style.startsWith('>') ? lines.join(' ').trim() : lines.join('\n');
  };

  const parseNode = (minIndent) => {
    if (pos >= tokens.length) return null;
    const isSeq = tokens[pos].trimmed === '-' || tokens[pos].trimmed.startsWith('- ');
    if (isSeq) {
      const arr = [];
      const seqIndent = tokens[pos].indent;
      while (pos < tokens.length && tokens[pos].indent === seqIndent && (tokens[pos].trimmed === '-' || tokens[pos].trimmed.startsWith('- '))) {
        const afterDash = tokens[pos].trimmed.slice(1).trim();
        const itemIndent = seqIndent;
        pos++;
        if (!afterDash) {
          arr.push(pos < tokens.length && tokens[pos].indent > itemIndent ? parseNode(tokens[pos].indent) : null);
          continue;
        }
        const kv = splitYamlKeyValue(afterDash);
        if (kv) {
          const obj = {};
          const keyIndent = itemIndent + 2;
          if (kv.val === '|' || kv.val === '>') {
            obj[kv.key] = parseBlockScalar(itemIndent, kv.val);
          } else if (kv.val === '') {
            obj[kv.key] = pos < tokens.length && tokens[pos].indent > itemIndent ? parseNode(tokens[pos].indent) : null;
          } else {
            obj[kv.key] = parseYamlValue(kv.val);
          }
          while (pos < tokens.length && tokens[pos].indent >= keyIndent && !(tokens[pos].indent === seqIndent && (tokens[pos].trimmed === '-' || tokens[pos].trimmed.startsWith('- ')))) {
            const subKv = splitYamlKeyValue(tokens[pos].trimmed);
            if (!subKv) break;
            const curIndent = tokens[pos].indent;
            pos++;
            if (subKv.val === '|' || subKv.val === '>') {
              obj[subKv.key] = parseBlockScalar(curIndent, subKv.val);
            } else if (subKv.val === '') {
              obj[subKv.key] = pos < tokens.length && tokens[pos].indent > curIndent ? parseNode(tokens[pos].indent) : null;
            } else {
              obj[subKv.key] = parseYamlValue(subKv.val);
            }
          }
          arr.push(obj);
        } else {
          arr.push(parseYamlValue(afterDash));
        }
      }
      return arr;
    }

    const obj = {};
    const mapIndent = tokens[pos].indent;
    while (pos < tokens.length && tokens[pos].indent >= minIndent && tokens[pos].indent === mapIndent) {
      const kv = splitYamlKeyValue(tokens[pos].trimmed);
      if (!kv) {
        pos++;
        continue;
      }
      pos++;
      if (kv.val === '|' || kv.val === '>') {
        obj[kv.key] = parseBlockScalar(mapIndent, kv.val);
      } else if (kv.val === '') {
        obj[kv.key] = pos < tokens.length && tokens[pos].indent > mapIndent ? parseNode(tokens[pos].indent) : null;
      } else {
        obj[kv.key] = parseYamlValue(kv.val);
      }
    }
    return obj;
  };

  return parseNode(tokens[0].indent);
}

export function extractYamlFrontmatter(rawText) {
  const text = normalizeNewlines(rawText);
  const m = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!m) {
    return { frontmatter: null, body: text, endLine: 0, bodyOffset: 0 };
  }
  let frontmatter = null;
  try {
    frontmatter = parseYamlSubset(m[1]);
  } catch {
    frontmatter = null;
  }
  const endLine = m[0].replace(/\n$/, '').split('\n').length;
  return {
    frontmatter,
    body: text.slice(m[0].length),
    endLine,
    bodyOffset: m[0].length,
  };
}

// ---------------------------------------------------------------------------
// 3. TOML / INI Parser
// ---------------------------------------------------------------------------

function parseTomlValue(raw) {
  const s = stripInlineComment(String(raw ?? '')).trim();
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitInlineTopLevel(inner, ',').map(parseTomlValue);
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return {};
    const obj = {};
    for (const part of splitInlineTopLevel(inner, ',')) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        const k = part.slice(0, eq).trim().replace(/^['"]|['"]$/g, '');
        obj[k] = parseTomlValue(part.slice(eq + 1));
      }
    }
    return obj;
  }
  return coerceScalar(s);
}

export function parseTomlIni(rawText) {
  const text = normalizeNewlines(rawText);
  const lines = text.split('\n');
  const root = {};
  let current = root;

  const ensurePath = (parts, isArrayTable) => {
    let target = root;
    for (let i = 0; i < parts.length; i++) {
      const key = parts[i].replace(/^['"]|['"]$/g, '');
      const isLast = i === parts.length - 1;
      if (isLast && isArrayTable) {
        if (!Array.isArray(target[key])) target[key] = [];
        const fresh = {};
        target[key].push(fresh);
        return fresh;
      }
      if (target[key] === undefined) {
        target[key] = {};
      }
      if (Array.isArray(target[key])) {
        target = target[key][target[key].length - 1];
      } else if (typeof target[key] === 'object' && target[key] !== null) {
        target = target[key];
      } else {
        target[key] = {};
        target = target[key];
      }
    }
    return target;
  };

  for (const rawLine of lines) {
    const line = stripInlineComment(rawLine).trim();
    if (!line || line.startsWith(';')) continue;
    const arrMatch = line.match(/^\[\[([^\]]+)\]\]$/);
    if (arrMatch) {
      const parts = arrMatch[1].split('.').map((p) => p.trim()).filter(Boolean);
      current = ensurePath(parts, true);
      continue;
    }
    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      const parts = secMatch[1].split('.').map((p) => p.trim()).filter(Boolean);
      current = ensurePath(parts, false);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq > 0) {
      const key = line.slice(0, eq).trim().replace(/^['"]|['"]$/g, '');
      const val = parseTomlValue(line.slice(eq + 1));
      current[key] = val;
    }
  }
  return root;
}

// ---------------------------------------------------------------------------
// 4. Zero-Dep XML Tree Parser (@attr, #text, repeated sibling lifting)
// ---------------------------------------------------------------------------

function parseXmlAttributes(attrStr) {
  const attrs = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    attrs[`@${m[1]}`] = decodeXmlEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

export function parseXmlTree(rawText) {
  const text = normalizeNewlines(rawText)
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '');

  const stack = [{ children: {}, text: '' }];
  const tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:\s+[^>]*?)?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m[1] !== undefined) {
      stack[stack.length - 1].text += m[1];
    } else if (m[2] !== undefined) {
      if (stack.length > 1) {
        const node = stack.pop();
        const tag = node.tag;
        const val = finalizeXmlNode(node);
        const parent = stack[stack.length - 1];
        if (parent.children[tag] === undefined) {
          parent.children[tag] = val;
        } else if (Array.isArray(parent.children[tag])) {
          parent.children[tag].push(val);
        } else {
          parent.children[tag] = [parent.children[tag], val];
        }
      }
    } else if (m[3] !== undefined) {
      const tag = m[3];
      const attrs = parseXmlAttributes(m[4] || '');
      const selfClosing = m[5] === '/';
      const node = { tag, attrs, children: {}, text: '' };
      if (selfClosing) {
        const val = finalizeXmlNode(node);
        const parent = stack[stack.length - 1];
        if (parent.children[tag] === undefined) {
          parent.children[tag] = val;
        } else if (Array.isArray(parent.children[tag])) {
          parent.children[tag].push(val);
        } else {
          parent.children[tag] = [parent.children[tag], val];
        }
      } else {
        stack.push(node);
      }
    } else if (m[6] !== undefined) {
      const decoded = decodeXmlEntities(m[6]);
      if (decoded.trim()) stack[stack.length - 1].text += decoded;
    }
  }

  return stack[0].children;
}

function finalizeXmlNode(node) {
  const hasAttrs = node.attrs && Object.keys(node.attrs).length > 0;
  const hasChildren = Object.keys(node.children).length > 0;
  const trimmedText = node.text.trim();
  if (!hasAttrs && !hasChildren) {
    return trimmedText === '' ? null : trimmedText;
  }
  const out = { ...node.attrs, ...node.children };
  if (trimmedText) out['#text'] = trimmedText;
  return out;
}

// ---------------------------------------------------------------------------
// 5. Structured Log Parser (NDJSON or logfmt >= 70% threshold)
// ---------------------------------------------------------------------------

function parseLogfmtLine(line) {
  const obj = {};
  const re = /([A-Za-z_][\w.-]*)=(?:"((?:\\.|[^"])*)"|(\S+))/g;
  let m;
  let count = 0;
  while ((m = re.exec(line)) !== null) {
    const val = m[2] !== undefined
      ? m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      : coerceScalar(m[3]);
    obj[m[1]] = val;
    count++;
  }
  return count >= 2 ? obj : null;
}

export function parseStructuredLog(rawText) {
  const lines = normalizeNewlines(rawText).split('\n').filter((l) => l.trim());
  if (lines.length === 0) return null;

  // Try NDJSON first
  let jsonOk = 0;
  const jsonRecords = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        jsonRecords.push(obj);
        jsonOk++;
      }
    } catch {
      // ignore non-json line
    }
  }
  if (jsonOk / lines.length >= 0.7) {
    return { format: 'ndjson', records: jsonRecords, parseRate: jsonOk / lines.length };
  }

  // Try logfmt
  let fmtOk = 0;
  const fmtRecords = [];
  for (const line of lines) {
    const parsed = parseLogfmtLine(line.trim());
    if (parsed) {
      fmtRecords.push(parsed);
      fmtOk++;
    }
  }
  if (fmtOk / lines.length >= 0.7) {
    return { format: 'logfmt', records: fmtRecords, parseRate: fmtOk / lines.length };
  }

  return null;
}

// ---------------------------------------------------------------------------
// 6. HTML Block Extractor (extract <table>s as structured, prose as Markdown)
// ---------------------------------------------------------------------------

function htmlFragmentToMarkdown(html) {
  return String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, '')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => `\n\n${'#'.repeat(Number(lvl))} ${decodeXmlEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()}\n\n`)
    .replace(/<\/(p|div|section|article|li|blockquote)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseHtmlTableElement(tableHtml) {
  const captionMatch = tableHtml.match(/<caption[^>]*>([\s\S]*?)<\/caption>/i);
  const caption = captionMatch ? decodeXmlEntities(captionMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() : null;
  const trMatches = [...tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const matrix = [];
  for (const tr of trMatches) {
    const cells = [...tr[1].matchAll(/<(th|td)[^>]*>([\s\S]*?)<\/\1>/gi)].map((c) => ({
      isHeader: c[1].toLowerCase() === 'th',
      text: decodeXmlEntities(c[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(),
    }));
    if (cells.length > 0) matrix.push(cells);
  }
  if (matrix.length < 2) return null;
  const rawHeaders = matrix[0].map((c, idx) => c.text || `col_${idx + 1}`);
  const seen = new Map();
  const headers = rawHeaders.map((h) => {
    const n = (seen.get(h) || 0) + 1;
    seen.set(h, n);
    return n === 1 ? h : `${h}_${n}`;
  });
  const rows = [];
  for (let i = 1; i < matrix.length; i++) {
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = matrix[i][c]?.text ?? '';
    }
    rows.push(obj);
  }
  const mdLines = [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${headers.map((h) => String(r[h] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`),
  ];
  return { caption, headers, rows, markdown: mdLines.join('\n') };
}

export function extractHtmlBlocks(rawHtml) {
  const html = normalizeNewlines(rawHtml);
  const blocks = [];
  const tableRe = /<table\b[^>]*>[\s\S]*?<\/table>/gi;
  let cursor = 0;
  let m;

  const lineAt = (idx) => html.slice(0, idx).split('\n').length;

  while ((m = tableRe.exec(html)) !== null) {
    if (m.index > cursor) {
      const before = htmlFragmentToMarkdown(html.slice(cursor, m.index));
      if (before) {
        blocks.push({
          kind: 'prose',
          text: decodeXmlEntities(before),
          startLine: lineAt(cursor),
          endLine: lineAt(m.index),
        });
      }
    }
    const parsed = parseHtmlTableElement(m[0]);
    const sLine = lineAt(m.index);
    const eLine = lineAt(m.index + m[0].length);
    if (parsed && parsed.rows.length > 0) {
      blocks.push({
        kind: 'table',
        caption: parsed.caption,
        headers: parsed.headers,
        rows: parsed.rows,
        text: parsed.markdown,
        startLine: sLine,
        endLine: eLine,
      });
    } else {
      const fallback = htmlFragmentToMarkdown(m[0]);
      if (fallback) {
        blocks.push({ kind: 'prose', text: decodeXmlEntities(fallback), startLine: sLine, endLine: eLine });
      }
    }
    cursor = m.index + m[0].length;
  }

  if (cursor < html.length) {
    const rest = htmlFragmentToMarkdown(html.slice(cursor));
    if (rest) {
      blocks.push({
        kind: 'prose',
        text: decodeXmlEntities(rest),
        startLine: lineAt(cursor),
        endLine: lineAt(html.length),
      });
    }
  }

  return blocks;
}

// ---------------------------------------------------------------------------
// 7. Hybrid Block Segmenter (Markdown / Plaintext containing embedded data)
// ---------------------------------------------------------------------------

function parseMarkdownPipeTable(lines) {
  const splitRow = (line) => {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    return s.split('|').map((c) => c.trim());
  };
  if (lines.length < 3) return null;
  const rawHeaders = splitRow(lines[0]);
  const sep = splitRow(lines[1]);
  if (sep.length < 2 || !sep.every((c) => /^:?-{2,}:?$/.test(c))) return null;
  const seen = new Map();
  const headers = rawHeaders.map((h, i) => {
    const base = h || `col_${i + 1}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}_${n}`;
  });
  const rows = [];
  for (let i = 2; i < lines.length; i++) {
    const cells = splitRow(lines[i]);
    if (cells.length === 0 || cells.every((c) => !c)) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = cells[c] ?? '';
    }
    rows.push(obj);
  }
  return rows.length > 0 ? { headers, rows } : null;
}

function findBalancedJsonEnd(lines, startIdx) {
  const firstTrimmed = lines[startIdx].trim();
  const openCh = firstTrimmed[0];
  const closeCh = openCh === '{' ? '}' : ']';
  let depth = 0;
  let inStr = false;
  let escape = false;

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (inStr) {
        if (escape) escape = false;
        else if (ch === '\\') escape = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
      } else if (ch === openCh) {
        depth++;
      } else if (ch === closeCh) {
        depth--;
        if (depth === 0) {
          return { endIdx: i, endCol: j + 1 };
        }
      }
    }
    if (depth < 0) return null;
  }
  return null;
}

export function segmentHybridText(rawText, format = 'txt') {
  const text = normalizeNewlines(rawText);
  const segments = [];
  let lineOffset = 0;
  let bodyText = text;

  // 1. Optional YAML frontmatter at top of Markdown/text
  if (format === 'md' || format === 'txt' || text.startsWith('---\n')) {
    const fm = extractYamlFrontmatter(text);
    if (fm.frontmatter && Object.keys(fm.frontmatter).length > 0) {
      segments.push({
        kind: 'frontmatter',
        startLine: 1,
        endLine: fm.endLine,
        text: text.slice(0, fm.bodyOffset).trim(),
        data: fm.frontmatter,
      });
      lineOffset = fm.endLine;
      bodyText = fm.body;
    }
  }

  const lines = bodyText.split('\n');
  let proseBuf = [];
  let proseStartLine = -1;

  const flushProse = (endLine) => {
    if (proseBuf.length === 0) return;
    const joined = proseBuf.join('\n');
    if (joined.trim()) {
      segments.push({
        kind: 'prose',
        startLine: proseStartLine,
        endLine,
        text: joined,
      });
    }
    proseBuf = [];
    proseStartLine = -1;
  };

  const pushProseLine = (line, lineNo) => {
    if (proseStartLine < 0) proseStartLine = lineNo;
    proseBuf.push(line);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const curLineNo = lineOffset + i + 1;

    // 2. Fenced code blocks
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})\s*([a-zA-Z0-9_-]+)?\s*$/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const lang = (fenceMatch[2] || '').toLowerCase();
      let closeIdx = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trim().startsWith(marker) && lines[j].trim().replace(/[`~]/g, '') === '') {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx > i) {
        const inner = lines.slice(i + 1, closeIdx).join('\n');
        const structuredLangs = new Set(['json', 'jsonl', 'ndjson', 'csv', 'tsv', 'yaml', 'yml', 'toml', 'ini', 'xml']);
        if (structuredLangs.has(lang)) {
          flushProse(curLineNo - 1);
          const sLine = curLineNo;
          const eLine = lineOffset + closeIdx + 1;
          let parsed = null;
          let kind = lang === 'yml' ? 'yaml' : lang === 'ini' ? 'toml' : lang;
          try {
            if (lang === 'json') parsed = JSON.parse(inner);
            else if (lang === 'jsonl' || lang === 'ndjson') parsed = parseStructuredLog(inner)?.records ?? null;
            else if (lang === 'csv') parsed = parseCsvRfc4180(inner, ',');
            else if (lang === 'tsv') parsed = parseCsvRfc4180(inner, '\t');
            else if (lang === 'yaml' || lang === 'yml') parsed = parseYamlSubset(inner);
            else if (lang === 'toml' || lang === 'ini') parsed = parseTomlIni(inner);
            else if (lang === 'xml') parsed = parseXmlTree(inner);
          } catch {
            parsed = null;
          }
          segments.push({ kind, startLine: sLine, endLine: eLine, text: inner, data: parsed });
          i = closeIdx;
          continue;
        }
        // Keep non-structured fenced code blocks intact inside prose
        for (let j = i; j <= closeIdx; j++) pushProseLine(lines[j], lineOffset + j + 1);
        i = closeIdx;
        continue;
      }
    }

    // 3. Markdown pipe tables
    if (trimmed.includes('|') && i + 2 < lines.length && lines[i + 1].includes('|')) {
      const sepCandidate = lines[i + 1].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (sepCandidate.length >= 2 && sepCandidate.every((c) => /^:?-{2,}:?$/.test(c))) {
        let tblEnd = i + 2;
        while (tblEnd < lines.length && lines[tblEnd].trim() && lines[tblEnd].includes('|')) {
          tblEnd++;
        }
        const tblLines = lines.slice(i, tblEnd);
        const parsedTable = parseMarkdownPipeTable(tblLines);
        if (parsedTable) {
          flushProse(curLineNo - 1);
          segments.push({
            kind: 'table',
            startLine: curLineNo,
            endLine: lineOffset + tblEnd,
            text: tblLines.join('\n'),
            data: parsedTable,
          });
          i = tblEnd - 1;
          continue;
        }
      }
    }

    // 4. Standalone balanced JSON object/array (>= 3 lines or >= 100 chars)
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const span = findBalancedJsonEnd(lines, i);
      if (span) {
        const lineSpan = span.endIdx - i + 1;
        const candidateLines = lines.slice(i, span.endIdx + 1);
        const candidateText = candidateLines.join('\n').trim();
        if (lineSpan >= 3 || candidateText.length >= 100) {
          try {
            const parsed = JSON.parse(candidateText);
            if (parsed && typeof parsed === 'object') {
              flushProse(curLineNo - 1);
              segments.push({
                kind: 'json',
                startLine: curLineNo,
                endLine: lineOffset + span.endIdx + 1,
                text: candidateText,
                data: parsed,
              });
              i = span.endIdx;
              continue;
            }
          } catch {
            // not valid JSON; treat as prose
          }
        }
      }
    }

    pushProseLine(line, curLineNo);
  }

  flushProse(lineOffset + lines.length);
  return segments;
}
