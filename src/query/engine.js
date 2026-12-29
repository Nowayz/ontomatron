import { DatabaseSync } from 'node:sqlite';
import { normalizeKey } from '../db/store.js';

/**
 * Domain-agnostic SQLite + FTS5 + shortest-path query engine for Ontomatron.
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
    const docs = this.store.listDocuments();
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
      documents: docs.length,
      total_words: docs.reduce((s, d) => s + (d.total_words || 0), 0),
      formats: [...new Set(docs.map((d) => d.format))],
      sections: count('SELECT COUNT(*) AS c FROM sections'),
      chunks: count('SELECT COUNT(*) AS c FROM chunks'),
      chunk_statuses: Object.fromEntries(chunkStatuses.map((r) => [r.status, r.count])),
      structured_mappings: count('SELECT COUNT(*) AS c FROM structured_mappings'),
      active_entities: count('SELECT COUNT(*) AS c FROM entities WHERE merged_into_id IS NULL'),
      total_entities_including_merged: count('SELECT COUNT(*) AS c FROM entities'),
      entity_aliases: count('SELECT COUNT(*) AS c FROM entity_aliases'),
      entity_merges: count('SELECT COUNT(*) AS c FROM entity_merges'),
      attributes: count('SELECT COUNT(*) AS c FROM entity_attributes'),
      relations: count('SELECT COUNT(*) AS c FROM relations'),
      events: count('SELECT COUNT(*) AS c FROM events'),
      event_arguments: count('SELECT COUNT(*) AS c FROM event_arguments'),
      provenance_total: provTotal,
      provenance_verified: provVerified,
      provenance_verify_rate: provTotal ? Number((provVerified / provTotal).toFixed(4)) : 0,
      ontology: schemaCounts,
      fusion_logs: count('SELECT COUNT(*) AS c FROM ontology_fusion_logs'),
      ontology_patches: count('SELECT COUNT(*) AS c FROM ontology_patches'),
      controllability: this.store.getControllabilitySummary(),
    };
  }

  listDocuments() {
    return this.store.listDocuments();
  }

  listSections(documentId = null) {
    return this.store.getSections(documentId);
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
      SELECT e.id, e.canonical_name, e.entity_type, e.subtype, e.description, e.properties_json,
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
    let row = this.db.prepare(`
      SELECT * FROM entities WHERE normalized_name = ? AND merged_into_id IS NULL LIMIT 1
    `).get(norm);
    if (row) return row;

    row = this.db.prepare(`
      SELECT e.* FROM entity_aliases a
      JOIN entities e ON e.id = a.entity_id
      WHERE a.normalized_alias = ? AND e.merged_into_id IS NULL
      LIMIT 1
    `).get(norm);
    if (row) return row;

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
      SELECT a.alias, a.alias_kind, a.evidence_quote, s.label AS section_label
      FROM entity_aliases a
      LEFT JOIN sections s ON s.id = a.context_section_id
      WHERE a.entity_id = ?
      ORDER BY a.alias_kind, a.alias
    `).all(entity.id);

    const attributes = this.db.prepare(`
      SELECT ea.attr_key, ea.attr_value, ea.value_type, ea.numeric_value, ea.unit,
             ea.time_ref, ea.epistemic_status, ea.evidence_quote, ea.start_line, ea.end_line,
             s.label AS section_label
      FROM entity_attributes ea
      LEFT JOIN sections s ON s.id = ea.section_id
      WHERE ea.entity_id = ?
      ORDER BY s.section_index, ea.id
    `).all(entity.id);

    const outgoing = this.db.prepare(`
      SELECT r.id, r.predicate, r.object_id, o.canonical_name AS object_name, o.entity_type AS object_type,
             r.object_literal, r.time_ref, r.epistemic_status, r.evidence_quote, r.start_line, r.end_line,
             s.label AS section_label
      FROM relations r
      LEFT JOIN entities o ON o.id = r.object_id
      LEFT JOIN sections s ON s.id = r.section_id
      WHERE r.subject_id = ?
      ORDER BY s.section_index, r.id
      LIMIT 120
    `).all(entity.id);

    const incoming = this.db.prepare(`
      SELECT r.id, r.predicate, r.subject_id, subj.canonical_name AS subject_name, subj.entity_type AS subject_type,
             r.time_ref, r.epistemic_status, r.evidence_quote, r.start_line, r.end_line,
             s.label AS section_label
      FROM relations r
      JOIN entities subj ON subj.id = r.subject_id
      LEFT JOIN sections s ON s.id = r.section_id
      WHERE r.object_id = ?
      ORDER BY s.section_index, r.id
      LIMIT 120
    `).all(entity.id);

    const events = this.db.prepare(`
      SELECT ev.id, ev.event_type, ev.title, ev.summary, ev.location_text, ev.time_expression,
             ev.epistemic_status, ev.outcome, ev.evidence_quote, ev.start_line, ev.end_line,
             ea.role, s.label AS section_label
      FROM event_arguments ea
      JOIN events ev ON ev.id = ea.event_id
      LEFT JOIN sections s ON s.id = ev.section_id
      WHERE ea.entity_id = ?
      ORDER BY ev.time_order_index ASC
      LIMIT 100
    `).all(entity.id);

    return { entity, aliases, attributes, outgoing_relations: outgoing, incoming_relations: incoming, events };
  }

  queryRelations({ subject = null, predicate = null, object = null, epistemic = null, limit = 100 } = {}) {
    const clauses = ['1=1'];
    const params = [];
    if (subject) {
      const e = this.findEntity(subject);
      if (!e) return [];
      clauses.push('r.subject_id = ?');
      params.push(e.id);
    }
    if (object) {
      const e = this.findEntity(object);
      if (!e) return [];
      clauses.push('r.object_id = ?');
      params.push(e.id);
    }
    if (predicate) {
      clauses.push('LOWER(r.predicate) LIKE ?');
      params.push(`%${String(predicate).toLowerCase()}%`);
    }
    if (epistemic) {
      clauses.push('r.epistemic_status = ?');
      params.push(epistemic);
    }
    params.push(Math.min(300, Math.max(1, Number(limit) || 100)));
    return this.db.prepare(`
      SELECT r.id, subj.canonical_name AS subject, r.predicate, obj.canonical_name AS object,
             r.object_literal, r.time_ref, r.epistemic_status, r.evidence_quote,
             r.start_line, r.end_line, s.label AS section_label
      FROM relations r
      JOIN entities subj ON subj.id = r.subject_id
      LEFT JOIN entities obj ON obj.id = r.object_id
      LEFT JOIN sections s ON s.id = r.section_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY s.section_index ASC, r.id ASC
      LIMIT ?
    `).all(...params);
  }

  queryEvents({ section = null, entity = null, eventType = null, q = null, limit = 80 } = {}) {
    const clauses = ['1=1'];
    const params = [];
    if (section !== null && section !== undefined && section !== '') {
      if (/^\d+$/.test(String(section))) {
        clauses.push('s.section_index = ?');
        params.push(Number(section));
      } else {
        clauses.push('UPPER(s.label) LIKE ?');
        params.push(`%${String(section).toUpperCase()}%`);
      }
    }
    if (eventType) {
      clauses.push('LOWER(ev.event_type) LIKE ?');
      params.push(`%${String(eventType).toLowerCase()}%`);
    }
    if (entity) {
      const ent = this.findEntity(entity);
      if (!ent) return [];
      clauses.push('(ev.location_entity_id = ? OR EXISTS (SELECT 1 FROM event_arguments ea WHERE ea.event_id = ev.id AND ea.entity_id = ?))');
      params.push(ent.id, ent.id);
    }
    if (q) {
      const like = `%${String(q).toLowerCase()}%`;
      clauses.push('(LOWER(ev.title) LIKE ? OR LOWER(COALESCE(ev.summary, \'\')) LIKE ? OR LOWER(COALESCE(ev.evidence_quote, \'\')) LIKE ?)');
      params.push(like, like, like);
    }
    params.push(Math.min(300, Math.max(1, Number(limit) || 80)));

    const rows = this.db.prepare(`
      SELECT ev.*, s.section_index, s.label AS section_label
      FROM events ev
      LEFT JOIN sections s ON s.id = ev.section_id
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

  queryAttributes({ entity = null, key = null, minValue = null, maxValue = null, unit = null, limit = 150 } = {}) {
    const clauses = ['1=1'];
    const params = [];
    if (entity) {
      const ent = this.findEntity(entity);
      if (!ent) return [];
      clauses.push('ea.entity_id = ?');
      params.push(ent.id);
    }
    if (key) {
      clauses.push('LOWER(ea.attr_key) LIKE ?');
      params.push(`%${String(key).toLowerCase()}%`);
    }
    if (minValue !== null && minValue !== undefined && minValue !== '') {
      clauses.push('ea.numeric_value >= ?');
      params.push(Number(minValue));
    }
    if (maxValue !== null && maxValue !== undefined && maxValue !== '') {
      clauses.push('ea.numeric_value <= ?');
      params.push(Number(maxValue));
    }
    if (unit) {
      clauses.push('LOWER(COALESCE(ea.unit, \'\')) LIKE ?');
      params.push(`%${String(unit).toLowerCase()}%`);
    }
    params.push(Math.min(300, Math.max(1, Number(limit) || 150)));
    return this.db.prepare(`
      SELECT ea.id, e.canonical_name AS entity, e.entity_type, ea.attr_key, ea.attr_value,
             ea.value_type, ea.numeric_value, ea.unit, ea.time_ref, ea.epistemic_status,
             ea.evidence_quote, ea.start_line, ea.end_line, s.label AS section_label
      FROM entity_attributes ea
      JOIN entities e ON e.id = ea.entity_id
      LEFT JOIN sections s ON s.id = ea.section_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY s.section_index ASC, ea.id ASC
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

    const adj = new Map();
    const pushEdge = (a, b, edge) => {
      if (a === b) return;
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a).push({ to: b, ...edge });
    };

    const rels = this.db.prepare(`
      SELECT r.subject_id, r.object_id, r.predicate, r.start_line, r.end_line, s.label AS section_label
      FROM relations r
      LEFT JOIN sections s ON s.id = r.section_id
      WHERE r.object_id IS NOT NULL
    `).all();
    for (const r of rels) {
      pushEdge(r.subject_id, r.object_id, { via: r.predicate, dir: '->', section: r.section_label, line: r.start_line });
      pushEdge(r.object_id, r.subject_id, { via: r.predicate, dir: '<-', section: r.section_label, line: r.start_line });
    }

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
        section: p.section,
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
             ev.start_line, ev.end_line, s.label AS section_label
      FROM events_fts f
      JOIN events ev ON ev.id = f.event_id
      LEFT JOIN sections s ON s.id = ev.section_id
      WHERE events_fts MATCH ?
      LIMIT ?
    `, fts, cap);

    const chunks = safeAll(`
      SELECT ck.id, ck.chunk_key, s.label AS section_label, ck.start_line, ck.end_line,
             snippet(chunks_fts, 2, '[', ']', '...', 24) AS snippet
      FROM chunks_fts f
      JOIN chunks ck ON ck.id = f.chunk_id
      JOIN sections s ON s.id = ck.section_id
      WHERE chunks_fts MATCH ?
      LIMIT ?
    `, fts, cap);

    const quotes = safeAll(`
      SELECT p.record_table, p.record_id, p.quote, p.start_line, p.end_line, p.verified_in_chunk,
             s.label AS section_label
      FROM provenance_fts f
      JOIN provenance p ON p.id = f.provenance_id
      LEFT JOIN sections s ON s.id = p.section_id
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
