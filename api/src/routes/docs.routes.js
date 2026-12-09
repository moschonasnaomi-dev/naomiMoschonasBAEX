/**
 * Interactieve OpenAPI / Swagger-documentatie zonder externe CDN-afhankelijkheden.
 *
 * - `GET /api/openapi.json` : standaard OpenAPI 3.0.3 JSON-specificatie (importeerbaar in Insomnia/Postman)
 * - `GET /api/docs`         : zelfstandige interactieve API Explorer waarmee endpoints direct
 *   met JWT Bearer-token of `x-scanner-api-key` kunnen worden getest (werkt 100% offline).
 */
import express from 'express';
import { env } from '../config/env.js';
import { buildOpenApiSpec } from '../docs/openapi.js';

const router = express.Router();

// Schakel interactieve docs en OpenAPI-schema uit in productie om API-structuur en demo-hulpmiddelen niet publiek bloot te stellen
router.use(['/openapi.json', '/docs'], (_req, res, next) => {
  if (env.isProduction) {
    return res.status(404).json({
      error: 'API-documentatie is uitgeschakeld in productie.',
    });
  }
  return next();
});

// GET /api/openapi.json — levert de actuele OpenAPI 3.0.3-specificatie als JSON
router.get('/openapi.json', (req, res) => {
  // Bouw de server-URL dynamisch op basis van de huidige host (bijv. http://localhost:3000/api)
  const host = req.get('host');
  const serverUrl = host ? `${req.protocol}://${host}/api` : '/api';
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.json(buildOpenApiSpec(serverUrl));
});

// GET /api/docs — serveert de zelfstandige, offline-werkende interactieve API Explorer
router.get('/docs', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(RENDER_DOCS_HTML);
});

const RENDER_DOCS_HTML = `<!doctype html>
<html lang="nl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Datacenter Badge API — OpenAPI Docs</title>
  <style>
    :root {
      --bg: #0f1324;
      --surface: #171c33;
      --surface-2: #1f2645;
      --border: #2c355c;
      --text: #eef1ff;
      --muted: #9da8cc;
      --primary: #6366f1;
      --primary-hover: #4f46e5;
      --get: #10b981;
      --post: #6366f1;
      --put: #f59e0b;
      --delete: #f43f5e;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--sans);
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    header {
      background: linear-gradient(135deg, #1b2240 0%, #141930 100%);
      border-bottom: 1px solid var(--border);
      padding: 1.5rem 2rem;
    }
    .container { max-width: 1180px; margin: 0 auto; padding: 1.25rem 2rem 3rem; }
    .header-inner {
      max-width: 1180px;
      margin: 0 auto;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1rem;
    }
    h1 { margin: 0; font-size: 1.45rem; }
    .badge-ver {
      display: inline-block;
      margin-left: 0.5rem;
      font-size: 0.75rem;
      padding: 0.15rem 0.55rem;
      border-radius: 999px;
      background: rgba(99, 102, 241, 0.2);
      color: #a5b4fc;
      border: 1px solid rgba(99, 102, 241, 0.4);
      vertical-align: middle;
    }
    .subtitle { margin: 0.35rem 0 0; color: var(--muted); font-size: 0.92rem; }
    .btn {
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      padding: 0.48rem 0.9rem;
      border-radius: 8px;
      font-size: 0.86rem;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
    }
    .btn:hover { border-color: var(--primary); }
    .btn-primary { background: var(--primary); border-color: var(--primary); color: #fff; }
    .btn-primary:hover { background: var(--primary-hover); }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 1.1rem 1.25rem;
      margin-bottom: 1.1rem;
    }
    .auth-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 0.85rem;
      align-items: end;
    }
    label { display: block; font-size: 0.78rem; color: var(--muted); margin-bottom: 0.3rem; font-weight: 600; }
    input, select, textarea {
      width: 100%;
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.5rem 0.7rem;
      font-size: 0.86rem;
      font-family: var(--sans);
    }
    textarea, .mono { font-family: var(--mono); }
    textarea { min-height: 115px; resize: vertical; }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      align-items: center;
      margin-bottom: 1.1rem;
    }
    .toolbar input { max-width: 320px; }
    .tag-chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .chip {
      padding: 0.3rem 0.7rem;
      border-radius: 999px;
      font-size: 0.78rem;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      cursor: pointer;
    }
    .chip.active { background: var(--primary); border-color: var(--primary); color: #fff; }
    .tag-heading {
      margin: 1.5rem 0 0.65rem;
      font-size: 1.05rem;
      display: flex;
      align-items: baseline;
      gap: 0.6rem;
    }
    .tag-desc { font-size: 0.83rem; color: var(--muted); font-weight: 400; }
    details.op {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      margin-bottom: 0.55rem;
      overflow: hidden;
    }
    details.op summary {
      list-style: none;
      cursor: pointer;
      padding: 0.72rem 1rem;
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    details.op summary::-webkit-details-marker { display: none; }
    details.op[open] summary { border-bottom: 1px solid var(--border); background: var(--surface-2); }
    .method {
      font-family: var(--mono);
      font-size: 0.75rem;
      font-weight: 700;
      padding: 0.2rem 0.55rem;
      border-radius: 6px;
      min-width: 64px;
      text-align: center;
      color: #fff;
      text-transform: uppercase;
    }
    .m-get { background: var(--get); }
    .m-post { background: var(--post); }
    .m-put { background: var(--put); color: #111; }
    .m-delete { background: var(--delete); }
    .op-path { font-family: var(--mono); font-weight: 600; font-size: 0.9rem; }
    .op-summary { color: var(--muted); font-size: 0.86rem; }
    .op-body { padding: 1rem; display: grid; gap: 0.9rem; }
    .params-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 0.7rem;
    }
    .resp-box {
      background: #090c18;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.75rem;
      font-family: var(--mono);
      font-size: 0.8rem;
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 360px;
      overflow: auto;
    }
    .status-pill {
      display: inline-block;
      padding: 0.12rem 0.5rem;
      border-radius: 999px;
      font-family: var(--mono);
      font-size: 0.76rem;
      font-weight: 700;
    }
    .st-ok { background: rgba(16, 185, 129, 0.2); color: #6ee7b7; }
    .st-err { background: rgba(244, 63, 94, 0.2); color: #fda4af; }
    .auth-status { font-size: 0.82rem; color: var(--muted); margin-top: 0.65rem; }
  </style>
</head>
<body>
  <header>
    <div class="header-inner">
      <div>
        <h1>Datacenter Badge Systeem — API Docs <span class="badge-ver">OpenAPI 3.0.3</span></h1>
        <p class="subtitle">Interactieve Swagger/OpenAPI Explorer — test endpoints live met JWT of x-scanner-api-key.</p>
      </div>
      <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
        <a class="btn" href="/api/openapi.json" target="_blank" rel="noopener">Open openapi.json</a>
        <a class="btn btn-primary" href="/api/openapi.json" download="datacenter-badge-openapi.json">Download voor Insomnia / Postman</a>
      </div>
    </div>
  </header>

  <main class="container">
    <section class="card">
      <div class="auth-grid">
        <div>
          <label for="quickRole">Snelle demo-login (seed accounts)</label>
          <select id="quickRole">
            <option value="superadmin@datacenter.local">SUPERADMIN — superadmin@datacenter.local</option>
            <option value="noc@datacenter.local">NOC_ADMIN — noc@datacenter.local</option>
            <option value="security@datacenter.local">SECURITY (read-only) — security@datacenter.local</option>
            <option value="client.cloudcore@datacenter.local">CLIENT (CloudCore) — client.cloudcore@datacenter.local</option>
            <option value="jan.devries@cloudcore.example">BADGEOWNER — jan.devries@cloudcore.example</option>
          </select>
        </div>
        <div>
          <label for="quickPassword">Wachtwoord</label>
          <input id="quickPassword" type="password" value="Password123!" />
        </div>
        <div>
          <button id="btnQuickLogin" type="button" class="btn btn-primary" style="width:100%; justify-content:center;">
            Inloggen &amp; JWT invullen
          </button>
        </div>
      </div>

      <div class="auth-grid" style="margin-top:0.85rem;">
        <div>
          <label for="bearerToken">Authorization: Bearer &lt;JWT&gt;</label>
          <input id="bearerToken" class="mono" placeholder="Plak JWT-token of gebruik snelle demo-login..." />
        </div>
        <div>
          <label for="scannerKey">x-scanner-api-key (voor POST /scanners/verify)</label>
          <input id="scannerKey" class="mono" placeholder="Vul geconfigureerde x-scanner-api-key in..." />
        </div>
      </div>
      <div id="authStatus" class="auth-status">Niet geautoriseerd — log in of vul een token in om beveiligde routes te testen.</div>
    </section>

    <div class="toolbar">
      <input id="searchInput" placeholder="Zoek op pad, methode of omschrijving..." />
      <div id="tagChips" class="tag-chips"></div>
    </div>

    <div id="endpointsRoot">Laden van OpenAPI-specificatie...</div>
  </main>

  <script>
    let openApiSpec = null;
    let activeTag = 'ALL';

    // Lost lokale $ref-verwijzingen (#/components/schemas/...) op uit het OpenAPI-document
    function resolveRef(schema) {
      if (!schema) return null;
      if (schema.$ref && schema.$ref.startsWith('#/components/schemas/')) {
        const name = schema.$ref.replace('#/components/schemas/', '');
        return openApiSpec?.components?.schemas?.[name] || null;
      }
      return schema;
    }

    // Genereert automatisch een voorbeeld JSON-body uit het OpenAPI-schema voor het invulveld
    function buildExampleFromSchema(schema) {
      const resolved = resolveRef(schema);
      if (!resolved) return {};
      if (resolved.example !== undefined) return resolved.example;
      if (resolved.type === 'object' && resolved.properties) {
        const obj = {};
        for (const [k, prop] of Object.entries(resolved.properties)) {
          if (prop.example !== undefined) obj[k] = prop.example;
          else if (prop.type === 'array') obj[k] = prop.example || [];
          else if (prop.type === 'boolean') obj[k] = true;
          else if (prop.type === 'integer') obj[k] = 1;
          else obj[k] = '';
        }
        return obj;
      }
      return {};
    }

    // Escapet HTML-tekens om XSS te voorkomen bij het dynamisch opbouwen van de endpoint-lijst
    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    // Logt via POST /api/auth/login in met een gekozen seed-account en vult het ontvangen JWT in
    async function doQuickLogin() {
      const email = document.getElementById('quickRole').value;
      const password = document.getElementById('quickPassword').value;
      const statusEl = document.getElementById('authStatus');
      statusEl.textContent = 'Bezig met inloggen...';
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (!res.ok) {
          statusEl.textContent = 'Login mislukt (' + res.status + '): ' + (data.error || 'Onbekende fout');
          return;
        }
        document.getElementById('bearerToken').value = data.token;
        statusEl.textContent = 'Ingelogd als ' + data.user.first_name + ' ' + data.user.last_name + ' (' + data.user.role + '). JWT automatisch ingevuld.';
      } catch (err) {
        statusEl.textContent = 'Netwerkfout tijdens inloggen: ' + err.message;
      }
    }

    function renderTags() {
      const chips = document.getElementById('tagChips');
      const allTags = [{ name: 'ALL', label: 'Alle (' + countOps() + ')' }, ...(openApiSpec.tags || []).map(t => ({ name: t.name, label: t.name }))];
      chips.innerHTML = allTags.map(t =>
        '<button type="button" class="chip ' + (activeTag === t.name ? 'active' : '') + '" data-tag="' + escapeHtml(t.name) + '">' + escapeHtml(t.label) + '</button>'
      ).join('');
      chips.querySelectorAll('.chip').forEach(btn => {
        btn.addEventListener('click', () => {
          activeTag = btn.dataset.tag;
          renderTags();
          renderEndpoints();
        });
      });
    }

    function countOps() {
      let c = 0;
      for (const methods of Object.values(openApiSpec.paths || {})) {
        c += Object.keys(methods).length;
      }
      return c;
    }

    function renderEndpoints() {
      const root = document.getElementById('endpointsRoot');
      const search = document.getElementById('searchInput').value.trim().toLowerCase();
      const grouped = new Map();

      for (const t of (openApiSpec.tags || [])) {
        grouped.set(t.name, { description: t.description || '', ops: [] });
      }

      for (const [path, methods] of Object.entries(openApiSpec.paths || {})) {
        for (const [method, op] of Object.entries(methods)) {
          const tag = (op.tags && op.tags[0]) || 'Overig';
          if (activeTag !== 'ALL' && tag !== activeTag) continue;
          const haystack = (method + ' ' + path + ' ' + (op.summary || '') + ' ' + (op.description || '')).toLowerCase();
          if (search && !haystack.includes(search)) continue;
          if (!grouped.has(tag)) grouped.set(tag, { description: '', ops: [] });
          grouped.get(tag).ops.push({ path, method, op });
        }
      }

      let html = '';
      let opIdx = 0;

      for (const [tag, group] of grouped.entries()) {
        if (group.ops.length === 0) continue;
        html += '<h2 class="tag-heading">' + escapeHtml(tag) + ' <span class="tag-desc">' + escapeHtml(group.description) + '</span></h2>';

        for (const { path, method, op } of group.ops) {
          const id = 'op-' + (++opIdx);
          const params = op.parameters || [];
          const bodySchema = op.requestBody?.content?.['application/json']?.schema;
          const bodyExample = bodySchema ? JSON.stringify(buildExampleFromSchema(bodySchema), null, 2) : '';

          html += '<details class="op" id="' + id + '" data-path="' + escapeHtml(path) + '" data-method="' + escapeHtml(method.toUpperCase()) + '">';
          html += '<summary>';
          html += '<span class="method m-' + escapeHtml(method) + '">' + escapeHtml(method.toUpperCase()) + '</span>';
          html += '<span class="op-path">/api' + escapeHtml(path) + '</span>';
          html += '<span class="op-summary">' + escapeHtml(op.summary || '') + '</span>';
          html += '</summary>';
          html += '<div class="op-body">';
          if (op.description) {
            html += '<div style="font-size:0.86rem; color:var(--muted);">' + escapeHtml(op.description) + '</div>';
          }
          if (params.length > 0) {
            html += '<div class="params-grid">';
            for (const p of params) {
              const defVal = p.schema?.example !== undefined ? p.schema.example : (p.schema?.default !== undefined ? p.schema.default : '');
              html += '<div><label>' + escapeHtml(p.name) + ' (' + escapeHtml(p.in) + (p.required ? ', verplicht' : '') + ')</label>';
              html += '<input data-param-in="' + escapeHtml(p.in) + '" data-param-name="' + escapeHtml(p.name) + '" value="' + escapeHtml(defVal) + '" placeholder="' + escapeHtml(p.description || '') + '" /></div>';
            }
            html += '</div>';
          }
          if (bodySchema) {
            html += '<div><label>Request Body (application/json)</label><textarea data-role="body">' + escapeHtml(bodyExample) + '</textarea></div>';
          }
          html += '<div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">';
          html += '<button type="button" class="btn btn-primary" data-run="' + id + '">Uitvoeren (Try it out)</button>';
          html += '<span data-role="meta" style="font-size:0.82rem; color:var(--muted);"></span>';
          html += '</div>';
          html += '<pre class="resp-box" data-role="output" style="display:none;"></pre>';
          html += '</div></details>';
        }
      }

      root.innerHTML = html || '<p style="color:var(--muted);">Geen endpoints gevonden voor deze filter.</p>';
      root.querySelectorAll('button[data-run]').forEach(btn => {
        btn.addEventListener('click', () => executeOp(btn.dataset.run));
      });
    }

    // Voert een live HTTP-request uit tegen de echte API met path-/query-params, body en auth-headers
    async function executeOp(opId) {
      const el = document.getElementById(opId);
      const method = el.dataset.method;
      let path = el.dataset.path;
      const query = new URLSearchParams();

      el.querySelectorAll('input[data-param-name]').forEach(inp => {
        const val = inp.value.trim();
        if (!val) return;
        if (inp.dataset.paramIn === 'path') {
          path = path.replace('{' + inp.dataset.paramName + '}', encodeURIComponent(val));
        } else if (inp.dataset.paramIn === 'query') {
          query.set(inp.dataset.paramName, val);
        }
      });

      const url = '/api' + path + (query.toString() ? '?' + query.toString() : '');
      const headers = {};
      const token = document.getElementById('bearerToken').value.trim();
      const scannerKey = document.getElementById('scannerKey').value.trim();
      if (token) headers['Authorization'] = 'Bearer ' + token;
      if (scannerKey && path === '/scanners/verify') headers['x-scanner-api-key'] = scannerKey;

      const options = { method, headers };
      const bodyEl = el.querySelector('textarea[data-role="body"]');
      if (bodyEl) {
        headers['Content-Type'] = 'application/json';
        options.body = bodyEl.value;
      }

      const metaEl = el.querySelector('[data-role="meta"]');
      const outEl = el.querySelector('[data-role="output"]');
      metaEl.textContent = 'Verzoek versturen...';
      outEl.style.display = 'block';

      const started = performance.now();
      try {
        const res = await fetch(url, options);
        const ms = Math.round(performance.now() - started);
        const contentType = res.headers.get('content-type') || '';
        const text = await res.text();
        let formatted = text;
        if (contentType.includes('application/json')) {
          try { formatted = JSON.stringify(JSON.parse(text), null, 2); } catch {}
        }
        const okClass = res.ok ? 'st-ok' : 'st-err';
        metaEl.innerHTML = '<span class="status-pill ' + okClass + '">' + res.status + ' ' + escapeHtml(res.statusText) + '</span> · ' + ms + ' ms · <span class="mono">' + escapeHtml(url) + '</span>';
        outEl.textContent = formatted || '(lege response body)';
      } catch (err) {
        metaEl.textContent = 'Netwerkfout';
        outEl.textContent = err.message;
      }
    }

    document.getElementById('btnQuickLogin').addEventListener('click', doQuickLogin);
    document.getElementById('searchInput').addEventListener('input', renderEndpoints);

    fetch('/api/openapi.json')
      .then(r => r.json())
      .then(spec => {
        openApiSpec = spec;
        renderTags();
        renderEndpoints();
      })
      .catch(err => {
        document.getElementById('endpointsRoot').textContent = 'Kon OpenAPI-specificatie niet laden: ' + err.message;
      });
  </script>
</body>
</html>`;

export default router;
