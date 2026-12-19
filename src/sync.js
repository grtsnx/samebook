// Share your notebook between computers (or with a team) through a private git repo.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { samepageHome } from './store.js';

const run = promisify(execFile);
const FILE = 'memories.json';
export const syncDir = () => join(samepageHome(), 'sync');
export const isSyncSetUp = () => existsSync(join(syncDir(), '.git'));

const git = (args, cwd = syncDir()) =>
  run('git', args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60_000 })
    .then((r) => r.stdout.trim());
const gitOk = (args) => git(args).then(() => true, () => false);

export async function setupSync(url) {
  if (isSyncSetUp()) throw new Error(`sync is already set up (${await git(['remote', 'get-url', 'origin'])}). Run "samepage sync off" first.`);
  try {
    await git(['clone', '-q', url, syncDir()], samepageHome());
  } catch (e) {
    rmSync(syncDir(), { recursive: true, force: true });
    throw new Error(`could not reach that repo: ${e.stderr?.trim() || e.message}`);
  }
}

export function turnOffSync() {
  rmSync(syncDir(), { recursive: true, force: true });
}

// Pull what others saved, add what you saved, push. Safe to run any time.
export async function sync(store) {
  if (!isSyncSetUp()) throw new Error('sync is not set up. Run: samepage sync setup <private git repo url>');
  const file = join(syncDir(), FILE);
  let pulled = { added: 0, changed: 0 };
  let pushed = false;

  for (let attempt = 1; attempt <= 3; attempt++) {
    await git(['fetch', '-q', 'origin']).catch(() => {});
    const branch = await git(['symbolic-ref', '--short', 'HEAD']).catch(() => 'main');
    // Everything this computer knows is already in the notebook, so it's safe to
    // jump to the shared version and re-write it from the notebook.
    if (await gitOk(['rev-parse', '--verify', '-q', `origin/${branch}`])) {
      await git(['reset', '-q', '--hard', `origin/${branch}`]);
    }
    if (existsSync(file)) {
      const r = store.merge(JSON.parse(readFileSync(file, 'utf8') || '[]'));
      pulled = { added: pulled.added + r.added, changed: pulled.changed + r.changed };
    }
    const next = JSON.stringify(store.all().sort((a, b) => a.id.localeCompare(b.id)), null, 2) + '\n';
    if (existsSync(file) && readFileSync(file, 'utf8') === next) return { pulled, pushed };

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

// Fire-and-forget sync used after changes. Never throws, never blocks.
let timer = null;
export function syncSoon(store, delayMs = 3000) {
  if (!isSyncSetUp()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { sync(store).catch(() => {}); }, delayMs);
  timer.unref?.();
}
