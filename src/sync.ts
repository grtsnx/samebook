// Share your book between computers (or with a team) through a private git repo.
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { git as runGit, gitError, isPublicOnGitHub } from './git.ts';
import { addRepoGuide } from './import-guide.ts';
import { samebookHome, type Store } from './store.ts';

const FILE = 'book.json';
export const syncDir = (): string => join(samebookHome(), 'sync');
export const isSyncSetUp = (): boolean => existsSync(join(syncDir(), '.git'));

export interface SyncResult {
  pulled: { added: number; changed: number };
  pushed: boolean;
}

const git = (args: string[], cwd: string = syncDir()): Promise<string> => runGit(args, cwd);
const gitOk = (args: string[]): Promise<boolean> => git(args).then(() => true, () => false);

export async function setupSync(url: string): Promise<void> {
  if (isSyncSetUp()) {
    throw new Error(`sync is already set up (${await git(['remote', 'get-url', 'origin'])}). Run "samebook sync off" first.`);
  }
  if (await isPublicOnGitHub(url)) throw new Error('that repo is public, so anyone could read your book. Make it private on GitHub first');
  try {
    await git(['clone', '-q', url, syncDir()], samebookHome());
  } catch (e) {
    rmSync(syncDir(), { recursive: true, force: true });
    throw new Error(`could not reach that repo: ${gitError(e)}`);
  }
}

export function turnOffSync(): void {
  rmSync(syncDir(), { recursive: true, force: true });
}

/** Pull what others saved, add what you saved, push. Safe to run any time. */
export async function sync(store: Store): Promise<SyncResult> {
  if (!isSyncSetUp()) throw new Error('sync is not set up. Run: samebook sync setup <private git repo url>');
  const file = join(syncDir(), FILE);
  const pulled = { added: 0, changed: 0 };

  for (let attempt = 1; attempt <= 3; attempt++) {
    await git(['fetch', '-q', 'origin']).catch(() => {});
    const branch = await git(['symbolic-ref', '--short', 'HEAD']).catch(() => 'main');
    // Everything this computer knows is already in the book, so it's safe to
    // jump to the shared version and re-write it from the book.
    if (await gitOk(['rev-parse', '--verify', '-q', `origin/${branch}`])) {
      await git(['reset', '-q', '--hard', `origin/${branch}`]);
    }
    if (existsSync(file)) {
      const r = store.merge(JSON.parse(readFileSync(file, 'utf8') || '{}'));
      pulled.added += r.added;
      pulled.changed += r.changed;
    }
    const next = JSON.stringify(store.dump(), null, 2) + '\n';
    const guideAdded = addRepoGuide(syncDir());
    if (!guideAdded && existsSync(file) && readFileSync(file, 'utf8') === next) return { pulled, pushed: false };

    writeFileSync(file, next);
    await git(['add', FILE, 'IMPORT.md']);
    // Git on Windows can change the line endings, so the file looks different when nothing in it is.
    if (await gitOk(['diff', '--cached', '--quiet'])) return { pulled, pushed: false };
    // Uses your own git name, so the sync history shows you (falls back if git has no name set).
    const msg = `samebook sync from ${hostname()}`;
    if (!(await gitOk(['commit', '-q', '-m', msg]))) {
      await git(['-c', 'user.name=samebook', '-c', 'user.email=samebook@localhost', 'commit', '-q', '-m', msg]);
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
