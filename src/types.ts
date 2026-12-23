// Shapes shared across Samebook.
//
// A book has pages. Each page holds notes (likes, rules, things to avoid, decisions).
//   - "always" pages are open in every task (like the General page).
//   - "topic" pages open when a task is about that topic (Design, Backend, Writing...).
//   - any page can also be pinned to folders, so it opens whenever you work there.
//   - a page can include other pages: "frontend" can include "design" and "coding".
//     Opening it opens them too, and it opens by itself when a task needs all of them.

export const KINDS = ['rule', 'like', 'avoid', 'decision'] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_TITLES: Record<Kind, string> = {
  rule: 'Rules (always follow)',
  like: 'Likes (taste and style)',
  avoid: 'Avoid (never do)',
  decision: 'Decisions already made',
};

export const OPENS = ['always', 'topic'] as const;
export type Opens = (typeof OPENS)[number];

export const DEFAULT_PAGE = 'general';
/** Where AI helpers put what they noticed. It waits here until the user sorts it, and is never followed as a rule. */
export const LEARNING_PAGE = 'learning';
/** The tag that says which chapter something in Learning may belong in, like "for:design". */
export const SUGGESTED = 'for:';

export const isKind = (k: unknown): k is Kind => typeof k === 'string' && (KINDS as readonly string[]).includes(k);
export const isOpens = (o: unknown): o is Opens => typeof o === 'string' && (OPENS as readonly string[]).includes(o);

export interface HistoryEntry {
  at: string;
  change: string;
  kind: Kind;
  text: string;
  why?: string;
  tags: string[];
  page: string;
}

export interface Note {
  id: string;
  page: string;
  kind: Kind;
  text: string;
  why?: string;
  tags: string[];
  source?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
  superseded_by?: string;
  history: HistoryEntry[];
}

export interface Page {
  /** short id like "design" or "moduos" */
  name: string;
  title: string;
  about?: string;
  opens: Opens;
  /** folders where this page opens on its own */
  folders: string[];
  /** other pages that open together with this one */
  includes: string[];
  created_at: string;
  updated_at: string;
  deleted_at?: string;
}

export interface NewNote {
  page?: string;
  kind?: Kind;
  text: string;
  why?: string;
  tags?: string[] | string;
  source?: string;
  replaces?: string;
}

export interface NoteChanges {
  page?: string;
  kind?: Kind;
  text?: string;
  why?: string;
  tags?: string[] | string;
}

export interface NewPage {
  name: string;
  title?: string;
  about?: string;
  opens?: Opens;
  folders?: string[];
  includes?: string[];
}

export interface PageChanges {
  title?: string;
  about?: string;
  opens?: Opens;
  addFolder?: string;
  removeFolder?: string;
  addInclude?: string;
  removeInclude?: string;
}

export interface Similar {
  note: Note;
  score: number;
  shared: string[];
  opposite: boolean;
}

export interface AddResult {
  note: Note;
  existed: boolean;
  similar: Similar[];
  replaced?: Note;
  /** set when the page didn't exist and was made for this note */
  newPage?: Page;
}

export interface ListOptions {
  /** only these pages */
  pages?: string[];
  kind?: Kind;
  query?: string;
  /** include forgotten and replaced notes */
  inactive?: boolean;
}

export interface OpenRequest {
  /** the folder the helper is working in */
  folder?: string | null;
  /** what the task is about, used to open topic pages */
  topic?: string;
  /** pages asked for by name */
  pages?: string[];
}

export interface OpenedBook {
  pages: { page: Page; why: string; notes: Note[] }[];
  /** pages that stayed closed, so a helper knows it can ask for them */
  closed: Page[];
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
