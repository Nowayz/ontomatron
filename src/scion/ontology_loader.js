import fs from 'node:fs';
import path from 'node:path';
import { decodeFile } from '../ingest/encoding.js';

/**
 * Loads an optional base ontology package (O_base) from JSON or basic RDF Turtle (.ttl).
 * Zero external dependencies. Used only when `--base-ontology <path>` is explicitly supplied.
 */

function localName(curieOrIri) {
  const s = String(curieOrIri || '').trim().replace(/^<|>$/g, '');
  if (s.includes('#')) return s.split('#').pop();
  if (s.includes('/')) return s.split('/').pop();
  if (s.includes(':')) return s.split(':').pop();
  return s;
}

function unquote(str) {
  return String(str ?? '').trim().replace(/^"|"$/g, '').replace(/\\"/g, '"');
}

function parseTurtleOntology(raw, name) {
  const entity_types = [];
  const relation_types = [];
  const event_types = [];
  const entBySlug = new Map();

  // Split statements on trailing " ." outside quotes
  const statements = raw
    .replace(/^@prefix.*$/gm, '')
    .replace(/^#.*$/gm, '')
    .split(/\s*\.\s*\n/);

  for (const stmt of statements) {
    const s = stmt.trim();
    if (!s) continue;
    const subjMatch = s.match(/^([^\s;]+)\s+([\s\S]+)$/);
    if (!subjMatch) continue;
    const subj = localName(subjMatch[1]);
    const body = subjMatch[2];
    const labelMatch = body.match(/rdfs:label\s+"((?:[^"\\]|\\.)*)"/);
    const commentMatch = body.match(/rdfs:comment\s+"((?:[^"\\]|\\.)*)"/);
    const domainMatch = body.match(/rdfs:domain\s+([^\s;]+)/);
    const rangeMatch = body.match(/rdfs:range\s+([^\s;]+)/);
    const subClassMatch = body.match(/rdfs:subClassOf\s+([^\s;]+)/);

    const label = labelMatch ? unquote(labelMatch[1]) : subj;
    const description = commentMatch ? unquote(commentMatch[1]) : '';

    if (/\ba\s+(?:owl:Class|rdfs:Class)\b/.test(body)) {
      const parent = subClassMatch ? localName(subClassMatch[1]) : null;
      if (subj.startsWith('Event_')) {
        event_types.push({ label, description, triggers: [], roles: [], origin: 'base' });
      } else {
        const entry = { label, parent_label: parent, description, origin: 'base' };
        entity_types.push(entry);
        entBySlug.set(subj, label);
      }
    } else if (/\ba\s+owl:(?:Object|Datatype)Property\b/.test(body)) {
      const domSlug = domainMatch ? localName(domainMatch[1]) : 'Entity';
      const rngSlug = rangeMatch ? localName(rangeMatch[1]) : 'Entity';
      relation_types.push({
        label,
        domain: entBySlug.get(domSlug) || domSlug,
        range: entBySlug.get(rngSlug) || rngSlug,
        description,
        origin: 'base',
      });
    }
  }

  return { name, entity_types, relation_types, event_types };
}

export function loadOntologyFile(filePath) {
  const abs = path.resolve(filePath);
  const raw = decodeFile(abs).text;
  const ext = path.extname(abs).toLowerCase();
  const baseName = path.basename(abs, ext);

  if (ext === '.ttl' || ext === '.turtle') {
    return parseTurtleOntology(raw, baseName);
  }
  const parsed = JSON.parse(raw);
  return {
    name: parsed.name || baseName,
    entity_types: Array.isArray(parsed.entity_types) ? parsed.entity_types : [],
    relation_types: Array.isArray(parsed.relation_types) ? parsed.relation_types : [],
    event_types: Array.isArray(parsed.event_types) ? parsed.event_types : [],
  };
}
