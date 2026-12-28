import http from 'node:http';
import { askGraph } from '../query/qa_agent.js';

/**
 * Zero-dependency HTTP API + embedded single-page Explorer UI for Ontomatron.
 */

const EXPLORER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Ontomatron — System of Record</title>
<style>
  :root { color-scheme: dark; --bg:#0d1117; --card:#161b22; --border:#30363d; --fg:#e6edf3; --muted:#8b949e; --accent:#58a6ff; }
  body { margin:0; font:14px/1.5 system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--fg); }
  header { padding:14px 20px; border-bottom:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; background:var(--card); }
  header h1 { margin:0; font-size:17px; }
  nav button { background:transparent; color:var(--muted); border:1px solid transparent; padding:6px 12px; border-radius:6px; cursor:pointer; font-size:13px; }
  nav button.active, nav button:hover { color:var(--fg); border-color:var(--border); background:#21262d; }
  main { max-width:1180px; margin:0 auto; padding:20px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; margin-bottom:20px; }
  .stat { background:var(--card); border:1px solid var(--border); border-radius:8px; padding:12px 14px; }
  .stat .v { font-size:22px; font-weight:700; color:var(--accent); }
  .stat .k { font-size:12px; color:var(--muted); }
  input { background:#0d1117; color:var(--fg); border:1px solid var(--border); border-radius:6px; padding:7px 10px; }
  button.primary { background:#238636; color:#fff; border:none; border-radius:6px; padding:7px 14px; cursor:pointer; font-weight:600; }
  table { width:100%; border-collapse:collapse; background:var(--card); border:1px solid var(--border); border-radius:8px; overflow:hidden; }
  th, td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--border); vertical-align:top; font-size:13px; }
  th { color:var(--muted); background:#1c2128; }
  .tag { display:inline-block; padding:1px 7px; border-radius:999px; font-size:11px; border:1px solid var(--border); color:var(--muted); }
  pre { background:var(--card); border:1px solid var(--border); border-radius:8px; padding:12px; overflow:auto; white-space:pre-wrap; }
  .row { display:flex; gap:8px; margin-bottom:12px; flex-wrap:wrap; }
</style>
</head>
<body>
<header>
  <h1>Ontomatron <span class="tag">SCOPE/SCION + SQLite3</span></h1>
  <nav id="tabs">
    <button data-tab="overview" class="active">Overview</button>
    <button data-tab="schema">Schema</button>
    <button data-tab="entities">Entities</button>
    <button data-tab="events">Events</button>
    <button data-tab="attributes">Attributes</button>
    <button data-tab="ask">Ask</button>
    <button data-tab="audit">SCION Audit</button>
  </nav>
</header>
<main id="app">Loading...</main>
<script>
const app = document.getElementById('app');
const tabs = document.querySelectorAll('#tabs button');
tabs.forEach(b => b.onclick = () => {
  tabs.forEach(x => x.classList.remove('active'));
  b.classList.add('active');
  render(b.dataset.tab);
});

async function j(url, opts) { const r = await fetch(url, opts); return r.json(); }
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

async function render(tab) {
  if (tab === 'overview') {
    const s = await j('/api/stats');
    app.innerHTML = \`
      <div class="grid">
        <div class="stat"><div class="v">\${s.documents}</div><div class="k">Documents</div></div>
        <div class="stat"><div class="v">\${s.sections}</div><div class="k">Sections</div></div>
        <div class="stat"><div class="v">\${s.active_entities}</div><div class="k">Active Entities</div></div>
        <div class="stat"><div class="v">\${s.relations}</div><div class="k">Relations</div></div>
        <div class="stat"><div class="v">\${s.events}</div><div class="k">Events</div></div>
        <div class="stat"><div class="v">\${s.attributes}</div><div class="k">Attributes</div></div>
        <div class="stat"><div class="v">\${((s.provenance_verify_rate||0)*100).toFixed(1)}%</div><div class="k">Quote Verification</div></div>
      </div>
      <h3>Active Ontology</h3>
      <pre>\${esc(JSON.stringify(s.ontology, null, 2))}</pre>
      <h3>Chunk Statuses</h3>
      <pre>\${esc(JSON.stringify(s.chunk_statuses, null, 2))}</pre>\`;
  } else if (tab === 'schema') {
    const sc = await j('/api/schema');
    app.innerHTML = '<h3>Active Schema (' + esc(sc?.stage || 'none') + ')</h3><pre>' + esc(JSON.stringify(sc, null, 2)) + '</pre>';
  } else if (tab === 'entities') {
    const rows = await j('/api/entities?limit=150');
    app.innerHTML = \`<div class="row"><input id="eq" placeholder="Search entity or alias..." /><button class="primary" id="ebtn">Filter</button></div><div id="etbl"></div>\`;
    const draw = (list) => {
      document.getElementById('etbl').innerHTML = \`<table><thead><tr><th>Name</th><th>Type</th><th>Aliases</th><th>Rels</th><th>Events</th></tr></thead><tbody>\`
        + list.map(e => \`<tr><td><a href="#" data-id="\${e.id}" style="color:var(--accent)">\${esc(e.canonical_name)}</a></td><td><span class="tag">\${esc(e.entity_type)}</span></td><td>\${esc(e.aliases||'')}</td><td>\${e.relation_count}</td><td>\${e.event_count}</td></tr>\`).join('')
        + \`</tbody></table><div id="dos"></div>\`;
      document.querySelectorAll('#etbl a').forEach(a => a.onclick = async (ev) => {
        ev.preventDefault();
        const d = await j('/api/dossier/' + a.dataset.id);
        document.getElementById('dos').innerHTML = '<h3>Dossier: ' + esc(d.entity.canonical_name) + '</h3><pre>' + esc(JSON.stringify(d, null, 2)) + '</pre>';
      });
    };
    draw(rows);
    document.getElementById('ebtn').onclick = async () => draw(await j('/api/entities?limit=150&q=' + encodeURIComponent(document.getElementById('eq').value)));
  } else if (tab === 'events') {
    const rows = await j('/api/events?limit=150');
    app.innerHTML = \`<table><thead><tr><th>Section</th><th>Type</th><th>Title</th><th>Epistemic</th><th>Quote</th></tr></thead><tbody>\`
      + rows.map(r => \`<tr><td>\${esc(r.section_label)} L\${r.start_line||''}</td><td><span class="tag">\${esc(r.event_type)}</span></td><td><b>\${esc(r.title)}</b><br/><span style="color:var(--muted)">\${esc(r.summary||'')}</span></td><td>\${esc(r.epistemic_status)}</td><td>\${esc(r.evidence_quote||'')}</td></tr>\`).join('')
      + \`</tbody></table>\`;
  } else if (tab === 'attributes') {
    const rows = await j('/api/attributes?limit=150');
    app.innerHTML = \`<table><thead><tr><th>Section</th><th>Entity</th><th>Key</th><th>Value</th><th>Unit</th><th>Epistemic</th></tr></thead><tbody>\`
      + rows.map(r => \`<tr><td>\${esc(r.section_label)} L\${r.start_line||''}</td><td>\${esc(r.entity)}</td><td><span class="tag">\${esc(r.attr_key)}</span></td><td>\${esc(r.attr_value)}</td><td>\${esc(r.unit||'')}</td><td>\${esc(r.epistemic_status)}</td></tr>\`).join('')
      + \`</tbody></table>\`;
  } else if (tab === 'ask') {
    app.innerHTML = \`<div class="row"><input id="aq" style="flex:1;min-width:300px" placeholder="Ask a grounded question against the SQLite knowledge graph..." /><button class="primary" id="abtn">Ask</button></div><pre id="aout">Answers are strictly grounded in read-only SQLite tool calls with section/line citations.</pre>\`;
    document.getElementById('abtn').onclick = async () => {
      const q = document.getElementById('aq').value.trim();
      if (!q) return;
      document.getElementById('aout').textContent = 'Querying LLM + SQLite...';
      const r = await j('/api/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ question: q }) });
      document.getElementById('aout').textContent = r.answer + '\\n\\n---\\nTools: ' + JSON.stringify(r.toolCalls, null, 2);
    };
  } else if (tab === 'audit') {
    const a = await j('/api/audit');
    app.innerHTML = '<h3>Controllability & Fusion Audit</h3><pre>' + esc(JSON.stringify(a, null, 2)) + '</pre>';
  }
}
render('overview');
</script>
</body>
</html>`;

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function startHttpServer({ store, engine, llm, host = '127.0.0.1', port = 3030, qaEffort = 'low' }) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const p = url.pathname;

      if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(EXPLORER_HTML);
        return;
      }
      if (req.method === 'GET' && p === '/api/stats') {
        sendJson(res, 200, engine.getStats());
        return;
      }
      if (req.method === 'GET' && p === '/api/schema') {
        sendJson(res, 200, store.getActiveOntology());
        return;
      }
      if (req.method === 'GET' && p === '/api/documents') {
        sendJson(res, 200, engine.listDocuments());
        return;
      }
      if (req.method === 'GET' && p === '/api/entities') {
        sendJson(res, 200, engine.listEntities({
          type: url.searchParams.get('type'),
          q: url.searchParams.get('q'),
          limit: url.searchParams.get('limit') || 50,
        }));
        return;
      }
      if (req.method === 'GET' && p.startsWith('/api/dossier/')) {
        const key = decodeURIComponent(p.slice('/api/dossier/'.length));
        const d = engine.getDossier(key);
        sendJson(res, d ? 200 : 404, d || { error: 'Not found' });
        return;
      }
      if (req.method === 'GET' && p === '/api/relations') {
        sendJson(res, 200, engine.queryRelations({
          subject: url.searchParams.get('subject'),
          predicate: url.searchParams.get('predicate'),
          object: url.searchParams.get('object'),
          epistemic: url.searchParams.get('epistemic'),
          limit: url.searchParams.get('limit') || 100,
        }));
        return;
      }
      if (req.method === 'GET' && p === '/api/events') {
        sendJson(res, 200, engine.queryEvents({
          section: url.searchParams.get('section'),
          entity: url.searchParams.get('entity'),
          eventType: url.searchParams.get('type'),
          q: url.searchParams.get('q'),
          limit: url.searchParams.get('limit') || 80,
        }));
        return;
      }
      if (req.method === 'GET' && p === '/api/attributes') {
        sendJson(res, 200, engine.queryAttributes({
          entity: url.searchParams.get('entity'),
          key: url.searchParams.get('key'),
          minValue: url.searchParams.get('min'),
          maxValue: url.searchParams.get('max'),
          unit: url.searchParams.get('unit'),
          limit: url.searchParams.get('limit') || 150,
        }));
        return;
      }
      if (req.method === 'GET' && p === '/api/path') {
        sendJson(res, 200, engine.findShortestPath(url.searchParams.get('from'), url.searchParams.get('to'), Number(url.searchParams.get('depth') || 5)));
        return;
      }
      if (req.method === 'GET' && p === '/api/search') {
        sendJson(res, 200, engine.searchAll(url.searchParams.get('q') || '', url.searchParams.get('limit') || 15));
        return;
      }
      if (req.method === 'GET' && p === '/api/audit') {
        const fusion = store.db.prepare('SELECT item_kind, mapping_type, decision, lexical_score, semantic_score, structural_ok, conflict_reason FROM ontology_fusion_logs ORDER BY id ASC').all();
        sendJson(res, 200, { controllability: store.getControllabilitySummary(), fusion_logs: fusion });
        return;
      }
      if (req.method === 'POST' && p === '/api/ask') {
        const raw = await readBody(req);
        const body = JSON.parse(raw || '{}');
        if (!body.question) {
          sendJson(res, 400, { error: 'Missing question' });
          return;
        }
        const out = await askGraph({ llm, engine, question: body.question, effort: qaEffort });
        sendJson(res, 200, out);
        return;
      }

      sendJson(res, 404, { error: `Not found: ${p}` });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      console.log(`[ontomatron] Listening on http://${host}:${port}`);
      resolve(server);
    });
  });
}
