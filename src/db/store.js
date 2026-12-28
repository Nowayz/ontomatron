import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL_PATH = path.join(__dirname, 'schema.sql');

export function normalizeKey(str) {
  return String(str ?? '')
    .toLowerCase()
    .replace(/[\u2018\u2019'`]/g, "'")
    .replace(/[\u201C\u201D"]/g, '')
    .replace(/[_\-\/]+/g, ' ')
    .replace(/[^a-z0-9\s']/g, ' ')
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
    const existing = this.db.prepare('SELECT id FROM documents WHERE file_path = ?').get(doc.filePath);
    if (existing) {
      this.db.prepare(`
        UPDATE documents
        SET title = ?, author = ?, setting_note = ?, time_note = ?, total_lines = ?, total_words = ?, sha256 = ?, ingested_at = datetime('now')
        WHERE id = ?
      `).run(...bindArgs([
        doc.title, doc.author, doc.settingNote, doc.timeNote,
        doc.totalLines, doc.totalWords, doc.sha256, existing.id,
      ]));
      return existing.id;
    }
    const res = this.db.prepare(`
      INSERT INTO documents (file_path, title, author, setting_note, time_note, total_lines, total_words, sha256)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([
      doc.filePath, doc.title, doc.author, doc.settingNote, doc.timeNote,
      doc.totalLines, doc.totalWords, doc.sha256,
    ]));
    return Number(res.lastInsertRowid);
  }

  getLatestDocument() {
    return this.db.prepare('SELECT * FROM documents ORDER BY id DESC LIMIT 1').get() || null;
  }

  storeChaptersAndChunks(documentId, chapters, chunks) {
    return this.withTransaction(() => {
      const existingChunkCount = this.db.prepare('SELECT COUNT(*) AS c FROM chunks WHERE document_id = ?').get(documentId).c;
      if (existingChunkCount > 0) {
        // Idempotent: ensure chapter metadata stays intact without wiping extraction progress
        return { insertedChapters: 0, insertedChunks: 0, reused: true };
      }
      const insertChapter = this.db.prepare(`
        INSERT INTO chapters (document_id, chapter_index, label, title, start_line, end_line, start_char, end_char, word_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const chapterIdByIndex = new Map();
      for (const ch of chapters) {
        const res = insertChapter.run(...bindArgs([
          documentId, ch.chapterIndex, ch.label, ch.title,
          ch.startLine, ch.endLine, ch.startChar, ch.endChar, ch.wordCount,
        ]));
        chapterIdByIndex.set(ch.chapterIndex, Number(res.lastInsertRowid));
      }

      const insertChunk = this.db.prepare(`
        INSERT INTO chunks (document_id, chapter_id, chunk_index, chunk_key, start_line, end_line, start_char, end_char, word_count, sha256, text, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
      `);
      const insertChunkFts = this.db.prepare(`
        INSERT INTO chunks_fts (chunk_id, chapter_label, text) VALUES (?, ?, ?)
      `);
      for (const ck of chunks) {
        const chapterId = chapterIdByIndex.get(ck.chapterIndex);
        const res = insertChunk.run(...bindArgs([
          documentId, chapterId, ck.chunkIndex, ck.chunkKey,
          ck.startLine, ck.endLine, ck.startChar, ck.endChar,
          ck.wordCount, ck.sha256, ck.text,
        ]));
        insertChunkFts.run(Number(res.lastInsertRowid), ck.chapterLabel, ck.text);
      }
      return { insertedChapters: chapters.length, insertedChunks: chunks.length, reused: false };
    });
  }

  getChunks(documentId, { status = null, maxChapterIndex = null, onlyChapterIndex = null } = {}) {
    const clauses = ['ck.document_id = ?'];
    const params = [documentId];
    if (status) {
      clauses.push('ck.status = ?');
      params.push(status);
    }
    if (maxChapterIndex !== null && maxChapterIndex !== undefined) {
      clauses.push('ch.chapter_index <= ?');
      params.push(maxChapterIndex);
    }
    if (onlyChapterIndex !== null && onlyChapterIndex !== undefined) {
      clauses.push('ch.chapter_index = ?');
      params.push(onlyChapterIndex);
    }
    return this.db.prepare(`
      SELECT ck.*, ch.chapter_index, ch.label AS chapter_label, ch.title AS chapter_title
      FROM chunks ck
      JOIN chapters ch ON ch.id = ck.chapter_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY ck.chunk_index ASC
    `).all(...params);
  }

  getChapters(documentId) {
    return this.db.prepare(`
      SELECT * FROM chapters WHERE document_id = ? ORDER BY chapter_index ASC
    `).all(documentId);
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
      a.rawOutput ? String(a.rawOutput).slice(0, 60_000) : null,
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
    return {
      ...row,
      schema: JSON.parse(row.schema_json),
    };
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
  upsertEntity({ canonicalName, entityType, subtype = null, description = null, legalStatus = null, firstChunkId = null, confidence = 0.85 }) {
    const cleanName = String(canonicalName || '').trim();
    const normName = normalizeKey(cleanName);
    if (!normName) return null;
    const type = String(entityType || 'Person').trim() || 'Person';

    // Exact match (follow merge pointer if already merged)
    let row = this.db.prepare(`
      SELECT * FROM entities WHERE normalized_name = ? AND entity_type = ?
    `).get(normName, type);

    if (row) {
      const targetId = this.resolveEntityId(row.id);
      if (description || legalStatus || subtype) {
        const cur = this.db.prepare('SELECT * FROM entities WHERE id = ?').get(targetId);
        const newDesc = description && (!cur.description || description.length > cur.description.length)
          ? description : cur.description;
        const newLegal = legalStatus && (!cur.legal_status || legalStatus.length > cur.legal_status.length)
          ? legalStatus : cur.legal_status;
        const newSub = cur.subtype || subtype;
        this.db.prepare(`
          UPDATE entities SET description = ?, legal_status = ?, subtype = ? WHERE id = ?
        `).run(...bindArgs([newDesc, newLegal, newSub, targetId]));
      }
      return targetId;
    }

    // Check alias table for exact alias match of same type
    const aliasHit = this.db.prepare(`
      SELECT e.id, e.merged_into_id
      FROM entity_aliases a
      JOIN entities e ON e.id = a.entity_id
      WHERE a.normalized_alias = ? AND e.entity_type = ? AND a.alias_kind IN ('nickname', 'spelling_variant', 'title')
      LIMIT 1
    `).get(normName, type);
    if (aliasHit) {
      return this.resolveEntityId(aliasHit.id);
    }

    const res = this.db.prepare(`
      INSERT INTO entities (canonical_name, normalized_name, entity_type, subtype, description, legal_status, first_chunk_id, confidence)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([cleanName, normName, type, subtype, description, legalStatus, firstChunkId, confidence]));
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

  addAlias({ entityId, alias, aliasKind = 'nickname', contextChapterId = null, chunkId = null, evidenceQuote = null }) {
    const clean = String(alias || '').trim();
    const norm = normalizeKey(clean);
    if (!norm || !entityId) return;
    const allowedKinds = new Set(['nickname', 'title', 'disguise', 'false_identity', 'spelling_variant', 'descriptor']);
    const kind = allowedKinds.has(aliasKind) ? aliasKind : 'nickname';
    this.db.prepare(`
      INSERT OR IGNORE INTO entity_aliases (entity_id, alias, normalized_alias, alias_kind, context_chapter_id, chunk_id, evidence_quote)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([entityId, clean, norm, kind, contextChapterId, chunkId, evidenceQuote]));
  }

  addProvenance({ recordTable, recordId, chunkId, chapterId, quote, verifiedInChunk, startLine, endLine }) {
    if (!quote) return null;
    const res = this.db.prepare(`
      INSERT INTO provenance (record_table, record_id, chunk_id, chapter_id, quote, verified_in_chunk, start_line, end_line)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...bindArgs([recordTable, recordId, chunkId, chapterId, quote, !!verifiedInChunk, startLine, endLine]));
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

      // Move source canonical name onto target as alias
      this.addAlias({
        entityId: tgt,
        alias: srcRow.canonical_name,
        aliasKind: 'spelling_variant',
        chunkId: srcRow.first_chunk_id,
        evidenceQuote: `Merged from entity #${src} (${reason})`,
      });

      // Copy aliases safely (IGNORE duplicates on UNIQUE constraint)
      const srcAliases = this.db.prepare('SELECT * FROM entity_aliases WHERE entity_id = ?').all(src);
      const insAlias = this.db.prepare(`
        INSERT OR IGNORE INTO entity_aliases (entity_id, alias, normalized_alias, alias_kind, context_chapter_id, chunk_id, evidence_quote)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const a of srcAliases) {
        insAlias.run(...bindArgs([tgt, a.alias, a.normalized_alias, a.alias_kind, a.context_chapter_id, a.chunk_id, a.evidence_quote]));
      }

      // Re-point foreign keys
      this.db.prepare('UPDATE entity_attributes SET entity_id = ? WHERE entity_id = ?').run(tgt, src);
      this.db.prepare('UPDATE relations SET subject_id = ? WHERE subject_id = ?').run(tgt, src);
      this.db.prepare('UPDATE relations SET object_id = ? WHERE object_id = ?').run(tgt, src);
      this.db.prepare('UPDATE events SET location_entity_id = ? WHERE location_entity_id = ?').run(tgt, src);
      this.db.prepare('UPDATE event_arguments SET entity_id = ? WHERE entity_id = ?').run(tgt, src);
      this.db.prepare('UPDATE ledger_entries SET payer_entity_id = ? WHERE payer_entity_id = ?').run(tgt, src);
      this.db.prepare('UPDATE ledger_entries SET payee_entity_id = ? WHERE payee_entity_id = ?').run(tgt, src);
      this.db.prepare('UPDATE ledger_entries SET holder_entity_id = ? WHERE holder_entity_id = ?').run(tgt, src);
      this.db.prepare('UPDATE ledger_entries SET subject_entity_id = ? WHERE subject_entity_id = ?').run(tgt, src);
      this.db.prepare('UPDATE ledger_entries SET location_entity_id = ? WHERE location_entity_id = ?').run(tgt, src);

      // Enrich target metadata if missing
      const mergedDesc = [tgtRow.description, srcRow.description]
        .filter(Boolean)
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .join(' | ')
        .slice(0, 1200) || null;
      const mergedLegal = tgtRow.legal_status || srcRow.legal_status || null;
      this.db.prepare('UPDATE entities SET description = ?, legal_status = ? WHERE id = ?')
        .run(...bindArgs([mergedDesc, mergedLegal, tgt]));

      this.db.prepare('UPDATE entities SET merged_into_id = ? WHERE id = ?').run(tgt, src);
      this.db.prepare(`
        INSERT INTO entity_merges (run_id, source_entity_id, target_entity_id, reason, similarity_score)
        VALUES (?, ?, ?, ?, ?)
      `).run(...bindArgs([runId, src, tgt, reason, similarityScore]));

      // Remove self-loop relations introduced by merge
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
