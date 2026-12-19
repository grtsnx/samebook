// `samebook ui`: a small page in your browser to read and edit your book.
// Only listens on this computer, and every request needs a secret token from the page,
// so other websites can't read or change your notes.
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, type Store } from './store.ts';
import { syncSoon } from './sync.ts';
import { KINDS, errorMessage, type NewNote, type NewPage, type NoteChanges, type PageChanges } from './types.ts';

const PAGE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ui.html'), 'utf8');

export interface UiOptions { port?: number; open?: boolean; store?: Store }
export interface UiHandle { server: Server; url: string; token: string }

export function startUi({ port = 4317, open = true, store = openStore() }: UiOptions = {}): Promise<UiHandle> {
  const token = randomBytes(24).toString('hex');

  const server = createServer(async (req, res) => {
    const send = (code: number, body: unknown, type = 'application/json'): ServerResponse => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer' });
      return res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    const { port: p } = server.address() as AddressInfo;
    // Block DNS-rebinding tricks: only answer to our own address.
    if (![`127.0.0.1:${p}`, `localhost:${p}`].includes(req.headers.host ?? '')) return send(403, { error: 'wrong host' });

    const url = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'GET' && url.pathname === '/') {
      return send(200, PAGE.replace('__TOKEN__', token).replace('__KINDS__', JSON.stringify(KINDS)),
        'text/html; charset=utf-8');
    }
    if (!url.pathname.startsWith('/api/')) return send(404, { error: 'not found' });
    if (req.headers['x-samebook-token'] !== token) return send(403, { error: 'bad token' });

    let body: Record<string, unknown> = {};
    if (req.method !== 'GET') {
      let raw = '';
      for await (const c of req) { raw += c; if (raw.length > 100_000) return send(413, { error: 'too big' }); }
      try { body = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { return send(400, { error: 'bad json' }); }
    }
    const [, section, id, action] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const done = <T>(value: T): ServerResponse => { syncSoon(store); return send(200, value); };
    try {
      if (section === 'notes') {
        if (req.method === 'GET' && !id) return send(200, store.list({ inactive: url.searchParams.has('inactive') }));
        if (req.method === 'POST' && !id) return done(store.add({ ...(body as unknown as NewNote), source: 'samebook ui' }));
        if (req.method === 'PATCH' && id) return done(store.update(id, body as NoteChanges));
        if (req.method === 'DELETE' && id) return done(store.remove(id));
        if (req.method === 'POST' && id && action === 'restore') return done(store.restore(id));
      }
      if (section === 'pages') {
        if (req.method === 'GET' && !id) return send(200, store.pages());
        if (req.method === 'POST' && !id) return done(store.addPage(body as unknown as NewPage));
        if (req.method === 'PATCH' && id) return done(store.updatePage(id, body as PageChanges));
        if (req.method === 'DELETE' && id) return done(store.removePage(id));
      }
      return send(404, { error: 'not found' });
    } catch (e) {
      return send(400, { error: errorMessage(e) });
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      if (open) execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], () => {});
      resolve({ server, url, token });
    });
  });
}
