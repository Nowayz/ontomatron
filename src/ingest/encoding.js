import crypto from 'node:crypto';
import fs from 'node:fs';

/**
 * Zero-dependency bulletproof encoding detection, streaming byte decoding,
 * and grapheme / surrogate / UTF-8 byte-safe string boundary utilities.
 *
 * Guarantees:
 *  - Detects BOMs (UTF-32LE/BE checked before UTF-16LE/BE, UTF-8),
 *    BOM-less UTF-32/UTF-16, XML/HTML/coding declarations, strict UTF-8,
 *    damaged/mixed UTF-8 (lossy UTF-8 guard against mojibake), and legacy
 *    encodings (Windows-1252, Shift-JIS, EUC-JP, GB18030, Big5, EUC-KR,
 *    Windows-1251, KOI8-R, Windows-1250, Macintosh).
 *  - Streaming byte decoding across arbitrary chunk boundaries (including
 *    pure-JS stateful UTF-32LE/BE since Node's TextDecoder omits UTF-32).
 *  - Grapheme-cluster, surrogate-pair, and UTF-8 byte-safe slicing,
 *    truncation, word counting, and hierarchical text splitting.
 */

const GRAPHEME_SEG = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const WORD_SEG = new Intl.Segmenter(undefined, { granularity: 'word' });
const SENTENCE_SEG = new Intl.Segmenter(undefined, { granularity: 'sentence' });

const ENCODING_ALIASES = new Map([
  ['utf8', 'utf-8'],
  ['utf-8', 'utf-8'],
  ['utf_8', 'utf-8'],
  ['unicode-1-1-utf-8', 'utf-8'],
  ['ascii', 'utf-8'],
  ['us-ascii', 'utf-8'],
  ['utf16', 'utf-16le'],
  ['utf16le', 'utf-16le'],
  ['utf-16le', 'utf-16le'],
  ['utf_16le', 'utf-16le'],
  ['ucs2', 'utf-16le'],
  ['ucs-2', 'utf-16le'],
  ['utf16be', 'utf-16be'],
  ['utf-16be', 'utf-16be'],
  ['utf_16be', 'utf-16be'],
  ['utf32', 'utf-32le'],
  ['utf32le', 'utf-32le'],
  ['utf-32le', 'utf-32le'],
  ['utf_32le', 'utf-32le'],
  ['ucs4', 'utf-32le'],
  ['ucs-4', 'utf-32le'],
  ['utf32be', 'utf-32be'],
  ['utf-32be', 'utf-32be'],
  ['utf_32be', 'utf-32be'],
  ['latin1', 'windows-1252'],
  ['latin-1', 'windows-1252'],
  ['iso88591', 'windows-1252'],
  ['iso8859-1', 'windows-1252'],
  ['iso-8859-1', 'windows-1252'],
  ['iso_8859-1', 'windows-1252'],
  ['cp1252', 'windows-1252'],
  ['windows1252', 'windows-1252'],
  ['windows-1252', 'windows-1252'],
  ['win1252', 'windows-1252'],
  ['cp1250', 'windows-1250'],
  ['windows-1250', 'windows-1250'],
  ['iso-8859-2', 'iso-8859-2'],
  ['latin2', 'iso-8859-2'],
  ['iso-8859-15', 'iso-8859-15'],
  ['latin9', 'iso-8859-15'],
  ['cp1251', 'windows-1251'],
  ['windows1251', 'windows-1251'],
  ['windows-1251', 'windows-1251'],
  ['koi8r', 'koi8-r'],
  ['koi8-r', 'koi8-r'],
  ['koi8_r', 'koi8-r'],
  ['cp1254', 'windows-1254'],
  ['windows-1254', 'windows-1254'],
  ['cp1256', 'windows-1256'],
  ['windows-1256', 'windows-1256'],
  ['sjis', 'shift_jis'],
  ['shiftjis', 'shift_jis'],
  ['shift-jis', 'shift_jis'],
  ['shift_jis', 'shift_jis'],
  ['ms932', 'shift_jis'],
  ['cp932', 'shift_jis'],
  ['windows-31j', 'shift_jis'],
  ['eucjp', 'euc-jp'],
  ['euc-jp', 'euc-jp'],
  ['euc_jp', 'euc-jp'],
  ['gbk', 'gb18030'],
  ['gb2312', 'gb18030'],
  ['gb-2312', 'gb18030'],
  ['gb_2312', 'gb18030'],
  ['gb18030', 'gb18030'],
  ['cp936', 'gb18030'],
  ['big5', 'big5'],
  ['big-5', 'big5'],
  ['cp950', 'big5'],
  ['euckr', 'euc-kr'],
  ['euc-kr', 'euc-kr'],
  ['euc_kr', 'euc-kr'],
  ['ks_c_5601-1987', 'euc-kr'],
  ['cp949', 'euc-kr'],
  ['mac', 'macintosh'],
  ['macintosh', 'macintosh'],
  ['macroman', 'macintosh'],
]);

const LEGACY_CANDIDATES = [
  'shift_jis',
  'euc-jp',
  'gb18030',
  'big5',
  'euc-kr',
  'windows-1251',
  'windows-1252',
  'koi8-r',
  'windows-1250',
  'macintosh',
];

const BINARY_MAGIC = [
  [0x89, 0x50, 0x4e, 0x47], // PNG
  [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  [0x50, 0x4b, 0x03, 0x04], // ZIP/DOCX/XLSX/JAR
  [0x1f, 0x8b], // GZIP
  [0x7f, 0x45, 0x4c, 0x46], // ELF
  [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00], // SQLite
  [0x00, 0x61, 0x73, 0x6d], // WASM
];

const ASCII_ONLY_RE = /^[\x00-\x7F]*$/;

function sha256Bytes(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function countReplacementChars(str) {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) === 0xfffd) count++;
  }
  return count;
}

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new TypeError('Expected string, Buffer, Uint8Array, or ArrayBuffer');
}

function startsWithBytes(buf, sig) {
  if (buf.length < sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (buf[i] !== sig[i]) return false;
  }
  return true;
}

export function normalizeEncodingName(label) {
  const raw = String(label ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (!raw) return 'utf-8';
  if (ENCODING_ALIASES.has(raw)) return ENCODING_ALIASES.get(raw);
  const compact = raw.replace(/[_]/g, '-');
  if (ENCODING_ALIASES.has(compact)) return ENCODING_ALIASES.get(compact);
  return raw;
}

function tryCreateDecoder(encoding, fatal = true) {
  try {
    return new TextDecoder(encoding, { fatal, ignoreBOM: false });
  } catch {
    return null;
  }
}

export function isBinaryBuffer(buf) {
  const bytes = toUint8Array(buf);
  if (bytes.length === 0) return false;

  for (const sig of BINARY_MAGIC) {
    if (startsWithBytes(bytes, sig)) return true;
  }

  // Do not flag valid UTF-16/UTF-32 BOM or heuristic buffers as binary
  if (startsWithBytes(bytes, [0xff, 0xfe, 0x00, 0x00])) return false;
  if (startsWithBytes(bytes, [0x00, 0x00, 0xfe, 0xff])) return false;
  if (startsWithBytes(bytes, [0xff, 0xfe]) || startsWithBytes(bytes, [0xfe, 0xff])) return false;

  const sampleLen = Math.min(bytes.length, 8192);
  let nulCount = 0;
  let ctrlCount = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0x00) nulCount++;
    else if ((b < 0x09) || (b > 0x0d && b < 0x20 && b !== 0x1b) || b === 0x7f) ctrlCount++;
  }
  if (nulCount === 0) return false;
  const nulRatio = nulCount / sampleLen;
  const ctrlRatio = ctrlCount / sampleLen;
  return nulRatio > 0.01 || (nulCount > 0 && ctrlRatio > 0.05);
}

/**
 * Pure-JS stateful UTF-32LE / UTF-32BE streaming decoder.
 * Handles arbitrary byte splits (0–3 byte carry buffer across chunks).
 */
export function decodeUtf32Chunks(chunksIterable, littleEndian = true, { fatal = false } = {}) {
  const parts = [];
  let carry = new Uint8Array(0);

  for (const rawChunk of chunksIterable) {
    const chunk = toUint8Array(rawChunk);
    if (chunk.length === 0) continue;

    let combined;
    if (carry.length > 0) {
      combined = new Uint8Array(carry.length + chunk.length);
      combined.set(carry, 0);
      combined.set(chunk, carry.length);
    } else {
      combined = chunk;
    }

    const alignedLen = combined.length - (combined.length % 4);
    if (alignedLen > 0) {
      const view = new DataView(combined.buffer, combined.byteOffset, alignedLen);
      let piece = '';
      for (let off = 0; off < alignedLen; off += 4) {
        const cp = view.getUint32(off, littleEndian);
        if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
          if (fatal) {
            throw new TypeError(`Invalid UTF-32 code point: 0x${cp.toString(16)}`);
          }
          piece += '\uFFFD';
        } else {
          piece += String.fromCodePoint(cp);
        }
      }
      parts.push(piece);
    }

    const rem = combined.length - alignedLen;
    carry = rem > 0 ? combined.slice(alignedLen) : new Uint8Array(0);
  }

  if (carry.length > 0) {
    if (fatal) {
      throw new TypeError(`Truncated UTF-32 sequence at EOF (${carry.length} trailing bytes)`);
    }
    parts.push('\uFFFD');
  }

  return parts.join('');
}

/**
 * Ensures string has no leading BOM, no lone UTF-16 surrogates, and optional Unicode normalization.
 */
export function ensureWellFormedUnicode(str, { normalize = 'NFC' } = {}) {
  let s = String(str ?? '');
  if (s.charCodeAt(0) === 0xfeff) {
    s = s.slice(1);
  }
  if (!s.isWellFormed()) {
    s = s.toWellFormed();
  }
  if (normalize) {
    s = s.normalize(normalize);
  }
  return s;
}

/**
 * Streaming-safe decoder over any iterable of byte chunks.
 * Guarantees multi-byte sequences split across chunk boundaries never break mid-character.
 */
export function decodeByteChunks(chunksIterable, { encoding = 'utf-8', fatal = false, normalize = 'NFC' } = {}) {
  const enc = normalizeEncodingName(encoding);
  let out;
  if (enc === 'utf-32le' || enc === 'utf-32be') {
    out = decodeUtf32Chunks(chunksIterable, enc === 'utf-32le', { fatal });
  } else {
    const decoder = new TextDecoder(enc, { fatal, ignoreBOM: false });
    const parts = [];
    for (const rawChunk of chunksIterable) {
      const chunk = toUint8Array(rawChunk);
      if (chunk.length === 0) continue;
      parts.push(decoder.decode(chunk, { stream: true }));
    }
    parts.push(decoder.decode());
    out = parts.join('');
  }
  return ensureWellFormedUnicode(out, { normalize });
}

function sniffBom(buf) {
  // Check 4-byte UTF-32 BOMs BEFORE 2-byte UTF-16 BOMs!
  if (startsWithBytes(buf, [0xff, 0xfe, 0x00, 0x00])) {
    return { encoding: 'utf-32le', source: 'bom', hadBom: true, bomLength: 4 };
  }
  if (startsWithBytes(buf, [0x00, 0x00, 0xfe, 0xff])) {
    return { encoding: 'utf-32be', source: 'bom', hadBom: true, bomLength: 4 };
  }
  if (startsWithBytes(buf, [0xef, 0xbb, 0xbf])) {
    return { encoding: 'utf-8', source: 'bom', hadBom: true, bomLength: 3 };
  }
  if (startsWithBytes(buf, [0xff, 0xfe])) {
    return { encoding: 'utf-16le', source: 'bom', hadBom: true, bomLength: 2 };
  }
  if (startsWithBytes(buf, [0xfe, 0xff])) {
    return { encoding: 'utf-16be', source: 'bom', hadBom: true, bomLength: 2 };
  }
  return null;
}

function detectBomlessUtf32Or16(buf) {
  const sampleLen = Math.min(buf.length, 8192);
  // UTF-32 heuristic
  if (buf.length >= 8 && buf.length % 4 === 0) {
    const quads = Math.floor(sampleLen / 4);
    if (quads >= 2) {
      let leMatches = 0;
      let beMatches = 0;
      for (let i = 0; i < quads; i++) {
        const b0 = buf[i * 4];
        const b1 = buf[i * 4 + 1];
        const b2 = buf[i * 4 + 2];
        const b3 = buf[i * 4 + 3];
        if ((b0 !== 0 || b1 !== 0) && b2 === 0 && b3 === 0) leMatches++;
        if (b0 === 0 && b1 === 0 && (b2 !== 0 || b3 !== 0)) beMatches++;
      }
      if (leMatches / quads > 0.7) {
        return { encoding: 'utf-32le', source: 'heuristic_utf32', hadBom: false, bomLength: 0 };
      }
      if (beMatches / quads > 0.7) {
        return { encoding: 'utf-32be', source: 'heuristic_utf32', hadBom: false, bomLength: 0 };
      }
    }
  }

  // UTF-16 heuristic
  if (sampleLen >= 4) {
    const pairs = Math.floor(sampleLen / 2);
    let evenNul = 0;
    let oddNul = 0;
    for (let i = 0; i < pairs; i++) {
      if (buf[i * 2] === 0) evenNul++;
      if (buf[i * 2 + 1] === 0) oddNul++;
    }
    const evenRatio = evenNul / pairs;
    const oddRatio = oddNul / pairs;
    if (oddRatio > 0.35 && evenRatio < 0.05) {
      return { encoding: 'utf-16le', source: 'heuristic_utf16', hadBom: false, bomLength: 0 };
    }
    if (evenRatio > 0.35 && oddRatio < 0.05) {
      return { encoding: 'utf-16be', source: 'heuristic_utf16', hadBom: false, bomLength: 0 };
    }
  }

  return null;
}

function sniffDeclaredCharset(buf) {
  const prefixLen = Math.min(buf.length, 4096);
  let ascii = '';
  for (let i = 0; i < prefixLen; i++) {
    const b = buf[i];
    ascii += b < 0x80 ? String.fromCharCode(b) : ' ';
  }

  const xmlMatch = ascii.match(/<\?xml[^>]*?\bencoding\s*=\s*["']([a-zA-Z0-9._-]+)["']/i);
  if (xmlMatch) return normalizeEncodingName(xmlMatch[1]);

  const htmlMetaMatch = ascii.match(/<meta[^>]+charset\s*=\s*["']?\s*([a-zA-Z0-9._-]+)/i);
  if (htmlMetaMatch) return normalizeEncodingName(htmlMetaMatch[1]);

  const firstTwoLines = ascii.split(/\r?\n/, 2).join('\n');
  const cookieMatch = firstTwoLines.match(/coding[:=]\s*([-\w.]+)/i);
  if (cookieMatch) return normalizeEncodingName(cookieMatch[1]);

  return null;
}

function analyzeUtf8Validity(buf) {
  let validSeqs = 0;
  let invalidErrors = 0;
  let i = 0;
  const len = buf.length;

  while (i < len) {
    const b0 = buf[i];
    if (b0 < 0x80) {
      i++;
      continue;
    }
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      if (i + 1 < len && (buf[i + 1] & 0xc0) === 0x80) {
        validSeqs++;
        i += 2;
      } else {
        invalidErrors++;
        i++;
      }
      continue;
    }
    if (b0 >= 0xe0 && b0 <= 0xef) {
      if (i + 2 < len && (buf[i + 1] & 0xc0) === 0x80 && (buf[i + 2] & 0xc0) === 0x80) {
        const b1 = buf[i + 1];
        const overlong = b0 === 0xe0 && b1 < 0xa0;
        const surrogate = b0 === 0xed && b1 >= 0xa0;
        if (!overlong && !surrogate) {
          validSeqs++;
          i += 3;
          continue;
        }
      }
      invalidErrors++;
      i++;
      continue;
    }
    if (b0 >= 0xf0 && b0 <= 0xf4) {
      if (
        i + 3 < len &&
        (buf[i + 1] & 0xc0) === 0x80 &&
        (buf[i + 2] & 0xc0) === 0x80 &&
        (buf[i + 3] & 0xc0) === 0x80
      ) {
        const b1 = buf[i + 1];
        const outOfRange = (b0 === 0xf0 && b1 < 0x90) || (b0 === 0xf4 && b1 >= 0x90);
        if (!outOfRange) {
          validSeqs++;
          i += 4;
          continue;
        }
      }
      invalidErrors++;
      i++;
      continue;
    }
    invalidErrors++;
    i++;
  }

  return { validSeqs, invalidErrors };
}

function measureSingleByteHighRunRatio(buf) {
  let totalRuns = 0;
  let singleRuns = 0;
  let i = 0;
  while (i < buf.length) {
    if (buf[i] >= 0x80) {
      const start = i;
      while (i < buf.length && buf[i] >= 0x80) i++;
      totalRuns++;
      if (i - start === 1) singleRuns++;
    } else {
      i++;
    }
  }
  return totalRuns > 0 ? singleRuns / totalRuns : 0;
}

function scoreDecodedCandidate(text, enc) {
  let score = 0;
  let han = 0;
  let kana = 0;
  let hangul = 0;
  let ctrlOrBad = 0;
  let pua = 0;
  let halfwidth = 0;

  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === 0xfffd) {
      ctrlOrBad += 10;
    } else if ((cp < 0x09) || (cp > 0x0d && cp < 0x20 && cp !== 0x1b) || (cp >= 0x7f && cp <= 0x9f)) {
      ctrlOrBad += 4;
    } else if (cp >= 0xe000 && cp <= 0xf8ff) {
      pua += 5;
    } else if (cp >= 0xff61 && cp <= 0xff9f) {
      halfwidth += 1;
    } else if ((cp >= 0x3040 && cp <= 0x309f) || (cp >= 0x30a0 && cp <= 0x30ff)) {
      kana++;
    } else if ((cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0x1100 && cp <= 0x11ff)) {
      hangul++;
    } else if ((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf)) {
      han++;
    }
  }

  score -= ctrlOrBad * 8;
  score -= pua * 10;
  score -= halfwidth * 2;

  score += han * 3;
  score += kana * 5;
  score += hangul * 3.5;

  if ((enc === 'shift_jis' || enc === 'euc-jp') && kana > 0) {
    score += kana * 5;
    const jpCommon = (text.match(/[はがをにでとのもですますた]/g) || []).length;
    score += jpCommon * 4;
  }
  if (enc === 'euc-kr') {
    if (hangul > 0 && han === 0) score += hangul * 2.5;
    // Penalize garbled Hangul+Hanja mixing inside the same unspaced run (common GB18030 misread as EUC-KR)
    const mixedRuns = text.match(/[\uac00-\ud7af][\u4e00-\u9fff]|[\u4e00-\u9fff][\uac00-\ud7af]/g);
    if (mixedRuns) score -= mixedRuns.length * 10;
    const krCommon = (text.match(/[은는이가을를의에로다요서한인하도]/g) || []).length;
    score += krCommon * 3;
  }
  if ((enc === 'gb18030' || enc === 'big5') && han > 0) {
    const zhCommon = (text.match(/[的是了一不在人有我他这个们中来上大为和国地到以说时要就]/g) || []).length;
    if (zhCommon > 0) {
      score += han * 2.5 + zhCommon * 3;
    } else {
      score += han * 0.5;
    }
  }

  // Cyrillic word bonus for windows-1251 / koi8-r
  const cyrWords = text.match(/\p{Script=Cyrillic}{3,}/gu);
  if (cyrWords) {
    score += cyrWords.length * (enc === 'windows-1251' || enc === 'koi8-r' ? 8 : 3);
    if (enc === 'windows-1251') {
      // Lowercase Cyrillic letters are far more frequent in normal prose than uppercase
      const lowerCyr = (text.match(/[\u0430-\u044f\u0451]/g) || []).length;
      const upperCyr = (text.match(/[\u0410-\u042f\u0401]/g) || []).length;
      if (lowerCyr > upperCyr) score += lowerCyr * 1.5;
    }
  }

  // ASCII + Latin accented word bonus for windows-1252 / western single-byte
  const latinWords = text.match(/[A-Za-z\u00C0-\u00FF]{2,}/g);
  if (latinWords) {
    const accented = latinWords.filter((w) => /[\u00C0-\u00FF]/.test(w)).length;
    score += accented * (enc === 'windows-1252' ? 6 : 1);
  }
  if (enc === 'windows-1252') {
    const smartPunct = (text.match(/[\u2018\u2019\u201C\u201D\u2013\u2014\u2026\u20AC]/g) || []).length;
    score += smartPunct * 5;
  }

  return score;
}

export function detectEncoding(buf) {
  const bytes = toUint8Array(buf);
  if (bytes.length === 0) {
    return { encoding: 'utf-8', source: 'empty', hadBom: false, bomLength: 0 };
  }

  // 1. BOM check (longest-first: UTF-32 before UTF-16)
  const bom = sniffBom(bytes);
  if (bom) return bom;

  // 2. BOM-less UTF-32 / UTF-16 NUL-lane heuristic
  const bomless = detectBomlessUtf32Or16(bytes);
  if (bomless) return bomless;

  // 3. Explicit charset declaration sniff (XML, HTML meta, coding cookie)
  const declared = sniffDeclaredCharset(bytes);
  if (declared && declared !== 'utf-8') {
    const dec = tryCreateDecoder(declared, true);
    if (dec) {
      try {
        dec.decode(bytes);
        return { encoding: declared, source: 'declared', hadBom: false, bomLength: 0 };
      } catch {
        // declared encoding invalid for payload, continue probing
      }
    }
  }

  // 4. Strict UTF-8 validation
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { encoding: 'utf-8', source: 'strict_utf8', hadBom: false, bomLength: 0 };
  } catch {
    // not valid strict UTF-8
  }

  // 5. Damaged / mixed UTF-8 mojibake guard
  const { validSeqs, invalidErrors } = analyzeUtf8Validity(bytes);
  if (validSeqs > 0 && validSeqs >= 5 * invalidErrors) {
    return { encoding: 'utf-8', source: 'lossy_utf8', hadBom: false, bomLength: 0, fatal: false };
  }

  // 6. Legacy encoding heuristic scoring (start window near first high byte so late-file legacy bytes are seen!)
  let firstHigh = -1;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) {
      firstHigh = i;
      break;
    }
  }
  const winStart = firstHigh >= 0 ? Math.max(0, firstHigh - 1024) : 0;
  const sample = bytes.length - winStart > 65536
    ? bytes.subarray(winStart, winStart + 65536)
    : bytes.subarray(winStart);
  const singleByteRatio = measureSingleByteHighRunRatio(sample);
  if (singleByteRatio >= 0.55) {
    return { encoding: 'windows-1252', source: 'heuristic_legacy', hadBom: false, bomLength: 0 };
  }

  let bestEnc = null;
  let bestScore = -Infinity;
  for (const enc of LEGACY_CANDIDATES) {
    const dec = tryCreateDecoder(enc, true);
    if (!dec) continue;
    let decoded;
    try {
      decoded = dec.decode(sample);
    } catch {
      continue;
    }
    const sc = scoreDecodedCandidate(decoded, enc);
    if (sc > bestScore) {
      bestScore = sc;
      bestEnc = enc;
    }
  }

  return {
    encoding: bestEnc || 'windows-1252',
    source: bestEnc ? 'heuristic_legacy' : 'fallback_windows_1252',
    hadBom: false,
    bomLength: 0,
  };
}

function* sliceBufferIntoChunks(buf, chunkSize = 65536) {
  for (let off = 0; off < buf.length; off += chunkSize) {
    yield buf.subarray(off, Math.min(off + chunkSize, buf.length));
  }
}

export function decodeBuffer(input, { encoding = 'auto', normalize = 'NFC', allowBinary = false } = {}) {
  if (typeof input === 'string') {
    const hadBom = input.charCodeAt(0) === 0xfeff;
    const text = ensureWellFormedUnicode(input, { normalize });
    const replacementCount = countReplacementChars(text);
    const byteLength = Buffer.byteLength(text, 'utf8');
    return {
      text,
      encoding: 'utf-16-string',
      source: 'string',
      hadBom,
      hadReplacementChars: replacementCount > 0,
      replacementCount,
      byteLength,
      rawSha256: sha256Bytes(Buffer.from(text, 'utf8')),
    };
  }

  const bytes = toUint8Array(input);
  const rawSha256 = sha256Bytes(bytes);

  let det;
  if (!encoding || encoding === 'auto') {
    det = detectEncoding(bytes);
  } else {
    const explicitEnc = normalizeEncodingName(encoding);
    const bom = sniffBom(bytes);
    const bomLength = bom && bom.encoding === explicitEnc ? bom.bomLength : 0;
    det = { encoding: explicitEnc, source: 'explicit', hadBom: bomLength > 0, bomLength };
  }

  const isUtf16Or32 = det.encoding.startsWith('utf-16') || det.encoding.startsWith('utf-32');
  if (!allowBinary && !isUtf16Or32 && isBinaryBuffer(bytes)) {
    throw new Error(`Refusing to ingest binary data (detected ${bytes.length} bytes, encoding probe: ${det.encoding}).`);
  }

  const payload = det.bomLength > 0 ? bytes.subarray(det.bomLength) : bytes;
  const preferFatal = det.source !== 'lossy_utf8' && det.source !== 'fallback_windows_1252';
  let text;
  try {
    text = decodeByteChunks(sliceBufferIntoChunks(payload), {
      encoding: det.encoding,
      fatal: preferFatal,
      normalize,
    });
  } catch {
    text = decodeByteChunks(sliceBufferIntoChunks(payload), {
      encoding: det.encoding,
      fatal: false,
      normalize,
    });
  }

  const replacementCount = countReplacementChars(text);
  return {
    text,
    encoding: det.encoding,
    source: det.source,
    hadBom: det.hadBom,
    hadReplacementChars: replacementCount > 0,
    replacementCount,
    byteLength: bytes.byteLength,
    rawSha256,
  };
}

/**
 * Reads a file sequentially in byte chunks, computes raw SHA-256 incrementally,
 * validates strict UTF-8 across ALL chunks (catching late non-UTF-8 bytes after
 * an ASCII prefix), and decodes via streaming decoder so chunk boundaries never
 * split a multi-byte character.
 */
export function decodeFile(filePath, { encoding = 'auto', chunkSize = 65536, normalize = 'NFC', allowBinary = false } = {}) {
  const fd = fs.openSync(filePath, 'r');
  const hash = crypto.createHash('sha256');
  const chunks = [];
  let totalBytes = 0;

  try {
    const scratch = Buffer.allocUnsafe(chunkSize);
    while (true) {
      const bytesRead = fs.readSync(fd, scratch, 0, chunkSize, null);
      if (bytesRead <= 0) break;
      const slice = Buffer.from(scratch.subarray(0, bytesRead));
      hash.update(slice);
      chunks.push(slice);
      totalBytes += bytesRead;
    }
  } finally {
    fs.closeSync(fd);
  }

  const rawSha256 = hash.digest('hex');
  if (totalBytes === 0) {
    return {
      text: '',
      encoding: 'utf-8',
      source: 'empty',
      hadBom: false,
      hadReplacementChars: false,
      replacementCount: 0,
      byteLength: 0,
      rawSha256,
    };
  }

  const firstChunk = chunks[0];
  const explicit = encoding && encoding !== 'auto' ? normalizeEncodingName(encoding) : null;

  // Fast streaming path: auto-detect with no BOM, not UTF-16/32, try strict UTF-8 across ALL chunks
  if (!explicit) {
    const bom = sniffBom(firstChunk);
    if (!bom) {
      const bomless = detectBomlessUtf32Or16(firstChunk);
      if (!bomless) {
        const declared = sniffDeclaredCharset(firstChunk);
        if (!declared || declared === 'utf-8') {
          if (!allowBinary && isBinaryBuffer(firstChunk)) {
            throw new Error(`Refusing to ingest binary file: ${filePath}`);
          }
          try {
            const text = decodeByteChunks(chunks, { encoding: 'utf-8', fatal: true, normalize });
            const replacementCount = countReplacementChars(text);
            return {
              text,
              encoding: 'utf-8',
              source: 'strict_utf8',
              hadBom: false,
              hadReplacementChars: replacementCount > 0,
              replacementCount,
              byteLength: totalBytes,
              rawSha256,
            };
          } catch {
            // A non-UTF-8 byte appeared somewhere in the file -> run full detection below
          }
        }
      }
    }
  }

  const full = Buffer.concat(chunks, totalBytes);
  const det = explicit
    ? (() => {
        const bom = sniffBom(full);
        const bomLength = bom && bom.encoding === explicit ? bom.bomLength : 0;
        return { encoding: explicit, source: 'explicit', hadBom: bomLength > 0, bomLength };
      })()
    : detectEncoding(full);

  const isUtf16Or32 = det.encoding.startsWith('utf-16') || det.encoding.startsWith('utf-32');
  if (!allowBinary && !isUtf16Or32 && isBinaryBuffer(full)) {
    throw new Error(`Refusing to ingest binary file: ${filePath} (probe: ${det.encoding})`);
  }

  // Re-decode across chunk iterable (trimming BOM from first chunk only)
  const payloadChunks = det.bomLength > 0
    ? (() => {
        let toSkip = det.bomLength;
        const out = [];
        for (const c of chunks) {
          if (toSkip >= c.length) {
            toSkip -= c.length;
            continue;
          }
          out.push(toSkip > 0 ? c.subarray(toSkip) : c);
          toSkip = 0;
        }
        return out;
      })()
    : chunks;

  const preferFatal = det.source !== 'lossy_utf8' && det.source !== 'fallback_windows_1252';
  let text;
  try {
    text = decodeByteChunks(payloadChunks, { encoding: det.encoding, fatal: preferFatal, normalize });
  } catch {
    text = decodeByteChunks(payloadChunks, { encoding: det.encoding, fatal: false, normalize });
  }

  const replacementCount = countReplacementChars(text);
  return {
    text,
    encoding: det.encoding,
    source: det.source,
    hadBom: det.hadBom,
    hadReplacementChars: replacementCount > 0,
    replacementCount,
    byteLength: totalBytes,
    rawSha256,
  };
}

// ---------------------------------------------------------------------------
// Grapheme, Surrogate & UTF-8 Byte-Safe String Utilities
// ---------------------------------------------------------------------------

export function utf8ByteLength(str) {
  return Buffer.byteLength(String(str ?? ''), 'utf8');
}

export function countUnicodeWords(text) {
  const s = String(text ?? '');
  if (!s) return 0;
  if (ASCII_ONLY_RE.test(s)) {
    const m = s.match(/\S+/g);
    return m ? m.length : 0;
  }
  let count = 0;
  for (const seg of WORD_SEG.segment(s)) {
    if (seg.isWordLike) count++;
  }
  return count;
}

/**
 * Truncates a string to at most `maxLength` units without ever splitting a
 * grapheme cluster, combining mark, ZWJ emoji, surrogate pair, or UTF-8 byte.
 * Supported units: 'grapheme' (default), 'codepoint', 'utf16', 'utf8Bytes'.
 */
export function safeTruncate(str, maxLength, { unit = 'grapheme' } = {}) {
  if (maxLength <= 0) return '';
  const raw = String(str ?? '');
  const s = raw.isWellFormed() ? raw : raw.toWellFormed();
  if (!s) return '';

  // Fast ASCII bypass
  if (ASCII_ONLY_RE.test(s)) {
    return s.length <= maxLength ? s : s.slice(0, maxLength);
  }

  if (unit === 'utf8Bytes' && Buffer.byteLength(s, 'utf8') <= maxLength) {
    return s;
  }
  if (unit === 'utf16' && s.length <= maxLength) {
    return s;
  }

  let out = '';
  let used = 0;
  for (const seg of GRAPHEME_SEG.segment(s)) {
    const g = seg.segment;
    let size;
    if (unit === 'utf8Bytes') size = Buffer.byteLength(g, 'utf8');
    else if (unit === 'utf16') size = g.length;
    else if (unit === 'codepoint') size = [...g].length;
    else size = 1; // grapheme

    if (used + size > maxLength) break;
    out += g;
    used += size;
  }
  return out;
}

/**
 * Snaps UTF-16 slice indices [startIdx, endIdx) to grapheme cluster boundaries
 * so snippets never produce lone surrogates or orphaned combining marks.
 */
export function safeSliceWindow(str, startIdx, endIdx) {
  const raw = String(str ?? '');
  const s = raw.isWellFormed() ? raw : raw.toWellFormed();
  const len = s.length;
  const lo = Math.max(0, Math.min(len, startIdx));
  const hi = Math.max(lo, Math.min(len, endIdx));
  if (lo === hi) return '';
  if (ASCII_ONLY_RE.test(s)) return s.slice(lo, hi);

  let snappedStart = 0;
  let snappedEnd = len;
  let foundStart = false;
  let foundEnd = false;

  for (const seg of GRAPHEME_SEG.segment(s)) {
    const gStart = seg.index;
    const gEnd = gStart + seg.segment.length;
    if (!foundStart && gEnd > lo) {
      snappedStart = gStart;
      foundStart = true;
    }
    if (gEnd > hi) {
      snappedEnd = gStart;
      foundEnd = true;
      break;
    }
    snappedEnd = gEnd;
  }

  if (!foundStart) snappedStart = len;
  if (!foundEnd) snappedEnd = len;
  if (snappedEnd <= snappedStart && foundStart) {
    // Include at least the grapheme at snappedStart if hi fell inside it
    for (const seg of GRAPHEME_SEG.segment(s.slice(snappedStart))) {
      snappedEnd = snappedStart + seg.segment.length;
      break;
    }
  }
  return s.slice(snappedStart, snappedEnd);
}

function fitsBudgets(words, chars, bytes, { maxWords, maxChars, maxBytes }) {
  if (maxWords !== null && maxWords !== undefined && words > maxWords) return false;
  if (maxChars !== null && maxChars !== undefined && chars > maxChars) return false;
  if (maxBytes !== null && maxBytes !== undefined && bytes > maxBytes) return false;
  return true;
}

function countNewlines(str) {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) === 10) n++;
  }
  return n;
}

/**
 * Hierarchically splits an oversized text block into well-formed, grapheme-safe
 * and byte-safe pieces without losing a single character.
 *
 * Hierarchy: lines -> sentences -> words -> graphemes.
 */
export function splitOversizedTextSafely(
  text,
  { maxWords = 1600, maxChars = null, maxBytes = null, startLine = 1, startChar = 0 } = {},
) {
  const s = ensureWellFormedUnicode(text, { normalize: false });
  if (!s) return [];

  const totalWords = countUnicodeWords(s);
  const totalBytes = utf8ByteLength(s);
  const budgets = { maxWords, maxChars, maxBytes };

  if (fitsBudgets(totalWords, s.length, totalBytes, budgets)) {
    return [{
      text: s,
      startLine,
      endLine: startLine + countNewlines(s),
      startChar,
      endChar: startChar + s.length,
      words: totalWords,
      byteLength: totalBytes,
    }];
  }

  // Decompose recursively into smallest atomic units that fit budgets
  const expandUnit = (unitText, level) => {
    const uWords = countUnicodeWords(unitText);
    const uBytes = utf8ByteLength(unitText);
    if (fitsBudgets(uWords, unitText.length, uBytes, budgets)) {
      return [{ text: unitText, words: uWords, chars: unitText.length, bytes: uBytes }];
    }

    if (level === 0) {
      // Split into lines keeping '\n' attached to preceding line
      const lines = unitText.match(/[^\n]*\n|[^\n]+/g) || [unitText];
      if (lines.length > 1) {
        return lines.flatMap((ln) => expandUnit(ln, 1));
      }
      return expandUnit(unitText, 1);
    }

    if (level === 1) {
      // Split into sentences
      const sents = [];
      for (const seg of SENTENCE_SEG.segment(unitText)) {
        sents.push(seg.segment);
      }
      if (sents.length > 1) {
        return sents.flatMap((sn) => expandUnit(sn, 2));
      }
      return expandUnit(unitText, 2);
    }

    if (level === 2) {
      // Split into words
      const words = [];
      for (const seg of WORD_SEG.segment(unitText)) {
        words.push(seg.segment);
      }
      if (words.length > 1) {
        return words.flatMap((wd) => expandUnit(wd, 3));
      }
      return expandUnit(unitText, 3);
    }

    // Level 3: split into indivisible grapheme clusters (always keep single grapheme intact)
    const gs = [];
    for (const seg of GRAPHEME_SEG.segment(unitText)) {
      const g = seg.segment;
      gs.push({ text: g, words: countUnicodeWords(g), chars: g.length, bytes: utf8ByteLength(g) });
    }
    return gs;
  };

  const atoms = expandUnit(s, 0);
  const pieces = [];
  let buf = '';
  let bufWords = 0;
  let bufChars = 0;
  let bufBytes = 0;
  let curLine = startLine;
  let curChar = startChar;
  let pieceStartLine = startLine;
  let pieceStartChar = startChar;

  const flush = () => {
    if (!buf) return;
    const newlines = countNewlines(buf);
    const endsWithNewline = buf.endsWith('\n');
    const endLine = pieceStartLine + (endsWithNewline ? Math.max(0, newlines - 1) : newlines);
    pieces.push({
      text: buf,
      startLine: pieceStartLine,
      endLine,
      startChar: pieceStartChar,
      endChar: pieceStartChar + buf.length,
      words: bufWords,
      byteLength: bufBytes,
    });
    pieceStartLine = curLine;
    pieceStartChar = curChar;
    buf = '';
    bufWords = 0;
    bufChars = 0;
    bufBytes = 0;
  };

  for (const atom of atoms) {
    if (buf && !fitsBudgets(bufWords + atom.words, bufChars + atom.chars, bufBytes + atom.bytes, budgets)) {
      flush();
    }
    buf += atom.text;
    bufWords += atom.words;
    bufChars += atom.chars;
    bufBytes += atom.bytes;
    curLine += countNewlines(atom.text);
    curChar += atom.text.length;
  }
  flush();

  return pieces;
}
