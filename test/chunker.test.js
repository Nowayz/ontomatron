import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chunkText, ingestPath } from '../src/ingest/chunker.js';

test('chunkText parses Markdown headings into sections with exact 1-based line offsets', () => {
  const md = [
    '# System Overview',
    'Distributed services communicate over gRPC.',
    '',
    '## Incident Timeline',
    'At 03:14 UTC the primary cache node restarted.',
    'Failover completed in 12 seconds.',
  ].join('\n');
  const out = chunkText(md, { sourcePath: 'ops.md', targetWords: 200, maxWords: 400 });
  assert.equal(out.document.format, 'md');
  assert.equal(out.sections.length, 2);
  assert.equal(out.sections[0].label, 'System Overview');
  assert.equal(out.sections[1].label, 'Incident Timeline');
  assert.equal(out.sections[1].startLine, 4);
  assert.equal(out.chunks.length, 2);
});

test('chunkText parses SCOPE-style JSONL corpora', () => {
  const jsonl = [
    JSON.stringify({ id: 'doc_a', title: 'Clinical Trial A', text: 'Metformin reduced glucose levels by 18 mg/dL in cohort A.' }),
    JSON.stringify({ id: 'doc_b', title: 'Clinical Trial B', text: 'Insulin sensitivity improved during week 12 follow-up.' }),
  ].join('\n');
  const out = chunkText(jsonl, { sourcePath: 'trials.jsonl', targetWords: 200, maxWords: 400 });
  assert.equal(out.document.format, 'jsonl');
  assert.equal(out.sections.length, 2);
  assert.equal(out.sections[0].label, 'doc_a');
  assert.equal(out.sections[1].label, 'doc_b');
  assert.equal(out.chunks.length, 2);
});

test('chunkText parses CSV rows and HTML documents cleanly', () => {
  const csv = 'drug,target,status\nAspirin,COX-1,approved\nImatinib,BCR-ABL,approved\n';
  const cOut = chunkText(csv, { sourcePath: 'drugs.csv', targetWords: 200, maxWords: 400 });
  assert.equal(cOut.document.format, 'csv');
  assert.equal(cOut.document.metadata.row_count, 2);
  assert.match(cOut.chunks[0].text, /drug: Aspirin/);

  const html = '<html><head><style>.x{}</style></head><body><h1>API Spec</h1><p>Endpoint accepts JSON payloads.</p></body></html>';
  const hOut = chunkText(html, { sourcePath: 'spec.html', targetWords: 200, maxWords: 400 });
  assert.equal(hOut.document.format, 'html');
  assert.equal(hOut.sections[0].label, 'API Spec');
  assert.match(hOut.chunks[0].text, /Endpoint accepts JSON payloads/);
});

test('chunkText strips optional Gutenberg envelope and deduplicates TOC generically', () => {
  const sample = [
    '*** START OF THE PROJECT GUTENBERG EBOOK 999 ***',
    'CONTENTS.',
    'CHAPTER I.',
    'Opening.—Notes.',
    'CHAPTER THE LAST.',
    'Closing.',
    'CHAPTER I.',
    'Opening prose paragraph with enough lines to separate body from TOC.',
    'Second line.',
    'Third line.',
    'CHAPTER THE LAST',
    'Final line without trailing period.',
    '*** END OF THE PROJECT GUTENBERG EBOOK 999 ***',
  ].join('\r\n');
  const parsed = chunkText(sample, { sourcePath: 'sample.txt', targetWords: 200, maxWords: 400 });
  assert.equal(parsed.sections.length, 2);
  assert.equal(parsed.sections[0].label, 'CHAPTER I');
  assert.equal(parsed.sections[1].label, 'CHAPTER THE LAST');
});

test('ingestPath recursively loads mixed-format directories', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ontomatron-ingest-'));
  try {
    fs.writeFileSync(path.join(tmp, 'note.md'), '# Alpha\nAlpha body text.', 'utf8');
    fs.writeFileSync(path.join(tmp, 'data.jsonl'), JSON.stringify({ id: 'r1', text: 'Beta record text.' }) + '\n', 'utf8');
    const docs = ingestPath(tmp);
    assert.equal(docs.length, 2);
    assert.deepEqual(docs.map((d) => d.document.format).sort(), ['jsonl', 'md']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
