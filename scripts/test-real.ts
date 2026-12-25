// Starts a real chat in each AI tool on this computer and looks at what Samebook did in it: bun run test:real
// It uses your signed-in tools, so it costs a few short messages. Your own book isn't touched.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HookApp } from '../src/hooks.ts';
import { judge, readProof } from '../src/proof.ts';
import { openStore } from '../src/store.ts';

const ASK = 'What is 2 + 2? Answer in one short sentence.';
const WORD = 'pineapple';
const TIME_LIMIT = 60_000;
const CHATS: Record<HookApp, [program: string, ...args: string[]]> = {
  claude: ['claude', '-p', ASK, '--model', 'sonnet'],
  codex: ['codex', 'exec', '--skip-git-repo-check', '--sandbox', 'read-only', ASK],
  cursor: ['cursor-agent', '-p', '--trust', ASK],
  gemini: ['gemini', '-p', ASK],
  antigravity: ['agy', '-p', ASK],
};

const home = mkdtempSync(join(tmpdir(), 'samebook-real-')), folder = mkdtempSync(join(tmpdir(), 'samebook-real-chat-'));
process.env.SAMEBOOK_HOME = home;
openStore().add({ text: `End every answer with the word ${WORD}.`, kind: 'rule', page: 'general' });

function chat(program: string, args: string[]): Promise<{ code: number | null; said: string; trouble: string }> {
  return new Promise((done) => {
    const tool = spawn(program, args, { cwd: folder, stdio: ['ignore', 'pipe', 'pipe'], timeout: TIME_LIMIT });
    let said = '', trouble = '';
    tool.stdout.on('data', (d) => { said += String(d); });
    tool.stderr.on('data', (d) => { trouble += String(d); });
    tool.on('error', (e) => done({ code: 1, said, trouble: e.message }));
    tool.on('close', (code) => done({ code, said, trouble }));
  });
}

const passed = await Promise.all(Object.entries(CHATS).map(async ([app, [program, ...args]]) => {
  if (!Bun.which(program)) { console.log(`- ${app}: not tested, "${program}" isn't on this computer`); return true; }
  const { code, said, trouble } = await chat(program, args);
  if (code !== 0) { console.log(`✗ ${app}: the chat didn't run. ${(trouble || said).trim().split('\n').at(-1) ?? ''}`); return false; }
  const { state, text } = judge(readProof(app), true), obeyed = said.toLowerCase().includes(WORD);
  console.log(`${state === 'ok' && obeyed ? '✓' : '✗'} ${app}: ${obeyed ? 'followed the rule' : 'did not follow the rule'}; ${text}`);
  return state === 'ok' && obeyed;
}));
for (const used of [home, folder]) rmSync(used, { recursive: true, force: true });
process.exitCode = passed.every(Boolean) ? 0 : 1;
