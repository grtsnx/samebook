// Proof that Samebook really worked inside each AI tool. Being set up isn't proof: a tool can skip a hook,
// and hooks stay quiet when they fail so they never break a chat. `samebook check` reads this instead of guessing.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeJson } from './files.ts';
import { samebookHome } from './store.ts';

/** `at` is the last time it worked. `problem` is there only when the newest try failed. */
export interface Result { at?: string; problem?: string }
/** The two jobs Samebook has in a chat: handing over the rules, and checking the finished work. */
export interface Proof { rules?: Result; checks?: Result }
export type Job = keyof Proof;

const folder = (): string => join(samebookHome(), 'proof');
const fileFor = (tool: string): string => join(folder(), `${tool}.json`);

export function readProof(tool: string): Proof {
  try { return JSON.parse(readFileSync(fileFor(tool), 'utf8')) as Proof; } catch { return {}; }
}

function save(tool: string, job: Job, result: Result): void {
  // Losing a proof is better than breaking a chat.
  try {
    mkdirSync(folder(), { recursive: true });
    writeJson(fileFor(tool), { ...readProof(tool), [job]: result });
  } catch { /* the next chat saves a new one */ }
}

export const noteWorked = (tool: string, job: Job): void => save(tool, job, { at: new Date().toISOString() });
export const noteFailed = (tool: string, job: Job, problem: string): void => save(tool, job, { at: readProof(tool)[job]?.at, problem });

export interface Verdict { state: 'ok' | 'unproven' | 'failing'; text: string }

/** What the proof says, in plain words. */
export function judge(proof: Proof, strict: boolean): Verdict {
  const { rules, checks } = proof;
  if (rules?.problem) return { state: 'failing', text: `Couldn't hand over your rules last time: ${rules.problem}` };
  if (strict && checks?.problem) return { state: 'failing', text: `Couldn't check the last answer: ${checks.problem}` };
  // A chat that was already open got its rules before Samebook kept proof, so its work can be checked first.
  if (!rules?.at) return { state: 'unproven', text: checks?.at ? `checked work ${when(checks.at)}, but hasn't been seen giving your rules yet` : 'is set up, but no chat has used it yet' };
  const gave = `gave your rules ${when(rules.at)}`;
  if (!strict) return { state: 'ok', text: gave };
  return checks?.at ? { state: 'ok', text: `${gave}, checked work ${when(checks.at)}` } : { state: 'unproven', text: `${gave}, but hasn't checked any work yet` };
}

const when = (iso: string): string => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', '');
