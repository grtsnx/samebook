// The shared book. Every AI helper reads and writes this one file.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  KINDS, KIND_TITLES, DEFAULT_PAGE, isKind, isOpens,
  type AddResult, type HistoryEntry, type Kind, type ListOptions, type NewNote, type NewPage, type Note,
  type NoteChanges, type OpenRequest, type OpenedBook, type Page, type PageChanges, type Similar,
} from './types.ts';

export { KINDS, KIND_TITLES, DEFAULT_PAGE };

export const samebookHome = (): string => process.env.SAMEBOOK_HOME || join(homedir(), '.samebook');

/** Rows as SQLite stores them. */
interface NoteRow {
  id: string; page: string; kind: string; text: string; why: string | null; tags: string; source: string | null;
  created_at: string; updated_at: string; deleted_at: string | null; superseded_by: string | null; history: string;
}
interface PageRow {
  name: string; title: string; about: string | null; opens: string; folders: string;
  created_at: string; updated_at: string; deleted_at: string | null;
}

export function openStore(dir: string = samebookHome()): Store {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'samebook.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(`CREATE TABLE IF NOT EXISTS pages (
    name TEXT PRIMARY KEY, title TEXT NOT NULL, about TEXT, opens TEXT NOT NULL DEFAULT 'topic',
    folders TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT)`);
  db.exec(`CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY, page TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, why TEXT,
    tags TEXT NOT NULL DEFAULT '', source TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    deleted_at TEXT, superseded_by TEXT, history TEXT NOT NULL DEFAULT '[]')`);
  const store = new Store(db);
  store.ensureGeneral();
  return store;
}

// ---- small helpers ----------------------------------------------------------
const cleanTags = (tags: string[] | string | undefined): string[] =>
  [...new Set((Array.isArray(tags) ? tags : String(tags ?? '').split(','))
    .map((t) => String(t).trim().toLowerCase()).filter(Boolean))];

/** "Email Writing!" -> "email-writing" */
export const pageName = (s: string): string =>
  String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const titleFrom = (name: string): string => name.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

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
  folders: JSON.parse(r.folders || '[]') as string[], created_at: r.created_at, updated_at: r.updated_at,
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
  'new page task work about from into').split(' '));
const NEG = /\b(never|don'?t|do not|avoid|no|not|stop|without|instead of)\b/i;
export const words = (s: string): Set<string> => new Set(s.toLowerCase().replace(/[^a-z0-9#+.\s-]/g, ' ').split(/[\s-]+/)
  .map((w) => w.replace(/^[.]+|[.]+$/g, '')).filter((w) => w.length > 2 && !STOP.has(w)));
// "buttons" should match "button", "styles" should match "style".
const stem = (w: string): string => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

function overlap(a: string, b: string): { score: number; shared: string[] } {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return { score: 0, shared: [] };
  const shared = [...A].filter((w) => B.has(w));
  return { score: shared.length / Math.min(A.size, B.size), shared };
}

// ---- the store --------------------------------------------------------------
export class Store {
  constructor(private readonly db: DatabaseSync) {}

  // ---------- pages ----------
  #pageRow(name: string): PageRow | undefined {
    return (this.db.prepare('SELECT * FROM pages WHERE name = ?').get(name) as PageRow | undefined) ?? undefined;
  }

  #writePage(p: Page): void {
    this.db.prepare(`INSERT OR REPLACE INTO pages (name, title, about, opens, folders, created_at, updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(p.name, p.title, p.about || null, p.opens, JSON.stringify(p.folders), p.created_at, p.updated_at,
        p.deleted_at || null);
  }

  ensureGeneral(): void {
    if (this.#pageRow(DEFAULT_PAGE)) return;
    const t = now();
    this.#writePage({ name: DEFAULT_PAGE, title: 'General', about: 'Likes and rules for every task',
      opens: 'always', folders: [], created_at: t, updated_at: t });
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

  addPage({ name, title, about, opens = 'topic', folders = [] }: NewPage): Page {
    const slug = pageName(name);
    if (!slug) throw new Error('page name is empty');
    if (!isOpens(opens)) throw new Error('opens must be "always" or "topic"');
    if (this.page(slug)) throw new Error(`there is already a page called "${slug}"`);
    const old = this.#pageRow(slug);
    const t = old ? after(old.updated_at) : now();
    const p: Page = { name: slug, title: title?.trim() || titleFrom(slug), about: about?.trim() || undefined, opens,
      folders: [...new Set(folders.map(normFolder))], created_at: old?.created_at ?? t, updated_at: t };
    this.#writePage(p);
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
    const opened: OpenedBook['pages'] = [];
    const closed: Page[] = [];

    for (const p of this.pages()) {
      const notes = this.list({ pages: [p.name] });
      let why = '';
      if (p.opens === 'always') why = 'always open';
      else if (f && p.folders.some((root) => inFolder(f, root))) why = `you are working in ${p.folders.find((root) => inFolder(f, root))}`;
      else if (askedNames.has(p.name)) why = 'asked for';
      else if (topicWords.size) {
        const pageWords = new Set([...words(`${p.name} ${p.title} ${p.about ?? ''} ${notes.flatMap((n) => n.tags).join(' ')}`)].map(stem));
        const hit = [...topicWords].find((w) => pageWords.has(w));
        if (hit) why = `the task is about "${hit}"`;
      }
      if (why) opened.push({ page: p, why, notes });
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
      .filter((n) => n.id !== excludeId)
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
    if (!next.text) throw new Error('text is empty');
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
  dump(): { pages: Page[]; notes: Note[] } {
    return {
      pages: this.pages({ inactive: true }).sort((a, b) => a.name.localeCompare(b.name)),
      notes: this.list({ inactive: true }).sort((a, b) => a.id.localeCompare(b.id)),
    };
  }

  /** Merge a book from another computer. Newest change wins. */
  merge(data: unknown): { added: number; changed: number } {
    let added = 0, changed = 0;
    const d = (data ?? {}) as { pages?: unknown[]; notes?: unknown[] };
    for (const raw of d.pages ?? []) {
      const r = raw as Partial<Page> | null;
      if (!r?.name || !r.title || !r.created_at || !r.updated_at) continue;
      const p: Page = { ...(r as Page), opens: isOpens(r.opens) ? r.opens : 'topic',
        folders: Array.isArray(r.folders) ? r.folders : [] };
      const mine = this.#pageRow(p.name);
      if (!mine) { this.#writePage(p); added++; }
      else if (p.updated_at > mine.updated_at) { this.#writePage(p); changed++; }
    }
    for (const raw of d.notes ?? []) {
      const r = raw as Partial<Note> | null;
      if (!r?.id || !r.text || !r.page || !isKind(r.kind) || !r.created_at || !r.updated_at) continue;
      const n: Note = { ...(r as Note), tags: cleanTags(r.tags), history: Array.isArray(r.history) ? r.history : [] };
      const mine = this.get(n.id);
      if (!mine) { this.#write(n); added++; }
      else if (n.updated_at > mine.updated_at) { this.#write(n); changed++; }
      if (!this.page(n.page) && isActive(n)) this.ensurePage(n.page);
    }
    return { added, changed };
  }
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
  `${p.name}${p.about ? ` (${p.about})` : ''}${p.folders.length ? ` [opens in ${p.folders.join(', ')}]` : ''}`;

/** What a helper sees when it opens the book. */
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
