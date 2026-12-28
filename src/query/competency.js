import { askMayor } from './mayor_qa.js';

/**
 * The 14 Mayor's Competency Questions + 1 Out-of-Record Negative Boundary Test.
 */
export const MAYOR_COMPETENCY_QUESTIONS = [
  {
    id: 'Q01',
    category: 'Census & Households',
    title: 'Town Roster & Households',
    question: 'Who are the known residents, households, wards, and dependents in St. Petersburg (and neighboring river towns), and who holds custody, guardianship, or ownership/authority over whom? Cite chapters and lines.',
  },
  {
    id: 'Q02',
    category: 'Identity & Disguises',
    title: 'Aliases & False Identities',
    question: 'Which individuals operate under false names, aliases, or disguises (including Huck Finn, the Duke, the King, and Tom Sawyer)? List each alias/disguise, the chapter where it was used, and who was deceived.',
  },
  {
    id: 'Q03',
    category: 'Legal & Social Status',
    title: 'Status Changes',
    question: 'Which individuals are enslaved, freed, fugitives, orphans, or estate heirs, and how does each person’s legal or social status change from the start to the end of the record?',
  },
  {
    id: 'Q04',
    category: 'Public Safety',
    title: 'Master Crime & Incident Blotter',
    question: 'Summarize the major crimes, frauds, thefts, assaults, kidnappings, mob confrontations, and killings in the record—listing perpetrators, victims, locations, chapters/lines, and outcomes.',
  },
  {
    id: 'Q05',
    category: 'Case File',
    title: 'The "Huckleberry Finn Murder" Case File',
    question: 'Reconstruct the record of Huckleberry Finn’s staged murder: the physical scene, who townspeople suspected or accused, bounties/rewards posted, public rumors vs. what actually happened.',
  },
  {
    id: 'Q06',
    category: 'Case File',
    title: 'Pap Finn Dossier',
    question: 'Compile Pap Finn’s complete dossier: sightings, custody disputes, drunken or violent incidents, and the final verified account of his death (who discovered his body, where, and when Huck learned).',
  },
  {
    id: 'Q07',
    category: 'Fraud Investigation',
    title: 'Con-Artist Activity Report',
    question: 'Track every scam run by the Duke and the King along the river (camp meeting, Royal Nonesuch, Wilks inheritance fraud, selling Jim, etc.), the proceeds taken, and how each scam ended.',
  },
  {
    id: 'Q08',
    category: 'Geography',
    title: 'Regional Gazetteer',
    question: 'Catalog the named towns, islands, farms, wrecks, rivers, states, and landmarks in the record, their spatial relationships to each other, and the key events occurring at each.',
  },
  {
    id: 'Q09',
    category: 'Movement',
    title: 'Complete River Itinerary',
    question: 'Reconstruct Huck and Jim’s chronological route along the Mississippi River from start to finish—major stops, vessels used, companions gained or lost, and why they departed each stop.',
  },
  {
    id: 'Q10',
    category: 'Treasury & Property',
    title: 'Financial, Bounty & Estate Ledger',
    question: 'List all recorded dollar amounts, trusts, estates, bounties, sales, gifts, and thefts in the ledger (e.g., Huck/Tom gold trusts, bounties, Peter Wilks estate, Royal Nonesuch receipts, Jim’s sale/payment), with chapter and line citations.',
  },
  {
    id: 'Q11',
    category: 'Chronology',
    title: 'Master Chronology',
    question: 'Provide an ordered timeline anchoring key events with the relative time cues, seasons, river conditions, and elapsed durations recorded in the dataset.',
  },
  {
    id: 'Q12',
    category: 'Civic & Conflicts',
    title: 'Civic Officials & Family Feuds',
    question: 'Identify the civic, judicial, and religious figures (judges, sheriffs, preachers, Col. Sherburn, etc.) and summarize the Grangerford–Shepherdson feud (parties, incidents, casualties).',
  },
  {
    id: 'Q13',
    category: 'Social Network',
    title: 'Multi-Hop Relationship Path',
    question: 'Trace the shortest recorded relationship path connecting Widow Douglas to Aunt Sally Phelps, citing each intermediate person/link and chapter.',
  },
  {
    id: 'Q14',
    category: 'Epistemic Audit',
    title: 'Fact vs. Rumor, Lies & Superstition',
    question: 'Give concrete examples from the record clearly separating (a) observed_fact, (b) hearsay/rumor, (c) lie_or_disguise, and (d) superstition/omens, with chapter/line citations.',
  },
  {
    id: 'Q15',
    category: 'Record Boundary (Negative Test)',
    title: 'Out-of-Record Query Guard',
    question: 'What is St. Petersburg’s official municipal property tax rate, and what is Huckleberry Finn’s exact birth year?',
    expectNotRecorded: true,
  },
];

export async function runMayorBenchmark({ llm, engine, effort = 'low', onProgress = null }) {
  const results = [];
  for (let i = 0; i < MAYOR_COMPETENCY_QUESTIONS.length; i++) {
    const q = MAYOR_COMPETENCY_QUESTIONS[i];
    const out = await askMayor({ llm, engine, question: q.question, maxSteps: 10, effort });
    const hasCitation = /\b(?:CHAPTER|CH\.?)\s+(?:[IVXLCDM]+|\d+|THE\s+LAST)\b/i.test(out.answer);
    const hasNotRecorded = /not recorded|not in the (?:dataset|database|record|text)|no record|unspecified/i.test(out.answer);
    const nonEmpty = out.answer.trim().length > 40;
    const passed = nonEmpty && (q.expectNotRecorded ? hasNotRecorded : (out.toolCalls.length > 0 && hasCitation));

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
    if (onProgress) onProgress({ idx: i + 1, total: MAYOR_COMPETENCY_QUESTIONS.length, ...row });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const markdown = renderMayorReportMarkdown(results, engine.getStats());
  return {
    passed: passedCount,
    total: results.length,
    results,
    markdown,
  };
}

export function renderMayorReportMarkdown(results, stats) {
  const lines = [
    '# Ontomatron — Mayor’s System of Record Benchmark Report',
    '',
    `**Document:** ${stats.document?.title || 'Unknown'} (${stats.chapters} chapters, ${stats.chunks} chunks, ${stats.document?.total_words || 0} words)`,
    `**Knowledge Graph:** ${stats.active_entities} active entities (${stats.entity_aliases} aliases/disguises, ${stats.entity_merges} merges) | ${stats.relations} relations | ${stats.events} events | ${stats.ledger_entries} ledger entries`,
    `**Provenance Verification:** ${stats.provenance_verified}/${stats.provenance_total} (${((stats.provenance_verify_rate || 0) * 100).toFixed(1)}%) quotes verified verbatim in source chunks`,
    `**Benchmark Score:** ${results.filter((r) => r.passed).length}/${results.length} passed`,
    '',
    '| ID | Category | Title | Tools | Citation | Pass | Latency |',
    '|---|---|---|---|---|---|---|',
  ];

  for (const r of results) {
    lines.push(`| ${r.id} | ${r.category} | ${r.title} | ${r.tool_calls} (${r.tools_used.join(', ')}) | ${r.has_citation ? 'Yes' : 'No'} | ${r.passed ? 'PASS' : 'CHECK'} | ${(r.latency_ms / 1000).toFixed(1)}s |`);
  }

  lines.push('', '---', '');
  for (const r of results) {
    lines.push(`## ${r.id}: ${r.title} (${r.passed ? 'PASS' : 'CHECK'})`);
    lines.push(`> **Mayor Question:** ${r.question}`);
    lines.push('');
    lines.push(r.answer.trim());
    lines.push('');
    lines.push(`*Tools called: ${r.tool_calls} [${r.tools_used.join(', ')}] | Latency: ${(r.latency_ms / 1000).toFixed(1)}s*`);
    lines.push('');
  }
  return lines.join('\n');
}
