import { test, expect } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { openStore, formatOpened } from '../src/store.ts';
import { stripTomlBlock, withNudge, withoutNudge } from '../src/connect.ts';
import { parseRules, guessKind } from '../src/importer.ts';

// The text an MCP tool sent back.
const textOf = (r: Awaited<ReturnType<Client['callTool']>>): string =>
  (r.content as { type: string; text?: string }[]).map((c) => c.text ?? '').join('\n');
const tmp = (): string => mkdtempSync(join(tmpdir(), 'samebook-test-'));
const BIN = join(import.meta.dir, '..', 'bin', 'samebook.ts');

test('book starts with an always-open General page', () => {
  const s = openStore(tmp());
  expect(s.pages().map((p) => [p.name, p.opens])).toEqual([['general', 'always']]);
  expect(() => s.removePage('general')).toThrow();
});

test('notes: add, dedupe per page, new pages made on demand, search', () => {
  const s = openStore(tmp());
  const a = s.add({ text: 'Use Tailwind', tags: 'ui, CSS' });
  expect(a.note.page).toBe('general');
  expect(a.note.tags).toEqual(['ui', 'css']);
  expect(s.add({ text: 'use tailwind' }).existed).toBe(true);
  const b = s.add({ page: 'Email Writing', kind: 'like', text: 'Short friendly emails' });
  expect(b.newPage?.name).toBe('email-writing');
  expect(b.newPage?.title).toBe('Email Writing');
  expect(s.list({ pages: ['email-writing'] }).length).toBe(1);
  expect(s.list({ query: 'css' })[0]?.id).toBe(a.note.id);
});

test('open: General always, topic pages by topic, pinned pages by folder, the rest closed', () => {
  const s = openStore(tmp());
  s.add({ kind: 'avoid', text: 'No purple gradients' });
  s.addPage({ name: 'design', about: 'Colors, layout, buttons and fonts' });
  s.add({ page: 'design', text: 'Rounded corners on cards' });
  s.addPage({ name: 'backend', about: 'APIs and databases' });
  s.add({ page: 'backend', text: 'Use Postgres', tags: ['database'] });
  s.addPage({ name: 'moduos', folders: ['/code/moduos'] });
  s.add({ page: 'moduos', kind: 'decision', text: 'Moduos uses Convex' });

  const plain = s.open();
  expect(plain.pages.map((p) => p.page.name)).toEqual(['general']);
  expect(plain.closed.map((p) => p.name).sort()).toEqual(['backend', 'design', 'moduos']);

  const design = s.open({ topic: 'make the signup Buttons nicer' });
  expect(design.pages.map((p) => p.page.name)).toEqual(['general', 'design']);
  expect(design.pages[1]?.why).toBe('the task is about "button"');

  const inProject = s.open({ folder: '/code/moduos/web', topic: 'database migration' });
  expect(inProject.pages.map((p) => p.page.name).sort()).toEqual(['backend', 'general', 'moduos']);
  expect(s.open({ folder: '/code/moduos-old' }).pages.map((p) => p.page.name)).toEqual(['general']);

  expect(s.open({ pages: ['Backend'] }).pages.map((p) => p.page.name)).toEqual(['backend', 'general'].sort((a, b) => (a === 'general' ? -1 : b === 'general' ? 1 : 0)));

  const shown = formatOpened(design);
  expect(shown).toContain('## Page: Design');
  expect(shown).toContain('Rounded corners on cards');
  expect(shown).toContain('- backend (APIs and databases)');
  expect(shown).not.toContain('Use Postgres');
});

test('pages: edit, pin, unpin, closest pin wins, tear out moves notes', () => {
  const s = openStore(tmp());
  s.addPage({ name: 'web', folders: ['/code'] });
  s.addPage({ name: 'app', folders: ['/code/app'] });
  expect(s.pageForFolder('/code/app/src')?.name).toBe('app');
  expect(s.pageForFolder('/code/other')?.name).toBe('web');
  s.updatePage('app', { removeFolder: '/code/app', opens: 'always', about: 'the app' });
  expect(s.page('app')?.opens).toBe('always');
  expect(s.pageForFolder('/code/app/src')?.name).toBe('web');
  expect(() => s.addPage({ name: 'App' })).toThrow();

  const n = s.add({ page: 'web', text: 'Use Vite' }).note;
  const { moved } = s.removePage('web');
  expect(moved).toBe(1);
  expect(s.get(n.id)?.page).toBe('general');
  expect(s.get(n.id)?.history.at(-1)?.change).toBe('moved from page web');
  expect(s.page('web')).toBeUndefined();
  expect(s.addPage({ name: 'web' }).name).toBe('web'); // a torn-out name can be used again
});

test('clashes: across pages, opposites flagged, unrelated ignored', () => {
  const s = openStore(tmp());
  const purple = s.add({ kind: 'avoid', text: 'Purple gradients on buttons' }).note;
  s.add({ text: 'Write tests with bun test' });
  const r = s.add({ page: 'design', kind: 'like', text: 'I love purple gradients' });
  expect(r.similar.map((x) => x.note.id)).toEqual([purple.id]);
  expect(r.similar[0]?.opposite).toBe(true);
  expect(s.add({ text: 'Deploy on Fridays is fine' }).similar).toEqual([]);
});

test('history: edit, replace, forget, restore are all kept', () => {
  const s = openStore(tmp());
  const a = s.add({ text: 'Use blue buttons' }).note;
  s.update(a.id, { text: 'Use navy buttons' });
  const b = s.add({ text: 'Use green buttons', replaces: a.id });
  expect(b.replaced?.id).toBe(a.id);
  expect(s.list().map((n) => n.text)).toEqual(['Use green buttons']);
  const old = s.get(a.id)!;
  expect(old.superseded_by).toBe(b.note.id);
  expect(old.history.map((h) => h.change)).toEqual(['edited', `replaced by ${b.note.id}`]);
  s.remove(b.note.id);
  expect(s.list().length).toBe(0);
  s.restore(b.note.id);
  expect(s.list().map((n) => n.text)).toEqual(['Use green buttons']);
  expect(() => s.update(a.id, { text: 'x' })).toThrow();
});

test('merge: pages and notes travel, newest wins, deletions stick', () => {
  const one = openStore(tmp()), two = openStore(tmp());
  one.addPage({ name: 'design', about: 'looks' });
  const a = one.add({ page: 'design', text: 'Use pnpm' }).note;
  two.merge(one.dump());
  expect(two.page('design')?.about).toBe('looks');
  expect(two.list({ pages: ['design'] }).length).toBe(1);
  one.remove(a.id);
  one.updatePage('design', { about: 'how things look' });
  two.merge(one.dump());
  expect(two.list().length).toBe(0);
  expect(two.page('design')?.about).toBe('how things look');
  one.merge(two.dump());
  expect(one.list().length).toBe(0);
});

test('import: list items, kinds, headings kept; skips code, secrets and our own blocks', () => {
  const rules = parseRules(`---
description: x
---
# Style
- Never use purple gradients
- I prefer rounded corners everywhere
- **Always** write TypeScript
- api_key: sk-abc123secretsecret
\`\`\`
- not a rule inside code
\`\`\`
<!-- samebook:start -->
- call samebook_recall first please
<!-- samebook:end -->
<!-- samepage:start -->
- old block from the earlier name
<!-- samepage:end -->
## Backend Stack
1. We chose Convex for the backend
`);
  expect(rules.map((r) => [r.kind, r.text, r.heading])).toEqual([
    ['avoid', 'Never use purple gradients', 'Style'],
    ['like', 'I prefer rounded corners everywhere', 'Style'],
    ['rule', 'Always write TypeScript', 'Style'],
    ['decision', 'We chose Convex for the backend', 'Backend Stack'],
  ]);
  expect(guessKind("Don't add comments")).toBe('avoid');
});

test('connect: toml block and reminder block are added and removed cleanly', () => {
  const src = 'model = "x"\n\n[mcp_servers.a]\nurl = "a"\n\n[mcp_servers.samebook]\ncommand = "n"\n\n[mcp_servers.samebook.env]\nX = "1"\n\n[mcp_servers.b]\nurl = "b"\n';
  const out = stripTomlBlock(src);
  expect(out.includes('samebook')).toBe(false);
  expect(out.includes('[mcp_servers.a]') && out.includes('url = "b"')).toBe(true);

  const file = join(tmp(), 'AGENTS.md');
  writeFileSync(file, '# Identity\n\nBe nice.\n\n<!-- samepage:start -->\nold\n<!-- samepage:end -->\n');
  const once = withNudge(readFileSync(file, 'utf8'));
  expect(withNudge(once)).toBe(once);
  expect(once).not.toContain('samepage:start'); // old-name block replaced
  expect(once.match(/samebook:start/g)?.length).toBe(1);
  expect(withoutNudge(once)).toBe('# Identity\n\nBe nice.\n');
});

test('mcp: helpers share the book, pages open by topic, clashes reported', async () => {
  const env = { ...process.env, SAMEBOOK_HOME: tmp() };
  const connectAs = async (name: string): Promise<Client> => {
    const c = new Client({ name, version: '1' });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, 'serve'], env, stderr: 'ignore' }));
    return c;
  };
  const claude = await connectAs('claude-code');
  const cursor = await connectAs('cursor');
  try {
    expect(claude.getInstructions()).toContain('samebook_recall');
    const tools = (await claude.listTools()).tools.map((t) => t.name).sort();
    expect(tools).toEqual(['samebook_forget', 'samebook_history', 'samebook_page', 'samebook_pages', 'samebook_recall',
      'samebook_remember', 'samebook_update']);

    await claude.callTool({ name: 'samebook_remember', arguments: { kind: 'avoid', text: 'No purple gradients', why: 'looks generic' } });
    await claude.callTool({ name: 'samebook_page', arguments: { name: 'design', about: 'colors, layout, buttons' } });
    const saved = await claude.callTool({ name: 'samebook_remember', arguments: { page: 'design', kind: 'like', text: 'Soft shadows on cards' } });
    expect(textOf(saved)).toContain('Saved on page "design"');

    const coding = textOf(await cursor.callTool({ name: 'samebook_recall', arguments: { topic: 'fix the login bug' } }));
    expect(coding).toContain('No purple gradients (why: looks generic)');
    expect(coding).not.toContain('Soft shadows');
    expect(coding).toContain('- design (colors, layout, buttons)');

    const styling = textOf(await cursor.callTool({ name: 'samebook_recall', arguments: { topic: 'restyle the pricing buttons' } }));
    expect(styling).toContain('Soft shadows on cards');

    const clash = await cursor.callTool({ name: 'samebook_remember', arguments: { kind: 'like', text: 'Use purple gradients on cards' } });
    expect(textOf(clash)).toContain('looks like the opposite');

    expect(textOf(await cursor.callTool({ name: 'samebook_pages', arguments: {} }))).toContain('design');
    expect((await cursor.callTool({ name: 'samebook_forget', arguments: { id: 'zzzzzz' } })).isError).toBe(true);
    expect(openStore(env.SAMEBOOK_HOME).list()[0]?.source).toBe('claude-code');
  } finally {
    await claude.close();
    await cursor.close();
  }
});

test('cli + sync: two computers share pages and notes through a git repo', async () => {
  const remote = join(tmp(), 'book.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  const cli = (home: string, ...args: string[]): string => execFileSync(process.execPath, [BIN, ...args],
    { env: { ...process.env, SAMEBOOK_HOME: home, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).toString();
  const laptop = tmp(), desktop = tmp();

  cli(laptop, 'page', 'add', 'design', '--about', 'how things look');
  cli(laptop, 'add', 'Rounded corners', '--page', 'design', '--kind', 'like');
  expect(cli(laptop, 'sync', 'setup', remote)).toContain('Sharing is on');
  cli(desktop, 'sync', 'setup', remote);
  expect(cli(desktop, 'pages')).toContain('how things look');
  expect(cli(desktop, 'open', '--topic', 'design the hero')).toContain('Rounded corners');

  cli(desktop, 'add', 'No purple gradients', '--kind', 'avoid');
  cli(laptop, 'sync');
  expect(cli(laptop, 'list')).toContain('No purple gradients');

  const id = cli(laptop, 'list', '--page', 'design').match(/Rounded corners\s+\{id: (\w+)\}/)?.[1] ?? '';
  cli(laptop, 'rm', id);
  cli(desktop, 'sync');
  expect(cli(desktop, 'list')).not.toContain('Rounded corners');
}, 30_000);

test('ui: pages and notes work with the token; other sites and hosts refused', async () => {
  const { startUi } = await import('../src/ui.ts');
  const { server, url, token } = await startUi({ port: 0, open: false, store: openStore(tmp()) });
  try {
    expect(await (await fetch(url)).text()).toContain(token);
    expect((await fetch(url + 'api/notes')).status).toBe(403);
    const h = { 'x-samebook-token': token, 'content-type': 'application/json' };
    const page = await (await fetch(url + 'api/pages', { method: 'POST', headers: h, body: JSON.stringify({ name: 'Design' }) })).json();
    expect(page.name).toBe('design');
    const add = await fetch(url + 'api/notes', { method: 'POST', headers: h, body: JSON.stringify({ page: 'design', kind: 'like', text: 'Soft shadows' }) });
    expect((await add.json()).note.page).toBe('design');
    expect((await (await fetch(url + 'api/pages', { headers: h })).json()).length).toBe(2);
    const torn = await (await fetch(url + 'api/pages/design', { method: 'DELETE', headers: h })).json();
    expect(torn.moved).toBe(1);
    expect((await fetch(url + 'api/notes', { headers: { ...h, host: 'evil.example:80' } })).status).toBe(403);
  } finally {
    server.close();
  }
});
