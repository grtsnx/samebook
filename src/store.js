// The shared notebook. Every AI helper reads and writes this one file.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';

export const KINDS = ['rule', 'like', 'avoid', 'decision'];
export const KIND_TITLES = {
  rule: 'Rules (always follow)',
  like: 'Likes (taste and style)',
  avoid: 'Avoid (never do)',
  decision: 'Decisions already made',
};

export const samepageHome = () => process.env.SAMEPAGE_HOME || join(homedir(), '.samepage');

const COLUMNS = {
  id: 'TEXT PRIMARY KEY', kind: 'TEXT NOT NULL', text: 'TEXT NOT NULL', why: 'TEXT',
  tags: "TEXT NOT NULL DEFAULT ''", project: 'TEXT', source: 'TEXT',
  created_at: 'TEXT NOT NULL', updated_at: 'TEXT NOT NULL',
  deleted_at: 'TEXT', superseded_by: 'TEXT', history: "TEXT NOT NULL DEFAULT '[]'",
};

export function openStore(dir = samepageHome()) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'samepage.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(`CREATE TABLE IF NOT EXISTS memories (${Object.entries(COLUMNS).map(([k, v]) => `${k} ${v}`).join(', ')})`);
  // Add any columns an older version didn't have.
  const have = new Set(db.prepare('PRAGMA table_info(memories)').all().map((c) => c.name));
  for (const [k, v] of Object.entries(COLUMNS)) {
    if (!have.has(k)) db.exec(`ALTER TABLE memories ADD COLUMN ${k} ${v.replace(' PRIMARY KEY', '')}`);
  }
  return new Store(db);
}

const cleanTags = (tags) =>
  [...new Set((Array.isArray(tags) ? tags : String(tags ?? '').split(','))
    .map((t) => String(t).trim().toLowerCase()).filter(Boolean))];

const toRow = (r) => r && ({
  id: r.id, kind: r.kind, text: r.text, why: r.why || undefined,
  tags: r.tags ? r.tags.split(',').filter(Boolean) : [],
  project: r.project || undefined, source: r.source || undefined,
  created_at: r.created_at, updated_at: r.updated_at,
  deleted_at: r.deleted_at || undefined, superseded_by: r.superseded_by || undefined,
  history: JSON.parse(r.history || '[]'),
});

export const isActive = (m) => !m.deleted_at && !m.superseded_by;
export const normProject = (p) => (p ? resolve(String(p)).replace(/[\\/]+$/, '') : null);
const now = () => new Date().toISOString();
// A time that is always after `prev`, so a change always counts as newer when syncing.
const after = (prev) => {
  const t = Date.now(), p = prev ? Date.parse(prev) : 0;
  return new Date(Math.max(t, p + 1)).toISOString();
};

function checkKind(kind) {
  if (!KINDS.includes(kind)) throw new Error(`kind must be one of: ${KINDS.join(', ')}`);
}

// ---- clash finding ----------------------------------------------------------
const STOP = new Set(('the a an and or but to of in on for with is are be it this that use using always never ' +
  'not no do dont don\'t prefer i we my our you your should must avoid like when than over all any').split(' '));
const NEG = /\b(never|don'?t|do not|avoid|no|not|stop|without|instead of)\b/i;
const words = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9#+.\s-]/g, ' ').split(/\s+/)
  .map((w) => w.replace(/^[.-]+|[.-]+$/g, '')).filter((w) => w.length > 2 && !STOP.has(w)));

function overlap(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return { score: 0, shared: [] };
  const shared = [...A].filter((w) => B.has(w));
  return { score: shared.length / Math.min(A.size, B.size), shared };
}

// ---- the store --------------------------------------------------------------
export class Store {
  constructor(db) { this.db = db; }

  #raw(id) { return this.db.prepare('SELECT * FROM memories WHERE id = ?').get(String(id)); }

  get(id) { return toRow(this.#raw(id)); }

  #write(m) {
    this.db.prepare(`INSERT OR REPLACE INTO memories
      (id, kind, text, why, tags, project, source, created_at, updated_at, deleted_at, superseded_by, history)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(m.id, m.kind, m.text, m.why || null, (m.tags || []).join(','), m.project || null,
        m.source || null, m.created_at, m.updated_at, m.deleted_at || null, m.superseded_by || null,
        JSON.stringify(m.history || []));
  }

  #snapshot(m, change) {
    return { at: now(), change, kind: m.kind, text: m.text, why: m.why, tags: m.tags, project: m.project };
  }

  // Saved memories that may repeat or clash with this text.
  similar(text, { project, excludeId, kind } = {}) {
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

  add({ kind = 'rule', text, why, tags, project, source, replaces }) {
    checkKind(kind);
    text = String(text ?? '').trim();
    if (!text) throw new Error('text is empty');
    project = normProject(project);
    const same = this.db.prepare(`SELECT * FROM memories WHERE lower(text) = lower(?) AND project IS ?
      AND deleted_at IS NULL AND superseded_by IS NULL`).get(text, project);
    if (same) return { memory: toRow(same), existed: true, similar: [] };

    const old = replaces ? this.get(replaces) : null;
    if (replaces && (!old || !isActive(old))) throw new Error(`no active memory with id ${replaces} to replace`);
    const similar = old ? [] : this.similar(text, { project, kind });

    let id;
    do { id = randomBytes(3).toString('hex'); } while (this.#raw(id));
    const t = now();
    this.#write({ id, kind, text, why: why?.trim(), tags: cleanTags(tags), project, source,
      created_at: t, updated_at: t, history: [] });
    if (old) {
      old.history.push(this.#snapshot(old, `replaced by ${id}`));
      this.#write({ ...old, superseded_by: id, updated_at: after(old.updated_at) });
    }
    return { memory: this.get(id), existed: false, similar, replaced: old || undefined };
  }

  // project: undefined = everything; a path = global ones + ones for that folder (or a parent folder);
  // null = global only.
  list({ project, kind, query, inactive = false } = {}) {
    let rows = this.db.prepare('SELECT * FROM memories ORDER BY created_at').all().map(toRow);
    if (!inactive) rows = rows.filter(isActive);
    if (project !== undefined) {
      const p = normProject(project);
      rows = rows.filter((m) => !m.project || (p && (p === m.project || p.startsWith(m.project + sep))));
    }
    if (kind) rows = rows.filter((m) => m.kind === kind);
    if (query) {
      const qs = String(query).toLowerCase().split(/\s+/).filter(Boolean);
      rows = rows.filter((m) => {
        const hay = [m.text, m.why, m.tags.join(' '), m.kind].join(' ').toLowerCase();
        return qs.some((w) => hay.includes(w));
      });
    }
    return rows;
  }

  update(id, fields) {
    const old = this.get(id);
    if (!old || !isActive(old)) throw new Error(`no active memory with id ${id}`);
    const next = { ...old };
    if (fields.kind !== undefined) { checkKind(fields.kind); next.kind = fields.kind; }
    if (fields.text !== undefined) next.text = String(fields.text).trim();
    if (fields.why !== undefined) next.why = String(fields.why).trim();
    if (fields.tags !== undefined) next.tags = cleanTags(fields.tags);
    if (fields.project !== undefined) next.project = normProject(fields.project) || undefined;
    if (!next.text) throw new Error('text is empty');
    next.history = [...old.history, this.#snapshot(old, 'edited')];
    next.updated_at = after(old.updated_at);
    this.#write(next);
    return this.get(id);
  }

  remove(id) {
    const old = this.get(id);
    if (!old || !isActive(old)) throw new Error(`no active memory with id ${id}`);
    const t = after(old.updated_at);
    this.#write({ ...old, deleted_at: t, updated_at: t, history: [...old.history, this.#snapshot(old, 'forgotten')] });
    return old;
  }

  restore(id) {
    const old = this.get(id);
    if (!old) throw new Error(`no memory with id ${id}`);
    if (isActive(old)) return old;
    this.#write({ ...old, deleted_at: null, superseded_by: null, updated_at: after(old.updated_at),
      history: [...old.history, this.#snapshot(old, 'brought back')] });
    return this.get(id);
  }

  // Everything, including forgotten and replaced memories (for syncing and history).
  all() { return this.list({ inactive: true }); }

  // Merge memories from another computer. Newest change wins.
  merge(rows) {
    let added = 0, changed = 0;
    for (const r of rows) {
      if (!r?.id || !r.text || !KINDS.includes(r.kind)) continue;
      const mine = this.get(r.id);
      if (!mine) { this.#write({ ...r, tags: cleanTags(r.tags) }); added++; }
      else if (r.updated_at > mine.updated_at) { this.#write({ ...r, tags: cleanTags(r.tags) }); changed++; }
    }
    return { added, changed };
  }
}

// ---- plain text an AI helper (or a person) can read -------------------------
export function formatMemories(rows, { heading = true } = {}) {
  if (!rows.length) return 'No saved likes, rules or decisions yet.';
  const out = heading ? ["# The user's saved likes, rules and decisions (from Samepage)", ''] : [];
  for (const kind of KINDS) {
    const group = rows.filter((m) => m.kind === kind);
    if (!group.length) continue;
    out.push(`## ${KIND_TITLES[kind]}`);
    for (const m of group) {
      let line = `- ${m.text}`;
      if (m.why) line += ` (why: ${m.why})`;
      const extra = [m.project && `only in ${m.project}`, m.tags.length && `tags: ${m.tags.join(', ')}`]
        .filter(Boolean).join('; ');
      if (extra) line += ` [${extra}]`;
      out.push(`${line}  {id: ${m.id}}`);
    }
    out.push('');
  }
  return out.join('\n').trimEnd();
}

export function formatSimilar(similar) {
  if (!similar?.length) return '';
  return '\n\nHeads up, this may repeat or clash with:\n' + similar.map((s) =>
    `- ${s.memory.text} {id: ${s.memory.id}}${s.opposite ? ' (looks like the opposite!)' : ''}`).join('\n') +
    '\nAsk the user which one wins. To replace an old one, forget it or save again with "replaces".';
}

export function formatHistory(m) {
  const lines = [`${m.text}  {id: ${m.id}}`,
    `  status: ${m.deleted_at ? 'forgotten' : m.superseded_by ? `replaced by ${m.superseded_by}` : 'active'}`,
    `  saved: ${m.created_at}${m.source ? ` by ${m.source}` : ''}`];
  for (const h of m.history) lines.push(`  ${h.at}  ${h.change}: was "${h.text}" (${h.kind})`);
  return lines.join('\n');
}
