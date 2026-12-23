import { test, expect } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Reader } from '../src/ai.ts';
import { saveSettings } from '../src/backup.ts';
import { withCursorHooks, withJsonHooks, withoutJsonHooks } from '../src/connect.ts';
import { whenDone } from '../src/hooks.ts';
import { openStore, type Store } from '../src/store.ts';
import { checkWork, countWords, newPictures, promptFor, readBroken, readTurn, rulesFor } from '../src/strict.ts';

const tmp = (): string => mkdtempSync(join(tmpdir(), 'samebook-test-'));
const said = (uuid: string, text: string, more: object = {}): object => ({ type: 'user', uuid, timestamp: '2026-01-01T10:00:00Z', message: { content: text }, ...more });
const did = (...content: object[]): object => ({ type: 'assistant', message: { content } });
const text = (t: string): object => ({ type: 'text', text: t });
const chat = (...rows: object[]): string => {
  const file = join(tmp(), 'chat.jsonl');
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n{"type":"assis');
  return file;
};
const reader = (answer: Reader['answer']): Reader => ({ label: 'Claude Code', program: 'claude', ready: async () => true, answer });
const finds = (...broken: object[]): Reader => reader(async () => ({ broken }));

async function inBook(run: (store: Store) => Promise<void> | void): Promise<void> {
  const prev = process.env.SAMEBOOK_HOME;
  process.env.SAMEBOOK_HOME = tmp();
  try { await run(openStore()); } finally { if (prev === undefined) delete process.env.SAMEBOOK_HOME; else process.env.SAMEBOOK_HOME = prev; }
}

test('strict: reads only the newest piece of work, and hides secrets', () => {
  const file = chat(
    said('a', 'first job'), did(text('old answer'), { type: 'tool_use', name: 'Bash', input: { command: 'old' } }),
    said('b', '<system-reminder>\nnoise\n</system-reminder>\nsecond job'),
    did({ type: 'tool_use', name: 'Bash', input: { command: 'bun test' } }),
    { type: 'user', uuid: 'r', message: { content: [{ type: 'tool_result', content: 'password=hunter2hunter2' }] } },
    said('m', 'Stop hook feedback', { isMeta: true }), said('s', 'a helper', { isSidechain: true }), said('n', 'a task finished', { origin: { kind: 'task-notification' } }),
    did(text('new answer')));
  const turn = readTurn(file)!;
  expect(turn).toMatchObject({ id: 'b', asked: ['first job', 'second job'], answer: 'new answer' });
  expect(turn.steps[0]).toContain('bun test');
  expect(turn.steps).toHaveLength(2);
  expect(JSON.stringify(turn)).not.toContain('hunter2');
  expect(readTurn(file, 'the newest words')!.answer).toBe('the newest words');
  expect(readTurn(chat(did(text('hello'))))).toBeUndefined();
});

test('strict: only real rules and words that are really there count', () => inBook((store) => {
  const { note } = store.add({ text: 'Never guess' });
  const turn = { id: 'a', asked: ['why?'], steps: ['step: Bash ls'], answer: 'It is **probably** the cache.' };
  const one = { rule: `#${note.id}`, quote: 'It is probably the cache', problem: 'A guess', fix: '' };
  expect(readBroken({ broken: [one, one, { ...one, rule: 'nope' }] }, [note], turn)).toEqual([{ note, problem: 'A guess', fix: undefined }]);
  expect(readBroken({ broken: [{ ...one, quote: 'made up words' }] }, [note], turn)).toEqual([]);
  expect(readBroken({ broken: [{ ...one, quote: '' }] }, [note], turn)).toHaveLength(1);
  expect(() => readBroken({}, [note], turn)).toThrow();
}));

test('strict: counts words itself, without asking an AI about that rule', () => inBook(async (store) => {
  const { note } = store.add({ text: 'Keep it short', tags: 'max-words:5' });
  const never = reader(async () => { throw new Error('should not be asked'); });
  const turn = (answer: string) => ({ id: 'a', asked: ['?'], steps: [], answer });
  expect(countWords("one two\n```\ncode here\n``` don't")).toBe(3);
  const out = await checkWork([never], turn('one two three four five six'), [note], undefined);
  expect(out.sendBack).toContain('6 words');
  expect(out.sendBack).not.toContain("couldn't");
}));

test('strict: finds pictures left behind, but not old or hidden ones', () => {
  const dir = tmp();
  mkdirSync(join(dir, 'node_modules')); mkdirSync(join(dir, 'a'));
  for (const f of ['a/shot.png', 'node_modules/x.png', 'notes.txt']) writeFileSync(join(dir, f), 'x');
  expect(newPictures(dir, Date.now() - 60_000)).toEqual([join('a', 'shot.png')]);
  expect(newPictures(dir, Date.now() + 60_000)).toEqual([]);
});

test('strict: noticed habits are not checked, chapters the chat was given are', () => inBook((store) => {
  store.add({ text: 'General rule' });
  store.addPage({ name: 'design' });
  store.add({ page: 'design', text: 'Design rule' });
  store.add({ page: 'learning', text: 'A habit' });
  const turn = { id: 'a', asked: ['fix the login'], steps: [], answer: 'done' };
  const names = (given: string[]): string[] => rulesFor(store, turn, undefined, given).map((n) => n.text).sort();
  expect(names([])).toEqual(['General rule']);
  expect(names(['design', 'learning'])).toEqual(['Design rule', 'General rule']);
  expect(promptFor(turn, rulesFor(store, turn, undefined, []), [])).toContain('General rule');
}));

test('strict: sends work back twice, then tells the person, and starts over with the next message', () => inBook(async (store) => {
  const { note } = store.add({ text: 'Never guess' });
  const bad = finds({ rule: note.id, quote: 'probably', problem: 'A guess', fix: 'Check it' });
  const done = async (id: string, by = bad): Promise<Record<string, string>> =>
    JSON.parse(await whenDone('claude', store, { session_id: 's', cwd: '/nowhere', transcript_path: chat(said(id, 'why?'), did(text('probably x'))) }, [by]) || '{}');
  for (const _ of [1, 2]) expect(await done('a')).toMatchObject({ decision: 'block', reason: expect.stringContaining('Never guess') });
  const last = await done('a');
  expect(last.decision).toBeUndefined();
  expect(last.systemMessage).toContain('Never guess');
  expect((await done('b')).decision).toBe('block');
  expect(await done('c', finds())).toEqual({});
  // When one AI can't check, the next one does.
  const broke = reader(async () => { throw new Error('not signed in'); });
  expect(JSON.parse(await whenDone('claude', store, { session_id: 'n', transcript_path: chat(said('n', 'why?'), did(text('probably x'))) }, [broke, bad])).decision).toBe('block');
  // A check that fails lets the turn end, and says so.
  const failed = await done('d', reader(async () => { throw new Error('no internet'); }));
  expect(failed.decision).toBeUndefined();
  expect(failed.systemMessage).toContain('no internet');
  expect(JSON.parse(await whenDone('claude', store, { session_id: 's', transcript_path: '/nowhere.jsonl' }, [bad])).systemMessage).toContain("isn't being saved");
  saveSettings({ strict: false });
  expect(await done('e')).toEqual({});
}));

test('strict: the finishing hook gets more time, and other hooks stay', () => {
  const mine = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } };
  const add = (cfg: object): { hooks: Record<string, { hooks: object[] }[]> } =>
    withJsonHooks(cfg as Record<string, unknown>, { SessionStart: '', Stop: '' }, '"/bun" "/samebook.ts" hook claude', { timeout: 10 }, { timeout: 120 }) as never;
  const on = add(add(mine));
  expect(on.hooks.Stop).toHaveLength(2);
  expect(on.hooks.Stop![1]!.hooks[0]).toMatchObject({ timeout: 120 });
  expect(on.hooks.SessionStart![0]!.hooks[0]).toMatchObject({ timeout: 10 });
  expect(withoutJsonHooks(on)).toEqual(mine);
  expect((withCursorHooks({}, 'x').hooks as Record<string, unknown[]>).stop).toEqual([{ command: 'x', timeout: 120 }]);
});

test('strict: reads chats saved by Codex and Cursor', () => {
  const codex = (payload: object): object => ({ type: 'response_item', timestamp: '2026-01-01T10:00:00Z', payload });
  const user = (id: string, t: string, kind = 'user.text'): object => codex({ type: 'message', role: 'user', id, content: [{ type: 'input_text', text: t }], internal_chat_message_metadata_passthrough: { content_item_kinds: [kind] } });
  expect(readTurn(chat({ type: 'session_meta', payload: { id: 'x' } }, user('0', '# AGENTS.md instructions', 'agents_md.instructions'), user('1', 'fix it'),
    codex({ type: 'custom_tool_call', name: 'exec', input: 'bun test' }), codex({ type: 'custom_tool_call_output', output: [{ type: 'input_text', text: '5 pass' }] }),
    codex({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Fixed' }] }))))
    .toMatchObject({ id: '1', asked: ['fix it'], steps: ['step: exec bun test', '  result: 5 pass'], answer: 'Fixed' });

  const cursor = (role: string, ...content: object[]): object => ({ role, message: { content } });
  const rows = [cursor('user', text('<timestamp>now</timestamp>\n<user_query>\nfix it\n</user_query>')), cursor('assistant', text('On it'), { type: 'tool_use', name: 'Shell', input: { command: 'bun test' } }), cursor('assistant', text('Fixed')), { type: 'turn_ended', status: 'completed' }];
  expect(readTurn(chat(...rows))).toMatchObject({ id: 'message 1', asked: ['fix it'], answer: 'Fixed' });
  // What we sent back isn't a new message from the person.
  const back = cursor('user', text("Samebook checked your work against the user's saved rules. It isn't done yet, because it breaks these:\n- x"));
  expect(readTurn(chat(...rows, back, cursor('assistant', text('Better'))))).toMatchObject({ id: 'message 1', asked: ['fix it'], answer: 'Better' });
});

test('strict: every app is told in its own way, and never more than twice', () => inBook(async (store) => {
  const { note } = store.add({ text: 'Never guess' });
  const bad = finds({ rule: note.id, quote: 'probably', problem: 'A guess', fix: 'Check it' });
  const run = async (app: 'codex' | 'gemini' | 'cursor', more: object = {}): Promise<Record<string, string>> => JSON.parse(await whenDone(app, store,
    { session_id: app, transcript_path: chat(said('a', 'why?'), did(text('probably x'))), prompt: 'why?', prompt_response: 'probably x', ...more }, [bad]) || '{}');

  for (const _ of [1, 2]) expect((await run('codex')).decision).toBe('block');
  expect((await run('codex')).systemMessage).toContain('Never guess');

  expect((await run('gemini')).decision).toBe('deny');
  expect((await run('gemini', { stop_hook_active: true, prompt: 'ours' })).decision).toBe('deny');
  expect((await run('gemini', { stop_hook_active: true, prompt: 'ours' })).systemMessage).toContain('Never guess');
  expect((await run('gemini')).decision).toBe('deny'); // a new message starts over

  expect(await run('cursor', { status: 'aborted' })).toEqual({});
  for (const _ of [1, 2]) expect((await run('cursor')).followup_message).toContain('Never guess');
  expect((await run('cursor')).followup_message).toContain('message for the user');
  expect(await run('cursor')).toEqual({});
  // Cursor also runs Claude Code's hooks. Checking twice would be a waste.
  expect(await whenDone('claude', store, { session_id: 'z', cursor_version: '3', transcript_path: chat(said('a', 'why?'), did(text('probably x'))) }, [bad])).toBe('');
}));
