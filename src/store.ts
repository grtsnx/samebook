// The shared notebook. Every AI helper reads and writes this one file.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  KINDS, KIND_TITLES, isKind,
  type AddResult, type HistoryEntry, type Kind, type ListOptions, type Memory, type MemoryChanges,
  type NewMemory, type Similar,
} from './types.ts';

export { KINDS, KIND_TITLES };

export const samepageHome = (): string => process.env.SAMEPAGE_HOME || join(homedir(), '.samepage');

const COLUMNS: Record<string, string> = {
  id: 'TEXT PRIMARY KEY', kind: 'TEXT NOT NULL', text: 'TEXT NOT NULL', why: 'TEXT',
  tags: "TEXT NOT NULL DEFAULT ''", project: 'TEXT', source: 'TEXT',
  created_at: 'TEXT NOT NULL', updated_at: 'TEXT NOT NULL',
  deleted_at: 'TEXT', superseded_by: 'TEXT', history: "TEXT NOT NULL DEFAULT '[]'",
};

/** One row as SQLite stores it. */
interface Row {
  id: string; kind: string; text: string; why: string | null; tags: string; project: string | null;
  source: string | null; created_at: string; updated_at: string; deleted_at: string | null;
  superseded_by: string | null; history: string;
}

export function openStore(dir: string = samepageHome()): Store {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'samepage.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(`CREATE TABLE IF NOT EXISTS memories (${Object.entries(COLUMNS).map(([k, v]) => `${k} ${v}`).join(', ')})`);
  // Add any columns an older version didn't have.
  const cols = db.prepare('PRAGMA table_info(memories)').all() as unknown as { name: string }[];
  const have = new Set(cols.map((c) => c.name));
  for (const [k, v] of Object.entries(COLUMNS)) {
    if (!have.has(k)) db.exec(`ALTER TABLE memories ADD COLUMN ${k} ${v.replace(' PRIMARY KEY', '')}`);
  }
  return new Store(db);
}

const cleanTags = (tags: string[] | string | undefined): string[] =>
  [...new Set((Array.isArray(tags) ? tags : String(tags ?? '').split(','))
    .map((t) => String(t).trim().toLowerCase()).filter(Boolean))];

const toMemory = (r: Row): Memory => ({
  id: r.id, kind: isKind(r.kind) ? r.kind : 'rule', text: r.text, why: r.why || undefined,
  tags: r.tags ? r.tags.split(',').filter(Boolean) : [],
  project: r.project || undefined, source: r.source || undefined,
  created_at: r.created_at, updated_at: r.updated_at,
  deleted_at: r.deleted_at || undefined, superseded_by: r.superseded_by || undefined,
  history: JSON.parse(r.history || '[]') as HistoryEntry[],
});

export const isActive = (m: Memory): boolean => !m.deleted_at && !m.superseded_by;
export const normProject = (p: string | null | undefined): string | null =>
  p ? resolve(String(p)).replace(/[\\/]+$/, '') : null;
const now = (): string => new Date().toISOString();
// A time that is always after `prev`, so a change always counts as newer when syncing.
const after = (prev?: string): string => {
  const p = prev ? Date.parse(prev) : 0;
  return new Date(Math.max(Date.now(), p + 1)).toISOString();
};

function checkKind(kind: unknown): asserts kind is Kind {
  if (!isKind(kind)) throw new Error(`kind must be one of: ${KINDS.join(', ')}`);
}

// ---- clash finding ----------------------------------------------------------
const STOP = new Set(('the a an and or but to of in on for with is are be it this that use using always never ' +
  "not no do dont don't prefer i we my our you your should must avoid like when than over all any").split(' '));
const NEG = /\b(never|don'?t|do not|avoid|no|not|stop|without|instead of)\b/i;
const words = (s: string): Set<string> => new Set(s.toLowerCase().replace(/[^a-z0-9#+.\s-]/g, ' ').split(/\s+/)
  .map((w) => w.replace(/^[.-]+|[.-]+$/g, '')).filter((w) => w.length > 2 && !STOP.has(w)));

function overlap(a: string, b: string): { score: number; shared: string[] } {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return { score: 0, shared: [] };
  const shared = [...A].filter((w) => B.has(w));
  return { score: shared.length / Math.min(A.size, B.size), shared };
}

// ---- the store --------------------------------------------------------------
export class Store {
  constructor(private readonly db: DatabaseSync) {}

  #raw(id: string): Row | undefined {
    return (this.db.prepare('SELECT * FROM memories WHERE id = ?').get(String(id)) as Row | undefined) ?? undefined;
  }

  get(id: string): Memory | undefined {
    const r = this.#raw(id);
    return r ? toMemory(r) : undefined;
  }

  #write(m: Memory): void {
    this.db.prepare(`INSERT OR REPLACE INTO memories
      (id, kind, text, why, tags, project, source, created_at, updated_at, deleted_at, superseded_by, history)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(m.id, m.kind, m.text, m.why || null, m.tags.join(','), m.project || null,
        m.source || null, m.created_at, m.updated_at, m.deleted_at || null, m.superseded_by || null,
        JSON.stringify(m.history));
  }

  #snapshot(m: Memory, change: string): HistoryEntry {
    return { at: now(), change, kind: m.kind, text: m.text, why: m.why, tags: m.tags, project: m.project };
  }

  /** Saved memories that may repeat or clash with this text. */
  similar(text: string, { project, excludeId, kind }: { project?: string | null; excludeId?: string; kind?: Kind } = {}): Similar[] {
    const neg = kind === 'avoid' || NEG.test(text);
    return this.list({ project: project ?? null })
      .filter((m) => m.id !== excludeId)
      .map((m) => {
        const { score, shared } = overlap(text, m.text);
        const opposite = neg !== (m.kind === 'avoid' || NEG.test(m.text));
        return { memory: m, score, shared, opposite };
      })
      .filter((s) => s.score >= 0.5 || (s.shared.length >= 1 && s.opposite && s.score >= 0.34))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
  }

  add({ kind = 'rule', text, why, tags, project, source, replaces }: NewMemory): AddResult {
    checkKind(kind);
    const clean = String(text ?? '').trim();
    if (!clean) throw new Error('text is empty');
    const proj = normProject(project);
    const same = this.db.prepare(`SELECT * FROM memories WHERE lower(text) = lower(?) AND project IS ?
      AND deleted_at IS NULL AND superseded_by IS NULL`).get(clean, proj) as Row | undefined;
    if (same) return { memory: toMemory(same), existed: true, similar: [] };

    const old = replaces ? this.get(replaces) : undefined;
    if (replaces && (!old || !isActive(old))) throw new Error(`no active memory with id ${replaces} to replace`);
    const similar = old ? [] : this.similar(clean, { project: proj, kind });

    let id: string;
    do { id = randomBytes(3).toString('hex'); } while (this.#raw(id));
    const t = now();
    this.#write({ id, kind, text: clean, why: why?.trim() || undefined, tags: cleanTags(tags),
      project: proj || undefined, source, created_at: t, updated_at: t, history: [] });
    if (old) {
      this.#write({ ...old, superseded_by: id, updated_at: after(old.updated_at),
        history: [...old.history, this.#snapshot(old, `replaced by ${id}`)] });
    }
    return { memory: this.get(id)!, existed: false, similar, replaced: old };
  }

  list({ project, kind, query, inactive = false }: ListOptions = {}): Memory[] {
    let rows = (this.db.prepare('SELECT * FROM memories ORDER BY created_at').all() as unknown as Row[]).map(toMemory);
    if (!inactive) rows = rows.filter(isActive);
    if (project !== undefined) {
      const p = normProject(project);
      rows = rows.filter((m) => !m.project || (p !== null && (p === m.project || p.startsWith(m.project + sep))));
    }
    if (kind) rows = rows.filter((m) => m.kind === kind);
    if (query) {
      const qs = query.toLowerCase().split(/\s+/).filter(Boolean);
      rows = rows.filter((m) => {
        const hay = [m.text, m.why, m.tags.join(' '), m.kind].join(' ').toLowerCase();
        return qs.some((w) => hay.includes(w));
      });
    }
    return rows;
  }

  update(id: string, fields: MemoryChanges): Memory {
    const old = this.get(id);
    if (!old || !isActive(old)) throw new Error(`no active memory with id ${id}`);
    const next: Memory = { ...old };
    if (fields.kind !== undefined) { checkKind(fields.kind); next.kind = fields.kind; }
    if (fields.text !== undefined) next.text = String(fields.text).trim();
    if (fields.why !== undefined) next.why = String(fields.why).trim() || undefined;
    if (fields.tags !== undefined) next.tags = cleanTags(fields.tags);
    if (fields.project !== undefined) next.project = normProject(fields.project) || undefined;
    if (!next.text) throw new Error('text is empty');
    next.history = [...old.history, this.#snapshot(old, 'edited')];
    next.updated_at = after(old.updated_at);
    this.#write(next);
    return this.get(id)!;
  }

  remove(id: string): Memory {
    const old = this.get(id);
    if (!old || !isActive(old)) throw new Error(`no active memory with id ${id}`);
    const t = after(old.updated_at);
    this.#write({ ...old, deleted_at: t, updated_at: t, history: [...old.history, this.#snapshot(old, 'forgotten')] });
    return old;
  }

  restore(id: string): Memory {
    const old = this.get(id);
    if (!old) throw new Error(`no memory with id ${id}`);
    if (isActive(old)) return old;
    this.#write({ ...old, deleted_at: undefined, superseded_by: undefined, updated_at: after(old.updated_at),
      history: [...old.history, this.#snapshot(old, 'brought back')] });
    return this.get(id)!;
  }

  /** Everything, including forgotten and replaced memories (for syncing and history). */
  all(): Memory[] { return this.list({ inactive: true }); }

  /** Merge memories from another computer. Newest change wins. */
  merge(rows: unknown[]): { added: number; changed: number } {
    let added = 0, changed = 0;
    for (const raw of rows) {
      const r = raw as Partial<Memory> | null;
      if (!r?.id || !r.text || !isKind(r.kind) || !r.created_at || !r.updated_at) continue;
      const m: Memory = { ...(r as Memory), tags: cleanTags(r.tags), history: Array.isArray(r.history) ? r.history : [] };
      const mine = this.get(m.id);
      if (!mine) { this.#write(m); added++; }
      else if (m.updated_at > mine.updated_at) { this.#write(m); changed++; }
    }
    return { added, changed };
  }
}

// ---- plain text an AI helper (or a person) can read -------------------------
export function formatMemories(rows: Memory[], { heading = true }: { heading?: boolean } = {}): string {
  if (!rows.length) return 'No saved likes, rules or decisions yet.';
  const out = heading ? ["# The user's saved likes, rules and decisions (from Samepage)", ''] : [];
  for (const kind of KINDS) {
    const group = rows.filter((m) => m.kind === kind);
    if (!group.length) continue;
    out.push(`## ${KIND_TITLES[kind]}`);
    for (const m of group) {
      let line = `- ${m.text}`;
      if (m.why) line += ` (why: ${m.why})`;
      const extra = [m.project && `only in ${m.project}`, m.tags.length > 0 && `tags: ${m.tags.join(', ')}`]
        .filter(Boolean).join('; ');
      if (extra) line += ` [${extra}]`;
      out.push(`${line}  {id: ${m.id}}`);
    }
    out.push('');
  }
  return out.join('\n').trimEnd();
}

export function formatSimilar(similar: Similar[]): string {
  if (!similar.length) return '';
  return '\n\nHeads up, this may repeat or clash with:\n' + similar.map((s) =>
    `- ${s.memory.text} {id: ${s.memory.id}}${s.opposite ? ' (looks like the opposite!)' : ''}`).join('\n') +
    '\nAsk the user which one wins. To replace an old one, forget it or save again with "replaces".';
}

export function formatHistory(m: Memory): string {
  const lines = [`${m.text}  {id: ${m.id}}`,
    `  status: ${m.deleted_at ? 'forgotten' : m.superseded_by ? `replaced by ${m.superseded_by}` : 'active'}`,
    `  saved: ${m.created_at}${m.source ? ` by ${m.source}` : ''}`];
  for (const h of m.history) lines.push(`  ${h.at}  ${h.change}: was "${h.text}" (${h.kind})`);
  return lines.join('\n');
}
