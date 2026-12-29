import { askGraph } from './qa_agent.js';

/**
 * Generic competency-question benchmark runner.
 * Accepts any JSON array of questions:
 *   [{ id, category, title, question, expect_not_recorded?: boolean }]
 */
export async function runCompetencyBenchmark({ llm, engine, questions, title = 'Ontomatron Competency Benchmark', effort = 'low', onProgress = null }) {
  const results = [];
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const out = await askGraph({ llm, engine, question: q.question, maxSteps: 10, effort });
    const hasCitation = /\[[^\]]+L\d+/i.test(out.answer)
      || /\b(?:SECTION|SEC\.?|ARTICLE|PART|CHAPTER|CH\.?|REC_)\s*[\w-]+/i.test(out.answer)
      || /\[[^\]]*(?:\.(?:csv|tsv|json|jsonl|ndjson|xml|yaml|yml|toml|md|txt|html)|\$\w+)[^\]]*\]/i.test(out.answer);
    const hasNotRecorded = /not recorded|not in the (?:dataset|database|record|text)|no record|unspecified|absent/i.test(out.answer);
    const expectAbsent = Boolean(q.expect_not_recorded ?? q.expectNotRecorded);
    const nonEmpty = out.answer.trim().length > 40;
    const passed = nonEmpty && (expectAbsent ? hasNotRecorded : (out.toolCalls.length > 0 && hasCitation));

    const row = {
      ...q,
      passed,
      has_citation: hasCitation,
      has_not_recorded: hasNotRecorded,
      tool_calls: out.toolCalls.length,
      tools_used: [...new Set(out.toolCalls.map((t) => t.tool))],
      latency_ms: out.latencyMs,
      usage: out.usage,
      answer: out.answer,
    };
    results.push(row);
    if (onProgress) onProgress({ idx: i + 1, total: questions.length, ...row });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const markdown = renderBenchmarkMarkdown(title, results, engine.getStats());
  return { passed: passedCount, total: results.length, results, markdown };
}

export function renderBenchmarkMarkdown(title, results, stats) {
  const lines = [
    `# ${title}`,
    '',
    `**Corpus:** ${stats.documents} document(s), ${stats.sections} sections, ${stats.chunks} chunks, ${stats.total_words} words`,
    `**Knowledge Graph:** ${stats.active_entities} active entities (${stats.entity_aliases} aliases, ${stats.entity_merges} merges) | ${stats.relations} relations | ${stats.events} events | ${stats.attributes} attributes`,
    `**Provenance Verification:** ${stats.provenance_verified}/${stats.provenance_total} (${((stats.provenance_verify_rate || 0) * 100).toFixed(1)}%) quotes verified verbatim`,
    `**Benchmark Score:** ${results.filter((r) => r.passed).length}/${results.length} passed`,
    '',
    '| ID | Category | Title | Tools | Citation | Pass | Latency |',
    '|---|---|---|---|---|---|---|',
  ];

  for (const r of results) {
    lines.push(`| ${r.id} | ${r.category || '-'} | ${r.title || r.id} | ${r.tool_calls} (${r.tools_used.join(', ')}) | ${r.has_citation ? 'Yes' : 'No'} | ${r.passed ? 'PASS' : 'CHECK'} | ${(r.latency_ms / 1000).toFixed(1)}s |`);
  }

  lines.push('', '---', '');
  for (const r of results) {
    lines.push(`## ${r.id}: ${r.title || r.id} (${r.passed ? 'PASS' : 'CHECK'})`);
    lines.push(`> **Question:** ${r.question}`);
    lines.push('');
    lines.push(r.answer.trim());
    lines.push('');
    lines.push(`*Tools called: ${r.tool_calls} [${r.tools_used.join(', ')}] | Latency: ${(r.latency_ms / 1000).toFixed(1)}s*`);
    lines.push('');
  }
  return lines.join('\n');
}
