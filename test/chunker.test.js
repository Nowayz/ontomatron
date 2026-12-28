import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { chunkBookFile, chunkBookText } from '../src/ingest/chunker.js';

const BOOK_PATH = path.resolve(import.meta.dirname, '..', '76-0.txt');

test('chunkBookText strips Gutenberg boilerplate, deduplicates TOC, and handles CHAPTER THE LAST', () => {
  const sample = [
    '*** START OF THE PROJECT GUTENBERG EBOOK 999 ***',
    '',
    'SAMPLE BOOK',
    'By Mark Twain',
    '',
    'CONTENTS.',
    'CHAPTER I.',
    'The Beginning.—First Notes.',
    'CHAPTER THE LAST.',
    'The Ending.',
    '',
    'Scene: The Mississippi Valley Time: Forty to fifty years ago',
    '',
    'CHAPTER I.',
    '',
    'First paragraph of chapter one with enough prose to distinguish body from table of contents.',
    'Second line continues the opening scene.',
    'Third line adds more narrative context.',
    '',
    'CHAPTER THE LAST',
    '',
    'Final paragraph without a trailing period on the chapter heading.',
    'THE END.',
    '',
    '*** END OF THE PROJECT GUTENBERG EBOOK 999 ***',
  ].join('\r\n');

  const parsed = chunkBookText(sample, { targetWords: 200, maxWords: 400 });
  assert.equal(parsed.document.author, 'Mark Twain');
  assert.match(parsed.document.settingNote || '', /Mississippi Valley/i);
  assert.equal(parsed.chapters.length, 2);
  assert.equal(parsed.chapters[0].label, 'CHAPTER I');
  assert.match(parsed.chapters[0].title || '', /The Beginning/i);
  assert.equal(parsed.chapters[1].label, 'CHAPTER THE LAST');
  assert.equal(parsed.chunks.length, 2);
});

test('chunkBookFile parses exactly 43 body chapters of Huckleberry Finn without TOC duplicates', { skip: !fs.existsSync(BOOK_PATH) }, () => {
  const parsed = chunkBookFile(BOOK_PATH, { targetWords: 1350, maxWords: 1700 });
  assert.equal(parsed.document.title, 'Adventures of Huckleberry Finn');
  assert.equal(parsed.document.author, 'Mark Twain');
  assert.match(parsed.document.settingNote || '', /Mississippi Valley/i);
  assert.equal(parsed.chapters.length, 43);
  assert.equal(parsed.chapters[0].label, 'CHAPTER I');
  assert.equal(parsed.chapters[42].label, 'CHAPTER THE LAST');
  assert.match(parsed.chapters[0].title || '', /Civilizing Huck/i);

  // Verify line numbers align exactly with original file
  const rawLines = fs.readFileSync(BOOK_PATH, 'utf8').replace(/\r\n/g, '\n').split('\n');
  assert.equal(rawLines[parsed.chapters[0].startLine - 1].trim(), 'CHAPTER I.');
  assert.equal(rawLines[parsed.chapters[42].startLine - 1].trim(), 'CHAPTER THE LAST');

  // Verify chunk coverage & non-empty text
  assert.ok(parsed.chunks.length >= 60 && parsed.chunks.length <= 130, `Unexpected chunk count: ${parsed.chunks.length}`);
  assert.ok(parsed.document.totalWords > 100_000, `Unexpected total words: ${parsed.document.totalWords}`);
  for (const ck of parsed.chunks) {
    assert.ok(ck.startLine <= ck.endLine);
    assert.ok(ck.wordCount > 0);
    assert.ok(ck.sha256.length === 64);
  }
});
