import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { openStore } from '../src/store.js';
import { stripTomlBlock } from '../src/connect.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'samebook-test-'));

test('store: add, dedupe, project scope, search, update, remove', () => {
  const s = openStore(tmp());
  const a = s.add({ kind: 'rule', text: 'Use Tailwind', tags: 'ui, CSS' }).memory;
  assert.equal(s.add({ text: 'use tailwind' }).existed, true);
  const b = s.add({ kind: 'like', text: 'Dark mode first', project: '/code/app' }).memory;
  assert.deepEqual(a.tags, ['ui', 'css']);

  assert.equal(s.list().length, 2);
  assert.equal(s.list({ project: null }).length, 1);              // global only
  assert.equal(s.list({ project: '/code/app/web' }).length, 2);   // sub-folder sees project rule
  assert.equal(s.list({ project: '/code/application' }).length, 1); // not a false prefix match
  assert.equal(s.list({ query: 'css' })[0].id, a.id);

  assert.equal(s.update(b.id, { kind: 'rule' }).kind, 'rule');
  assert.throws(() => s.update(b.id, { kind: 'nope' }));
  s.remove(a.id);
  assert.equal(s.list().length, 1);
});

test('toml: removes only the samebook block', () => {
  const src = 'model = "x"\n\n[mcp_servers.a]\nurl = "a"\n\n[mcp_servers.samebook]\ncommand = "n"\n\n[mcp_servers.samebook.env]\nX = "1"\n\n[mcp_servers.b]\nurl = "b"\n';
  const out = stripTomlBlock(src);
  assert.ok(!out.includes('samebook'));
  assert.ok(out.includes('[mcp_servers.a]') && out.includes('[mcp_servers.b]') && out.includes('url = "b"'));
});

test('mcp: two different helpers share the same memory', async () => {
  const env = { ...process.env, Samebook_HOME: tmp() };
  const connectAs = async (name) => {
    const c = new Client({ name, version: '1' });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: ['bin/samebook.js', 'serve'], env, stderr: 'ignore' }));
    return c;
  };
  const claude = await connectAs('claude-code');
  const cursor = await connectAs('cursor');
  try {
    assert.match(claude.getInstructions(), /samebook_recall/);
    const tools = (await claude.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ['samebook_forget', 'samebook_recall', 'samebook_remember', 'samebook_update']);

    await claude.callTool({ name: 'samebook_remember', arguments: { kind: 'avoid', text: 'No purple gradients', why: 'looks generic' } });
    const seen = await cursor.callTool({ name: 'samebook_recall', arguments: { project: '/tmp/x' } });
    assert.match(seen.content[0].text, /No purple gradients \(why: looks generic\)/);

    const bad = await cursor.callTool({ name: 'samebook_forget', arguments: { id: 'zzzzzz' } });
    assert.equal(bad.isError, true);
    const s = openStore(env.Samebook_HOME);
    assert.equal(s.list()[0].source, 'claude-code');
  } finally {
    await claude.close();
    await cursor.close();
  }
});
