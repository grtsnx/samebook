// Sharing chapters with other people, and copying what someone shared with you.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { writeWhole } from './backup.ts';
import { fromHome, git, gitError, repoUrl } from './git.ts';
import { looksSecret, pageName, type Store } from './store.ts';
import { DEFAULT_PAGE, isKind, type Kind, type Note, type Page } from './types.ts';

const FORMAT = 'samebook-shared';
const MAX_TEXT = 500;

export interface SharedNote { page: string; kind: Kind; text: string; why?: string }

/** Saves the chosen chapters for someone else. Leaves out history, folders, dates and forgotten notes. */
export function shareChapters(store: Store, chapters: string[], folder: string): { file: string; notes: number } {
  const pages = chapters.map((c) => store.page(c)).filter((p): p is Page => !!p);
  const notes = store.list({ pages: pages.map((p) => p.name) });
  if (!pages.length || !notes.length) throw new Error('there are no notes to share there');
  const file = join(folder, `samebook-${pages.map((p) => p.name).join('-').slice(0, 60)}.json`);
  if (existsSync(file)) throw new Error(`${basename(file)} is already there. Move or delete it first`);
  writeWhole(file, {
    format: FORMAT,
    pages: pages.map(({ name, title, about }) => ({ name, title, about })),
    notes: notes.map(({ page, kind, text, why }) => ({ page, kind, text, why })),
  });
  return { file, notes: notes.length };
}

const oneLine = (s: unknown): string => (typeof s === 'string' ? s.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim() : '');

/** The notes in a shared file or a whole book. Anything odd, forgotten or secret-looking is left out. */
export function readShared(json: string): SharedNote[] | undefined {
  let data: { notes?: unknown } | null;
  try { data = JSON.parse(json) as { notes?: unknown } | null; } catch { return undefined; }
  if (!Array.isArray(data?.notes)) return undefined;
  return data.notes.flatMap((raw: Partial<Note> | null): SharedNote[] => {
    const text = oneLine(raw?.text), why = oneLine(raw?.why).slice(0, MAX_TEXT);
    if (!raw || !text || text.length > MAX_TEXT || !isKind(raw.kind) || raw.deleted_at || raw.superseded_by) return [];
    if (looksSecret(text) || looksSecret(why)) return [];
    return [{ page: pageName(String(raw.page ?? '')) || DEFAULT_PAGE, kind: raw.kind, text, why: why || undefined }];
  });
}

/** Gets what someone shared: a file, a folder, or a git repo such as "ada/rules". */
export async function fetchShared(source: string): Promise<SharedNote[]> {
  const local = fromHome(source);
  if (existsSync(local) && statSync(local).isFile()) {
    return readShared(readFileSync(local, 'utf8')) ?? notShared(source);
  }
  const temp = mkdtempSync(join(tmpdir(), 'samebook-link-'));
  try {
    let folder = local;
    if (!existsSync(local)) {
      if (/^[/~.]|\.json$/.test(source)) throw new Error(`there's nothing at ${source}`);
      folder = temp;
      try { await git(['clone', '-q', '--depth', '1', '--', repoUrl(source), temp], tmpdir()); }
      catch (e) { throw new Error(`could not open ${source}: ${gitError(e)}`); }
    }
    const found = readdirSync(folder, { withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith('.json'))
      .flatMap((f) => { const notes = readShared(readFileSync(join(folder, f.name), 'utf8')); return notes ? [notes] : []; });
    return found.length ? found.flat() : notShared(source);
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

function notShared(source: string): never {
  throw new Error(`there are no shared notes in ${source}. The other person makes them with "samebook share". If it's a guide, use "samebook connect"`);
}

/** The shared notes you don't have yet, each one once. */
export function newToYou(store: Store, notes: SharedNote[]): SharedNote[] {
  const have = new Set(store.list().map((n) => n.text.toLowerCase()));
  return notes.filter((n) => !have.has(n.text.toLowerCase()) && have.add(n.text.toLowerCase()));
}
