// Running git, shared by sync, guides and link.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { errorMessage } from './types.ts';

const run = promisify(execFile);

/** Runs git without ever stopping to ask for a password. */
export async function git(args: string[], cwd: string): Promise<string> {
  const r = await run('git', args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60_000, maxBuffer: 64_000_000 });
  return r.stdout.trim();
}

/** What git itself said went wrong. */
export const gitError = (e: unknown): string => (e as { stderr?: string }).stderr?.trim() || errorMessage(e);

export const fromHome = (path: string): string => resolve(path.replace(/^~(?=\/|$)/, homedir()));

/** "ada/rules" or "github:ada/rules" -> its GitHub address. Folders and full addresses are kept. */
export function repoUrl(source: string): string {
  const local = fromHome(source);
  if (existsSync(local)) return local;
  const short = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(source);
  return short ? `https://github.com/${short[1]}.git` : source;
}

/** True when anyone can open this GitHub repo. Says false if it can't be checked. */
export async function isPublicOnGitHub(url: string): Promise<boolean> {
  const repo = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1];
  if (!repo) return false;
  try { return (await fetch(`https://github.com/${repo}`, { method: 'HEAD', signal: AbortSignal.timeout(10_000) })).ok; } catch { return false; }
}
