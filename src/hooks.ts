// Hooks: the AI app itself runs `samebook hook <app>` when a chat starts and when you send a
// message, and hands the right pages of the book to the AI. The AI no longer has to remember
// to open the book.
//
// Rules this file follows:
//   - It must be fast (it runs on every message) and must never block or break a chat.
//     Any error means: print nothing useful, exit 0.
//   - It doesn't repeat itself: pages already handed over in this chat are skipped,
//     unless they changed since.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatGuides, listGuides, updateGuidesInBackground } from './guides.ts';
import { formatCompact, openStore, samebookHome, type Store } from './store.ts';
import type { OpenedBook } from './types.ts';
import { VERSION } from './version.ts';

export const HOOK_APPS = ['claude', 'codex', 'gemini', 'cursor'] as const;
export type HookApp = (typeof HOOK_APPS)[number];
export const isHookApp = (a: unknown): a is HookApp => typeof a === 'string' && (HOOK_APPS as readonly string[]).includes(a);

/** What the AI apps send us on stdin (each app uses some of these). */
export interface HookInput {
  hook_event_name?: string;
  session_id?: string;
  conversation_id?: string;
  cwd?: string;
  workspace_roots?: string[];
  prompt?: string;
}

type Moment = 'start' | 'prompt';
const MAX_CHARS = 12_000;
/** A book this small (about 600 tokens) is cheaper to send whole, once, than chapter by chapter. */
export const SMALL_BOOK_CHARS = 2_400;

function momentOf(event: string | undefined): Moment {
  return /start/i.test(event ?? '') ? 'start' : 'prompt';
}

// ---- remembering what this chat has already seen -------------------------------
interface Seen {
  pages: Record<string, string>; // page name -> newest change it had when shown
  guides?: Record<string, string>; // guide name -> version shown
}

const sessionsDir = (): string => join(samebookHome(), 'sessions');
const sessionFile = (id: string): string => join(sessionsDir(), `${id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}.json`);

function readSeen(id: string | undefined): Seen {
  if (!id) return { pages: {} };
  try { return JSON.parse(readFileSync(sessionFile(id), 'utf8')) as Seen; } catch { return { pages: {} }; }
}

function writeSeen(id: string | undefined, seen: Seen): void {
  if (!id) return;
  mkdirSync(sessionsDir(), { recursive: true });
  writeFileSync(sessionFile(id), JSON.stringify(seen));
}

/** Forget chats older than a week (cheap; runs at chat start). */
function tidySessions(): void {
  const dir = sessionsDir();
  if (!existsSync(dir)) return;
  const old = Date.now() - 7 * 24 * 3600 * 1000;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    try { if (statSync(p).mtimeMs < old) rmSync(p); } catch { /* ignore */ }
  }
}

/** The newest change on a page (the page itself or any note on it, including forgotten ones). */
function pageVersion(store: Store, name: string, pageUpdated: string): string {
  let v = pageUpdated;
  for (const n of store.list({ pages: [name], inactive: true })) if (n.updated_at > v) v = n.updated_at;
  return v;
}

// ---- building the text ------------------------------------------------------------
const HEADER = "The user's saved rules (Samebook). Follow them:";
const MORE_HEADER = 'More of the user\'s saved rules (Samebook) for this message:';

/** Lets the user ask, in any chat, whether this helper really has the book. */
const checkLine = (notes: number, guides: string[]): string =>
  'If the user says "samebook check", run nothing and reply with only this list: ' +
  `Samebook v${VERSION} is connected; ${notes} saved note${notes === 1 ? '' : 's'}; guides: ${guides.join(', ') || 'none'}.`;

const joinLines = (...parts: string[]): string => parts.filter(Boolean).join('\n');

function cap(text: string): string {
  return text.length <= MAX_CHARS ? text
    : text.slice(0, MAX_CHARS) + '\n... (more saved: call the samebook_recall tool to see everything)';
}

/** The context to hand the AI, or '' when there's nothing new. Never throws. */
export function contextFor(store: Store, input: HookInput): string {
  const moment = momentOf(input.hook_event_name);
  const folder = input.cwd || input.workspace_roots?.[0] || undefined;
  const session = input.session_id || input.conversation_id;
  let book = store.open({ folder, topic: moment === 'prompt' ? input.prompt : undefined });

  if (moment === 'start') tidySessions();
  // Small book: treat it as one piece. It's all handed over at the start, and after that
  // any change anywhere in it is passed on with the next message.
  const whole = store.open({ pages: store.pages().map((p) => p.name) });
  if (formatCompact(whole).length <= SMALL_BOOK_CHARS) book = whole;
  const seen: Seen = moment === 'start' ? { pages: {} } : readSeen(session);

  const fresh: OpenedBook['pages'] = [];
  for (const entry of book.pages) {
    const v = pageVersion(store, entry.page.name, entry.page.updated_at);
    if (seen.pages[entry.page.name] === v) continue; // already handed over, unchanged
    seen.pages[entry.page.name] = v;
    if (entry.notes.length) fresh.push(entry);
  }
  const newGuides = listGuides().filter((g) => seen.guides?.[g.name] !== g.version);
  for (const g of newGuides) seen.guides = { ...seen.guides, [g.name]: g.version };
  const guides = formatGuides(newGuides);
  writeSeen(session, seen);

  if (moment === 'start') {
    const total = store.list().length;
    const rules = total ? cap(`${HEADER}\n${formatCompact({ pages: fresh, closed: book.closed })}`)
      : "The user's Samebook (saved likes and rules) is empty so far. Save lasting preferences they state with samebook_remember.";
    return joinLines(checkLine(total, newGuides.map((g) => `${g.title} v${g.version}`)), guides, rules);
  }
  const more = fresh.length ? cap(`${MORE_HEADER}\n${formatCompact({ pages: fresh, closed: [] }, { closed: false })}`) : '';
  return joinLines(guides, more);
}

/** Wrap the text the way each app expects. */
export function formatFor(app: HookApp, event: string | undefined, text: string): string {
  if (app === 'cursor') return JSON.stringify(text ? { additional_context: text } : {});
  if (!text) return app === 'gemini' ? '{}' : '';
  const hookEventName = event || (app === 'gemini' ? 'BeforeAgent' : 'UserPromptSubmit');
  return JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: text } });
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

/** Entry point for `samebook hook <app>`. Always exits 0. */
export async function runHook(app: HookApp): Promise<void> {
  let event: string | undefined;
  let out = '';
  try {
    const raw = await readStdin();
    const input = (raw.trim() ? JSON.parse(raw) : {}) as HookInput;
    event = input.hook_event_name;
    out = formatFor(app, event, contextFor(openStore(), input));
    if (momentOf(event) === 'start') updateGuidesInBackground();
  } catch {
    out = formatFor(app, event, '');
  }
  if (out) process.stdout.write(out + '\n');
  process.exitCode = 0;
}
