// Guides: longer sets of rules that someone publishes as a git repo, such as a design guide.
// You connect one once and every AI helper is told about it. A guide has a guide.json:
//   { "name": "taste", "title": "Taste", "version": "0.1.0", "file": "TASTE.md", "about": "designing UI" }
// Helpers get one short line with the file's path and read the guide only when a task needs it.
// A guide moves to what its author published only when the version in guide.json changes.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { pageName, samebookHome } from './store.ts';
import { errorMessage } from './types.ts';

const run = promisify(execFile);
const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'samebook.ts');
const MANIFEST = 'guide.json';
/** Guides you can connect by name alone. */
const DIRECTORY: Record<string, string> = { taste: 'grtsnx/taste' };

export interface GuideInfo { name: string; title: string; version: string; file: string; about: string }
export interface Guide extends GuideInfo { /** full path of the guide's text */ path: string }
export interface GuideUpdate { name: string; from: string; to: string; error?: string }

const guidesDir = (): string => join(samebookHome(), 'guides');

const git = async (args: string[], cwd: string): Promise<string> => {
  const r = await run('git', args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60_000 });
  return r.stdout.trim();
};

/** Checks a guide.json. Its words are shown to AI helpers, so they must be short and on one line. */
export function parseManifest(json: string): GuideInfo {
  let raw: Record<string, unknown> | null;
  try { raw = JSON.parse(json) as Record<string, unknown> | null; } catch { throw new Error(`${MANIFEST} isn't valid JSON`); }
  const field = (key: string, max: number): string => {
    const v = raw?.[key];
    if (typeof v !== 'string' || !v.trim() || v.length > max || /[\r\n]/.test(v)) {
      throw new Error(`${MANIFEST} needs "${key}": one line, ${max} characters at most`);
    }
    return v.trim();
  };
  const info = { name: field('name', 40), title: field('title', 60), version: field('version', 40), file: field('file', 200), about: field('about', 200) };
  if (pageName(info.name) !== info.name) throw new Error(`"name" in ${MANIFEST} can only use small letters, numbers and dashes`);
  if (!/^\d+\.\d+\.\d+$/.test(info.version)) throw new Error(`"version" in ${MANIFEST} must look like 1.0.0`);
  return info;
}

function readGuide(dir: string): Guide {
  if (!existsSync(join(dir, MANIFEST))) throw new Error(`that repo isn't a Samebook guide: it has no ${MANIFEST}`);
  const info = parseManifest(readFileSync(join(dir, MANIFEST), 'utf8'));
  const path = join(dir, info.file);
  if (!existsSync(path)) throw new Error(`${MANIFEST} points to ${info.file}, which isn't there`);
  if (!realpathSync(path).startsWith(realpathSync(dir) + sep)) throw new Error(`${MANIFEST} points outside the guide`);
  return { ...info, path };
}

/** Installed guides. A broken one is left out, so it can never break a chat. */
export function listGuides(): Guide[] {
  if (!existsSync(guidesDir())) return [];
  return readdirSync(guidesDir()).filter((d) => !d.startsWith('.')).sort().flatMap((d) => {
    try { return [readGuide(join(guidesDir(), d))]; } catch { return []; }
  });
}

/** Names that work without saying where the guide lives. */
export const knownGuides = (): string[] => [...new Set([...Object.keys(DIRECTORY), ...listGuides().map((g) => g.name)])];
export const isGuideSource = (s: string): boolean => s.includes('/') || knownGuides().includes(s);

/** "taste", "grtsnx/taste" or "github:grtsnx/taste" -> its GitHub address. Folders and full addresses are kept. */
export function guideUrl(source: string): string {
  if (Object.hasOwn(DIRECTORY, source)) source = DIRECTORY[source]!;
  const local = resolve(source.replace(/^~(?=\/)/, homedir()));
  if (existsSync(local)) return local;
  const short = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(source);
  return short ? `https://github.com/${short[1]}.git` : source;
}

/** Adds a guide. Connecting one you already have changes nothing. */
export async function connectGuide(source: string): Promise<Guide> {
  const have = listGuides().find((g) => g.name === source);
  if (have) return have;
  mkdirSync(guidesDir(), { recursive: true });
  const temp = mkdtempSync(join(guidesDir(), '.new-'));
  try {
    try { await git(['clone', '-q', '--depth', '1', '--', guideUrl(source), temp], guidesDir()); }
    catch (e) { throw new Error(`could not get that guide: ${(e as { stderr?: string }).stderr?.trim() || errorMessage(e)}`); }
    const { name } = readGuide(temp);
    const target = join(guidesDir(), name);
    if (existsSync(target)) throw new Error(`you already have a guide called "${name}". To swap it, first run: samebook disconnect ${name}`);
    renameSync(temp, target);
    return readGuide(target);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function removeGuide(name: string): void {
  const dir = join(guidesDir(), pageName(name));
  if (!pageName(name) || !existsSync(dir)) throw new Error(`no guide called "${name}" is connected`);
  rmSync(dir, { recursive: true, force: true });
}

/** Moves each guide to its newest version. If one can't be checked, it stays as it is. */
export async function updateGuides(): Promise<GuideUpdate[]> {
  return Promise.all(listGuides().map(async ({ name, version }) => {
    const dir = join(guidesDir(), name);
    try {
      await git(['fetch', '-q', '--depth', '1', 'origin', 'HEAD'], dir);
      const commit = await git(['rev-parse', 'FETCH_HEAD'], dir);
      const next = parseManifest(await git(['show', `${commit}:${MANIFEST}`], dir));
      if (next.name !== name) throw new Error(`the guide is now called "${next.name}"`);
      if (next.version === version) return { name, from: version, to: version };
      await git(['cat-file', '-e', `${commit}:${next.file}`], dir);
      await git(['reset', '-q', '--hard', commit], dir);
      return { name, from: version, to: next.version };
    } catch (e) {
      return { name, from: version, to: version, error: (e as { stderr?: string }).stderr?.trim() || errorMessage(e) };
    }
  }));
}

/** Looks for new versions in a separate process, so the chat never waits for the internet. */
export function updateGuidesInBackground(): void {
  if (!listGuides().length) return;
  const child = spawn(process.execPath, [BIN, 'guides', 'update'], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

/** How a user makes a guide their own: as notes in their book, which new versions can't overwrite. */
const PERSONAL = "The user's saved rules win over a guide. If they ask to change a guide, don't edit its file, new versions replace it: " +
  'save the change with samebook_remember (or run: samebook rule "<change>" -p <chapter>), naming the guide.';

/** What a helper is told about the guides. */
export const formatGuides = (guides: Guide[]): string => guides.length ? [
  ...guides.map((g) => `[Guide: ${g.title} v${g.version}] For ${g.about}. Before a task like that, read all of ${g.path} and follow it. ` +
    `If you can't open the file, call samebook_recall with pages ["${g.name}"].`),
  PERSONAL,
].join('\n') : '';
