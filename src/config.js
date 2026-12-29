import path from 'node:path';

export function loadConfig(overrides = {}) {
  const cwd = overrides.cwd || process.cwd();
  const dbPath = path.resolve(
    cwd,
    overrides.dbPath || process.env.ONTOMATRON_DB || 'data/ontomatron.db'
  );
  const runsDir = path.resolve(
    cwd,
    overrides.runsDir || process.env.ONTOMATRON_RUNS_DIR || 'data/runs'
  );

  return {
    llmBaseUrl: (overrides.llmBaseUrl || process.env.ONTOMATRON_LLM_URL || 'http://127.0.0.1:8080/v1').replace(/\/+$/, ''),
    llmApiKey: overrides.llmApiKey || process.env.ONTOMATRON_LLM_API_KEY || 'local-no-key',
    model: overrides.model || process.env.ONTOMATRON_MODEL || 'qwen4-35b-a3b',
    llmTimeoutMs: Number(overrides.llmTimeoutMs || process.env.ONTOMATRON_LLM_TIMEOUT_MS || 300_000),
    llmMaxRetries: Number(overrides.llmMaxRetries || process.env.ONTOMATRON_LLM_RETRIES || 2),
    dbPath,
    runsDir,
    scionMode: (overrides.scionMode || process.env.ONTOMATRON_SCION_MODE || 'full').toLowerCase() === 'lite' ? 'lite' : 'full',
    chunkTargetWords: Number(overrides.chunkTargetWords || 1350),
    chunkMaxWords: Number(overrides.chunkMaxWords || 1700),
    chunkMaxBytes: overrides.chunkMaxBytes ? Number(overrides.chunkMaxBytes) : (process.env.ONTOMATRON_MAX_BYTES ? Number(process.env.ONTOMATRON_MAX_BYTES) : null),
    encoding: overrides.encoding || process.env.ONTOMATRON_ENCODING || 'auto',
    extractEffort: overrides.extractEffort || process.env.ONTOMATRON_EXTRACT_EFFORT || 'off',
    schemaEffort: overrides.schemaEffort || process.env.ONTOMATRON_SCHEMA_EFFORT || 'low',
    qaEffort: overrides.qaEffort || process.env.ONTOMATRON_QA_EFFORT || 'low',
    port: Number(overrides.port || process.env.ONTOMATRON_PORT || 3030),
    host: overrides.host || process.env.ONTOMATRON_HOST || '127.0.0.1',
  };
}
