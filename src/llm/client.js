/**
 * Zero-dependency OpenAI-compatible Chat Completions client tailored for local strix-qwen4.
 * Features:
 * - Sequential request friendly with generous timeouts
 * - Captures prompt_tokens, cached_tokens (Radix Prefix Cache hits), completion_tokens, latency_ms
 * - Defensive JSON extractor handling <think> blocks, markdown fences, and trailing commas
 */

export function stripThinkingBlocks(raw) {
  return String(raw ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function findBalancedJsonSpan(text) {
  const startObj = text.indexOf('{');
  const startArr = text.indexOf('[');
  let start = -1;
  let openChar = '{';
  let closeChar = '}';

  if (startObj >= 0 && (startArr < 0 || startObj < startArr)) {
    start = startObj;
    openChar = '{';
    closeChar = '}';
  } else if (startArr >= 0) {
    start = startArr;
    openChar = '[';
    closeChar = ']';
  }
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

function repairMinorJson(str) {
  return str
    // Remove trailing commas before } or ]
    .replace(/,\s*([}\]])/g, '$1');
}

export function extractJsonFromText(raw) {
  const stripped = stripThinkingBlocks(raw);
  if (!stripped) {
    return { ok: false, data: null, error: 'Empty model output', cleaned: '' };
  }

  // Try direct parse
  try {
    return { ok: true, data: JSON.parse(stripped), error: null, cleaned: stripped };
  } catch {
    // continue
  }

  // Try fenced ```json ... ```
  const fenceMatch = stripped.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    const inner = fenceMatch[1].trim();
    try {
      return { ok: true, data: JSON.parse(inner), error: null, cleaned: inner };
    } catch {
      const repaired = repairMinorJson(inner);
      try {
        return { ok: true, data: JSON.parse(repaired), error: null, cleaned: repaired };
      } catch {
        // continue
      }
    }
  }

  // Try balanced outermost {...} or [...]
  const span = findBalancedJsonSpan(stripped);
  if (span) {
    try {
      return { ok: true, data: JSON.parse(span), error: null, cleaned: span };
    } catch {
      const repaired = repairMinorJson(span);
      try {
        return { ok: true, data: JSON.parse(repaired), error: null, cleaned: repaired };
      } catch (err) {
        return { ok: false, data: null, error: `JSON parse error: ${err.message}`, cleaned: span };
      }
    }
  }

  return { ok: false, data: null, error: 'No JSON object or array found in output', cleaned: stripped };
}

export class LlmClient {
  constructor(config) {
    this.baseUrl = (config.llmBaseUrl || 'http://127.0.0.1:8080/v1').replace(/\/+$/, '');
    this.apiKey = config.llmApiKey || 'local-no-key';
    this.model = config.model || 'qwen4-35b-a3b';
    this.timeoutMs = config.llmTimeoutMs || 300_000;
    this.maxRetries = config.llmMaxRetries ?? 2;
  }

  async health() {
    const root = this.baseUrl.replace(/\/v1$/, '');
    const res = await fetch(`${root}/health`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`Health check failed: HTTP ${res.status}`);
    return await res.json();
  }

  async chatCompletion({
    messages,
    temperature = 0.15,
    top_p = 0.9,
    max_tokens = 4096,
    reasoning_effort = 'off',
    tools = null,
    tool_choice = null,
    stop = null,
    presence_penalty = 0.0,
  }) {
    const body = {
      model: this.model,
      messages,
      temperature,
      top_p,
      max_tokens,
      presence_penalty,
      stream: false,
    };

    if (reasoning_effort === 'off') {
      body.thinking = { type: 'disabled' };
      body.reasoning_effort = 'off';
    } else if (reasoning_effort) {
      body.thinking = { type: 'enabled' };
      body.reasoning_effort = reasoning_effort;
    }

    if (tools && tools.length > 0) {
      body.tools = tools;
      if (tool_choice) body.tool_choice = tool_choice;
    }
    if (stop) body.stop = stop;

    let lastErr = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const t0 = performance.now();
      try {
        const res = await fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });

        const text = await res.text();
        if (!res.ok) {
          throw new Error(`LLM HTTP ${res.status}: ${text.slice(0, 400)}`);
        }
        const json = JSON.parse(text);
        const latencyMs = Math.round(performance.now() - t0);
        const choice = json.choices?.[0] || {};
        const message = choice.message || {};
        const usage = json.usage || {};

        return {
          message,
          content: message.content || '',
          reasoningContent: message.reasoning_content || '',
          toolCalls: message.tool_calls || [],
          finishReason: choice.finish_reason || 'stop',
          usage: {
            promptTokens: usage.prompt_tokens || 0,
            cachedTokens: usage.prompt_tokens_details?.cached_tokens || 0,
            completionTokens: usage.completion_tokens || 0,
            totalTokens: usage.total_tokens || 0,
          },
          latencyMs,
          raw: json,
        };
      } catch (err) {
        lastErr = err;
        const isTransient = err.name === 'TimeoutError'
          || /fetch failed|ECONNRESET|HTTP 5\d\d|HTTP 429/i.test(String(err.message));
        if (!isTransient || attempt === this.maxRetries) break;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    throw lastErr;
  }
}
