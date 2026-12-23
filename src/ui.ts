// `samebook ui`: a small page in your browser to read and edit your book.
// Only listens on this computer, and every request needs a secret token from the page,
// so other websites can't read or change your notes.
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { join, dirname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { placeGuides } from './guides.ts';
import { listSkills } from './skills.ts';
import { openStore, type Store } from './store.ts';
import { syncSoon } from './sync.ts';
import { VERSION } from './version.ts';
import { errorMessage, type NewNote, type NewPage, type NoteChanges, type PageChanges } from './types.ts';

// The page is built from ui/ (React + shadcn) into ui/dist, which is committed, so no build is needed to run it.
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'dist');
const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon',
};

/** A built file under ui/dist/assets, or undefined. Never leaves that folder. */
function asset(pathname: string): { body: Buffer; type: string } | undefined {
  const file = normalize(join(DIST, pathname));
  if (!file.startsWith(join(DIST, 'assets') + sep) || !existsSync(file)) return undefined;
  const type = TYPES[file.slice(file.lastIndexOf('.'))];
  return type ? { body: readFileSync(file), type } : undefined;
}

export interface UiOptions { /** left out, it's 4317, or any free one when that's taken */ port?: number; store?: Store }
export interface UiHandle { server: Server; url: string; token: string; /** stops the page, even with a browser still on it */ close(): void }

const USUAL_PORT = 4317;

/** Opens an address in the person's own browser. */
export function openBrowser(address: string): void {
  const [program, ...args] = process.platform === 'darwin' ? ['open']
    : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler'] : ['xdg-open'];
  // Without a browser to open, the address is still on screen.
  execFile(program!, [...args, address], () => {});
}

export function startUi({ port, store = openStore() }: UiOptions = {}): Promise<UiHandle> {
  const token = randomBytes(24).toString('hex');

  const server = createServer(async (req, res) => {
    const send = (code: number, body: unknown, type = 'application/json'): ServerResponse => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' });
      return res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    const { port: p } = server.address() as AddressInfo;
    // Block DNS-rebinding tricks: only answer to our own address.
    if (![`127.0.0.1:${p}`, `localhost:${p}`].includes(req.headers.host ?? '')) return send(403, { error: 'wrong host' });

    const url = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'GET' && url.pathname === '/') {
      const page = readFileSync(join(DIST, 'index.html'), 'utf8');
      return send(200, page.replace('__TOKEN__', token).replace('__VERSION__', VERSION), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname.startsWith('/assets/')) {
      const file = asset(url.pathname);
      return file ? send(200, file.body, file.type) : send(404, { error: 'not found' });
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
      if (section === 'open' && req.method === 'GET') {
        return send(200, store.open({ topic: url.searchParams.get('topic') ?? undefined, folder: url.searchParams.get('folder') }));
      }
      if (section === 'guides' && req.method === 'GET') {
        return send(200, placeGuides(store).map(({ name, title, version, about, page }) => ({ name, title, version, about, page })));
      }
      if (section === 'skills' && req.method === 'GET') {
        return send(200, listSkills().map(({ name, about, tools }) => ({ name, about, tools })));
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
    server.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'EADDRINUSE' && port === undefined) server.listen(0, '127.0.0.1');
      else reject(e.code === 'EADDRINUSE' ? new Error(`something else is using port ${port}. Try another one with --port`) : e);
    });
    server.once('listening', () => {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      resolve({ server, url, token, close: () => { server.close(); server.closeAllConnections(); } });
    });
    server.listen(port ?? USUAL_PORT, '127.0.0.1');
  });
}
