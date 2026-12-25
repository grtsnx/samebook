import { test, expect } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromAntigravity } from '../src/antigravity.ts';
import type { Reader } from '../src/ai.ts';
import { hasAntigravityHooks, withAntigravityHooks, withoutAntigravityHooks } from '../src/connect.ts';
import { whenDone } from '../src/hooks.ts';
import { readProof } from '../src/proof.ts';
import { openStore } from '../src/store.ts';
import { readTurn } from '../src/strict.ts';

const BIN = join(import.meta.dir, '..', 'bin', 'samebook.ts');
const tmp = (): string => mkdtempSync(join(tmpdir(), 'samebook-test-'));

async function inBook(run: () => Promise<void> | void): Promise<void> {
  const prev = process.env.SAMEBOOK_HOME;
  process.env.SAMEBOOK_HOME = tmp();
  try { await run(); } finally { if (prev === undefined) delete process.env.SAMEBOOK_HOME; else process.env.SAMEBOOK_HOME = prev; }
}
const hook = (input: object): { injectSteps?: { systemMessage: { systemMessage: string } }[]; decision?: string } =>
  JSON.parse(execFileSync(process.execPath, [BIN, 'hook', 'antigravity'], { env: { ...process.env }, input: JSON.stringify(input) }).toString());

// The same layout as a chat saved by Antigravity 2.41.
const chat = (...answers: string[]): string => {
  const file = join(tmp(), 'transcript.jsonl');
  const rows = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-25T05:22:51Z', content: '<USER_REQUEST>\nwhy?\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe time\n</ADDITIONAL_METADATA>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', thinking: 'secret thoughts', tool_calls: [{ name: 'run_command', args: { CommandLine: 'bun test' } }] },
    { step_index: 2, source: 'MODEL', type: 'RUN_COMMAND', content: '3 pass' },
    { step_index: 3, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: 'a note from the app' },
    ...answers.map((content, i) => ({ step_index: 4 + i, source: 'MODEL', type: 'PLANNER_RESPONSE', content })),
  ];
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return file;
};

test('antigravity: reads its saved chats', () => {
  const turn = readTurn(chat('probably x'))!;
  expect(turn).toMatchObject({ id: 'step 0', asked: ['why?'], answer: 'probably x' });
  expect(turn.steps).toHaveLength(2);
  expect(turn.steps.join()).toContain('bun test');
  expect(JSON.stringify(turn)).not.toMatch(/secret thoughts|a note from the app/);
});

test('antigravity: gives the rules before the first answer, and not again before every step', () => inBook(() => {
  openStore().add({ text: 'Never guess.' });
  const before = { hookEventName: 'PreInvocation', conversationId: 'a', rootConversationId: 'a', workspacePaths: ['/tmp'], lastUserInput: 'hi' };
  expect(hook(before).injectSteps?.[0]?.systemMessage.systemMessage).toContain('Never guess.');
  expect(hook({ ...before, invocationNum: 1 })).toEqual({});
  openStore().add({ text: 'Always test.' });
  expect(hook({ ...before, lastUserInput: 'and now?' }).injectSteps?.[0]?.systemMessage.systemMessage).toContain('Always test.');
  expect(readProof('antigravity').rules?.at).toBeTruthy();
}));

test('antigravity: only finished work of the main chat is checked', () => {
  const done = { hookEventName: 'Stop', conversationId: 'a', rootConversationId: 'a', terminationReason: 'NO_TOOL_CALL', fullyIdle: true, transcriptPath: '~/x.jsonl' };
  const status = (more: object): string | undefined => fromAntigravity({ ...done, ...more }, () => false).status;
  expect(status({})).toBe('completed');
  for (const more of [{ terminationReason: 'USER_CANCELED' }, { fullyIdle: false }, { rootConversationId: 'b' }]) expect(status(more)).toBe('aborted');
  expect(fromAntigravity(done, () => false).transcript_path).toBe(join(homedir(), 'x.jsonl'));
});

test('antigravity: work that breaks a rule goes back twice, then the AI tells the person', () => inBook(async () => {
  const store = openStore(), { note } = store.add({ text: 'Never guess' });
  const bad: Reader = { label: 'Claude Code', program: 'claude', ready: async () => true, answer: async () => ({ broken: [{ rule: note.id, quote: 'probably', problem: 'A guess', fix: 'Check it' }] }) };
  const file = chat('probably x');
  const run = async (): Promise<{ decision: string; reason?: string }> => JSON.parse(await whenDone('antigravity', store, { session_id: 'a', transcript_path: file, status: 'completed' }, [bad]));
  for (const _ of [1, 2]) expect(await run()).toMatchObject({ decision: 'continue', reason: expect.stringContaining('Never guess') });
  expect((await run()).reason).toContain('message for the user');
  expect(await run()).toEqual({ decision: 'stop' });
}));

test('antigravity: connecting keeps other hooks', () => {
  const others = { lint: { PostToolUse: [] } };
  const connected = withAntigravityHooks(others, '"/bun" "/x/samebook.ts" hook antigravity');
  expect(hasAntigravityHooks(connected)).toBe(true);
  expect(withoutAntigravityHooks(connected)).toEqual(others);
  expect(hasAntigravityHooks(others)).toBe(false);
  expect(hasAntigravityHooks({ samebook: { ...(connected.samebook as object), enabled: false } })).toBe(false);
});
