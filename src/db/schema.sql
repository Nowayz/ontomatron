-- Ontomatron SQLite3 Schema (Domain-Agnostic System of Record + SCION/SCOPE Audit Trail)

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_path TEXT NOT NULL UNIQUE,
  format TEXT NOT NULL DEFAULT 'txt',
  title TEXT,
  metadata_json TEXT,
  total_lines INTEGER NOT NULL DEFAULT 0,
  total_words INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  ingested_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  section_index INTEGER NOT NULL,
  label TEXT NOT NULL,
  title TEXT,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  start_char INTEGER NOT NULL,
  end_char INTEGER NOT NULL,
  word_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE(document_id, section_index)
);

CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  chunk_key TEXT NOT NULL UNIQUE,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  start_char INTEGER NOT NULL,
  end_char INTEGER NOT NULL,
  word_count INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  context_header TEXT,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'extracted', 'repaired', 'fallback', 'failed')),
  error_message TEXT,
  extracted_at TEXT,
  UNIQUE(document_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_chunks_status ON chunks(status, chunk_index);
CREATE INDEX IF NOT EXISTS idx_chunks_section ON chunks(section_id, chunk_index);

-- Structure-Aware Ingestion: Profiled Tables & Embedded Collections (Track 2)
CREATE TABLE IF NOT EXISTS structured_mappings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
  collection_path TEXT NOT NULL,
  source_format TEXT NOT NULL,
  row_count INTEGER NOT NULL DEFAULT 0,
  start_line INTEGER,
  end_line INTEGER,
  profile_json TEXT NOT NULL,
  records_json TEXT NOT NULL,
  mapping_json TEXT,
  materialized_rows INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'profiled'
    CHECK (status IN ('profiled', 'mapped', 'materialized', 'chunked_only', 'fallback')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(document_id, collection_path)
);

CREATE INDEX IF NOT EXISTS idx_struct_map_status ON structured_mappings(status, document_id);

-- SCION Run Manifest & Audit Logs
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  command TEXT NOT NULL,
  scion_mode TEXT NOT NULL DEFAULT 'full',
  model TEXT,
  config_json TEXT,
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'completed', 'failed')),
  summary_json TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS candidate_packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('full', 'lite')),
  package_json TEXT NOT NULL,
  entity_count INTEGER NOT NULL DEFAULT 0,
  relation_count INTEGER NOT NULL DEFAULT 0,
  event_count INTEGER NOT NULL DEFAULT 0,
  role_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS llm_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  stage TEXT NOT NULL,
  module TEXT NOT NULL,
  target_id TEXT,
  attempt_num INTEGER NOT NULL DEFAULT 1,
  parse_ok INTEGER NOT NULL DEFAULT 0,
  contract_ok INTEGER NOT NULL DEFAULT 0,
  fallback_used INTEGER NOT NULL DEFAULT 0,
  fallback_reason TEXT,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  raw_output TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_llm_attempts_run ON llm_attempts(run_id, stage, module);

-- Governed Ontology Versions & Optional SCION Conservative Fusion Audit
CREATE TABLE IF NOT EXISTS ontology_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  version_name TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('base', 'induced', 'fused', 'patched')),
  is_active INTEGER NOT NULL DEFAULT 0,
  schema_json TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ontology_entity_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES ontology_versions(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  normalized_label TEXT NOT NULL,
  parent_label TEXT,
  description TEXT,
  origin TEXT NOT NULL DEFAULT 'induced',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'demoted_extension', 'deprecated')),
  evidence_json TEXT,
  from_candidates_json TEXT,
  UNIQUE(version_id, normalized_label)
);

CREATE TABLE IF NOT EXISTS ontology_relation_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES ontology_versions(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  normalized_label TEXT NOT NULL,
  domain_type TEXT NOT NULL,
  range_type TEXT NOT NULL,
  inverse_label TEXT,
  parent_label TEXT,
  description TEXT,
  origin TEXT NOT NULL DEFAULT 'induced',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'demoted_extension', 'deprecated')),
  evidence_json TEXT,
  from_candidates_json TEXT,
  UNIQUE(version_id, normalized_label, domain_type, range_type)
);

CREATE TABLE IF NOT EXISTS ontology_event_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id INTEGER NOT NULL REFERENCES ontology_versions(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  normalized_label TEXT NOT NULL,
  parent_label TEXT,
  description TEXT,
  triggers_json TEXT,
  roles_json TEXT,
  origin TEXT NOT NULL DEFAULT 'induced',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'demoted_extension', 'deprecated')),
  evidence_json TEXT,
  from_candidates_json TEXT,
  UNIQUE(version_id, normalized_label)
);

CREATE TABLE IF NOT EXISTS ontology_fusion_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  base_version_id INTEGER REFERENCES ontology_versions(id) ON DELETE SET NULL,
  induced_version_id INTEGER REFERENCES ontology_versions(id) ON DELETE SET NULL,
  fused_version_id INTEGER REFERENCES ontology_versions(id) ON DELETE SET NULL,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('entity_type', 'relation_type', 'event_type')),
  induced_item_json TEXT NOT NULL,
  base_item_json TEXT,
  mapping_type TEXT NOT NULL CHECK (mapping_type IN ('equivalent', 'broader', 'narrower', 'related', 'unmatched')),
  decision TEXT NOT NULL CHECK (decision IN ('merged', 'hierarchy_added', 'inserted_extension', 'demoted_extension', 'rejected')),
  lexical_score REAL NOT NULL DEFAULT 0,
  semantic_score REAL NOT NULL DEFAULT 0,
  structural_ok INTEGER NOT NULL DEFAULT 1,
  conflict_reason TEXT,
  evidence_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ontology_patches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  version_id INTEGER REFERENCES ontology_versions(id) ON DELETE SET NULL,
  chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
  patch_kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'applied', 'rejected')),
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Instance Knowledge Graph (Hybrid Property-Graph Core + N-ary Events + Provenance)
CREATE TABLE IF NOT EXISTS entities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  canonical_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  subtype TEXT,
  description TEXT,
  properties_json TEXT,
  first_chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
  merged_into_id INTEGER REFERENCES entities(id) ON DELETE SET NULL,
  confidence REAL NOT NULL DEFAULT 0.85,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(normalized_name, entity_type)
);

CREATE INDEX IF NOT EXISTS idx_entities_active ON entities(merged_into_id, entity_type, normalized_name);

CREATE TABLE IF NOT EXISTS entity_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  normalized_alias TEXT NOT NULL,
  alias_kind TEXT NOT NULL DEFAULT 'alias',
  context_section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
  chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
  evidence_quote TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(entity_id, normalized_alias, alias_kind)
);

CREATE INDEX IF NOT EXISTS idx_entity_aliases_lookup ON entity_aliases(normalized_alias);

CREATE TABLE IF NOT EXISTS entity_merges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT REFERENCES runs(id) ON DELETE SET NULL,
  source_entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  target_entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  similarity_score REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS entity_attributes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  attr_key TEXT NOT NULL,
  attr_value TEXT NOT NULL,
  value_type TEXT NOT NULL DEFAULT 'string',
  numeric_value REAL,
  unit TEXT,
  section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
  chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
  time_ref TEXT,
  epistemic_status TEXT NOT NULL DEFAULT 'observed_fact'
    CHECK (epistemic_status IN ('observed_fact', 'reported_or_hearsay', 'contested_or_false', 'hypothetical_or_planned')),
  evidence_quote TEXT,
  start_line INTEGER,
  end_line INTEGER
);

CREATE INDEX IF NOT EXISTS idx_attrs_entity ON entity_attributes(entity_id, attr_key);
CREATE INDEX IF NOT EXISTS idx_attrs_key_num ON entity_attributes(attr_key, numeric_value);

CREATE TABLE IF NOT EXISTS relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  predicate TEXT NOT NULL,
  object_id INTEGER REFERENCES entities(id) ON DELETE CASCADE,
  object_literal TEXT,
  time_ref TEXT,
  section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
  chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
  epistemic_status TEXT NOT NULL DEFAULT 'observed_fact'
    CHECK (epistemic_status IN ('observed_fact', 'reported_or_hearsay', 'contested_or_false', 'hypothetical_or_planned')),
  confidence REAL NOT NULL DEFAULT 0.85,
  evidence_quote TEXT,
  start_line INTEGER,
  end_line INTEGER
);

CREATE INDEX IF NOT EXISTS idx_rel_subj ON relations(subject_id, predicate);
CREATE INDEX IF NOT EXISTS idx_rel_obj ON relations(object_id, predicate);
CREATE INDEX IF NOT EXISTS idx_rel_pred ON relations(predicate);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  location_entity_id INTEGER REFERENCES entities(id) ON DELETE SET NULL,
  location_text TEXT,
  time_expression TEXT,
  time_order_index INTEGER NOT NULL DEFAULT 0,
  section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
  chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
  epistemic_status TEXT NOT NULL DEFAULT 'observed_fact'
    CHECK (epistemic_status IN ('observed_fact', 'reported_or_hearsay', 'contested_or_false', 'hypothetical_or_planned')),
  outcome TEXT,
  confidence REAL NOT NULL DEFAULT 0.85,
  evidence_quote TEXT,
  start_line INTEGER,
  end_line INTEGER
);

CREATE INDEX IF NOT EXISTS idx_events_order ON events(section_id, time_order_index);
CREATE INDEX IF NOT EXISTS idx_events_type ON events(event_type);

CREATE TABLE IF NOT EXISTS event_arguments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  entity_id INTEGER REFERENCES entities(id) ON DELETE SET NULL,
  literal_value TEXT,
  evidence_quote TEXT
);

CREATE INDEX IF NOT EXISTS idx_event_args_event ON event_arguments(event_id);
CREATE INDEX IF NOT EXISTS idx_event_args_entity ON event_arguments(entity_id);

CREATE TABLE IF NOT EXISTS provenance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_table TEXT NOT NULL,
  record_id INTEGER NOT NULL,
  chunk_id INTEGER REFERENCES chunks(id) ON DELETE SET NULL,
  section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL,
  quote TEXT NOT NULL,
  verified_in_chunk INTEGER NOT NULL DEFAULT 0,
  start_line INTEGER,
  end_line INTEGER
);

CREATE INDEX IF NOT EXISTS idx_prov_record ON provenance(record_table, record_id);
CREATE INDEX IF NOT EXISTS idx_prov_chunk ON provenance(chunk_id);

-- Full-Text Search (FTS5) Virtual Tables (manually synced in store transactions)
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  chunk_id UNINDEXED,
  section_label,
  text
);

CREATE VIRTUAL TABLE IF NOT EXISTS entities_fts USING fts5(
  entity_id UNINDEXED,
  canonical_name,
  entity_type,
  aliases,
  description
);

CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
  event_id UNINDEXED,
  event_type,
  title,
  summary,
  location_text,
  outcome
);

CREATE VIRTUAL TABLE IF NOT EXISTS provenance_fts USING fts5(
  provenance_id UNINDEXED,
  record_table,
  record_id UNINDEXED,
  quote
);
