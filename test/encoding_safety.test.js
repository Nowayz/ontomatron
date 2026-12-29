import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  decodeBuffer,
  decodeByteChunks,
  decodeFile,
  detectEncoding,
  isBinaryBuffer,
  safeTruncate,
  safeSliceWindow,
  splitOversizedTextSafely,
  utf8ByteLength,
} from '../src/ingest/encoding.js';
import { chunkText, chunkFile } from '../src/ingest/chunker.js';
import { parseXmlTree } from '../src/ingest/parsers.js';
import { normalizeKey } from '../src/db/store.js';
import { normalizeLabel } from '../src/scion/similarity.js';
import { groundQuoteInChunk } from '../src/extract/extractor.js';

function encodeUtf16(str, littleEndian = true, withBom = false) {
  const units = [];
  if (withBom) units.push(0xfeff);
  for (let i = 0; i < str.length; i++) units.push(str.charCodeAt(i));
  const buf = Buffer.alloc(units.length * 2);
  for (let i = 0; i < units.length; i++) {
    if (littleEndian) buf.writeUInt16LE(units[i], i * 2);
    else buf.writeUInt16BE(units[i], i * 2);
  }
  return buf;
}

function encodeUtf32(str, littleEndian = true, withBom = false) {
  const cps = [];
  if (withBom) cps.push(0xfeff);
  for (const ch of str) cps.push(ch.codePointAt(0));
  const buf = Buffer.alloc(cps.length * 4);
  for (let i = 0; i < cps.length; i++) {
    if (littleEndian) buf.writeUInt32LE(cps[i], i * 4);
    else buf.writeUInt32BE(cps[i], i * 4);
  }
  return buf;
}

function sliceIntoFixedChunks(buf, size) {
  const out = [];
  for (let i = 0; i < buf.length; i += size) {
    out.push(buf.subarray(i, Math.min(i + size, buf.length)));
  }
  return out;
}

test('BOM detection handles UTF-8, UTF-16LE/BE, and UTF-32LE/BE (longest-first)', () => {
  const sample = 'Hello café 東京 🚀';

  // UTF-8 BOM JSON should parse cleanly without failing on \uFEFF
  const utf8BomJson = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(JSON.stringify([{ id: '1', name: 'café' }]), 'utf8'),
  ]);
  const parsedJson = chunkText(utf8BomJson, { sourcePath: 'bom.json', structuredMinRows: 1 });
  assert.equal(parsedJson.document.metadata.encoding, 'utf-8');
  assert.equal(parsedJson.document.metadata.had_bom, true);
  assert.equal(parsedJson.structuredCollections.length, 1);

  // UTF-8 BOM JSONL & CSV
  const utf8BomJsonl = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('{"id":"r1","text":"Alpha café."}\n', 'utf8'),
  ]);
  const parsedJsonl = chunkText(utf8BomJsonl, { sourcePath: 'bom.jsonl' });
  assert.equal(parsedJsonl.sections.length, 1);
  assert.equal(parsedJsonl.document.metadata.had_bom, true);

  const utf8BomCsv = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('id,name\n1,José\n', 'utf8'),
  ]);
  const parsedCsv = chunkText(utf8BomCsv, { sourcePath: 'bom.csv', structuredMinRows: 1 });
  assert.equal(parsedCsv.structuredCollections[0].rows[0].name, 'José');

  // UTF-16LE & BE with BOM
  const u16le = decodeBuffer(encodeUtf16(sample, true, true));
  assert.equal(u16le.encoding, 'utf-16le');
  assert.equal(u16le.hadBom, true);
  assert.equal(u16le.text, sample);

  const u16be = decodeBuffer(encodeUtf16(sample, false, true));
  assert.equal(u16be.encoding, 'utf-16be');
  assert.equal(u16be.hadBom, true);
  assert.equal(u16be.text, sample);

  // UTF-32LE & BE with BOM (must NOT be misclassified as UTF-16LE)
  const u32le = decodeBuffer(encodeUtf32(sample, true, true));
  assert.equal(u32le.encoding, 'utf-32le');
  assert.equal(u32le.hadBom, true);
  assert.equal(u32le.text, sample);

  const u32be = decodeBuffer(encodeUtf32(sample, false, true));
  assert.equal(u32be.encoding, 'utf-32be');
  assert.equal(u32be.hadBom, true);
  assert.equal(u32be.text, sample);
});

test('BOM-less UTF-16LE/BE and UTF-32LE/BE heuristic detection', () => {
  const ascii = 'Plain ASCII header and structured body text.';
  for (const [label, buf, expected] of [
    ['utf-16le', encodeUtf16(ascii, true, false), 'utf-16le'],
    ['utf-16be', encodeUtf16(ascii, false, false), 'utf-16be'],
    ['utf-32le', encodeUtf32(ascii, true, false), 'utf-32le'],
    ['utf-32be', encodeUtf32(ascii, false, false), 'utf-32be'],
  ]) {
    const out = decodeBuffer(buf);
    assert.equal(out.encoding, expected, `${label} encoding mismatch`);
    assert.equal(out.hadBom, false);
    assert.equal(out.text, ascii, `${label} text mismatch`);
  }
});

test('Legacy encodings decode accurately (Windows-1252, Shift-JIS, GB18030, EUC-KR, Windows-1251)', () => {
  // Windows-1252: “café” — 10€
  const win1252 = Buffer.from([
    0x93, 0x63, 0x61, 0x66, 0xe9, 0x94, 0x20, 0x97, 0x20, 0x31, 0x30, 0x80,
  ]);
  const w1252Out = decodeBuffer(win1252);
  assert.equal(w1252Out.encoding, 'windows-1252');
  assert.equal(w1252Out.text, '\u201Ccaf\u00E9\u201D \u2014 10\u20AC');

  // Shift-JIS: 東京は日本の首都です
  const sjis = Buffer.from([
    0x93, 0x8c, 0x8b, 0x9e, 0x82, 0xcd, 0x93, 0xfa, 0x96, 0x7b,
    0x82, 0xcc, 0x8e, 0xf1, 0x93, 0x73, 0x82, 0xc5, 0x82, 0xb7,
  ]);
  const sjisOut = decodeBuffer(sjis);
  assert.equal(sjisOut.encoding, 'shift_jis');
  assert.equal(sjisOut.text, '東京は日本の首都です');

  // GB18030: 北京是中国的首都
  const gb18030 = Buffer.from([
    0xb1, 0xb1, 0xbe, 0xa9, 0xca, 0xc7, 0xd6, 0xd0, 0xb9, 0xfa,
    0xb5, 0xc4, 0xca, 0xd7, 0xb6, 0xbc,
  ]);
  const gbOut = decodeBuffer(gb18030);
  assert.equal(gbOut.encoding, 'gb18030');
  assert.equal(gbOut.text, '北京是中国的首都');

  // EUC-KR: 서울은 한국의 수도입니다
  const euckr = Buffer.from([
    0xbc, 0xad, 0xbf, 0xef, 0xc0, 0xba, 0x20,
    0xc7, 0xd1, 0xb1, 0xb9, 0xc0, 0xc7, 0x20,
    0xbc, 0xf6, 0xb5, 0xb5, 0xc0, 0xd4, 0xb4, 0xcf, 0xb4, 0xd9,
  ]);
  const krOut = decodeBuffer(euckr);
  assert.equal(krOut.encoding, 'euc-kr');
  assert.equal(krOut.text, '서울은 한국의 수도입니다');

  // Windows-1251: Привет мир из Москвы
  const win1251 = Buffer.from([
    0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x20,
    0xec, 0xe8, 0xf0, 0x20, 0xe8, 0xe7, 0x20,
    0xcc, 0xee, 0xf1, 0xea, 0xe2, 0xfb,
  ]);
  const ruOut = decodeBuffer(win1251);
  assert.equal(ruOut.encoding, 'windows-1251');
  assert.equal(ruOut.text, 'Привет мир из Москвы');
});

test('Declared charset sniffing in XML and HTML headers', () => {
  const xmlBytes = Buffer.concat([
    Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><note>caf', 'ascii'),
    Buffer.from([0xe9]),
    Buffer.from('</note>', 'ascii'),
  ]);
  const xmlOut = decodeBuffer(xmlBytes);
  assert.equal(xmlOut.source, 'declared');
  assert.equal(xmlOut.encoding, 'windows-1252');
  assert.match(xmlOut.text, /café/);

  const htmlBytes = Buffer.concat([
    Buffer.from('<html><head><meta charset="windows-1252"></head><body>', 'ascii'),
    Buffer.from([0x93]),
    Buffer.from('ok', 'ascii'),
    Buffer.from([0x94]),
    Buffer.from('</body></html>', 'ascii'),
  ]);
  const htmlOut = decodeBuffer(htmlBytes);
  assert.equal(htmlOut.source, 'declared');
  assert.match(htmlOut.text, /\u201Cok\u201D/);

  const htmlSjis = Buffer.concat([
    Buffer.from('<html><head><meta charset="shift_jis"></head><body>', 'ascii'),
    Buffer.from([0x93, 0x8c, 0x8b, 0x9e]), // 東京
    Buffer.from('</body></html>', 'ascii'),
  ]);
  const htmlSjisOut = decodeBuffer(htmlSjis);
  assert.equal(htmlSjisOut.source, 'declared');
  assert.equal(htmlSjisOut.encoding, 'shift_jis');
  assert.match(htmlSjisOut.text, /東京/);
});

test('Late-file non-UTF-8 byte after >70 KiB ASCII prefix is detected by decodeFile', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onto-enc-'));
  try {
    const filePath = path.join(tmpDir, 'late_legacy.txt');
    const prefix = Buffer.alloc(70_000, 'A');
    const suffix = Buffer.from([0x0a, 0x63, 0x61, 0x66, 0xe9]); // \ncafé in Windows-1252
    fs.writeFileSync(filePath, Buffer.concat([prefix, suffix]));

    const out = decodeFile(filePath, { chunkSize: 4096 });
    assert.equal(out.encoding, 'windows-1252');
    assert.ok(out.text.endsWith('\ncafé'));

    const parsed = chunkFile(filePath);
    assert.equal(parsed.document.metadata.encoding, 'windows-1252');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Damaged/mixed UTF-8 uses lossy UTF-8 instead of turning into mojibake', () => {
  const validPrefix = Buffer.from('café 東京 🚀 résumé 日本語 北京 서울 ', 'utf8');
  const strayByte = Buffer.from([0xff]);
  const validSuffix = Buffer.from(' end', 'utf8');
  const mixed = Buffer.concat([validPrefix, strayByte, validSuffix]);

  const det = detectEncoding(mixed);
  assert.equal(det.encoding, 'utf-8');
  assert.equal(det.source, 'lossy_utf8');

  const out = decodeBuffer(mixed);
  assert.ok(out.text.includes('café 東京 🚀 résumé 日本語 北京 서울'));
  assert.ok(out.text.includes('\uFFFD'));
  assert.equal(out.replacementCount, 1);
  assert.ok(out.text.endsWith(' end'));
});

test('Binary files are rejected cleanly when allowBinary is false', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  assert.equal(isBinaryBuffer(png), true);
  assert.throws(() => decodeBuffer(png), /Refusing to ingest binary/);

  const pdf = Buffer.from('%PDF-1.7\nbinary\x00\x00\x00', 'binary');
  assert.equal(isBinaryBuffer(pdf), true);
  assert.throws(() => decodeBuffer(pdf), /Refusing to ingest binary/);

  const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
  assert.equal(isBinaryBuffer(zip), true);
  assert.throws(() => decodeBuffer(zip), /Refusing to ingest binary/);
});

test('Streaming decodeByteChunks never breaks characters across 1, 2, 3, 5, 7-byte splits', () => {
  const sample = 'ASCII café — 東京は日本の首都です。🚀👨‍👩‍👧‍👦🇺🇸';
  const cases = [
    ['utf-8', Buffer.from(sample, 'utf8'), sample],
    ['utf-16le', encodeUtf16(sample, true, false), sample],
    ['utf-16be', encodeUtf16(sample, false, false), sample],
    ['utf-32le', encodeUtf32(sample, true, false), sample],
    ['utf-32be', encodeUtf32(sample, false, false), sample],
    ['shift_jis', Buffer.from([0x93, 0x8c, 0x8b, 0x9e, 0x82, 0xcd, 0x93, 0xfa, 0x96, 0x7b, 0x82, 0xcc, 0x8e, 0xf1, 0x93, 0x73, 0x82, 0xc5, 0x82, 0xb7]), '東京は日本の首都です'],
    ['gb18030', Buffer.from([0xb1, 0xb1, 0xbe, 0xa9, 0xca, 0xc7, 0xd6, 0xd0, 0xb9, 0xfa, 0xb5, 0xc4, 0xca, 0xd7, 0xb6, 0xbc]), '北京是中国的首都'],
  ];

  for (const [enc, buf, expected] of cases) {
    for (const chunkSize of [1, 2, 3, 5, 7]) {
      const pieces = sliceIntoFixedChunks(buf, chunkSize);
      const decoded = decodeByteChunks(pieces, { encoding: enc, fatal: true });
      assert.equal(decoded, expected, `${enc} failed at chunkSize=${chunkSize}`);
      assert.equal(decoded.includes('\uFFFD'), false);
    }
  }
});

test('Byte-bounded and grapheme-safe splitting preserves dense emoji, combining marks, CJK, Arabic, and Cyrillic', () => {
  const samples = [
    '🚀🔥🎉👨‍👩‍👧‍👦🇺🇸🚀🔥🎉👨‍👩‍👧‍👦🇺🇸',
    'cafe\u0301 re\u0301sume\u0301 nai\u0308ve\u0308 e\u0301e\u0301e\u0301',
    '東京は日本の首都です。人口はとても多いです。観光地もたくさんあります。',
    'مرحبا بالعالم هذا نص عربي طويل لاختبار التقطيع الآمن للترميز',
    'Привет мир это длинный русский текст для проверки безопасного разбиения строк',
  ];

  const graphemeSeg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

  for (const text of samples) {
    const normalized = text.normalize('NFC');
    for (const maxBytes of [24, 32, 64]) {
      const pieces = splitOversizedTextSafely(normalized, { maxWords: 1000, maxBytes });
      assert.ok(pieces.length >= 1);
      for (const p of pieces) {
        assert.equal(p.text.isWellFormed(), true, 'piece must be well-formed UTF-16');
        assert.equal(p.text.includes('\uFFFD'), false, 'piece must not contain replacement chars');
        const gs = [...graphemeSeg.segment(p.text)];
        if (gs.length > 1) {
          assert.ok(utf8ByteLength(p.text) <= maxBytes, `piece exceeded maxBytes=${maxBytes}: ${utf8ByteLength(p.text)}`);
        }
      }
      assert.equal(pieces.map((p) => p.text).join(''), normalized, 'splitting must be lossless');
    }

    // Verify chunkText end-to-end with tight maxBytes
    const parsed = chunkText(normalized, { sourcePath: 'multi.txt', maxWords: 1000, maxBytes: 48 });
    assert.ok(parsed.chunks.length >= 1);
    for (const ck of parsed.chunks) {
      assert.equal(ck.text.isWellFormed(), true);
      assert.equal(ck.text.includes('\uFFFD'), false);
    }
  }
});

test('safeTruncate and safeSliceWindow never bisect surrogate pairs or grapheme clusters', () => {
  const family = '👨‍👩‍👧‍👦'; // 25 UTF-8 bytes, 11 UTF-16 code units, 1 grapheme
  const str = `a${family}b${'e\u0301'.normalize('NFD')}c🚀d`;

  const tBytes = safeTruncate(str, 20, { unit: 'utf8Bytes' });
  assert.equal(tBytes, 'a');
  assert.equal(tBytes.isWellFormed(), true);

  const tBytes2 = safeTruncate(str, 26, { unit: 'utf8Bytes' });
  assert.equal(tBytes2, `a${family}`);
  assert.equal(tBytes2.isWellFormed(), true);

  const tGraph = safeTruncate(str, 2, { unit: 'grapheme' });
  assert.equal(tGraph, `a${family}`);

  // Slice right inside the family emoji surrogate pair
  const win = safeSliceWindow(str, 2, 6);
  assert.equal(win.isWellFormed(), true);
  assert.equal(win, family);
});

test('decodeXmlEntities handles astral-plane numeric references', () => {
  const xml = '<root><dec>&#128640;</dec><hex>&#x1F680;</hex><bad>&#999999999;</bad></root>';
  const tree = parseXmlTree(xml);
  assert.equal(tree.root.dec, '🚀');
  assert.equal(tree.root.hex, '🚀');
  assert.equal(tree.root.bad, '\uFFFD');
});

test('normalizeKey, normalizeLabel, and groundQuoteInChunk preserve Unicode and match NFD vs NFC', () => {
  assert.equal(normalizeKey('東京'), '東京');
  assert.equal(normalizeKey('Москва'), 'москва');
  assert.equal(normalizeKey('José'), 'josé');
  assert.equal(normalizeLabel('東京Station'), '東京 station');
  assert.equal(normalizeLabel('МоскваCity'), 'москва city');

  const nfcText = 'The report from José at café was verified.';
  const nfdQuote = 'from Jose\u0301 at cafe\u0301';
  const hit = groundQuoteInChunk(nfdQuote, nfcText, 10, 10);
  assert.equal(hit.verified, true);
  assert.equal(hit.startLine, 10);
});
