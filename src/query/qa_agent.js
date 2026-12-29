/**
 * Domain-agnostic, tool-grounded System-of-Record Q&A Agent backed by read-only SQLite tools.
 * Inspects the active induced/fused ontology dynamically via `get_schema`; never relies on
 * outside memory. Every claim cites [<section_label>, L###] and missing data returns
 * "Not recorded in the dataset."
 */

const QA_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_schema',
      description: 'Inspect the active induced/fused ontology schema (entity_types, relation_types, event_types and roles) stored in this database.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_entities',
      description: 'Search entities by type and/or name or alias substring.',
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
      description: 'Get the full dossier for an entity (aliases, attributes, outgoing/incoming relations, events, citations).',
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
      name: 'query_relations',
      description: 'Filter relations by subject, predicate, object, or epistemic_status.',
      parameters: {
        type: 'object',
        properties: {
          subject: { type: 'string' },
          predicate: { type: 'string' },
          object: { type: 'string' },
          epistemic: { type: 'string' },
          limit: { type: 'integer' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'query_events',
      description: 'Query events ordered chronologically/by section, filtered by section, entity, event_type, or keyword.',
      parameters: {
        type: 'object',
        properties: {
          section: { type: 'string' },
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
      name: 'query_attributes',
      description: 'Query structured entity attributes (measurements, dates, quantities, statuses) with optional numeric/unit filters.',
      parameters: {
        type: 'object',
        properties: {
          entity: { type: 'string' },
          key: { type: 'string' },
          min_value: { type: 'number' },
          max_value: { type: 'number' },
          unit: { type: 'string' },
          limit: { type: 'integer' },
        },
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
      description: 'Full-text FTS5 search across raw source chunks, entities, events, and verbatim provenance quotes.',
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

const QA_SYSTEM_PROMPT = `You are the System-of-Record Archivist for Ontomatron, answering questions using the SQLite knowledge graph as the SOLE source of truth.
STRICT RULES:
1. ALWAYS call tools to inspect the database before answering. Never rely on outside memory.
2. Call get_schema first if you are unsure what entity types, predicates, or event types exist in this dataset.
3. Cite exact section labels and line numbers (e.g., [SECTION 1, L42] or [airports.csv :: $table.airports, L5]) and short verbatim quotes whenever available.
4. Clearly distinguish epistemic_status values: observed_fact, reported_or_hearsay, contested_or_false, and hypothetical_or_planned.
5. If a requested fact is absent from the database/text, state clearly: "Not recorded in the dataset."
6. Aim to gather evidence in 2-5 efficient queries (combining SQL joins where helpful), then write a concise, complete, well-cited final answer.

Core SQL tables:
documents(id, source_path, format, title, total_lines, total_words),
sections(id, document_id, section_index, label, title, start_line, end_line),
structured_mappings(id, document_id, collection_path, source_format, row_count, status),
entities(id, canonical_name, entity_type, subtype, description, properties_json, merged_into_id),
entity_aliases(entity_id, alias, alias_kind, context_section_id, evidence_quote),
entity_attributes(entity_id, attr_key, attr_value, value_type, numeric_value, unit, section_id, epistemic_status, start_line),
relations(subject_id, predicate, object_id, object_literal, time_ref, section_id, epistemic_status, evidence_quote, start_line),
events(id, event_type, title, summary, location_text, time_expression, time_order_index, section_id, epistemic_status, outcome, evidence_quote, start_line),
event_arguments(event_id, role, entity_id, literal_value),
provenance(record_table, record_id, chunk_id, section_id, quote, verified_in_chunk, start_line, end_line).`;

function executeTool(engine, name, args) {
  switch (name) {
    case 'get_schema': {
      const ont = engine.store.getActiveOntology();
      return ont ? { version: ont.version_name, stage: ont.stage, ...ont.schema } : { error: 'No active ontology loaded.' };
    }
    case 'search_entities':
      return engine.listEntities({ type: args.type, q: args.q, limit: args.limit ?? 30 });
    case 'get_dossier':
      return engine.getDossier(args.name_or_id) || { error: `No entity found matching "${args.name_or_id}"` };
    case 'query_relations':
      return engine.queryRelations({
        subject: args.subject ?? null,
        predicate: args.predicate ?? null,
        object: args.object ?? null,
        epistemic: args.epistemic ?? null,
        limit: args.limit ?? 80,
      });
    case 'query_events':
      return engine.queryEvents({
        section: args.section ?? null,
        entity: args.entity ?? null,
        eventType: args.event_type ?? null,
        q: args.q ?? null,
        limit: args.limit ?? 40,
      });
    case 'query_attributes':
      return engine.queryAttributes({
        entity: args.entity ?? null,
        key: args.key ?? null,
        minValue: args.min_value ?? null,
        maxValue: args.max_value ?? null,
        unit: args.unit ?? null,
        limit: args.limit ?? 80,
      });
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

export async function askGraph({ llm, engine, question, maxSteps = 10, effort = 'low' }) {
  const messages = [
    { role: 'system', content: QA_SYSTEM_PROMPT },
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
      tools: QA_TOOLS,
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
      break;
    }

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

  messages.push({
    role: 'user',
    content: 'You have collected the database records above. Now write the complete, concise, well-cited final answer using ONLY those tool results. Cite [<section_label>, L###].',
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
