// Codex only runs hooks the person approved. Codex itself is asked, because only it knows what was approved.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { isOurHook } from './connect.ts';

/** "unknown" when Codex can't be asked: only its desktop app is installed, or this version can't tell. */
export type Approval = 'approved' | 'waiting' | 'unknown';
const TIME_LIMIT = 8_000;

interface CodexHook { command?: unknown; enabled?: unknown; trustStatus?: unknown }

/** Reads Codex's list of hooks. One Samebook hook that can't run means the approval isn't finished. */
export function readApproval(result: unknown): Approval {
  const { data } = (result ?? {}) as { data?: { hooks?: CodexHook[] }[] };
  const ours = Array.isArray(data) ? data.flatMap((place) => place.hooks ?? []).filter((h) => isOurHook(h.command)) : [];
  if (!ours.length || ours.some((h) => typeof h.trustStatus !== 'string')) return 'unknown';
  return ours.every((h) => h.enabled !== false && (h.trustStatus === 'trusted' || h.trustStatus === 'managed')) ? 'approved' : 'waiting';
}

export function codexApproval(program = Bun.which('codex')): Promise<Approval> {
  if (!program) return Promise.resolve('unknown');
  return new Promise((done) => {
    const codex = spawn(program, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const finish = (approval: Approval): void => { clearTimeout(timer); done(approval); codex.kill(); };
    const timer = setTimeout(() => finish('unknown'), TIME_LIMIT);
    const send = (message: object): void => { codex.stdin.write(`${JSON.stringify(message)}\n`); };
    codex.on('error', () => finish('unknown'));
    codex.on('close', () => finish('unknown'));
    codex.stdin.on('error', () => { /* it closed early; "close" follows */ });
    createInterface({ input: codex.stdout }).on('line', (line) => {
      let answer: { id?: number; result?: unknown };
      try { answer = JSON.parse(line) as typeof answer; } catch { return; }
      if (answer.id === 1) { send({ method: 'initialized' }); send({ id: 2, method: 'hooks/list', params: { cwds: [process.cwd()] } }); }
      if (answer.id === 2) finish(readApproval(answer.result));
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'samebook', version: '1' } } });
  });
}
