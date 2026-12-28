import assert from 'node:assert/strict';
import test from 'node:test';
import { extractJsonFromText } from '../src/llm/client.js';
import { groundQuoteInChunk, validateExtractionPayload } from '../src/extract/extractor.js';
import { BASE_ONTOLOGY } from '../src/scion/base_ontology.js';

test('extractJsonFromText strips think blocks, code fences, and trailing commas', () => {
  const raw = `<think>Let me analyze the passage...</think>
\`\`\`json
{
  "entities": [{"name": "Huck Finn", "type": "Person",}],
}
\`\`\``;
  const res = extractJsonFromText(raw);
  assert.equal(res.ok, true);
  assert.equal(res.data.entities[0].name, 'Huck Finn');
});

test('groundQuoteInChunk normalizes curly quotes/dashes and returns exact 1-based line numbers', () => {
  const chunk = [
    'Line one intro text.',
    '“He ain’t a-comin’ back no mo’, Huck.”',
    'Line three trailing text.',
  ].join('\n');
  const g = groundQuoteInChunk('"He ain\'t a-comin\' back no mo\', Huck."', chunk, 100, 102);
  assert.equal(g.verified, true);
  assert.equal(g.startLine, 101);
  assert.equal(g.endLine, 101);

  const bad = groundQuoteInChunk('This sentence does not appear in the passage at all.', chunk, 100, 102);
  assert.equal(bad.verified, false);
});

test('validateExtractionPayload validates required arrays and rejects empty extractions', () => {
  const ok = validateExtractionPayload({ entities: [{ name: 'Jim', type: 'Person' }] }, BASE_ONTOLOGY);
  assert.equal(ok.ok, true);
  const bad = validateExtractionPayload({ entities: [], relations: [], events: [] }, BASE_ONTOLOGY);
  assert.equal(bad.ok, false);
});
