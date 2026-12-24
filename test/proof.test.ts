import { test, expect } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { whenDone } from '../src/hooks.ts';
import { judge, noteFailed, noteWorked, readProof } from '../src/proof.ts';
import { openStore } from '../src/store.ts';

const BIN = join(import.meta.dir, '..', 'bin', 'samebook.ts');
const tmp = (): string => mkdtempSync(join(tmpdir(), 'samebook-test-'));

async function inBook(run: (home: string) => Promise<void> | void): Promise<void> {
  const prev = process.env.SAMEBOOK_HOME, home = tmp();
  process.env.SAMEBOOK_HOME = home;
  try { await run(home); } finally { if (prev === undefined) delete process.env.SAMEBOOK_HOME; else process.env.SAMEBOOK_HOME = prev; }
}
const hook = (app: string, input: string): string =>
  execFileSync(process.execPath, [BIN, 'hook', app], { env: { ...process.env }, input }).toString().trim();

test('proof: only real work earns a tick', () => {
  const at = '2026-12-25T09:30:00.000Z';
  expect(judge({}, true).state).toBe('unproven');
  expect(judge({ rules: { at } }, true).state).toBe('unproven');
  expect(judge({ checks: { at } }, true)).toEqual({ state: 'unproven', text: expect.stringContaining('checked work') });
  expect(judge({ rules: { at } }, false).state).toBe('ok');
  expect(judge({ rules: { at }, checks: { at } }, true).state).toBe('ok');
  expect(judge({ rules: { at }, checks: { at, problem: 'no AI answered' } }, true)).toEqual({ state: 'failing', text: "Couldn't check the last answer: no AI answered" });
  expect(judge({ rules: { at, problem: 'locked' }, checks: { at } }, true).state).toBe('failing');
});

test('proof: a hook that hands over rules leaves proof, for the tool it really ran in', () => inBook(() => {
  openStore().add({ text: 'Never guess.', kind: 'rule', page: 'general' });
  expect(hook('claude', JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'a' }))).toContain('Never guess.');
  expect(readProof('claude').rules?.at).toBeTruthy();
  hook('claude', JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'b', cursor_version: '3' }));
  expect(readProof('cursor').rules?.at).toBeTruthy();
  expect(readProof('codex')).toEqual({});
}));

test('proof: a failure keeps the chat going, is remembered, and goes away once it works', () => inBook((home) => {
  const start = (id: string): string => hook('codex', JSON.stringify({ hook_event_name: 'SessionStart', session_id: id }));
  noteWorked('codex', 'rules');
  const { at } = readProof('codex').rules!;
  writeFileSync(join(home, 'samebook.db'), 'this is not a book');
  expect(start('a')).toBe('');
  expect(readProof('codex').rules).toMatchObject({ at, problem: expect.any(String) });
  for (const end of ['', '-wal', '-shm']) rmSync(join(home, `samebook.db${end}`), { force: true });
  start('b');
  expect(readProof('codex').rules?.problem).toBeUndefined();
}));

test('proof: remembers whether finished work was really checked', () => inBook(async () => {
  const store = openStore();
  store.add({ text: 'Never guess.', kind: 'rule', page: 'general' });
  const done = { session_id: 's', prompt: 'why?', prompt_response: 'because' };
  const ai = (answer: () => Promise<unknown>) => ({ label: 'Gemini', program: 'gemini', ready: async () => true, answer });
  await whenDone('gemini', store, done, [ai(async () => { throw new Error('signed out'); })]);
  expect(readProof('gemini').checks?.problem).toContain('signed out');
  await whenDone('gemini', store, done, [ai(async () => ({ broken: [] }))]);
  expect(readProof('gemini').checks).toEqual({ at: expect.any(String) });
  noteFailed('gemini', 'rules', 'locked');
  expect(readProof('gemini').checks?.problem).toBeUndefined();
}));
