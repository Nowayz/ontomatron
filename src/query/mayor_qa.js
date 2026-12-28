/**
 * Grounded "Mayor's System of Record" Q&A Agent backed by read-only SQLite tools.
 * Never relies on outside memory of the book; every claim must cite chapter + line numbers
 * from tool outputs, and missing information must return "Not recorded in the dataset."
 */

const MAYOR_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'search_entities',
      description: 'Search entities by type (Person, Place, Organization, AliasOrPersona, VesselOrVehicle, ObjectOrArtifact, FinancialAsset, ClaimOrRumor) and/or name substring.',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string' },
          q: { type: 'string' },
          limit: { type: 'integer' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_dossier',
      description: 'Get the full record dossier for an entity (aliases/disguises, attributes, relations, events, ledger entries, chapter/line citations).',
      parameters: {
        type: 'object',
        properties: { name_or_id: { type: 'string' } },
        required: ['name_or_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'query_events',
      description: 'Query the chronological event log by chapter, entity, event_type, or keyword.',
      parameters: {
        type: 'object',
        properties: {
          chapter: { type: 'string' },
          entity: { type: 'string' },
          event_type: { type: 'string' },
          q: { type: 'string' },
          limit: { type: 'integer' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'query_ledger',
      description: 'Query the financial, bounty, estate, trust, sale, gift, and theft ledger.',
      parameters: {
        type: 'object',
        properties: {
          entry_type: { type: 'string' },
          entity: { type: 'string' },
          limit: { type: 'integer' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_gazetteer',
      description: 'List places and vessels with event counts and spatial hierarchy links.',
      parameters: {
        type: 'object',
        properties: { q: { type: 'string' }, limit: { type: 'integer' } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_shortest_path',
      description: 'Find the shortest multi-hop relationship path connecting two entities.',
      parameters: {
        type: 'object',
        properties: {
          from_entity: { type: 'string' },
          to_entity: { type: 'string' },
          max_depth: { type: 'integer' },
        },
        required: ['from_entity', 'to_entity'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_text',
      description: 'Full-text FTS5 search across raw book chunks, entities, events, and verbatim provenance quotes.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' }, limit: { type: 'integer' } },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_readonly_sql',
      description: 'Run a read-only SELECT/WITH SQL query against the Ontomatron SQLite database.',
      parameters: {
        type: 'object',
        properties: { sql: { type: 'string' } },
        required: ['sql'],
      },
    },
  },
];

const MAYOR_SYSTEM_PROMPT = `You are the Municipal Records Archivist for Ontomatron, answering questions for the Mayor using the SQLite database as the SOLE system of record.
STRICT RULES:
1. ALWAYS call tools to inspect the database before answering. Do NOT answer from outside memory of the book.
2. Cite exact chapter labels and line numbers (e.g., [CHAPTER I, L412]) and short verbatim quotes whenever available.
3. Explicitly distinguish observed_fact from hearsay/rumor, lie_or_disguise, superstition, and plan_or_intent.
4. If the requested fact is NOT present in the database/text (for example, property tax rates or an unstated birth year), state clearly: "Not recorded in the dataset."
5. Keep answers concise, structured, factual, and directly responsive to the Mayor's question.
6. Aim to gather evidence in 2-5 efficient queries (combining SQL joins where helpful) rather than many small calls, then write a concise, complete answer citing [CHAPTER X, L###].

Key SQL tables if using run_readonly_sql:
entities(id, canonical_name, entity_type, description, legal_status, merged_into_id),
entity_aliases(entity_id, alias, alias_kind, context_chapter_id, evidence_quote),
entity_attributes(entity_id, attr_key, attr_value, numeric_value, chapter_id, epistemic_status, start_line),
relations(subject_id, predicate, object_id, time_ref, chapter_id, epistemic_status, evidence_quote, start_line),
events(id, event_type, title, summary, location_text, time_expression, time_order_index, chapter_id, epistemic_status, outcome, evidence_quote, start_line),
event_arguments(event_id, role, entity_id, literal_value),
ledger_entries(entry_type, amount, currency, description, payer_entity_id, payee_entity_id, holder_entity_id, subject_entity_id, chapter_id, epistemic_status, evidence_quote, start_line),
chapters(id, chapter_index, label, title, start_line, end_line).`;

function executeTool(engine, name, args) {
  switch (name) {
    case 'search_entities':
      return engine.listEntities({ type: args.type, q: args.q, limit: args.limit ?? 30 });
    case 'get_dossier':
      return engine.getDossier(args.name_or_id) || { error: `No entity found matching "${args.name_or_id}"` };
    case 'query_events':
      return engine.getTimeline({
        chapter: args.chapter ?? null,
        entity: args.entity ?? null,
        eventType: args.event_type ?? null,
        q: args.q ?? null,
        limit: args.limit ?? 40,
      });
    case 'query_ledger':
      return engine.getLedger({ entryType: args.entry_type ?? null, entity: args.entity ?? null, limit: args.limit ?? 60 });
    case 'get_gazetteer':
      return engine.getGazetteer({ q: args.q ?? null, limit: args.limit ?? 60 });
    case 'find_shortest_path':
      return engine.findShortestPath(args.from_entity, args.to_entity, args.max_depth ?? 5);
    case 'search_text':
      return engine.searchAll(args.query, args.limit ?? 10);
    case 'run_readonly_sql':
      return engine.runReadOnlySql(args.sql);
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

export async function askMayor({ llm, engine, question, maxSteps = 10, effort = 'low' }) {
  const messages = [
    { role: 'system', content: MAYOR_SYSTEM_PROMPT },
    { role: 'user', content: question },
  ];
  const toolCallsLog = [];
  let totalPrompt = 0;
  let totalCached = 0;
  let totalCompletion = 0;
  const t0 = performance.now();

  for (let step = 0; step < maxSteps; step++) {
    const resp = await llm.chatCompletion({
      messages,
      temperature: 0.15,
      max_tokens: 6144,
      reasoning_effort: effort,
      tools: MAYOR_TOOLS,
    });
    totalPrompt += resp.usage.promptTokens;
    totalCached += resp.usage.cachedTokens;
    totalCompletion += resp.usage.completionTokens;

    if (!resp.toolCalls || resp.toolCalls.length === 0) {
      if ((resp.content || '').trim().length > 0) {
        return {
          answer: resp.content,
          toolCalls: toolCallsLog,
          steps: step + 1,
          latencyMs: Math.round(performance.now() - t0),
          usage: { promptTokens: totalPrompt, cachedTokens: totalCached, completionTokens: totalCompletion },
        };
      }
      // Empty final content (e.g., all tokens went into thinking); force a clean synthesis below
      break;
    }

    // Preserve reasoning_content for strix-qwen4 multi-turn tool calls
    const assistantMsg = {
      role: 'assistant',
      content: resp.content || null,
      tool_calls: resp.toolCalls,
    };
    if (resp.reasoningContent) {
      assistantMsg.reasoning_content = resp.reasoningContent;
    }
    messages.push(assistantMsg);

    for (const tc of resp.toolCalls) {
      const fnName = tc.function?.name;
      let fnArgs = {};
      try {
        fnArgs = typeof tc.function?.arguments === 'string'
          ? JSON.parse(tc.function.arguments || '{}')
          : (tc.function?.arguments || {});
      } catch {
        fnArgs = {};
      }
      let result;
      try {
        result = executeTool(engine, fnName, fnArgs);
      } catch (err) {
        result = { error: err.message };
      }
      const serialized = JSON.stringify(result);
      const capped = serialized.length > 12_000
        ? `${serialized.slice(0, 12_000)}... [truncated]`
        : serialized;

      toolCallsLog.push({ tool: fnName, args: fnArgs, resultChars: serialized.length });
      messages.push({
        role: 'tool',
        tool_call_id: tc.id || `call_${step}`,
        name: fnName,
        content: capped,
      });
    }
  }

  // Guaranteed final synthesis pass when all tool steps were consumed (no tools allowed)
  messages.push({
    role: 'user',
    content: 'You have collected the database records above. Now write the complete, concise, well-cited final answer for the Mayor using ONLY those tool results. Cite [CHAPTER X, L###].',
  });
  const synth = await llm.chatCompletion({
    messages,
    temperature: 0.15,
    max_tokens: 6144,
    reasoning_effort: 'off',
    tools: null,
  });
  totalPrompt += synth.usage.promptTokens;
  totalCached += synth.usage.cachedTokens;
  totalCompletion += synth.usage.completionTokens;

  return {
    answer: synth.content || 'No answer synthesized from database results.',
    toolCalls: toolCallsLog,
    steps: maxSteps + 1,
    latencyMs: Math.round(performance.now() - t0),
    usage: { promptTokens: totalPrompt, cachedTokens: totalCached, completionTokens: totalCompletion },
  };
}
