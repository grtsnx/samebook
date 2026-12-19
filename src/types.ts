// Shapes shared across Samepage.

export const KINDS = ['rule', 'like', 'avoid', 'decision'] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_TITLES: Record<Kind, string> = {
  rule: 'Rules (always follow)',
  like: 'Likes (taste and style)',
  avoid: 'Avoid (never do)',
  decision: 'Decisions already made',
};

export const isKind = (k: unknown): k is Kind => typeof k === 'string' && (KINDS as readonly string[]).includes(k);

export interface HistoryEntry {
  at: string;
  change: string;
  kind: Kind;
  text: string;
  why?: string;
  tags: string[];
  project?: string;
}

export interface Memory {
  id: string;
  kind: Kind;
  text: string;
  why?: string;
  tags: string[];
  project?: string;
  source?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
  superseded_by?: string;
  history: HistoryEntry[];
}

export interface NewMemory {
  kind?: Kind;
  text: string;
  why?: string;
  tags?: string[] | string;
  project?: string | null;
  source?: string;
  replaces?: string;
}

export interface MemoryChanges {
  kind?: Kind;
  text?: string;
  why?: string;
  tags?: string[] | string;
  project?: string | null;
}

export interface Similar {
  memory: Memory;
  score: number;
  shared: string[];
  opposite: boolean;
}

export interface AddResult {
  memory: Memory;
  existed: boolean;
  similar: Similar[];
  replaced?: Memory;
}

export interface ListOptions {
  /** undefined = everything; a path = global + that folder (or a parent); null = global only */
  project?: string | null;
  kind?: Kind;
  query?: string;
  /** include forgotten and replaced notes */
  inactive?: boolean;
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
