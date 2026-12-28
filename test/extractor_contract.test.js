import assert from 'node:assert/strict';
import test from 'node:test';
import { extractJsonFromText } from '../src/llm/client.js';
import { groundQuoteInChunk, validateExtractionPayload } from '../src/extract/extractor.js';
import { loadOntologyFile } from '../src/scion/ontology_loader.js';

test('extractJsonFromText strips think blocks, code fences, and trailing commas', () => {
  const raw = `<think>Analyzing technical note...</think>
\`\`\`json
{
  "entities": [{"name": "Kubernetes", "type": "System",}],
}
\`\`\``;
  const res = extractJsonFromText(raw);
  assert.equal(res.ok, true);
  assert.equal(res.data.entities[0].name, 'Kubernetes');
});

test('groundQuoteInChunk normalizes curly quotes/dashes and returns exact 1-based line numbers', () => {
  const chunk = [
    'Line one intro text.',
    '“Latency dropped by 42% — after switching to HTTP/3.”',
    'Line three trailing text.',
  ].join('\n');
  const g = groundQuoteInChunk('"Latency dropped by 42% - after switching to HTTP/3."', chunk, 100, 102);
  assert.equal(g.verified, true);
  assert.equal(g.startLine, 101);
  assert.equal(g.endLine, 101);

  const bad = groundQuoteInChunk('This sentence does not appear in the passage at all.', chunk, 100, 102);
  assert.equal(bad.verified, false);
});

test('validateExtractionPayload validates required arrays and rejects empty extractions', () => {
  const upper = loadOntologyFile('examples/ontologies/general_upper.json');
  const ok = validateExtractionPayload({ entities: [{ name: 'Cluster A', type: 'Artifact' }] }, upper);
  assert.equal(ok.ok, true);
  const bad = validateExtractionPayload({ entities: [], relations: [], events: [] }, upper);
  assert.equal(bad.ok, false);
});
