import { DatabaseSync } from 'node:sqlite';
import { normalizeKey } from '../db/store.js';

/**
 * Deterministic SQLite + FTS5 + recursive-CTE query engine for Ontomatron.
 */

function escapeFtsQuery(raw) {
  const tokens = String(raw ?? '')
    .replace(/["'()*:^~]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"`).join(' ');
}

export class QueryEngine {
  constructor(store) {
    this.store = store;
    this.db = store.db;
  }

  getStats() {
    const doc = this.store.getLatestDocument();
    const count = (sql, ...args) => this.db.prepare(sql).get(...args)?.c || 0;
    const chunkStatuses = this.db.prepare(`
      SELECT status, COUNT(*) AS count FROM chunks GROUP BY status
    `).all();
    const provTotal = count('SELECT COUNT(*) AS c FROM provenance');
    const provVerified = count('SELECT COUNT(*) AS c FROM provenance WHERE verified_in_chunk = 1');

    const activeOnt = this.store.getActiveOntology();
    const schemaCounts = activeOnt ? {
      version_name: activeOnt.version_name,
      stage: activeOnt.stage,
      entity_types: (activeOnt.schema.entity_types || []).length,
      relation_types: (activeOnt.schema.relation_types || []).length,
      event_types: (activeOnt.schema.event_types || []).length,
    } : null;

    return {
      document: doc ? {
        id: doc.id,
        title: doc.title,
        author: doc.author,
        setting_note: doc.setting_note,
        time_note: doc.time_note,
        total_lines: doc.total_lines,
        total_words: doc.total_words,
      } : null,
      chapters: count('SELECT COUNT(*) AS c FROM chapters'),
      chunks: count('SELECT COUNT(*) AS c FROM chunks'),
      chunk_statuses: Object.fromEntries(chunkStatuses.map((r) => [r.status, r.count])),
      active_entities: count('SELECT COUNT(*) AS c FROM entities WHERE merged_into_id IS NULL'),
      total_entities_including_merged: count('SELECT COUNT(*) AS c FROM entities'),
      entity_aliases: count('SELECT COUNT(*) AS c FROM entity_aliases'),
      entity_merges: count('SELECT COUNT(*) AS c FROM entity_merges'),
      attributes: count('SELECT COUNT(*) AS c FROM entity_attributes'),
      relations: count('SELECT COUNT(*) AS c FROM relations'),
      events: count('SELECT COUNT(*) AS c FROM events'),
      event_arguments: count('SELECT COUNT(*) AS c FROM event_arguments'),
      ledger_entries: count('SELECT COUNT(*) AS c FROM ledger_entries'),
      provenance_total: provTotal,
      provenance_verified: provVerified,
      provenance_verify_rate: provTotal ? Number((provVerified / provTotal).toFixed(4)) : 0,
      ontology: schemaCounts,
      fusion_logs: count('SELECT COUNT(*) AS c FROM ontology_fusion_logs'),
      controllability: this.store.getControllabilitySummary(),
    };
  }

  listEntities({ type = null, q = null, limit = 50 } = {}) {
    const clauses = ['e.merged_into_id IS NULL'];
    const params = [];
    if (type) {
      clauses.push('LOWER(e.entity_type) = LOWER(?)');
      params.push(type);
    }
    if (q) {
      const like = `%${String(q).toLowerCase()}%`;
      clauses.push(`(LOWER(e.canonical_name) LIKE ? OR EXISTS (
        SELECT 1 FROM entity_aliases a WHERE a.entity_id = e.id AND LOWER(a.alias) LIKE ?
      ))`);
      params.push(like, like);
    }
    params.push(Math.min(200, Math.max(1, Number(limit) || 50)));
    return this.db.prepare(`
      SELECT e.id, e.canonical_name, e.entity_type, e.subtype, e.legal_status, e.description,
             GROUP_CONCAT(DISTINCT a.alias) AS aliases,
             (SELECT COUNT(*) FROM relations r WHERE r.subject_id = e.id OR r.object_id = e.id) AS relation_count,
             (SELECT COUNT(*) FROM event_arguments ea WHERE ea.entity_id = e.id) AS event_count
      FROM entities e
      LEFT JOIN entity_aliases a ON a.entity_id = e.id
      WHERE ${clauses.join(' AND ')}
      GROUP BY e.id
      ORDER BY (relation_count + event_count) DESC, e.canonical_name ASC
      LIMIT ?
    `).all(...params);
  }

  findEntity(nameOrId) {
    if (nameOrId === null || nameOrId === undefined) return null;
    if (/^\d+$/.test(String(nameOrId).trim())) {
      const id = this.store.resolveEntityId(Number(nameOrId));
      return this.db.prepare('SELECT * FROM entities WHERE id = ?').get(id) || null;
    }
    const norm = normalizeKey(nameOrId);
    // Exact canonical name
    let row = this.db.prepare(`
      SELECT * FROM entities WHERE normalized_name = ? AND merged_into_id IS NULL LIMIT 1
    `).get(norm);
    if (row) return row;

    // Exact alias
    row = this.db.prepare(`
      SELECT e.* FROM entity_aliases a
      JOIN entities e ON e.id = a.entity_id
      WHERE a.normalized_alias = ? AND e.merged_into_id IS NULL
      LIMIT 1
    `).get(norm);
    if (row) return row;

    // Fuzzy substring match (prefer highest degree)
    const like = `%${norm}%`;
    row = this.db.prepare(`
      SELECT e.*,
        (SELECT COUNT(*) FROM relations r WHERE r.subject_id = e.id OR r.object_id = e.id) +
        (SELECT COUNT(*) FROM event_arguments ea WHERE ea.entity_id = e.id) AS deg
      FROM entities e
      WHERE e.merged_into_id IS NULL AND (e.normalized_name LIKE ? OR EXISTS (
        SELECT 1 FROM entity_aliases a WHERE a.entity_id = e.id AND a.normalized_alias LIKE ?
      ))
      ORDER BY deg DESC, LENGTH(e.canonical_name) ASC
      LIMIT 1
    `).get(like, like);
    return row || null;
  }

  getDossier(nameOrId) {
    const entity = this.findEntity(nameOrId);
    if (!entity) return null;

    const aliases = this.db.prepare(`
      SELECT a.alias, a.alias_kind, a.evidence_quote, ch.label AS chapter_label
      FROM entity_aliases a
      LEFT JOIN chapters ch ON ch.id = a.context_chapter_id
      WHERE a.entity_id = ?
      ORDER BY a.alias_kind, a.alias
    `).all(entity.id);

    const attributes = this.db.prepare(`
      SELECT ea.attr_key, ea.attr_value, ea.unit_or_currency, ea.numeric_value,
             ea.time_ref, ea.epistemic_status, ea.evidence_quote, ea.start_line, ea.end_line,
             ch.label AS chapter_label
      FROM entity_attributes ea
      LEFT JOIN chapters ch ON ch.id = ea.chapter_id
      WHERE ea.entity_id = ?
      ORDER BY ch.chapter_index, ea.id
    `).all(entity.id);

    const outgoing = this.db.prepare(`
      SELECT r.id, r.predicate, r.object_id, o.canonical_name AS object_name, o.entity_type AS object_type,
             r.object_literal, r.time_ref, r.epistemic_status, r.evidence_quote, r.start_line, r.end_line,
             ch.label AS chapter_label
      FROM relations r
      LEFT JOIN entities o ON o.id = r.object_id
      LEFT JOIN chapters ch ON ch.id = r.chapter_id
      WHERE r.subject_id = ?
      ORDER BY ch.chapter_index, r.id
      LIMIT 120
    `).all(entity.id);

    const incoming = this.db.prepare(`
      SELECT r.id, r.predicate, r.subject_id, s.canonical_name AS subject_name, s.entity_type AS subject_type,
             r.time_ref, r.epistemic_status, r.evidence_quote, r.start_line, r.end_line,
             ch.label AS chapter_label
      FROM relations r
      JOIN entities s ON s.id = r.subject_id
      LEFT JOIN chapters ch ON ch.id = r.chapter_id
      WHERE r.object_id = ?
      ORDER BY ch.chapter_index, r.id
      LIMIT 120
    `).all(entity.id);

    const events = this.db.prepare(`
      SELECT ev.id, ev.event_type, ev.title, ev.summary, ev.location_text, ev.time_expression,
             ev.epistemic_status, ev.outcome, ev.evidence_quote, ev.start_line, ev.end_line,
             ea.role, ch.label AS chapter_label
      FROM event_arguments ea
      JOIN events ev ON ev.id = ea.event_id
      LEFT JOIN chapters ch ON ch.id = ev.chapter_id
      WHERE ea.entity_id = ?
      ORDER BY ev.time_order_index ASC
      LIMIT 100
    `).all(entity.id);

    const ledger = this.db.prepare(`
      SELECT l.id, l.entry_type, l.amount, l.currency, l.description,
             l.time_ref, l.epistemic_status, l.evidence_quote, l.start_line, l.end_line,
             ch.label AS chapter_label,
             p.canonical_name AS payer_name, py.canonical_name AS payee_name,
             h.canonical_name AS holder_name, sb.canonical_name AS subject_name
      FROM ledger_entries l
      LEFT JOIN chapters ch ON ch.id = l.chapter_id
      LEFT JOIN entities p ON p.id = l.payer_entity_id
      LEFT JOIN entities py ON py.id = l.payee_entity_id
      LEFT JOIN entities h ON h.id = l.holder_entity_id
      LEFT JOIN entities sb ON sb.id = l.subject_entity_id
      WHERE l.payer_entity_id = ? OR l.payee_entity_id = ? OR l.holder_entity_id = ? OR l.subject_entity_id = ?
      ORDER BY ch.chapter_index, l.id
    `).all(entity.id, entity.id, entity.id, entity.id);

    return { entity, aliases, attributes, outgoing_relations: outgoing, incoming_relations: incoming, events, ledger };
  }

  getTimeline({ chapter = null, entity = null, eventType = null, q = null, limit = 80 } = {}) {
    const clauses = ['1=1'];
    const params = [];
    if (chapter !== null && chapter !== undefined && chapter !== '') {
      if (/^\d+$/.test(String(chapter))) {
        clauses.push('ch.chapter_index = ?');
        params.push(Number(chapter));
      } else {
        clauses.push('UPPER(ch.label) LIKE ?');
        params.push(`%${String(chapter).toUpperCase()}%`);
      }
    }
    if (eventType) {
      clauses.push('LOWER(ev.event_type) LIKE ?');
      params.push(`%${String(eventType).toLowerCase()}%`);
    }
    if (entity) {
      const ent = this.findEntity(entity);
      if (ent) {
        clauses.push('(ev.location_entity_id = ? OR EXISTS (SELECT 1 FROM event_arguments ea WHERE ea.event_id = ev.id AND ea.entity_id = ?))');
        params.push(ent.id, ent.id);
      } else {
        return [];
      }
    }
    if (q) {
      const like = `%${String(q).toLowerCase()}%`;
      clauses.push('(LOWER(ev.title) LIKE ? OR LOWER(COALESCE(ev.summary, \'\')) LIKE ? OR LOWER(COALESCE(ev.evidence_quote, \'\')) LIKE ?)');
      params.push(like, like, like);
    }
    params.push(Math.min(300, Math.max(1, Number(limit) || 80)));

    const rows = this.db.prepare(`
      SELECT ev.*, ch.chapter_index, ch.label AS chapter_label
      FROM events ev
      LEFT JOIN chapters ch ON ch.id = ev.chapter_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY ev.time_order_index ASC, ev.id ASC
      LIMIT ?
    `).all(...params);

    const argStmt = this.db.prepare(`
      SELECT ea.role, e.canonical_name AS entity_name, ea.literal_value
      FROM event_arguments ea
      LEFT JOIN entities e ON e.id = ea.entity_id
      WHERE ea.event_id = ?
    `);
    return rows.map((r) => ({ ...r, arguments: argStmt.all(r.id) }));
  }

  getLedger({ entryType = null, entity = null, limit = 150 } = {}) {
    const clauses = ['1=1'];
    const params = [];
    if (entryType) {
      clauses.push('LOWER(l.entry_type) = LOWER(?)');
      params.push(entryType);
    }
    if (entity) {
      const ent = this.findEntity(entity);
      if (ent) {
        clauses.push('(l.payer_entity_id = ? OR l.payee_entity_id = ? OR l.holder_entity_id = ? OR l.subject_entity_id = ? OR l.location_entity_id = ?)');
        params.push(ent.id, ent.id, ent.id, ent.id, ent.id);
      } else {
        return [];
      }
    }
    params.push(Math.min(300, Math.max(1, Number(limit) || 150)));
    return this.db.prepare(`
      SELECT l.id, l.entry_type, l.amount, l.currency, l.description,
             l.time_ref, l.epistemic_status, l.evidence_quote, l.start_line, l.end_line,
             ch.chapter_index, ch.label AS chapter_label,
             p.canonical_name AS payer, py.canonical_name AS payee,
             h.canonical_name AS holder, sb.canonical_name AS subject,
             loc.canonical_name AS location
      FROM ledger_entries l
      LEFT JOIN chapters ch ON ch.id = l.chapter_id
      LEFT JOIN entities p ON p.id = l.payer_entity_id
      LEFT JOIN entities py ON py.id = l.payee_entity_id
      LEFT JOIN entities h ON h.id = l.holder_entity_id
      LEFT JOIN entities sb ON sb.id = l.subject_entity_id
      LEFT JOIN entities loc ON loc.id = l.location_entity_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY ch.chapter_index ASC, l.id ASC
      LIMIT ?
    `).all(...params);
  }

  getGazetteer({ q = null, limit = 100 } = {}) {
    const clauses = [`e.merged_into_id IS NULL`, `e.entity_type IN ('Place', 'VesselOrVehicle')`];
    const params = [];
    if (q) {
      clauses.push('LOWER(e.canonical_name) LIKE ?');
      params.push(`%${String(q).toLowerCase()}%`);
    }
    params.push(Math.min(200, Math.max(1, Number(limit) || 100)));
    return this.db.prepare(`
      SELECT e.id, e.canonical_name, e.entity_type, e.description,
             (SELECT COUNT(*) FROM events ev WHERE ev.location_entity_id = e.id) AS event_count,
             (SELECT GROUP_CONCAT(DISTINCT o.canonical_name)
              FROM relations r JOIN entities o ON o.id = r.object_id
              WHERE r.subject_id = e.id AND r.predicate IN ('located_in', 'upstream_of', 'downstream_of')) AS spatial_links
      FROM entities e
      WHERE ${clauses.join(' AND ')}
      ORDER BY event_count DESC, e.canonical_name ASC
      LIMIT ?
    `).all(...params);
  }

  findShortestPath(fromName, toName, maxDepth = 5) {
    const src = this.findEntity(fromName);
    const dst = this.findEntity(toName);
    if (!src || !dst) {
      return { found: false, reason: 'Entity not found', from: src, to: dst, steps: [] };
    }
    if (src.id === dst.id) {
      return { found: true, from: src.canonical_name, to: dst.canonical_name, hops: 0, steps: [] };
    }

    // Build undirected graph from relations + shared-event co-participation
    const adj = new Map();
    const pushEdge = (a, b, edge) => {
      if (a === b) return;
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a).push({ to: b, ...edge });
    };

    const rels = this.db.prepare(`
      SELECT r.subject_id, r.object_id, r.predicate, r.start_line, r.end_line, ch.label AS chapter_label
      FROM relations r
      LEFT JOIN chapters ch ON ch.id = r.chapter_id
      WHERE r.object_id IS NOT NULL
    `).all();
    for (const r of rels) {
      pushEdge(r.subject_id, r.object_id, { via: r.predicate, dir: '->', chapter: r.chapter_label, line: r.start_line });
      pushEdge(r.object_id, r.subject_id, { via: r.predicate, dir: '<-', chapter: r.chapter_label, line: r.start_line });
    }

    // Recursive-style BFS in JS using clean loaded edges (avoids exponential CTE fan-out on dense books)
    const queue = [{ id: src.id, depth: 0 }];
    const parent = new Map();
    parent.set(src.id, null);

    let found = false;
    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur.depth >= maxDepth) continue;
      for (const edge of adj.get(cur.id) || []) {
        if (!parent.has(edge.to)) {
          parent.set(edge.to, { from: cur.id, ...edge });
          if (edge.to === dst.id) {
            found = true;
            break;
          }
          queue.push({ id: edge.to, depth: cur.depth + 1 });
        }
      }
      if (found) break;
    }

    if (!found) {
      return { found: false, from: src.canonical_name, to: dst.canonical_name, maxDepth, steps: [] };
    }

    const nameStmt = this.db.prepare('SELECT id, canonical_name, entity_type FROM entities WHERE id = ?');
    const steps = [];
    let curId = dst.id;
    while (parent.get(curId)) {
      const p = parent.get(curId);
      const fromEnt = nameStmt.get(p.from);
      const toEnt = nameStmt.get(curId);
      steps.push({
        from: fromEnt?.canonical_name || `#${p.from}`,
        relation: `${p.dir} ${p.via}`,
        to: toEnt?.canonical_name || `#${curId}`,
        chapter: p.chapter,
        line: p.line,
      });
      curId = p.from;
    }
    steps.reverse();
    return { found: true, from: src.canonical_name, to: dst.canonical_name, hops: steps.length, steps };
  }

  searchAll(query, limit = 15) {
    const fts = escapeFtsQuery(query);
    if (!fts) return { entities: [], events: [], chunks: [], quotes: [] };
    const cap = Math.min(50, Math.max(1, Number(limit) || 15));

    const safeAll = (sql, ...args) => {
      try {
        return this.db.prepare(sql).all(...args);
      } catch {
        return [];
      }
    };

    const entities = safeAll(`
      SELECT e.id, e.canonical_name, e.entity_type, e.description
      FROM entities_fts f
      JOIN entities e ON e.id = f.entity_id
      WHERE entities_fts MATCH ? AND e.merged_into_id IS NULL
      LIMIT ?
    `, fts, cap);

    const events = safeAll(`
      SELECT ev.id, ev.event_type, ev.title, ev.summary, ev.location_text, ev.epistemic_status,
             ev.start_line, ev.end_line, ch.label AS chapter_label
      FROM events_fts f
      JOIN events ev ON ev.id = f.event_id
      LEFT JOIN chapters ch ON ch.id = ev.chapter_id
      WHERE events_fts MATCH ?
      LIMIT ?
    `, fts, cap);

    const chunks = safeAll(`
      SELECT ck.id, ck.chunk_key, ch.label AS chapter_label, ck.start_line, ck.end_line,
             snippet(chunks_fts, 2, '[', ']', '...', 24) AS snippet
      FROM chunks_fts f
      JOIN chunks ck ON ck.id = f.chunk_id
      JOIN chapters ch ON ch.id = ck.chapter_id
      WHERE chunks_fts MATCH ?
      LIMIT ?
    `, fts, cap);

    const quotes = safeAll(`
      SELECT p.record_table, p.record_id, p.quote, p.start_line, p.end_line, p.verified_in_chunk,
             ch.label AS chapter_label
      FROM provenance_fts f
      JOIN provenance p ON p.id = f.provenance_id
      LEFT JOIN chapters ch ON ch.id = p.chapter_id
      WHERE provenance_fts MATCH ?
      LIMIT ?
    `, fts, cap);

    return { entities, events, chunks, quotes };
  }

  runReadOnlySql(sql, maxRows = 60) {
    const trimmed = String(sql || '').trim().replace(/;+\s*$/, '');
    if (!/^(?:SELECT|WITH)\b/i.test(trimmed)) {
      throw new Error('Only read-only SELECT / WITH queries are permitted.');
    }
    if (/;\s*\S/.test(trimmed)) {
      throw new Error('Multiple SQL statements are not permitted.');
    }
    if (/\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|ATTACH|DETACH|PRAGMA|VACUUM|REPLACE)\b/i.test(trimmed)) {
      throw new Error('Mutating or administrative SQL keywords are not permitted.');
    }

    const useRoConn = this.store.dbPath && this.store.dbPath !== ':memory:';
    const roDb = useRoConn ? new DatabaseSync(this.store.dbPath, { readOnly: true }) : this.db;
    try {
      const rows = roDb.prepare(trimmed).all();
      return {
        row_count: rows.length,
        truncated: rows.length > maxRows,
        rows: rows.slice(0, maxRows),
      };
    } finally {
      if (useRoConn) roDb.close();
    }
  }
}
