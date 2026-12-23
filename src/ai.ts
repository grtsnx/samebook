// The AI tools on this computer that Samebook can ask a question, using the account the person already has.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorMessage } from './types.ts';

/** An AI tool with a command that answers one question and stops. */
export interface Reader {
  label: string;
  program: string;
  /** Whether it says it's signed in. Tools that can't say are tried and skipped if they fail. */
  ready(): Promise<boolean>;
  /** Sends the prompt and gives back the JSON answer. */
  answer(prompt: string, schema: object, effort?: Effort): Promise<unknown>;
}

/** Sorting one line needs to be quick. Checking work needs a stronger model, and someone is waiting for it. Checking code can take longer. */
export type Effort = 'quick' | 'waiting' | 'careful';
const TIME_LIMIT = { quick: 60_000, waiting: 55_000, careful: 5 * 60_000 };
const CHECK_LIMIT = 8_000;
/** Set for an AI that Samebook itself asked something, so its own hooks stay out of it. */
export const ASKED_BY_SAMEBOOK = 'SAMEBOOK_ASKED';
const onPath = (name: string): boolean => Bun.which(name) !== null;

/** Runs a program with `input` on stdin, and gives back what it printed. */
function output(program: string, args: string[], input = '', timeout = TIME_LIMIT.quick): Promise<string> {
  return new Promise((done, failed) => {
    // It works from an empty place, so it doesn't pick up the project the person happens to be in.
    const child = spawn(program, args, { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], timeout, env: { ...process.env, [ASKED_BY_SAMEBOOK]: '1' } });
    let out = '', err = '';
    child.stdout.on('data', (d: Buffer) => { out += d; });
    child.stderr.on('data', (d: Buffer) => { err += d; });
    child.stdin.on('error', () => { /* it closed early; the exit code says why */ });
    child.on('error', failed);
    child.on('close', (code, signal) => {
      if (code === 0) return done(out);
      failed(new Error(signal ? 'it was stopped' : (err.trim() || out.trim()).split('\n').at(-1)?.slice(0, 200) || `it stopped with code ${code}`));
    });
    child.stdin.end(input);
  });
}

const succeeds = (program: string, args: string[]): Promise<boolean> => output(program, args, '', CHECK_LIMIT).then(() => true, () => false);
const inHome = (...path: string[]): boolean => existsSync(join(homedir(), ...path));
const hasKey = (...names: string[]): boolean => names.some((n) => !!process.env[n]);

/** Finds the JSON in an answer from a tool that can't be held to a shape. */
export function jsonIn(text: string): unknown {
  const from = text.indexOf('{'), to = text.lastIndexOf('}');
  if (from < 0 || to < from) throw new Error("its answer wasn't in the right shape");
  return JSON.parse(text.slice(from, to + 1));
}
const withShape = (prompt: string, schema: object): string =>
  `${prompt}\n\nDon't use any tools. Answer with one JSON object and nothing else. It must fit this JSON schema:\n${JSON.stringify(schema)}`;

/** Every AI tool Samebook can ask, best suited first: the first two can be held to an exact shape. */
const READERS: Reader[] = [
  {
    label: 'Claude Code', program: 'claude',
    ready: () => succeeds('claude', ['auth', 'status']),
    async answer(prompt, schema, effort = 'quick') {
      const out = await output('claude', ['-p', '--model', effort === 'quick' ? 'haiku' : 'sonnet', '--tools', '', '--setting-sources', '', '--strict-mcp-config',
        '--no-session-persistence', '--output-format', 'json', '--json-schema', JSON.stringify(schema)], prompt, TIME_LIMIT[effort]);
      return (JSON.parse(out) as { structured_output?: unknown }).structured_output;
    },
  },
  {
    label: 'Codex', program: 'codex',
    ready: () => succeeds('codex', ['login', 'status']),
    async answer(prompt, schema, effort = 'quick') {
      const dir = mkdtempSync(join(tmpdir(), 'samebook-'));
      try {
        const shape = join(dir, 'schema.json'), answer = join(dir, 'answer.json');
        writeFileSync(shape, JSON.stringify(schema));
        await output('codex', ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--disable', 'hooks', '--output-schema', shape, '-o', answer, '-'], prompt, TIME_LIMIT[effort]);
        return JSON.parse(readFileSync(answer, 'utf8'));
      } finally { rmSync(dir, { recursive: true, force: true }); }
    },
  },
  {
    label: 'Gemini', program: 'gemini',
    ready: async () => hasKey('GEMINI_API_KEY', 'GOOGLE_API_KEY') || inHome('.gemini', 'oauth_creds.json'),
    async answer(prompt, schema, effort = 'quick') {
      const out = await output('gemini', ['-p', 'Follow the instructions above.', '-o', 'json', '--approval-mode', 'plan', '--skip-trust'], withShape(prompt, schema), TIME_LIMIT[effort]);
      return jsonIn((jsonIn(out) as { response?: string }).response ?? '');
    },
  },
  {
    label: 'Cursor', program: 'cursor-agent',
    ready: () => succeeds('cursor-agent', ['status']),
    async answer(prompt, schema, effort = 'quick') {
      const out = await output('cursor-agent', ['-p', '--mode', 'ask', '--output-format', 'json', '--trust'], withShape(prompt, schema), TIME_LIMIT[effort]);
      return jsonIn((jsonIn(out) as { result?: string }).result ?? '');
    },
  },
];

/** Every AI tool on this computer, starting with the one that has this command. Whether they're signed in shows when they're asked. */
export const readersFrom = (program: string): Reader[] =>
  READERS.filter((r) => onPath(r.program)).sort((a, b) => Number(b.program === program) - Number(a.program === program));

/** The AI tools on this computer that say they're signed in, best suited first. */
export async function findReaders(): Promise<Reader[]> {
  const found = READERS.filter((r) => onPath(r.program));
  const ready = await Promise.all(found.map((r) => r.ready()));
  return found.filter((_, i) => ready[i]);
}

/** The JSON shape an answer must have, with every field filled in. */
export const object = (properties: Record<string, object>): object => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

/** Asks the first AI that gives a good answer. One that can't is dropped from the list, so it's only tried once. */
export async function askAny<T>(readers: Reader[], prompt: string, shape: object, effort: Effort, read: (answer: unknown) => T): Promise<T> {
  const problems: string[] = [];
  for (const reader of [...readers]) {
    try { return read(await reader.answer(prompt, shape, effort)); }
    catch (e) {
      problems.push(`${reader.label} couldn't answer: ${errorMessage(e)}`);
      const at = readers.indexOf(reader);
      if (at >= 0) readers.splice(at, 1);
    }
  }
  throw new Error(problems.join('. ') || 'No signed-in AI could answer');
}
