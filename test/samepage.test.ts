import { test, expect } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { openStore } from '../src/store.ts';
import { stripTomlBlock } from '../src/connect.ts';
import { parseRules, guessKind } from '../src/importer.ts';

// The text an MCP tool sent back.
const textOf = (r: Awaited<ReturnType<Client['callTool']>>): string =>
  (r.content as { type: string; text?: string }[]).map((c) => c.text ?? '').join('\n');
const tmp = (): string => mkdtempSync(join(tmpdir(), 'samepage-test-'));
const BIN = join(import.meta.dir, '..', 'bin', 'samepage.ts');

test('store: add, dedupe, project scope, search', () => {
  const s = openStore(tmp());
  const a = s.add({ kind: 'rule', text: 'Use Tailwind', tags: 'ui, CSS' }).memory;
  expect(s.add({ text: 'use tailwind' }).existed).toBe(true);
  s.add({ kind: 'like', text: 'Dark mode first', project: '/code/app' });
  expect(a.tags).toEqual(['ui', 'css']);
  expect(s.list().length).toBe(2);
  expect(s.list({ project: null }).length).toBe(1);
  expect(s.list({ project: '/code/app/web' }).length).toBe(2);
  expect(s.list({ project: '/code/application' }).length).toBe(1);
  expect(s.list({ query: 'css' })[0].id).toBe(a.id);
});

test('clashes: warns about repeats and opposites, not unrelated notes', () => {
  const s = openStore(tmp());
  const purple = s.add({ kind: 'avoid', text: 'Purple gradients on buttons' }).memory;
  s.add({ kind: 'rule', text: 'Write tests with bun test' });
  const r = s.add({ kind: 'like', text: 'I love purple gradients' });
  expect(r.similar.map((x) => x.memory.id)).toEqual([purple.id]);
  expect(r.similar[0].opposite).toBe(true);
  expect(s.add({ kind: 'rule', text: 'Deploy on Fridays is fine' }).similar).toEqual([]);
});

test('history: edit, replace, forget, restore are all kept', () => {
  const s = openStore(tmp());
  const a = s.add({ kind: 'rule', text: 'Use blue buttons' }).memory;
  s.update(a.id, { text: 'Use navy buttons' });
  const b = s.add({ kind: 'rule', text: 'Use green buttons', replaces: a.id });
  expect(b.replaced?.id).toBe(a.id);
  expect(s.list().map((m) => m.text)).toEqual(['Use green buttons']);
  const old = s.get(a.id)!;
  expect(old.superseded_by).toBe(b.memory.id);
  expect(old.history.map((h) => h.change)).toEqual(['edited', `replaced by ${b.memory.id}`]);
  expect(old.history[0].text).toBe('Use blue buttons');

  s.remove(b.memory.id);
  expect(s.list().length).toBe(0);
  expect(s.list({ inactive: true }).length).toBe(2);
  s.restore(b.memory.id);
  expect(s.list().map((m) => m.text)).toEqual(['Use green buttons']);
  expect(() => s.update(a.id, { text: 'x' })).toThrow();
});

test('merge: newest change wins, deletions travel', () => {
  const one = openStore(tmp()), two = openStore(tmp());
  const a = one.add({ text: 'Use pnpm' }).memory;
  two.merge(one.all());
  expect(two.list().length).toBe(1);
  one.remove(a.id);
  two.merge(one.all());
  expect(two.list().length).toBe(0);
  one.merge(two.all()); // older copy does not undo
  expect(one.list().length).toBe(0);
});

test('import: picks up list items, guesses kinds, skips code, secrets and our own block', () => {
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
<!-- samepage:start -->
- call samepage_recall first please
<!-- samepage:end -->
## Stack
1. We chose Convex for the backend
`);
  expect(rules.map((r) => [r.kind, r.text])).toEqual([
    ['avoid', 'Never use purple gradients'],
    ['like', 'I prefer rounded corners everywhere'],
    ['rule', 'Always write TypeScript'],
    ['decision', 'We chose Convex for the backend'],
  ]);
  expect(rules[0].tags).toEqual(['style']);
  expect(guessKind("Don't add comments")).toBe('avoid');
});

test('toml: removes only the named block', () => {
  const src = 'model = "x"\n\n[mcp_servers.a]\nurl = "a"\n\n[mcp_servers.samepage]\ncommand = "n"\n\n[mcp_servers.samepage.env]\nX = "1"\n\n[mcp_servers.b]\nurl = "b"\n';
  const out = stripTomlBlock(src);
  expect(out.includes('samepage')).toBe(false);
  expect(out.includes('[mcp_servers.a]') && out.includes('url = "b"')).toBe(true);
});

test('mcp: two different helpers share the same notebook, clashes are reported', async () => {
  const env = { ...process.env, SAMEPAGE_HOME: tmp() };
  const connectAs = async (name: string): Promise<Client> => {
    const c = new Client({ name, version: '1' });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, 'serve'], env, stderr: 'ignore' }));
    return c;
  };
  const claude = await connectAs('claude-code');
  const cursor = await connectAs('cursor');
  try {
    expect(claude.getInstructions()).toContain('samepage_recall');
    const tools = (await claude.listTools()).tools.map((t) => t.name).sort();
    expect(tools).toEqual(['samepage_forget', 'samepage_history', 'samepage_recall', 'samepage_remember', 'samepage_update']);

    await claude.callTool({ name: 'samepage_remember', arguments: { kind: 'avoid', text: 'No purple gradients', why: 'looks generic' } });
    const seen = await cursor.callTool({ name: 'samepage_recall', arguments: { project: '/tmp/x' } });
    expect(textOf(seen)).toContain('No purple gradients (why: looks generic)');

    const clash = await cursor.callTool({ name: 'samepage_remember', arguments: { kind: 'like', text: 'Use purple gradients on cards' } });
    expect(textOf(clash)).toContain('looks like the opposite');

    const bad = await cursor.callTool({ name: 'samepage_forget', arguments: { id: 'zzzzzz' } });
    expect(bad.isError).toBe(true);
    expect(openStore(env.SAMEPAGE_HOME).list()[0].source).toBe('claude-code');
  } finally {
    await claude.close();
    await cursor.close();
  }
});

test('sync: two computers share notes through a git repo', async () => {
  const remote = join(tmp(), 'notes.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  const cli = (home: string, ...args: string[]): string => execFileSync(process.execPath, [BIN, ...args],
    { env: { ...process.env, SAMEPAGE_HOME: home, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).toString();
  const laptop = tmp(), desktop = tmp();

  cli(laptop, 'add', 'Use Tailwind', '--kind', 'rule');
  expect(cli(laptop, 'sync', 'setup', remote)).toContain('Sharing is on');
  cli(desktop, 'sync', 'setup', remote);
  expect(cli(desktop, 'list')).toContain('Use Tailwind');

  // A change on the desktop is pushed straight away and reaches the laptop.
  cli(desktop, 'add', 'No purple gradients', '--kind', 'avoid');
  const id = cli(laptop, 'list').match(/Use Tailwind\s+\{id: (\w+)\}/)?.[1] ?? '';
  cli(laptop, 'sync');
  expect(cli(laptop, 'list')).toContain('No purple gradients');

  // Forgetting travels too.
  cli(laptop, 'rm', id);
  cli(desktop, 'sync');
  expect(cli(desktop, 'list')).not.toContain('Use Tailwind');
}, 30_000);

test('ui: works with the token, refuses other sites and wrong hosts', async () => {
  const { startUi } = await import('../src/ui.ts');
  const { server, url, token } = await startUi({ port: 0, open: false, store: openStore(tmp()) });
  try {
    const page = await (await fetch(url)).text();
    expect(page).toContain(token);
    expect((await fetch(url + 'api/memories')).status).toBe(403);
    const h = { 'x-samepage-token': token, 'content-type': 'application/json' };
    const add = await fetch(url + 'api/memories', { method: 'POST', headers: h, body: JSON.stringify({ kind: 'like', text: 'Soft shadows' }) });
    expect((await add.json()).memory.text).toBe('Soft shadows');
    expect((await (await fetch(url + 'api/memories', { headers: h })).json()).length).toBe(1);
    const evil = await fetch(url + 'api/memories', { headers: { ...h, host: 'evil.example:80' } });
    expect(evil.status).toBe(403);
  } finally {
    server.close();
  }
});

test('connect: adds and removes the reminder block without touching other text', async () => {
  const home = tmp();
  const file = join(home, 'AGENTS.md');
  writeFileSync(file, '# Identity\n\nBe nice.\n');
  const { withNudge, withoutNudge } = await import('../src/connect.ts');
  const once = withNudge(readFileSync(file, 'utf8'));
  expect(withNudge(once)).toBe(once); // running twice doesn't duplicate
  expect(once.startsWith('# Identity\n\nBe nice.')).toBe(true);
  expect(withoutNudge(once)).toBe('# Identity\n\nBe nice.\n');
});
