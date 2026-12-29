import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { safeTruncate } from '../ingest/encoding.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL_PATH = path.join(__dirname, 'schema.sql');

export function normalizeKey(str) {
  return String(str ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u2018\u2019'`]/g, "'")
    .replace(/[\u201C\u201D"]/g, '')
    .replace(/[_\-\/]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function bind(value) {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

export function bindArgs(args) {
  return args.map(bind);
}

export class OntoStore {
  constructor(dbPath, { readOnly = false } = {}) {
    this.dbPath = dbPath;
    this.readOnly = readOnly;
    if (!readOnly && dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath, readOnly ? { readOnly: true } : {});
    if (!readOnly) {
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA foreign_keys = ON;');
      this.db.exec('PRAGMA busy_timeout = 5000;');
      this.initSchema();
    }
  }

  initSchema() {
    const sql = fs.readFileSync(SCHEMA_SQL_PATH, 'utf8');
    this.db.exec(sql);
  }

  close() {
    this.db.close();
  }

  withTransaction(fn) {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // --- Corpus ---
  upsertDocument(doc) {
    const sourcePath = doc.sourcePath || doc.filePath;
    const metadataJson = doc.metadata ? JSON.stringify(doc.metadata) : (doc.metadataJson || null);
    const existing = this.db.prepare('SELECT id FROM documents WHERE source_path = ?').get(sourcePath);
    if (existing) {
      this.db.prepare(`
        UPDATE documents
        SET format = ?, title = ?, metadata_json = ?, total_lines = ?, total_words = ?, sha256 = ?, ingested_at = datetime('now')
        WHERE id = ?
      `).run(...bindArgs([
        doc.format || 'txt', doc.title || null, metadataJson,
        doc.totalLines || 0, doc.totalWords || 0, doc.sha256, existing.id,
      ]));
      return existing.id;
    }
    const res = this.db.prepare(`
      INSERT INTO documents (source_path, format, title, metadata_json, total_lines, total_words, sha256)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([
      sourcePath, doc.format || 'txt', doc.title || null, metadataJson,
      doc.totalLines || 0, doc.totalWords || 0, doc.sha256,
    ]));
    return Number(res.lastInsertRowid);
  }

  getLatestDocument() {
    return this.db.prepare('SELECT * FROM documents ORDER BY id DESC LIMIT 1').get() || null;
  }

  listDocuments() {
    return this.db.prepare('SELECT * FROM documents ORDER BY id ASC').all();
  }

  storeSectionsAndChunks(documentId, sections, chunks) {
    return this.withTransaction(() => {
      const existingChunkCount = this.db.prepare('SELECT COUNT(*) AS c FROM chunks WHERE document_id = ?').get(documentId).c;
      if (existingChunkCount > 0) {
        return { insertedSections: 0, insertedChunks: 0, reused: true };
      }

      const insertSection = this.db.prepare(`
        INSERT INTO sections (document_id, section_index, label, title, start_line, end_line, start_char, end_char, word_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const sectionIdByIndex = new Map();
      for (const sec of sections) {
        const res = insertSection.run(...bindArgs([
          documentId, sec.sectionIndex, sec.label, sec.title || null,
          sec.startLine, sec.endLine, sec.startChar, sec.endChar, sec.wordCount || 0,
        ]));
        sectionIdByIndex.set(sec.sectionIndex, Number(res.lastInsertRowid));
      }

      const insertChunk = this.db.prepare(`
        INSERT INTO chunks (document_id, section_id, chunk_index, chunk_key, start_line, end_line, start_char, end_char, word_count, sha256, context_header, text, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
      `);
      const insertChunkFts = this.db.prepare(`
        INSERT INTO chunks_fts (chunk_id, section_label, text) VALUES (?, ?, ?)
      `);
      for (const ck of chunks) {
        const sectionId = sectionIdByIndex.get(ck.sectionIndex);
        const key = ck.chunkKey.startsWith('d') ? ck.chunkKey : `d${documentId}_${ck.chunkKey}`;
        const res = insertChunk.run(...bindArgs([
          documentId, sectionId, ck.chunkIndex, key,
          ck.startLine, ck.endLine, ck.startChar, ck.endChar,
          ck.wordCount, ck.sha256, ck.contextHeader ?? ck.context_header ?? null, ck.text,
        ]));
        insertChunkFts.run(Number(res.lastInsertRowid), ck.sectionLabel, ck.text);
      }
      return { insertedSections: sections.length, insertedChunks: chunks.length, reused: false };
    });
  }

  appendChunks(documentId, sectionId, chunks) {
    if (!chunks || chunks.length === 0) return { insertedChunks: 0, chunkIds: [] };
    return this.withTransaction(() => {
      let targetSectionId = sectionId;
      let sectionLabel = 'STRUCTURED';
      if (targetSectionId) {
        const secRow = this.db.prepare('SELECT id, label FROM sections WHERE id = ?').get(targetSectionId);
        if (secRow) sectionLabel = secRow.label;
        else targetSectionId = null;
      }
      if (!targetSectionId) {
        const existingSec = this.db.prepare('SELECT id, label, section_index FROM sections WHERE document_id = ? ORDER BY section_index ASC LIMIT 1').get(documentId);
        if (existingSec) {
          targetSectionId = existingSec.id;
          sectionLabel = existingSec.label;
        } else {
          const res = this.db.prepare(`
            INSERT INTO sections (document_id, section_index, label, title, start_line, end_line, start_char, end_char, word_count)
            VALUES (?, 1, 'STRUCTURED', NULL, 1, 1, 0, 0, 0)
          `).run(documentId);
          targetSectionId = Number(res.lastInsertRowid);
        }
      }

      const maxIdx = this.db.prepare('SELECT COALESCE(MAX(chunk_index), 0) AS m FROM chunks WHERE document_id = ?').get(documentId).m;
      const hasSha = this.db.prepare('SELECT 1 FROM chunks WHERE sha256 = ? LIMIT 1');
      const insertChunk = this.db.prepare(`
        INSERT OR IGNORE INTO chunks (document_id, section_id, chunk_index, chunk_key, start_line, end_line, start_char, end_char, word_count, sha256, context_header, text, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
      `);
      const insertChunkFts = this.db.prepare(`
        INSERT INTO chunks_fts (chunk_id, section_label, text) VALUES (?, ?, ?)
      `);
      const chunkIds = [];
      let nextIdx = maxIdx;
      for (const ck of chunks) {
        if (ck.sha256 && hasSha.get(ck.sha256)) continue;
        nextIdx++;
        nextIdx++;
        const rawKey = ck.chunkKey || `struct_${nextIdx}`;
        const key = rawKey.startsWith('d') ? rawKey : `d${documentId}_${rawKey}`;
        const res = insertChunk.run(...bindArgs([
          documentId, targetSectionId, nextIdx, key,
          ck.startLine ?? 1, ck.endLine ?? 1, ck.startChar ?? 0, ck.endChar ?? 0,
          ck.wordCount ?? String(ck.text || '').split(/\s+/).filter(Boolean).length,
          ck.sha256, ck.contextHeader ?? ck.context_header ?? null, ck.text,
        ]));
        if (res.changes > 0) {
          const cid = Number(res.lastInsertRowid);
          chunkIds.push(cid);
          insertChunkFts.run(cid, ck.sectionLabel || sectionLabel, ck.text);
        }
      }
      return { insertedChunks: chunkIds.length, chunkIds };
    });
  }

  // --- Structured Mappings (Track 2) ---
  upsertStructuredMapping(m) {
    const profileJson = typeof m.profile === 'string' ? m.profile : JSON.stringify(m.profile ?? {});
    const recordsJson = typeof m.records === 'string' ? m.records : JSON.stringify(m.records ?? []);
    const mappingJson = m.mapping !== undefined && m.mapping !== null
      ? (typeof m.mapping === 'string' ? m.mapping : JSON.stringify(m.mapping))
      : null;
    const existing = this.db.prepare(
      'SELECT id FROM structured_mappings WHERE document_id = ? AND collection_path = ?'
    ).get(m.documentId, m.collectionPath);
    if (existing) {
      this.db.prepare(`
        UPDATE structured_mappings
        SET run_id = COALESCE(?, run_id),
            section_id = COALESCE(?, section_id),
            source_format = ?,
            row_count = ?,
            start_line = ?,
            end_line = ?,
            profile_json = ?,
            records_json = ?,
            mapping_json = COALESCE(?, mapping_json),
            materialized_rows = COALESCE(?, materialized_rows),
            status = COALESCE(?, status)
        WHERE id = ?
      `).run(...bindArgs([
        m.runId ?? null, m.sectionId ?? null, m.sourceFormat, m.rowCount ?? 0,
        m.startLine ?? null, m.endLine ?? null, profileJson, recordsJson,
        mappingJson, m.materializedRows ?? null, m.status ?? null, existing.id,
      ]));
      return existing.id;
    }
    const res = this.db.prepare(`
      INSERT INTO structured_mappings (
        run_id, document_id, section_id, collection_path, source_format,
        row_count, start_line, end_line, profile_json, records_json,
        mapping_json, materialized_rows, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([
      m.runId ?? null, m.documentId, m.sectionId ?? null, m.collectionPath, m.sourceFormat,
      m.rowCount ?? 0, m.startLine ?? null, m.endLine ?? null, profileJson, recordsJson,
      mappingJson, m.materializedRows ?? 0, m.status ?? 'profiled',
    ]));
    return Number(res.lastInsertRowid);
  }

  getStructuredMappings({ status = null, documentId = null } = {}) {
    const clauses = ['1=1'];
    const params = [];
    if (status) {
      clauses.push('sm.status = ?');
      params.push(status);
    }
    if (documentId !== null && documentId !== undefined) {
      clauses.push('sm.document_id = ?');
      params.push(documentId);
    }
    return this.db.prepare(`
      SELECT sm.*, d.source_path, d.title AS document_title
      FROM structured_mappings sm
      JOIN documents d ON d.id = sm.document_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY sm.document_id ASC, sm.id ASC
    `).all(...params);
  }

  updateStructuredMapping(id, { mapping = undefined, materializedRows = undefined, status = undefined } = {}) {
    const sets = [];
    const params = [];
    if (mapping !== undefined) {
      sets.push('mapping_json = ?');
      params.push(mapping === null ? null : (typeof mapping === 'string' ? mapping : JSON.stringify(mapping)));
    }
    if (materializedRows !== undefined) {
      sets.push('materialized_rows = ?');
      params.push(materializedRows);
    }
    if (status !== undefined) {
      sets.push('status = ?');
      params.push(status);
    }
    if (sets.length === 0) return;
    params.push(id);
    this.db.prepare(`UPDATE structured_mappings SET ${sets.join(', ')} WHERE id = ?`).run(...bindArgs(params));
  }

  getChunks(documentId = null, { status = null, maxSectionIndex = null, onlySectionIndex = null } = {}) {
    const clauses = ['1=1'];
    const params = [];
    if (documentId !== null && documentId !== undefined) {
      clauses.push('ck.document_id = ?');
      params.push(documentId);
    }
    if (status) {
      clauses.push('ck.status = ?');
      params.push(status);
    }
    if (maxSectionIndex !== null && maxSectionIndex !== undefined) {
      clauses.push('s.section_index <= ?');
      params.push(maxSectionIndex);
    }
    if (onlySectionIndex !== null && onlySectionIndex !== undefined) {
      clauses.push('s.section_index = ?');
      params.push(onlySectionIndex);
    }
    return this.db.prepare(`
      SELECT ck.*, s.section_index, s.label AS section_label, s.title AS section_title,
             d.title AS document_title, d.format AS document_format
      FROM chunks ck
      JOIN sections s ON s.id = ck.section_id
      JOIN documents d ON d.id = ck.document_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY ck.document_id ASC, ck.chunk_index ASC
    `).all(...params);
  }

  getAllChunks(opts = {}) {
    return this.getChunks(opts.documentId ?? null, opts);
  }

  getSections(documentId = null) {
    if (documentId !== null && documentId !== undefined) {
      return this.db.prepare(`
        SELECT * FROM sections WHERE document_id = ? ORDER BY section_index ASC
      `).all(documentId);
    }
    return this.db.prepare(`
      SELECT s.*, d.title AS document_title
      FROM sections s
      JOIN documents d ON d.id = s.document_id
      ORDER BY s.document_id ASC, s.section_index ASC
    `).all();
  }

  updateChunkStatus(chunkId, status, errorMessage = null) {
    this.db.prepare(`
      UPDATE chunks
      SET status = ?, error_message = ?, extracted_at = datetime('now')
      WHERE id = ?
    `).run(...bindArgs([status, errorMessage, chunkId]));
  }

  // --- Runs & Audit ---
  createRun({ id, documentId = null, command, scionMode = 'full', model = null, config = null }) {
    this.db.prepare(`
      INSERT INTO runs (id, document_id, command, scion_mode, model, config_json, status)
      VALUES (?, ?, ?, ?, ?, ?, 'running')
    `).run(...bindArgs([
      id, documentId, command, scionMode, model,
      config ? JSON.stringify(config) : null,
    ]));
    return id;
  }

  finishRun(id, status, summary = null) {
    this.db.prepare(`
      UPDATE runs
      SET status = ?, summary_json = ?, finished_at = datetime('now')
      WHERE id = ?
    `).run(...bindArgs([status, summary ? JSON.stringify(summary) : null, id]));
  }

  saveCandidatePackage({ runId, documentId, mode, pkg }) {
    const res = this.db.prepare(`
      INSERT INTO candidate_packages (run_id, document_id, mode, package_json, entity_count, relation_count, event_count, role_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([
      runId, documentId, mode, JSON.stringify(pkg),
      pkg.entities?.length || 0,
      pkg.relationships?.length || 0,
      pkg.events?.length || 0,
      pkg.roles?.length || 0,
    ]));
    return Number(res.lastInsertRowid);
  }

  logLlmAttempt(a) {
    this.db.prepare(`
      INSERT INTO llm_attempts (
        run_id, stage, module, target_id, attempt_num,
        parse_ok, contract_ok, fallback_used, fallback_reason,
        prompt_tokens, cached_tokens, completion_tokens, latency_ms,
        raw_output, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([
      a.runId ?? null, a.stage, a.module, a.targetId ?? null, a.attemptNum ?? 1,
      !!a.parseOk, !!a.contractOk, !!a.fallbackUsed, a.fallbackReason ?? null,
      a.promptTokens ?? 0, a.cachedTokens ?? 0, a.completionTokens ?? 0, Math.round(a.latencyMs ?? 0),
      a.rawOutput ? safeTruncate(String(a.rawOutput), 60_000) : null,
      a.errorMessage ?? null,
    ]));
  }

  // --- Ontology Versions & Fusion ---
  saveOntologyVersion({ runId = null, versionName, stage, schema, setActive = false, notes = null }) {
    return this.withTransaction(() => {
      if (setActive) {
        this.db.prepare('UPDATE ontology_versions SET is_active = 0 WHERE is_active = 1').run();
      }
      const res = this.db.prepare(`
        INSERT INTO ontology_versions (run_id, version_name, stage, is_active, schema_json, notes)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(...bindArgs([runId, versionName, stage, !!setActive, JSON.stringify(schema), notes]));
      const versionId = Number(res.lastInsertRowid);

      const insEnt = this.db.prepare(`
        INSERT OR IGNORE INTO ontology_entity_types
          (version_id, label, normalized_label, parent_label, description, origin, status, evidence_json, from_candidates_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const et of schema.entity_types || []) {
        insEnt.run(...bindArgs([
          versionId, et.label, normalizeKey(et.label), et.parent_label || null,
          et.description || '', et.origin || stage, et.status || 'active',
          JSON.stringify(et.evidence || []), JSON.stringify(et.from_candidates || []),
        ]));
      }

      const insRel = this.db.prepare(`
        INSERT OR IGNORE INTO ontology_relation_types
          (version_id, label, normalized_label, domain_type, range_type, inverse_label, parent_label, description, origin, status, evidence_json, from_candidates_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const rt of schema.relation_types || []) {
        insRel.run(...bindArgs([
          versionId, rt.label, normalizeKey(rt.label),
          rt.domain || 'Entity', rt.range || 'Entity',
          rt.inverse_label || null, rt.parent_label || null,
          rt.description || '', rt.origin || stage, rt.status || 'active',
          JSON.stringify(rt.evidence || []), JSON.stringify(rt.from_candidates || []),
        ]));
      }

      const insEvt = this.db.prepare(`
        INSERT OR IGNORE INTO ontology_event_types
          (version_id, label, normalized_label, parent_label, description, triggers_json, roles_json, origin, status, evidence_json, from_candidates_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const ev of schema.event_types || []) {
        insEvt.run(...bindArgs([
          versionId, ev.label, normalizeKey(ev.label), ev.parent_label || null,
          ev.description || '', JSON.stringify(ev.triggers || []),
          JSON.stringify(ev.roles || []), ev.origin || stage, ev.status || 'active',
          JSON.stringify(ev.evidence || []), JSON.stringify(ev.from_candidates || []),
        ]));
      }
      return versionId;
    });
  }

  getActiveOntology() {
    const row = this.db.prepare(`
      SELECT * FROM ontology_versions WHERE is_active = 1 ORDER BY id DESC LIMIT 1
    `).get() || this.db.prepare(`
      SELECT * FROM ontology_versions ORDER BY id DESC LIMIT 1
    `).get();
    if (!row) return null;
    return { ...row, schema: JSON.parse(row.schema_json) };
  }

  getOntologyByStage(stage) {
    const row = this.db.prepare(`
      SELECT * FROM ontology_versions WHERE stage = ? ORDER BY id DESC LIMIT 1
    `).get(stage);
    if (!row) return null;
    return { ...row, schema: JSON.parse(row.schema_json) };
  }

  logFusionDecisions({ runId, baseVersionId, inducedVersionId, fusedVersionId, logs }) {
    return this.withTransaction(() => {
      const stmt = this.db.prepare(`
        INSERT INTO ontology_fusion_logs (
          run_id, base_version_id, induced_version_id, fused_version_id,
          item_kind, induced_item_json, base_item_json,
          mapping_type, decision, lexical_score, semantic_score,
          structural_ok, conflict_reason, evidence_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const entry of logs) {
        stmt.run(...bindArgs([
          runId, baseVersionId, inducedVersionId, fusedVersionId,
          entry.item_kind, JSON.stringify(entry.induced_item),
          entry.base_item ? JSON.stringify(entry.base_item) : null,
          entry.mapping_type, entry.decision,
          entry.lexical_score ?? 0, entry.semantic_score ?? 0,
          entry.structural_ok ?? true, entry.conflict_reason ?? null,
          JSON.stringify(entry.evidence || []),
        ]));
      }
    });
  }

  logOntologyPatch({ runId = null, versionId = null, chunkId = null, patchKind, payload, status = 'proposed', reason = null }) {
    this.db.prepare(`
      INSERT INTO ontology_patches (run_id, version_id, chunk_id, patch_kind, payload_json, status, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([runId, versionId, chunkId, patchKind, JSON.stringify(payload), status, reason]));
  }

  // --- Knowledge Graph Entities & Merges ---
  upsertEntity({ canonicalName, entityType = 'Entity', subtype = null, description = null, properties = null, firstChunkId = null, confidence = 0.85 }) {
    const cleanName = String(canonicalName || '').trim();
    const normName = normalizeKey(cleanName);
    if (!normName) return null;
    const type = String(entityType || 'Entity').trim() || 'Entity';
    const propsJson = properties ? JSON.stringify(properties) : null;

    const row = this.db.prepare(`
      SELECT * FROM entities WHERE normalized_name = ? AND entity_type = ?
    `).get(normName, type);

    if (row) {
      const targetId = this.resolveEntityId(row.id);
      if (description || propsJson || subtype) {
        const cur = this.db.prepare('SELECT * FROM entities WHERE id = ?').get(targetId);
        const newDesc = description && (!cur.description || description.length > cur.description.length)
          ? description : cur.description;
        let newProps = cur.properties_json;
        if (properties && typeof properties === 'object') {
          try {
            const merged = { ...(cur.properties_json ? JSON.parse(cur.properties_json) : {}), ...properties };
            newProps = JSON.stringify(merged);
          } catch {
            newProps = propsJson;
          }
        }
        const newSub = cur.subtype || subtype;
        this.db.prepare(`
          UPDATE entities SET description = ?, properties_json = ?, subtype = ? WHERE id = ?
        `).run(...bindArgs([newDesc, newProps, newSub, targetId]));
      }
      return targetId;
    }

    const aliasHit = this.db.prepare(`
      SELECT e.id
      FROM entity_aliases a
      JOIN entities e ON e.id = a.entity_id
      WHERE a.normalized_alias = ? AND e.entity_type = ?
      LIMIT 1
    `).get(normName, type);
    if (aliasHit) {
      return this.resolveEntityId(aliasHit.id);
    }

    const res = this.db.prepare(`
      INSERT INTO entities (canonical_name, normalized_name, entity_type, subtype, description, properties_json, first_chunk_id, confidence)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([cleanName, normName, type, subtype, description, propsJson, firstChunkId, confidence]));
    return Number(res.lastInsertRowid);
  }

  resolveEntityId(entityId) {
    let cur = entityId;
    const seen = new Set();
    while (cur != null && !seen.has(cur)) {
      seen.add(cur);
      const row = this.db.prepare('SELECT merged_into_id FROM entities WHERE id = ?').get(cur);
      if (!row || row.merged_into_id == null) return cur;
      cur = row.merged_into_id;
    }
    return entityId;
  }

  addAlias({ entityId, alias, aliasKind = 'alias', contextSectionId = null, chunkId = null, evidenceQuote = null }) {
    const clean = String(alias || '').trim();
    const norm = normalizeKey(clean);
    if (!norm || !entityId) return;
    const kind = String(aliasKind || 'alias').trim().toLowerCase() || 'alias';
    this.db.prepare(`
      INSERT OR IGNORE INTO entity_aliases (entity_id, alias, normalized_alias, alias_kind, context_section_id, chunk_id, evidence_quote)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([entityId, clean, norm, kind, contextSectionId, chunkId, evidenceQuote]));
  }

  addProvenance({ recordTable, recordId, chunkId, sectionId, quote, verifiedInChunk, startLine, endLine }) {
    if (!quote) return null;
    const res = this.db.prepare(`
      INSERT INTO provenance (record_table, record_id, chunk_id, section_id, quote, verified_in_chunk, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([recordTable, recordId, chunkId, sectionId, quote, !!verifiedInChunk, startLine, endLine]));
    const id = Number(res.lastInsertRowid);
    this.db.prepare(`
      INSERT INTO provenance_fts (provenance_id, record_table, record_id, quote) VALUES (?, ?, ?, ?)
    `).run(id, recordTable, recordId, quote);
    return id;
  }

  mergeEntities({ runId = null, sourceId, targetId, reason, similarityScore = 0 }) {
    const src = this.resolveEntityId(sourceId);
    const tgt = this.resolveEntityId(targetId);
    if (src === tgt) return { merged: false };

    return this.withTransaction(() => {
      const srcRow = this.db.prepare('SELECT * FROM entities WHERE id = ?').get(src);
      const tgtRow = this.db.prepare('SELECT * FROM entities WHERE id = ?').get(tgt);
      if (!srcRow || !tgtRow) return { merged: false };

      this.addAlias({
        entityId: tgt,
        alias: srcRow.canonical_name,
        aliasKind: 'merged_variant',
        chunkId: srcRow.first_chunk_id,
        evidenceQuote: `Merged from entity #${src} (${reason})`,
      });

      const srcAliases = this.db.prepare('SELECT * FROM entity_aliases WHERE entity_id = ?').all(src);
      const insAlias = this.db.prepare(`
        INSERT OR IGNORE INTO entity_aliases (entity_id, alias, normalized_alias, alias_kind, context_section_id, chunk_id, evidence_quote)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const a of srcAliases) {
        insAlias.run(...bindArgs([tgt, a.alias, a.normalized_alias, a.alias_kind, a.context_section_id, a.chunk_id, a.evidence_quote]));
      }

      this.db.prepare('UPDATE entity_attributes SET entity_id = ? WHERE entity_id = ?').run(tgt, src);
      this.db.prepare('UPDATE relations SET subject_id = ? WHERE subject_id = ?').run(tgt, src);
      this.db.prepare('UPDATE relations SET object_id = ? WHERE object_id = ?').run(tgt, src);
      this.db.prepare('UPDATE events SET location_entity_id = ? WHERE location_entity_id = ?').run(tgt, src);
      this.db.prepare('UPDATE event_arguments SET entity_id = ? WHERE entity_id = ?').run(tgt, src);

      const mergedDesc = safeTruncate([tgtRow.description, srcRow.description]
        .filter(Boolean)
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .join(' | '), 1200) || null;
      let mergedProps = tgtRow.properties_json || srcRow.properties_json || null;
      if (tgtRow.properties_json && srcRow.properties_json) {
        try {
          mergedProps = JSON.stringify({ ...JSON.parse(srcRow.properties_json), ...JSON.parse(tgtRow.properties_json) });
        } catch {
          mergedProps = tgtRow.properties_json;
        }
      }

      this.db.prepare('UPDATE entities SET description = ?, properties_json = ? WHERE id = ?')
        .run(...bindArgs([mergedDesc, mergedProps, tgt]));
      this.db.prepare('UPDATE entities SET merged_into_id = ? WHERE id = ?').run(tgt, src);
      this.db.prepare(`
        INSERT INTO entity_merges (run_id, source_entity_id, target_entity_id, reason, similarity_score)
        VALUES (?, ?, ?, ?, ?)
      `).run(...bindArgs([runId, src, tgt, reason, similarityScore]));

      this.db.prepare(`
        DELETE FROM relations
        WHERE subject_id = object_id AND predicate IN ('alias_of', 'same_as')
      `).run();

      return { merged: true, sourceId: src, targetId: tgt };
    });
  }

  rebuildEntityAndEventFts() {
    this.withTransaction(() => {
      this.db.exec('DELETE FROM entities_fts;');
      const entities = this.db.prepare(`
        SELECT e.id, e.canonical_name, e.entity_type, e.description,
               GROUP_CONCAT(a.alias, ' | ') AS aliases
        FROM entities e
        LEFT JOIN entity_aliases a ON a.entity_id = e.id
        WHERE e.merged_into_id IS NULL
        GROUP BY e.id
      `).all();
      const insE = this.db.prepare(`
        INSERT INTO entities_fts (entity_id, canonical_name, entity_type, aliases, description)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const e of entities) {
        insE.run(e.id, e.canonical_name, e.entity_type, e.aliases || '', e.description || '');
      }

      this.db.exec('DELETE FROM events_fts;');
      const events = this.db.prepare(`
        SELECT id, event_type, title, summary, location_text, outcome FROM events
      `).all();
      const insEv = this.db.prepare(`
        INSERT INTO events_fts (event_id, event_type, title, summary, location_text, outcome)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const ev of events) {
        insEv.run(ev.id, ev.event_type, ev.title, ev.summary || '', ev.location_text || '', ev.outcome || '');
      }
    });
  }

  getTopEntityRoster(limit = 80) {
    return this.db.prepare(`
      SELECT e.id, e.canonical_name, e.entity_type,
             GROUP_CONCAT(DISTINCT a.alias) AS aliases,
             (
               (SELECT COUNT(*) FROM relations r WHERE r.subject_id = e.id OR r.object_id = e.id) +
               (SELECT COUNT(*) FROM event_arguments ea WHERE ea.entity_id = e.id)
             ) AS degree
      FROM entities e
      LEFT JOIN entity_aliases a ON a.entity_id = e.id
      WHERE e.merged_into_id IS NULL
      GROUP BY e.id
      ORDER BY degree DESC, e.id ASC
      LIMIT ?
    `).all(limit);
  }

  getControllabilitySummary(runId = null) {
    const where = runId ? 'WHERE run_id = ?' : '';
    const params = runId ? [runId] : [];
    const rows = this.db.prepare(`
      SELECT stage, module,
             COUNT(*) AS attempts,
             SUM(parse_ok) AS parse_ok,
             SUM(contract_ok) AS contract_ok,
             SUM(fallback_used) AS fallbacks,
             SUM(prompt_tokens) AS prompt_tokens,
             SUM(cached_tokens) AS cached_tokens,
             SUM(completion_tokens) AS completion_tokens,
             ROUND(AVG(latency_ms), 1) AS avg_latency_ms
      FROM llm_attempts
      ${where}
      GROUP BY stage, module
      ORDER BY stage, module
    `).all(...params);
    return rows.map((r) => ({
      ...r,
      parse_success_rate: r.attempts ? Number((r.parse_ok / r.attempts).toFixed(4)) : 0,
      contract_success_rate: r.attempts ? Number((r.contract_ok / r.attempts).toFixed(4)) : 0,
      fallback_rate: r.attempts ? Number((r.fallbacks / r.attempts).toFixed(4)) : 0,
      cache_hit_rate: r.prompt_tokens ? Number((r.cached_tokens / r.prompt_tokens).toFixed(4)) : 0,
    }));
  }
}
