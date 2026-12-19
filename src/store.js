// The shared memory box. Every AI helper reads and writes this one file.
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

export const samebookHome = () => process.env.Samebook_HOME || join(homedir(), '.samebook');

export function openStore(dir = samebookHome()) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'samebook.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS memories (
      id         TEXT PRIMARY KEY,
      kind       TEXT NOT NULL,
      text       TEXT NOT NULL,
      why        TEXT,
      tags       TEXT NOT NULL DEFAULT '',
      project    TEXT,
      source     TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  return new Store(db);
}

const cleanTags = (tags) =>
  [...new Set((Array.isArray(tags) ? tags : String(tags ?? '').split(','))
    .map((t) => t.trim().toLowerCase()).filter(Boolean))];

const toRow = (r) => r && ({
  id: r.id, kind: r.kind, text: r.text, why: r.why || undefined,
  tags: r.tags ? r.tags.split(',').filter(Boolean) : [],
  project: r.project || undefined, source: r.source || undefined,
  created_at: r.created_at, updated_at: r.updated_at,
});

export const normProject = (p) => (p ? resolve(String(p)).replace(/[\\/]+$/, '') : null);

function checkKind(kind) {
  if (!KINDS.includes(kind)) throw new Error(`kind must be one of: ${KINDS.join(', ')}`);
}

export class Store {
  constructor(db) { this.db = db; }

  add({ kind = 'rule', text, why, tags, project, source }) {
    checkKind(kind);
    text = String(text ?? '').trim();
    if (!text) throw new Error('text is empty');
    project = normProject(project);
    const same = this.db.prepare(
      'SELECT * FROM memories WHERE lower(text) = lower(?) AND project IS ?').get(text, project);
    if (same) return { memory: toRow(same), existed: true };

    const now = new Date().toISOString();
    for (;;) {
      const id = randomBytes(3).toString('hex');
      try {
        this.db.prepare(`INSERT INTO memories
          (id, kind, text, why, tags, project, source, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, kind, text, why?.trim() || null, cleanTags(tags).join(','),
            project, source || null, now, now);
        return { memory: this.get(id), existed: false };
      } catch (e) {
        if (!String(e.message).includes('UNIQUE')) throw e;
      }
    }
  }

  get(id) {
    return toRow(this.db.prepare('SELECT * FROM memories WHERE id = ?').get(String(id)));
  }

  // project: undefined = everything; a path = global ones + ones for that folder (or a parent folder).
  list({ project, kind, query } = {}) {
    let rows = this.db.prepare('SELECT * FROM memories ORDER BY created_at').all().map(toRow);
    if (project !== undefined) {
      const p = normProject(project);
      rows = rows.filter((m) => !m.project || (p && (p === m.project || p.startsWith(m.project + sep))));
    }
    if (kind) rows = rows.filter((m) => m.kind === kind);
    if (query) {
      const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
      rows = rows.filter((m) => {
        const hay = [m.text, m.why, m.tags.join(' '), m.kind].join(' ').toLowerCase();
        return words.some((w) => hay.includes(w));
      });
    }
    return rows;
  }

  update(id, fields) {
    const old = this.get(id);
    if (!old) throw new Error(`no memory with id ${id}`);
    const next = { ...old };
    if (fields.kind !== undefined) { checkKind(fields.kind); next.kind = fields.kind; }
    if (fields.text !== undefined) next.text = String(fields.text).trim();
    if (fields.why !== undefined) next.why = String(fields.why).trim();
    if (fields.tags !== undefined) next.tags = cleanTags(fields.tags);
    if (fields.project !== undefined) next.project = normProject(fields.project) || undefined;
    if (!next.text) throw new Error('text is empty');
    this.db.prepare(`UPDATE memories SET kind=?, text=?, why=?, tags=?, project=?, updated_at=?
      WHERE id=?`).run(next.kind, next.text, next.why || null, next.tags.join(','),
      next.project || null, new Date().toISOString(), old.id);
    return this.get(old.id);
  }

  remove(id) {
    const old = this.get(id);
    if (!old) throw new Error(`no memory with id ${id}`);
    this.db.prepare('DELETE FROM memories WHERE id = ?').run(old.id);
    return old;
  }
}

// Plain text an AI helper (or a person) can read.
export function formatMemories(rows, { heading = true } = {}) {
  if (!rows.length) return 'No saved likes, rules or decisions yet.';
  const out = heading ? ["# The user's saved likes, rules and decisions (from Samebook)", ''] : [];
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
