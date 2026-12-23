// The shared book. Every AI helper reads and writes this one file.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  KINDS, KIND_TITLES, DEFAULT_PAGE, LEARNING_PAGE, SUGGESTED, isKind, isOpens,
  type AddResult, type HistoryEntry, type Kind, type ListOptions, type NewNote, type NewPage, type Note,
  type NoteChanges, type OpenRequest, type OpenedBook, type Page, type PageChanges, type Similar,
  errorMessage,
} from './types.ts';

export { KINDS, KIND_TITLES, DEFAULT_PAGE };

export const samebookHome = (): string => process.env.SAMEBOOK_HOME || join(homedir(), '.samebook');

/** A whole book, as it's saved in a file. */
export interface BookData { pages: Page[]; notes: Note[] }

/** Rows as SQLite stores them. */
interface NoteRow {
  id: string; page: string; kind: string; text: string; why: string | null; tags: string; source: string | null;
  created_at: string; updated_at: string; deleted_at: string | null; superseded_by: string | null; history: string;
}
interface PageRow {
  name: string; title: string; about: string | null; opens: string; folders: string; includes: string;
  created_at: string; updated_at: string; deleted_at: string | null;
}

export function openStore(dir: string = samebookHome()): Store {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'samebook.db'));
  // Several AI tools can open a new book at the same moment, so they wait for each other.
  db.exec('PRAGMA busy_timeout = 5000');
  useWal(db);
  const store = new Store(db);
  db.exec('BEGIN IMMEDIATE');
  try {
    createTables(db);
    store.ensureGeneral();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  dailyBackup(db, dir);
  return store;
}

/** Lets readers and a writer work together. SQLite doesn't wait its turn for this one setting, so we try again. */
function useWal(db: DatabaseSync): void {
  const deadline = Date.now() + 5000;
  for (;;) {
    try { db.exec('PRAGMA journal_mode = WAL'); return; }
    catch (e) {
      if (Date.now() > deadline || !/locked|busy/i.test(errorMessage(e))) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

function createTables(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS pages (
    name TEXT PRIMARY KEY, title TEXT NOT NULL, about TEXT, opens TEXT NOT NULL DEFAULT 'topic',
    folders TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT)`);
  db.exec(`CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY, page TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, why TEXT,
    tags TEXT NOT NULL DEFAULT '', source TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, superseded_by TEXT, history TEXT NOT NULL DEFAULT '[]')`);
  // Upgrade books made by older versions.
  const pageCols = new Set((db.prepare('PRAGMA table_info(pages)').all() as unknown as { name: string }[]).map((c) => c.name));
  if (!pageCols.has('includes')) db.exec("ALTER TABLE pages ADD COLUMN includes TEXT NOT NULL DEFAULT '[]'");
}

// ---- backups --------------------------------------------------------------------
export const backupsDir = (dir: string = samebookHome()): string => join(dir, 'backups');
const KEEP_BACKUPS = 14;

/** Once a day, save a copy of the book. Keeps the last 14 days. Never throws. */
function dailyBackup(db: DatabaseSync, dir: string): void {
  try {
    const folder = backupsDir(dir);
    const file = join(folder, `samebook-${new Date().toISOString().slice(0, 10)}.db`);
    if (existsSync(file)) return;
    mkdirSync(folder, { recursive: true });
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const all = readdirSync(folder).filter((f) => /^samebook-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) rmSync(join(folder, old));
  } catch { /* a missed backup must never break anything */ }
}

export function listBackups(dir: string = samebookHome()): string[] {
  const folder = backupsDir(dir);
  return existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.db')).sort().reverse() : [];
}

// ---- secrets --------------------------------------------------------------------
/** Text that looks like a key, token or password. Such notes are refused. */
const SECRETY = /(sk[-_][a-z0-9]{6,}|\b(api[_-]?key|secret|token|password|passwd)\b\s*[:=]|bearer\s+[a-z0-9._-]{8,}|-----BEGIN|\b[a-f0-9]{32,}\b|\bgh[pousr]_[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{16}\b)/i;
export const looksSecret = (text: string | undefined): boolean => !!text && SECRETY.test(text);
function refuseSecrets(...texts: (string | undefined)[]): void {
  if (texts.some(looksSecret)) throw new Error('that looks like a password, key or token. Samebook never saves those.');
}

// ---- small helpers ----------------------------------------------------------
const cleanTags = (tags: string[] | string | undefined): string[] =>
  [...new Set((Array.isArray(tags) ? tags : String(tags ?? '').split(','))
    .map((t) => String(t).trim().toLowerCase()).filter(Boolean))];

/** "Email Writing!" -> "email-writing" */
export const pageName = (s: string): string =>
  String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
export const titleFrom = (name: string): string => name.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

export const normFolder = (p: string): string => resolve(String(p)).replace(/[\\/]+$/, '');
const inFolder = (folder: string, root: string): boolean => folder === root || folder.startsWith(root + sep);

const toNote = (r: NoteRow): Note => ({
  id: r.id, page: r.page, kind: isKind(r.kind) ? r.kind : 'rule', text: r.text, why: r.why || undefined,
  tags: r.tags ? r.tags.split(',').filter(Boolean) : [], source: r.source || undefined,
  created_at: r.created_at, updated_at: r.updated_at,
  deleted_at: r.deleted_at || undefined, superseded_by: r.superseded_by || undefined,
  history: JSON.parse(r.history || '[]') as HistoryEntry[],
});
const toPage = (r: PageRow): Page => ({
  name: r.name, title: r.title, about: r.about || undefined, opens: isOpens(r.opens) ? r.opens : 'topic',
  folders: JSON.parse(r.folders || '[]') as string[], includes: JSON.parse(r.includes || '[]') as string[],
  created_at: r.created_at, updated_at: r.updated_at,
  deleted_at: r.deleted_at || undefined,
});

export const isActive = (n: Note): boolean => !n.deleted_at && !n.superseded_by;
const now = (): string => new Date().toISOString();
// A time that is always after `prev`, so a change always counts as newer when syncing.
const after = (prev?: string): string => {
  const p = prev ? Date.parse(prev) : 0;
  return new Date(Math.max(Date.now(), p + 1)).toISOString();
};

function checkKind(kind: unknown): asserts kind is Kind {
  if (!isKind(kind)) throw new Error(`kind must be one of: ${KINDS.join(', ')}`);
}

// ---- word matching (clashes and topics) -------------------------------------
const STOP = new Set(('the a an and or but to of in on for with is are be it this that use using always never ' +
  "not no do dont don't prefer i we my our you your should must avoid like when than over all any make add " +
  'new page task work about from into what how who why where which people see look feel time').split(' '));
/** Short words that do say what a message is about. Other words this short, like "at", don't. */
const SHORT = new Set(['ui', 'ux', 'db', 'js', 'ts', 'qa', 'ci']);
const NEG = /\b(never|don'?t|do not|avoid|no|not|stop|without|instead of)\b/i;
export const words = (s: string): Set<string> => new Set(s.toLowerCase().replace(/[^a-z0-9#+.\s-]/g, ' ').split(/[\s-]+/)
  .map((w) => w.replace(/^[.]+|[.]+$/g, '')).filter((w) => (w.length > 2 || SHORT.has(w)) && !STOP.has(w)));
// "buttons" -> "button", "styles" -> "style", "fixes" -> "fix", "categories" -> "category".
const stem = (w: string): string => {
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(x|ch|sh|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
};

function overlap(a: string, b: string): { score: number; shared: string[] } {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return { score: 0, shared: [] };
  const shared = [...A].filter((w) => B.has(w));
  return { score: shared.length / Math.min(A.size, B.size), shared };
}

/** Starts the tag that says which chapter something in Learning may belong in. */

// ---- the store --------------------------------------------------------------
export class Store {
  constructor(private readonly db: DatabaseSync) {}

  /** Write a full, consistent copy of the book to a file. */
  saveCopy(file: string): void {
    mkdirSync(join(file, '..'), { recursive: true });
    this.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  }

  close(): void { this.db.close(); }

  // ---------- pages ----------
  #pageRow(name: string): PageRow | undefined {
    return (this.db.prepare('SELECT * FROM pages WHERE name = ?').get(name) as PageRow | undefined) ?? undefined;
  }

  #writePage(p: Page): void {
    this.db.prepare(`INSERT OR REPLACE INTO pages (name, title, about, opens, folders, includes, created_at, updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(p.name, p.title, p.about || null, p.opens, JSON.stringify(p.folders), JSON.stringify(p.includes ?? []),
        p.created_at, p.updated_at, p.deleted_at || null);
  }

  ensureGeneral(): void {
    if (this.#pageRow(DEFAULT_PAGE)) return;
    const t = now();
    this.#writePage({ name: DEFAULT_PAGE, title: 'General', about: 'Likes and rules for every task',
      opens: 'always', folders: [], includes: [], created_at: t, updated_at: t });
  }

  page(name: string): Page | undefined {
    const r = this.#pageRow(pageName(name));
    return r && !r.deleted_at ? toPage(r) : undefined;
  }

  pages({ inactive = false }: { inactive?: boolean } = {}): Page[] {
    const rows = (this.db.prepare('SELECT * FROM pages ORDER BY created_at').all() as unknown as PageRow[]).map(toPage);
    const list = inactive ? rows : rows.filter((p) => !p.deleted_at);
    // General first, then by name.
    return list.sort((a, b) => (a.name === DEFAULT_PAGE ? -1 : b.name === DEFAULT_PAGE ? 1 : a.name.localeCompare(b.name)));
  }

  addPage({ name, title, about, opens = 'topic', folders = [], includes = [] }: NewPage): Page {
    const slug = pageName(name);
    if (!slug) throw new Error('page name is empty');
    if (!isOpens(opens)) throw new Error('opens must be "always" or "topic"');
    if (this.page(slug)) throw new Error(`there is already a page called "${slug}"`);
    const old = this.#pageRow(slug);
    const t = old ? after(old.updated_at) : now();
    const inc = [...new Set(includes.map(pageName))].filter((n) => n && n !== slug);
    const p: Page = { name: slug, title: title?.trim() || titleFrom(slug), about: about?.trim() || undefined, opens,
      folders: [...new Set(folders.map(normFolder))], includes: inc, created_at: old?.created_at ?? t, updated_at: t };
    this.#writePage(p);
    for (const n of inc) this.ensurePage(n);
    return p;
  }

  /** The page with this name, made on the spot if it doesn't exist yet. */
  ensurePage(name: string): { page: Page; created: boolean } {
    const found = this.page(name);
    return found ? { page: found, created: false } : { page: this.addPage({ name }), created: true };
  }

  updatePage(name: string, ch: PageChanges): Page {
    const p = this.page(name);
    if (!p) throw new Error(`no page called "${name}"`);
    const next: Page = { ...p, folders: [...p.folders] };
    if (ch.title !== undefined) next.title = ch.title.trim() || p.title;
    if (ch.about !== undefined) next.about = ch.about.trim() || undefined;
    if (ch.opens !== undefined) {
      if (!isOpens(ch.opens)) throw new Error('opens must be "always" or "topic"');
      next.opens = ch.opens;
    }
    if (ch.addFolder) next.folders = [...new Set([...next.folders, normFolder(ch.addFolder)])];
    if (ch.removeFolder) next.folders = next.folders.filter((f) => f !== normFolder(ch.removeFolder!));
    if (ch.addInclude) {
      const inc = this.ensurePage(ch.addInclude).page.name;
      if (inc === p.name) throw new Error('a page cannot include itself');
      next.includes = [...new Set([...next.includes, inc])];
    }
    if (ch.removeInclude) next.includes = next.includes.filter((n) => n !== pageName(ch.removeInclude!));
    next.updated_at = after(p.updated_at);
    this.#writePage(next);
    return next;
  }

  /** Tear out a page. Its notes move to another page (General by default). */
  removePage(name: string, { moveTo = DEFAULT_PAGE }: { moveTo?: string } = {}): { page: Page; moved: number } {
    const p = this.page(name);
    if (!p) throw new Error(`no page called "${name}"`);
    if (p.name === DEFAULT_PAGE) throw new Error('the General page cannot be removed');
    const target = this.page(moveTo);
    if (!target || target.name === p.name) throw new Error(`can't move notes to "${moveTo}"`);
    const notes = this.list({ pages: [p.name] });
    for (const n of notes) this.update(n.id, { page: target.name });
    const t = after(p.updated_at);
    this.#writePage({ ...p, deleted_at: t, updated_at: t });
    for (const other of this.pages()) if (other.includes.includes(p.name)) this.updatePage(other.name, { removeInclude: p.name });
    return { page: p, moved: notes.length };
  }

  /** The page pinned to this folder (the closest one), if any. */
  pageForFolder(folder: string): Page | undefined {
    const f = normFolder(folder);
    let best: { page: Page; len: number } | undefined;
    for (const p of this.pages()) {
      for (const root of p.folders) {
        if (inFolder(f, root) && (!best || root.length > best.len)) best = { page: p, len: root.length };
      }
    }
    return best?.page;
  }

  /** Decide which pages a task needs, and why. */
  open({ folder, topic, pages: asked = [] }: OpenRequest = {}): OpenedBook {
    const f = folder ? normFolder(folder) : null;
    const topicWords = new Set([...words(topic ?? '')].map(stem));
    const askedNames = new Set(asked.map(pageName));
    const all = this.pages().filter((p) => p.name !== LEARNING_PAGE || askedNames.has(LEARNING_PAGE));
    const byName = new Map(all.map((p) => [p.name, p]));
    const notesOf = new Map(all.map((p) => [p.name, this.list({ pages: [p.name] })]));
    const why = new Map<string, string>();

    // 1. Pages that open on their own.
    for (const p of all) {
      const notes = notesOf.get(p.name) ?? [];
      if (p.opens === 'always') why.set(p.name, 'always open');
      else if (f && p.folders.some((root) => inFolder(f, root))) why.set(p.name, `you are working in ${p.folders.find((root) => inFolder(f, root))}`);
      else if (askedNames.has(p.name)) why.set(p.name, 'asked for');
      else if (topicWords.size) {
        const pageWords = new Set([...words(`${p.name} ${p.title} ${p.about ?? ''} ${notes.flatMap((n) => n.tags).join(' ')}`)].map(stem));
        const hit = [...topicWords].find((w) => pageWords.has(w));
        if (hit) why.set(p.name, `the task is about "${hit}"`);
      }
    }
    // 2. Combined pages ("frontend" = design + coding) open when the task needs all their parts.
    for (const p of all) {
      if (why.has(p.name) || p.includes.length < 2) continue; // only pages that combine 2+ others
      if (p.includes.every((n) => why.has(n))) {
        why.set(p.name, `the task needs ${p.includes.map((n) => byName.get(n)?.title ?? n).join(' and ')}`);
      }
    }
    // 3. An open page brings the pages it includes (and theirs).
    let grew = true;
    while (grew) {
      grew = false;
      for (const name of [...why.keys()]) {
        for (const inc of byName.get(name)?.includes ?? []) {
          if (!why.has(inc) && byName.has(inc)) { why.set(inc, `part of ${byName.get(name)!.title}`); grew = true; }
        }
      }
    }

    const opened: OpenedBook['pages'] = [];
    const closed: Page[] = [];
    for (const p of all) {
      const w = why.get(p.name);
      if (w) opened.push({ page: p, why: w, notes: notesOf.get(p.name) ?? [] });
      else closed.push(p);
    }
    return { pages: opened, closed };
  }

  // ---------- notes ----------
  #noteRow(id: string): NoteRow | undefined {
    return (this.db.prepare('SELECT * FROM notes WHERE id = ?').get(String(id)) as NoteRow | undefined) ?? undefined;
  }

  get(id: string): Note | undefined {
    const r = this.#noteRow(id);
    return r ? toNote(r) : undefined;
  }

  #write(n: Note): void {
    this.db.prepare(`INSERT OR REPLACE INTO notes
      (id, page, kind, text, why, tags, source, created_at, updated_at, deleted_at, superseded_by, history)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(n.id, n.page, n.kind, n.text, n.why || null, n.tags.join(','), n.source || null, n.created_at,
        n.updated_at, n.deleted_at || null, n.superseded_by || null, JSON.stringify(n.history));
  }

  #snapshot(n: Note, change: string): HistoryEntry {
    return { at: now(), change, kind: n.kind, text: n.text, why: n.why, tags: n.tags, page: n.page };
  }

  /** Saved notes (on any page) that may repeat or clash with this text. */
  similar(text: string, { excludeId, kind }: { excludeId?: string; kind?: Kind } = {}): Similar[] {
    const neg = kind === 'avoid' || NEG.test(text);
    return this.list()
      .filter((n) => n.id !== excludeId && n.page !== LEARNING_PAGE)
      .map((n) => {
        const { score, shared } = overlap(text, n.text);
        const opposite = neg !== (n.kind === 'avoid' || NEG.test(n.text));
        return { note: n, score, shared, opposite };
      })
      .filter((s) => s.score >= 0.5 || (s.shared.length >= 1 && s.opposite && s.score >= 0.34))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
  }

  add({ page = DEFAULT_PAGE, kind = 'rule', text, why, tags, source, replaces }: NewNote): AddResult {
    checkKind(kind);
    const clean = String(text ?? '').trim();
    if (!clean) throw new Error('text is empty');
    refuseSecrets(clean, why);
    const { page: pg, created } = this.ensurePage(page);
    const same = this.db.prepare(`SELECT * FROM notes WHERE lower(text) = lower(?) AND page = ?
      AND deleted_at IS NULL AND superseded_by IS NULL`).get(clean, pg.name) as NoteRow | undefined;
    if (same) return { note: toNote(same), existed: true, similar: [] };

    const old = replaces ? this.get(replaces) : undefined;
    if (replaces && (!old || !isActive(old))) throw new Error(`no active note with id ${replaces} to replace`);
    const similar = old ? [] : this.similar(clean, { kind });

    let id: string;
    do { id = randomBytes(3).toString('hex'); } while (this.#noteRow(id));
    const t = now();
    this.#write({ id, page: pg.name, kind, text: clean, why: why?.trim() || undefined, tags: cleanTags(tags), source,
      created_at: t, updated_at: t, history: [] });
    if (old) {
      this.#write({ ...old, superseded_by: id, updated_at: after(old.updated_at),
        history: [...old.history, this.#snapshot(old, `replaced by ${id}`)] });
    }
    return { note: this.get(id)!, existed: false, similar, replaced: old, newPage: created ? pg : undefined };
  }

  // ---------- learning ----------
  /** Puts something a helper noticed in Learning, with the chapter it may belong in. Undefined if the user already has it or said no. */
  learn({ page, ...note }: NewNote): Note | undefined {
    const known = this.list({ inactive: true }).some((n) => n.text.toLowerCase() === String(note.text).trim().toLowerCase());
    if (known) return undefined;
    if (!this.page(LEARNING_PAGE)) this.addPage({ name: LEARNING_PAGE, about: 'What your AI tools noticed, waiting for you to sort' });
    return this.add({ ...note, page: LEARNING_PAGE, tags: [`${SUGGESTED}${pageName(page ?? guessPage(this, note.text))}`] }).note;
  }

  /** What's waiting in Learning, with the chapter each one may belong in. */
  learned(): { note: Note; suggested: string }[] {
    return this.list({ pages: [LEARNING_PAGE] }).map((note) => ({
      note, suggested: note.tags.find((t) => t.startsWith(SUGGESTED))?.slice(SUGGESTED.length) || guessPage(this, note.text),
    }));
  }

  /** Makes something from Learning a real note. */
  keep(id: string, page: string): Note {
    const note = this.get(id);
    if (note?.page !== LEARNING_PAGE) throw new Error(`nothing in Learning has the id ${id}`);
    return this.update(id, { page });
  }

  list({ pages, kind, query, inactive = false }: ListOptions = {}): Note[] {
    let rows = (this.db.prepare('SELECT * FROM notes ORDER BY created_at').all() as unknown as NoteRow[]).map(toNote);
    if (!inactive) rows = rows.filter(isActive);
    if (pages?.length) {
      const want = new Set(pages.map(pageName));
      rows = rows.filter((n) => want.has(n.page));
    }
    if (kind) rows = rows.filter((n) => n.kind === kind);
    if (query) {
      const qs = query.toLowerCase().split(/\s+/).filter(Boolean);
      rows = rows.filter((n) => {
        const hay = [n.text, n.why, n.tags.join(' '), n.kind, n.page].join(' ').toLowerCase();
        return qs.some((w) => hay.includes(w));
      });
    }
    return rows;
  }

  update(id: string, ch: NoteChanges): Note {
    const old = this.get(id);
    if (!old || !isActive(old)) throw new Error(`no active note with id ${id}`);
    const next: Note = { ...old };
    if (ch.kind !== undefined) { checkKind(ch.kind); next.kind = ch.kind; }
    if (ch.text !== undefined) next.text = String(ch.text).trim();
    if (ch.why !== undefined) next.why = String(ch.why).trim() || undefined;
    if (ch.tags !== undefined) next.tags = cleanTags(ch.tags);
    if (ch.page !== undefined) next.page = this.ensurePage(ch.page).page.name;
    // Once it leaves Learning, the suggestion has done its job.
    if (next.page !== LEARNING_PAGE) next.tags = next.tags.filter((t) => !t.startsWith(SUGGESTED));
    if (!next.text) throw new Error('text is empty');
    refuseSecrets(next.text, next.why);
    const change = ch.page !== undefined && next.page !== old.page ? `moved from page ${old.page}` : 'edited';
    next.history = [...old.history, this.#snapshot(old, change)];
    next.updated_at = after(old.updated_at);
    this.#write(next);
    return this.get(id)!;
  }

  remove(id: string): Note {
    const old = this.get(id);
    if (!old || !isActive(old)) throw new Error(`no active note with id ${id}`);
    const t = after(old.updated_at);
    this.#write({ ...old, deleted_at: t, updated_at: t, history: [...old.history, this.#snapshot(old, 'forgotten')] });
    return old;
  }

  restore(id: string): Note {
    const old = this.get(id);
    if (!old) throw new Error(`no note with id ${id}`);
    if (isActive(old)) return old;
    if (!this.page(old.page)) this.ensurePage(old.page);
    this.#write({ ...old, deleted_at: undefined, superseded_by: undefined, updated_at: after(old.updated_at),
      history: [...old.history, this.#snapshot(old, 'brought back')] });
    return this.get(id)!;
  }

  // ---------- syncing ----------
  /** Everything, including torn-out pages and forgotten notes. */
  dump(): BookData {
    return {
      pages: this.pages({ inactive: true }).sort((a, b) => a.name.localeCompare(b.name)),
      notes: this.list({ inactive: true }).sort((a, b) => a.id.localeCompare(b.id)),
    };
  }

  /** Merge a book from another computer. Newest change wins. */
  merge(data: unknown): { added: number; changed: number } {
    let added = 0, changed = 0;
    const { pages, notes } = readBook(data);
    for (const p of pages) {
      const mine = this.#pageRow(p.name);
      if (!mine) { this.#writePage(p); added++; }
      else if (p.updated_at > mine.updated_at) { this.#writePage(p); changed++; }
    }
    for (const n of notes) {
      const mine = this.get(n.id);
      if (!mine) { this.#write(n); added++; }
      else if (n.updated_at > mine.updated_at) { this.#write(n); changed++; }
      if (!this.page(n.page) && isActive(n)) this.ensurePage(n.page);
    }
    return { added, changed };
  }

  /** Go back to an older book, all or nothing. What changes back counts as a new change, so it also reaches other computers. */
  restoreFrom(data: unknown): void {
    const { pages, notes } = readBook(data);
    const same = (a: object, b: object): boolean => JSON.stringify({ ...a, updated_at: '' }) === JSON.stringify({ ...b, updated_at: '' });
    const newest = (a: string, b: string): string => after(a > b ? a : b);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const p of pages) {
        const mine = this.pages({ inactive: true }).find((x) => x.name === p.name);
        if (!mine) this.#writePage(p);
        else if (!same(p, mine)) this.#writePage({ ...p, updated_at: newest(p.updated_at, mine.updated_at) });
      }
      for (const n of notes) {
        const mine = this.get(n.id);
        if (!mine) this.#write(n);
        else if (!same(n, mine)) this.#write({ ...n, updated_at: newest(n.updated_at, mine.updated_at) });
      }
      const keptPages = new Set(pages.map((p) => p.name)), keptNotes = new Set(notes.map((n) => n.id));
      for (const n of this.list()) if (!keptNotes.has(n.id)) this.remove(n.id);
      for (const p of this.pages()) {
        if (keptPages.has(p.name) || p.name === DEFAULT_PAGE) continue;
        const t = after(p.updated_at);
        this.#writePage({ ...p, updated_at: t, deleted_at: t });
      }
      for (const n of this.list()) this.ensurePage(n.page);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
}

/** The usable pages and notes in a saved book. Damaged entries are left out. */
function readBook(data: unknown): BookData {
  const d = (data ?? {}) as { pages?: unknown[]; notes?: unknown[] };
  const pages = (d.pages ?? []).flatMap((raw): Page[] => {
    const r = raw as Partial<Page> | null;
    if (!r?.name || !r.title || !r.created_at || !r.updated_at) return [];
    return [{ ...(r as Page), opens: isOpens(r.opens) ? r.opens : 'topic',
      folders: Array.isArray(r.folders) ? r.folders : [], includes: Array.isArray(r.includes) ? r.includes : [] }];
  });
  const notes = (d.notes ?? []).flatMap((raw): Note[] => {
    const r = raw as Partial<Note> | null;
    if (!r?.id || !r.text || !r.page || !isKind(r.kind) || !r.created_at || !r.updated_at) return [];
    return [{ ...(r as Note), tags: cleanTags(r.tags), history: Array.isArray(r.history) ? r.history : [] }];
  });
  return { pages, notes };
}

// ---- plain text an AI helper (or a person) can read -------------------------
function notesByKind(notes: Note[], level: string): string[] {
  const out: string[] = [];
  for (const kind of KINDS) {
    const group = notes.filter((n) => n.kind === kind);
    if (!group.length) continue;
    out.push(`${level} ${KIND_TITLES[kind]}`);
    for (const n of group) {
      let line = `- ${n.text}`;
      if (n.why) line += ` (why: ${n.why})`;
      if (n.tags.length) line += ` [tags: ${n.tags.join(', ')}]`;
      out.push(`${line}  {id: ${n.id}}`);
    }
  }
  return out;
}

const pageLine = (p: Page): string =>
  `${p.name}${p.about ? ` (${p.about})` : ''}${p.includes.length ? ` [includes ${p.includes.join(' + ')}]` : ''}` +
  `${p.folders.length ? ` [opens in ${p.folders.join(', ')}]` : ''}`;

/** What a helper sees when it opens the book. */
/** The chapter a new note most likely belongs in: the best topic match, else General. */
export function guessPage(store: Store, text: string): string {
  const hit = store.open({ topic: text }).pages.find((x) => x.page.opens !== 'always' && x.why.startsWith('the task is about'));
  return hit?.page.name ?? DEFAULT_PAGE;
}

/** Find a note by its id or the start of it. Returns undefined if none or more than one match. */
export function findNote(store: Store, raw: string): { note?: Note; matches: Note[] } {
  const id = raw.replace(/^#/, '').toLowerCase();
  const exact = store.get(id);
  if (exact) return { note: exact, matches: [exact] };
  const matches = id.length >= 2 ? store.list({ inactive: true }).filter((n) => n.id.startsWith(id)) : [];
  return { note: matches.length === 1 ? matches[0] : undefined, matches };
}

export function formatOpened(book: OpenedBook): string {
  const out = ["# The user's Samebook: their likes, rules and decisions", ''];
  const withNotes = book.pages.filter((p) => p.notes.length);
  if (!withNotes.length) out.push('Nothing saved on the open pages yet.', '');
  for (const { page, why, notes } of withNotes) {
    out.push(`## Page: ${page.title}  (${why})`, ...notesByKind(notes, '###'), '');
  }
  if (book.closed.length) {
    out.push('## Other pages (closed)',
      'Open one with samebook_recall pages=["name"] if the task needs it:',
      ...book.closed.map((p) => `- ${pageLine(p)}`));
  }
  return out.join('\n').trimEnd();
}

// ---- compact text for AI helpers (every token counts) ------------------------------
const SHORT_KIND: Record<Kind, string> = { rule: 'do', like: 'like', avoid: 'avoid', decision: 'decided' };

function compactNote(n: Note, ids: boolean): string {
  return `${SHORT_KIND[n.kind]}: ${n.text}${n.why ? ` (why: ${n.why})` : ''}${ids ? ` #${n.id}` : ''}`;
}

/**
 * The book in as few tokens as possible:
 *   [General]
 *   avoid: No purple gradients (why: looks generic)
 *   Closed chapters: backend, coding
 */
export function formatCompact(book: OpenedBook, { ids = false, closed = true }: { ids?: boolean; closed?: boolean } = {}): string {
  const out: string[] = [];
  for (const { page, notes } of book.pages) {
    if (!notes.length) continue;
    out.push(`[${page.title}]`, ...KINDS.flatMap((k) => notes.filter((n) => n.kind === k).map((n) => compactNote(n, ids))));
  }
  if (closed && book.closed.length) out.push(`Closed chapters (open with samebook_recall if needed): ${book.closed.map((p) => p.name).join(', ')}`);
  return out.join('\n');
}

/** A plain list of notes, grouped by page. */
export function formatNotes(notes: Note[], pages: Page[]): string {
  if (!notes.length) return 'No notes yet.';
  const out: string[] = [];
  const names = [...new Set([...pages.map((p) => p.name), ...notes.map((n) => n.page)])];
  for (const name of names) {
    const group = notes.filter((n) => n.page === name);
    if (!group.length) continue;
    const p = pages.find((x) => x.name === name);
    out.push(`== ${p?.title ?? name} ==`, ...notesByKind(group, '  #'), '');
  }
  return out.join('\n').trimEnd();
}

export function formatPages(pages: Page[], counts: Map<string, number>): string {
  return pages.map((p) => `${p.name.padEnd(16)} ${String(counts.get(p.name) ?? 0).padStart(3)} notes  ` +
    `${p.opens === 'always' ? 'always open' : 'opens by topic'}${p.folders.length ? ` + in ${p.folders.join(', ')}` : ''}` +
    `${p.includes.length ? ` (includes ${p.includes.join(' + ')})` : ''}` +
    `${p.about ? `  - ${p.about}` : ''}`).join('\n');
}

export function formatSimilar(similar: Similar[]): string {
  if (!similar.length) return '';
  return '\n\nHeads up, this may repeat or clash with:\n' + similar.map((s) =>
    `- ${s.note.text} {id: ${s.note.id}, page: ${s.note.page}}${s.opposite ? ' (looks like the opposite!)' : ''}`).join('\n') +
    '\nAsk the user which one wins. To replace an old one, forget it or save again with "replaces".';
}

export function formatHistory(n: Note): string {
  const lines = [`${n.text}  {id: ${n.id}, page: ${n.page}}`,
    `  status: ${n.deleted_at ? 'forgotten' : n.superseded_by ? `replaced by ${n.superseded_by}` : 'active'}`,
    `  saved: ${n.created_at}${n.source ? ` by ${n.source}` : ''}`];
  for (const h of n.history) lines.push(`  ${h.at}  ${h.change}: was "${h.text}" (${h.kind}, page ${h.page})`);
  return lines.join('\n');
}
