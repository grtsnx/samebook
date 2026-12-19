// `samepage ui`: a small page in your browser to see and edit your notebook.
// Only listens on this computer, and every change needs a secret token from the page,
// so other websites can't read or change your notes.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, KINDS } from './store.js';
import { syncSoon } from './sync.js';

const PAGE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ui.html'), 'utf8');

export function startUi({ port = 4317, open = true, store = openStore() } = {}) {
  const token = randomBytes(24).toString('hex');

  const server = createServer(async (req, res) => {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    const addr = server.address();
    // Block DNS-rebinding tricks: only answer to our own address.
    const okHosts = [`127.0.0.1:${addr.port}`, `localhost:${addr.port}`];
    if (!okHosts.includes(req.headers.host)) return send(403, { error: 'wrong host' });

    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/') {
      return send(200, PAGE.replace('__TOKEN__', token).replace('__KINDS__', JSON.stringify(KINDS)),
        'text/html; charset=utf-8');
    }
    if (!url.pathname.startsWith('/api/')) return send(404, { error: 'not found' });
    if (req.headers['x-samepage-token'] !== token) return send(403, { error: 'bad token' });

    let body = {};
    if (req.method !== 'GET') {
      let raw = '';
      for await (const c of req) { raw += c; if (raw.length > 100_000) return send(413, { error: 'too big' }); }
      try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { error: 'bad json' }); }
    }
    const parts = url.pathname.split('/').filter(Boolean); // ['api','memories',id?,action?]
    try {
      if (parts[1] !== 'memories') return send(404, { error: 'not found' });
      const [, , id, action] = parts;
      if (req.method === 'GET' && !id) return send(200, store.list({ inactive: url.searchParams.has('inactive') }));
      if (req.method === 'POST' && !id) {
        const r = store.add({ ...body, source: 'samepage ui' });
        syncSoon(store);
        return send(200, r);
      }
      if (req.method === 'PATCH' && id) { const m = store.update(id, body); syncSoon(store); return send(200, m); }
      if (req.method === 'DELETE' && id) { const m = store.remove(id); syncSoon(store); return send(200, m); }
      if (req.method === 'POST' && id && action === 'restore') { const m = store.restore(id); syncSoon(store); return send(200, m); }
      return send(404, { error: 'not found' });
    } catch (e) {
      return send(400, { error: e.message });
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}/`;
      if (open) execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], () => {});
      resolve({ server, url, token });
    });
  });
}
