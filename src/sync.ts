// Share your notebook between computers (or with a team) through a private git repo.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { samepageHome, type Store } from './store.ts';

const run = promisify(execFile);
const FILE = 'memories.json';
export const syncDir = (): string => join(samepageHome(), 'sync');
export const isSyncSetUp = (): boolean => existsSync(join(syncDir(), '.git'));

export interface SyncResult {
  pulled: { added: number; changed: number };
  pushed: boolean;
}

const git = async (args: string[], cwd: string = syncDir()): Promise<string> => {
  const r = await run('git', args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60_000 });
  return r.stdout.trim();
};
const gitOk = (args: string[]): Promise<boolean> => git(args).then(() => true, () => false);

export async function setupSync(url: string): Promise<void> {
  if (isSyncSetUp()) {
    throw new Error(`sync is already set up (${await git(['remote', 'get-url', 'origin'])}). Run "samepage sync off" first.`);
  }
  try {
    await git(['clone', '-q', url, syncDir()], samepageHome());
  } catch (e) {
    rmSync(syncDir(), { recursive: true, force: true });
    const detail = (e as { stderr?: string }).stderr?.trim() || (e instanceof Error ? e.message : String(e));
    throw new Error(`could not reach that repo: ${detail}`);
  }
}

export function turnOffSync(): void {
  rmSync(syncDir(), { recursive: true, force: true });
}

/** Pull what others saved, add what you saved, push. Safe to run any time. */
export async function sync(store: Store): Promise<SyncResult> {
  if (!isSyncSetUp()) throw new Error('sync is not set up. Run: samepage sync setup <private git repo url>');
  const file = join(syncDir(), FILE);
  const pulled = { added: 0, changed: 0 };

  for (let attempt = 1; attempt <= 3; attempt++) {
    await git(['fetch', '-q', 'origin']).catch(() => {});
    const branch = await git(['symbolic-ref', '--short', 'HEAD']).catch(() => 'main');
    // Everything this computer knows is already in the notebook, so it's safe to
    // jump to the shared version and re-write it from the notebook.
    if (await gitOk(['rev-parse', '--verify', '-q', `origin/${branch}`])) {
      await git(['reset', '-q', '--hard', `origin/${branch}`]);
    }
    if (existsSync(file)) {
      const incoming: unknown = JSON.parse(readFileSync(file, 'utf8') || '[]');
      const r = store.merge(Array.isArray(incoming) ? incoming : []);
      pulled.added += r.added;
      pulled.changed += r.changed;
    }
    const next = JSON.stringify(store.all().sort((a, b) => a.id.localeCompare(b.id)), null, 2) + '\n';
    if (existsSync(file) && readFileSync(file, 'utf8') === next) return { pulled, pushed: false };

    writeFileSync(file, next);
    await git(['add', FILE]);
    // Uses your own git name, so the sync history shows you (falls back if git has no name set).
    const msg = `samepage sync from ${hostname()}`;
    if (!(await gitOk(['commit', '-q', '-m', msg]))) {
      await git(['-c', 'user.name=samepage', '-c', 'user.email=samepage@localhost', 'commit', '-q', '-m', msg]);
    }
    if (await gitOk(['push', '-q', 'origin', `HEAD:${branch}`])) return { pulled, pushed: true };
    // Someone else pushed first: go around again.
  }
  throw new Error('could not push after 3 tries (is the repo reachable and do you have write access?)');
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Fire-and-forget sync used after changes. Never throws, never blocks. */
export function syncSoon(store: Store, delayMs = 3000): void {
  if (!isSyncSetUp()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { sync(store).catch(() => {}); }, delayMs);
  timer.unref?.();
}
