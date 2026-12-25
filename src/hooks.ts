// Hooks: the AI app itself runs `samebook hook <app>` when a chat starts, when you send a message
// and right before the AI acts. The AI no longer has to remember to open the book.
//
// In a long chat, rules from the start drift far behind the newest work and stop being followed.
// So they're handed over again once enough has happened, even in the middle of work. Claude Code and Codex
// can be given them while the step goes ahead. The other apps can only be told by holding that one step,
// which the AI then runs again. A guide the AI still has to read holds a step in every app.
//
// Rules this file follows:
//   - It must be fast, and must never break a chat. Any error means: exit 0, and leave a note that `samebook check` shows (proof.ts).
//   - A step is only held after we've saved that the rules were given, so it can't be held twice.
//   - It doesn't repeat itself while the rules are still recent.
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromAntigravity, sentBackToAntigravity, toldToAntigravity, type AntigravityInput } from './antigravity.ts';
import { ASKED_BY_SAMEBOOK, readersFrom, type Reader } from './ai.ts';
import { backUpIfDue } from './auto-backup.ts';
import { readSettings } from './backup.ts';
import { formatGuides, formatReadFirst, placeGuides, updateGuidesInBackground, type PlacedGuide } from './guides.ts';
import { noteFailed, noteWorked, readProof } from './proof.ts';
import { listSkills, skillsHint, skillsLine } from './skills.ts';
import { formatCompact, openStore, samebookHome, type Store } from './store.ts';
import { checkWork, PASS_ON, readTurn, rulesFor, type Outcome, type Tries, type Turn } from './strict.ts';
import { errorMessage, LEARNING_PAGE, type OpenedBook } from './types.ts';
import { VERSION } from './version.ts';

export const HOOK_APPS = ['claude', 'codex', 'gemini', 'cursor', 'antigravity'] as const;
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
  /** The chat so far, as a file. Its size tells us how far back the rules are. */
  transcript_path?: string | null;
  /** Set when the one acting is a helper the AI started, which has its own memory. */
  agent_id?: string;
  tool_name?: string;
  tool_input?: unknown;
  /** What the AI just answered, when it's done. */
  last_assistant_message?: string | null;
  prompt_response?: string;
  /** Set when the AI is working on something we sent back. */
  stop_hook_active?: boolean;
  /** How the work ended, in Cursor: completed, aborted or error. */
  status?: string;
  cursor_version?: string;
}

type Moment = 'start' | 'prompt' | 'act' | 'shrink';
/** Claude Code cuts what a hook says at 10,000 characters, and Codex at about the same. Guides and skills need some of it. */
const MAX_CHARS = 7_500;
/** How much a chat can grow (in bytes of its file) before the rules count as old: when you send a message, and in the middle of work. */
export const OLD_AT = { prompt: 120_000, act: 300_000 };
/** What one hook call counts as when an app doesn't say where its chat file is. */
const STEP_BYTES = 10_000;
/** A book this small (about 600 tokens) is cheaper to send whole, once, than chapter by chapter. */
export const SMALL_BOOK_CHARS = 2_400;

function momentOf(event: string | undefined): Moment {
  if (/start/i.test(event ?? '')) return 'start';
  if (/tool/i.test(event ?? '')) return 'act';
  return /compact|compress/i.test(event ?? '') ? 'shrink' : 'prompt';
}

// ---- remembering what this chat has already seen -------------------------------
interface Seen {
  pages: Record<string, string>; // page name -> newest change it had when shown
  guides?: Record<string, string>; // guide name -> version shown
  toRead?: string[]; // guides the last message was for, that a step can still be held for
  read?: string[]; // guides the AI has opened in this chat
  readTo?: number; // how far into the chat file we've looked for that
  skills?: string[]; // skills already pointed out
  at?: number; // how big the chat was when all the rules were last given
  size?: number; // how big it is now, when we have to count it ourselves
  prompt?: string; // a fingerprint of the newest message, for apps that don't say when one is new
  tries?: Tries; // how often the newest work was sent back
}

const fingerprint = (text: string): string => Bun.hash(text).toString(36);

const sessionsDir = (): string => join(samebookHome(), 'sessions');
const sessionFile = (id: string): string => join(sessionsDir(), `${id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}.json`);

function readSeen(id: string | undefined): Seen {
  if (!id) return { pages: {} };
  try { return JSON.parse(readFileSync(sessionFile(id), 'utf8')) as Seen; } catch { return { pages: {} }; }
}

function writeSeen(id: string | undefined, seen: Seen): void {
  if (!id) return;
  mkdirSync(sessionsDir(), { recursive: true });
  // Written aside, then swapped in: several steps can run at once, and none should read half a file.
  const temp = `${sessionFile(id)}.${process.pid}`;
  writeFileSync(temp, JSON.stringify(seen));
  renameSync(temp, sessionFile(id));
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
const HEADER = "The user's saved rules (Samebook). Read them before you do anything, and follow them:";
const MORE_HEADER = 'More of the user\'s saved rules (Samebook) for this message:';

/** Lets the user ask, in any chat, whether this helper really has the book. */
const checkLine = (notes: number, guides: string[]): string =>
  'If the user says "samebook check", run nothing and reply with only this list: ' +
  `Samebook v${VERSION} is connected; ${notes} saved note${notes === 1 ? '' : 's'}; guides: ${guides.join(', ') || 'none'}.`;

export const HOLD = 'Samebook held this step so you can read the user\'s saved rules first. The user did not refuse it, and nothing is broken. ' +
  'Check the step against the rules below, change it if it goes against one, then run it again. It will go through.';

const REMINDER = 'Samebook is passing on the user\'s saved rules. This step was not stopped. ' +
  'If it goes against a rule below, put it right, and follow the rules from here on.';

const joinLines = (...parts: string[]): string => parts.filter(Boolean).join('\n');

function cap(text: string): string {
  return text.length <= MAX_CHARS ? text
    : text.slice(0, MAX_CHARS) + '\n... (more saved: call the samebook_recall tool to see everything)';
}

/** How big the chat is by now. */
function chatSize(input: HookInput, seen: Seen): number {
  try { if (input.transcript_path) return statSync(input.transcript_path).size; } catch { /* no file yet */ }
  seen.size = (seen.size ?? 0) + STEP_BYTES;
  return seen.size;
}

/** What an action is about, as plain words: "src/PriceCard.tsx" becomes "src Price Card tsx". */
const actionWords = (toolInput: unknown): string =>
  JSON.stringify(toolInput ?? '').slice(0, 4_000).replace(/\\[nrt]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^a-zA-Z0-9]+/g, ' ');

/** A picture in the chat file: a very long run of letters that means little reading for the AI. */
const PICTURE = /[A-Za-z0-9+/=]{2000,}/g;
const PIECE = 8_000_000;
const NEW_LINE = 10;
/**
 * The chat file from `from` on, in pieces of whole lines, so a chat of any size can be read without filling up memory.
 * The last piece is whatever follows the last line break: often empty, sometimes a line that's still being written.
 */
function* piecesOf(file: string, from: number): Generator<Buffer> {
  const chat = openSync(file, 'r');
  try {
    const { size } = fstatSync(chat);
    let rest = Buffer.alloc(0);
    for (let at = from; at < size;) {
      const piece = Buffer.alloc(Math.min(PIECE, size - at));
      const got = readSync(chat, piece, 0, piece.length, at);
      if (!got) break;
      at += got;
      const text = Buffer.concat([rest, piece.subarray(0, got)]);
      const end = text.lastIndexOf(NEW_LINE) + 1;
      if (end) yield text.subarray(0, end);
      rest = text.subarray(end);
    }
    yield rest;
  } finally { closeSync(chat); }
}

/**
 * Whether more than `limit` bytes of words were added to the chat since `from`.
 * Claude Code also keeps its own records in the chat file, like lists of tools. After it shortens a chat they're
 * bigger than the chat itself, so only what was said or done is counted.
 */
function grewPast(limit: number, from: number, size: number, file: string | null | undefined, app: HookApp | undefined): boolean {
  if (size - from <= limit) return false;
  if (!file || !existsSync(file)) return true;
  const words = (text: string): number => text.replace(PICTURE, '').length;
  let all = 0, said = 0;
  for (const piece of piecesOf(file, from)) {
    const text = piece.toString('latin1');
    all += words(text);
    if (app === 'claude') said += words(text.split('\n').filter((line) => /"type":"(?:user|assistant)"/.test(line)).join('\n'));
    if ((app === 'claude' ? said : all) > limit) return true;
  }
  return !said && all > limit;
}

/** Whether this line of the chat file is a step that opened the guide. Its file name shows up in that step. */
const opens = (line: string, guide: PlacedGuide): boolean => /"(?:tool_use|function_call|tool_calls?)"/.test(line)
  && (line.includes(guide.file) || (line.includes('samebook_recall') && line.includes(`"${guide.name}"`)));

/** Notes which guides the AI has opened in this chat, looking only at what was added since the last look. */
function noteGuidesRead(seen: Seen, guides: PlacedGuide[], file: string | null | undefined): void {
  if (!file || !existsSync(file)) return;
  let at = seen.readTo !== undefined && seen.readTo <= statSync(file).size ? seen.readTo : 0;
  for (const piece of piecesOf(file, at)) {
    const lines = piece.toString('utf8').split('\n');
    for (const g of guides) if (!seen.read?.includes(g.name) && lines.some((line) => opens(line, g))) seen.read = [...(seen.read ?? []), g.name];
    // A line that's still being written is looked at again next time.
    if (piece.at(-1) === NEW_LINE) at += piece.length;
  }
  seen.readTo = at;
}

const LOOKS = new Set(['cat', 'cd', 'cut', 'diff', 'du', 'echo', 'file', 'grep', 'head', 'jq', 'ls', 'nl', 'pwd', 'rg', 'sort', 'stat', 'tail', 'tree', 'uniq', 'wc', 'which']);
const GIT_LOOKS = new Set(['blame', 'diff', 'log', 'show', 'status']);
/** Connected tools named for looking something up, like "notion-get-users", or for the AI's own to-do list. */
const LOOKUP_TOOL = /^(?:app[-_])?(?:check|describe|fetch|find|get|list|query|read|screenshot|search|view|wait)(?:[-_]|$)|todo|update_plan/i;
/** What a screen or browser tool is told to do, when that only looks. */
const LOOKING = /^(?:screenshot|zoom|scroll|scroll_to|wait|hover|inspect)$/;
/** True for a step that plainly only reads. Anything unsure counts as a change. */
export function onlyLooks(tool: string, toolInput: unknown): boolean {
  if (/^mcp/i.test(tool)) {
    const { action } = (toolInput ?? {}) as { action?: unknown };
    if (typeof action === 'string' && LOOKING.test(action)) return true;
    // Some servers put their own name in front: "mcp__notion__notion-get-users".
    const [name = '', server = ''] = tool.split(/__|:/).reverse();
    return LOOKUP_TOOL.test(name.startsWith(server) ? name.slice(server.length).replace(/^[-_]/, '') : name);
  }
  const { command } = (toolInput ?? {}) as { command?: unknown };
  if (typeof command !== 'string') return false;
  const quiet = command.replace(/\s*(?:\d|&)?>\s*\/dev\/null|\s*2>&1/g, '');
  // Writing to a file, or a command inside a command.
  if (/[>`]|\$\(|<\(|--output/.test(quiet)) return false;
  return quiet.split(/&&|\|\||[;|&\n]/).map((part) => part.trim()).filter(Boolean).every((part) => {
    const [program = '', first = '', ...rest] = part.split(/\s+/);
    if (program === 'git') return GIT_LOOKS.has(first);
    if (program === 'sed') return first === '-n' && !rest.some((word) => word.startsWith('-') || /w/.test(word) && /^['"]/.test(word));
    if (program === 'sort') return !/\s-\w*o/.test(part);
    return LOOKS.has(program);
  });
}

/** Apps that take text before a step without stopping it. A held step shows up as an error, so it's kept for when it's needed. */
const TAKES_TEXT_BEFORE_A_STEP: ReadonlySet<HookApp | undefined> = new Set<HookApp>(['claude', 'codex', 'antigravity']);
/** Apps that can't be made to hold a step. The AI is only told. */
const NEVER_HOLDS: ReadonlySet<HookApp | undefined> = new Set<HookApp>(['antigravity']);

/** The text to hand the AI, or '' when there's nothing to say. Before an action, text that starts with HOLD stops the step. */
export function contextFor(store: Store, input: HookInput, app?: HookApp): string {
  const moment = momentOf(input.hook_event_name);
  const folder = input.cwd || input.workspace_roots?.[0] || undefined;
  const chat = input.session_id || input.conversation_id;
  const session = chat && input.agent_id ? `${chat}-${input.agent_id}` : chat;
  const seen: Seen = moment === 'start' ? { pages: {} } : readSeen(session);

  // The app is about to shorten the chat, which can drop the rules. They count as old from here.
  if (moment === 'shrink') { writeSeen(session, { ...seen, at: undefined, pages: {} }); return ''; }
  // Samebook's own tools are how the AI reads the book. Without a chat id we couldn't tell a second try from a first.
  if (moment === 'act' && (!session || /samebook/i.test(input.tool_name ?? '') || onlyLooks(input.tool_name ?? '', input.tool_input))) return '';

  if (moment === 'start') tidySessions();
  if (moment === 'prompt' && app === 'antigravity') seen.prompt = fingerprint(input.prompt ?? '');
  const topic = moment === 'prompt' ? input.prompt : moment === 'act' ? actionWords(input.tool_input) : undefined;
  let book = store.open({ folder, topic });
  const about = new Set(book.pages.filter((entry) => !/^(?:always open|you are working in)/.test(entry.why)).map((entry) => entry.page.name));
  // Small book: treat it as one piece. It's all handed over at the start, and after that
  // any change anywhere in it is passed on with the next message.
  const whole = store.open({ pages: store.pages().map((p) => p.name).filter((name) => name !== LEARNING_PAGE) });
  if (formatCompact(whole).length <= SMALL_BOOK_CHARS) book = whole;

  const size = chatSize(input, seen);
  const old = moment === 'start' || seen.at === undefined || size < seen.at || grewPast(OLD_AT[moment], seen.at, size, input.transcript_path, app);

  const fresh: OpenedBook['pages'] = [];
  for (const entry of book.pages) {
    const v = pageVersion(store, entry.page.name, entry.page.updated_at);
    const had = seen.pages[entry.page.name];
    // A changed chapter can wait for the next message. Only one the AI has never seen is worth holding a step for.
    if (!old && (had === v || (moment === 'act' && had))) continue;
    seen.pages[entry.page.name] = v;
    if (entry.notes.length) fresh.push(entry);
  }
  const placed = placeGuides(store);
  const newGuides = old ? placed : placed.filter((g) => seen.guides?.[g.name] !== g.version);
  // A guide is for this message when the message opened the guide's chapter.
  const isFor = (g: PlacedGuide): boolean => moment === 'prompt' ? about.has(g.page) : moment === 'act' && !!seen.toRead?.includes(g.name);
  const wanted = placed.filter((g) => isFor(g) && !seen.read?.includes(g.name));
  if (wanted.length) noteGuidesRead(seen, placed, input.transcript_path);
  const unread = wanted.filter((g) => !seen.read?.includes(g.name));
  seen.toRead = moment === 'prompt' ? unread.map((g) => g.name) : undefined;
  const readFirst = formatReadFirst(unread);
  if (moment === 'act' && !fresh.length && !readFirst && !(old && newGuides.length)) {
    if (old) seen.at = size;
    writeSeen(session, seen);
    return '';
  }
  for (const g of newGuides) seen.guides = { ...seen.guides, [g.name]: g.version };
  if (old) seen.at = size;
  const guides = formatGuides(newGuides);
  const installed = moment === 'act' ? [] : listSkills();
  const fitting = moment === 'prompt' ? skillsHint(input.prompt ?? '', installed, app, seen.skills) : [];
  if (fitting.length) seen.skills = [...(seen.skills ?? []), ...fitting.map((s) => s.name)];
  writeSeen(session, seen);

  const skills = fitting.map((s) => `An installed skill that may fit this message: ${s.name}. To use it, read ${s.path} first.`).join('\n');
  const rules = (header: string, closed: OpenedBook['closed']): string =>
    fresh.length || closed.length ? cap(`${header}\n${formatCompact({ pages: fresh, closed }, { closed: closed.length > 0 })}`) : '';
  if (moment === 'act') return joinLines(!NEVER_HOLDS.has(app) && (readFirst || !TAKES_TEXT_BEFORE_A_STEP.has(app)) ? HOLD : REMINDER, guides, rules(HEADER, []), readFirst);
  if (!old) return joinLines(guides, rules(MORE_HEADER, []), skills, readFirst);

  const total = store.list().filter((n) => n.page !== LEARNING_PAGE).length;
  return joinLines(checkLine(total, newGuides.map((g) => `${g.title} v${g.version}`)), guides, skillsLine(installed.length), skills, total
    ? rules(HEADER, book.closed)
    : "The user's Samebook (saved likes and rules) is empty so far. Save lasting preferences they state with samebook_remember.", readFirst);
}

/** Wrap the text the way each app expects. */
export function formatFor(app: HookApp, event: string | undefined, text: string): string {
  if (app === 'antigravity') return toldToAntigravity(text);
  if (momentOf(event) === 'act') {
    if (app === 'cursor') return JSON.stringify(text ? { permission: 'deny', agent_message: text, user_message: 'Samebook: reading your rules first' } : { permission: 'allow' });
    if (!text) return app === 'gemini' ? '{}' : '';
    return JSON.stringify(app === 'gemini' ? { decision: 'deny', reason: text }
      : { hookSpecificOutput: { hookEventName: event, ...(text.startsWith(HOLD) ? { permissionDecision: 'deny', permissionDecisionReason: text } : { additionalContext: text }) } });
  }
  if (app === 'cursor') return JSON.stringify(text ? { additional_context: text } : {});
  if (!text) return app === 'gemini' ? '{}' : '';
  const hookEventName = event || (app === 'gemini' ? 'BeforeAgent' : 'UserPromptSubmit');
  return JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: text } });
}

/** The moment the AI says it's done: "Stop" in Claude Code and Codex, "AfterAgent" in Gemini, "stop" in Cursor, "Stop" in Antigravity. */
const isDone = (event: string | undefined): boolean => /^(?:stop|AfterAgent)$/i.test(event ?? '');
const PROGRAMS: Record<HookApp, string> = { claude: 'claude', codex: 'codex', gemini: 'gemini', cursor: 'cursor-agent', antigravity: 'agy' };

/** The work to check. Gemini hands over the message and the answer. The others save the whole chat in a file. */
function finishedWork(app: HookApp, input: HookInput, before: Tries | undefined): Turn | undefined {
  if (app === 'gemini') {
    const { prompt, prompt_response: answer } = input;
    if (!prompt || !answer) return undefined;
    // After work is sent back, the message Gemini reports is ours.
    const again = input.stop_hook_active && before;
    return { id: again ? before.turn : crypto.randomUUID(), asked: [again ? before.asked ?? prompt : prompt], steps: [], answer, answerOnly: true };
  }
  const { transcript_path: file } = input;
  if (!file || !existsSync(file)) throw new Error("this chat isn't being saved, so there's nothing to read");
  return readTurn(file, input.last_assistant_message);
}

/** Says the outcome the way each app expects. Cursor can't show the person a message, so its AI is asked to pass it on. */
function formatOutcome(app: HookApp, { sendBack, tell, tries }: Outcome): string {
  if (app === 'antigravity') return sentBackToAntigravity(sendBack ?? (tell && tries ? `${PASS_ON}\n${tell}` : undefined));
  if (app === 'cursor') return JSON.stringify(sendBack ? { followup_message: sendBack } : tell && tries ? { followup_message: `${PASS_ON}\n${tell}` } : {});
  if (sendBack) return JSON.stringify({ decision: app === 'gemini' ? 'deny' : 'block', reason: sendBack });
  return tell ? JSON.stringify({ systemMessage: tell }) : app === 'gemini' ? '{}' : '';
}

/** Strict mode, when the AI says it's done: sends the work back if it breaks a rule. */
export async function whenDone(app: HookApp, store: Store, input: HookInput, readers: Reader[]): Promise<string> {
  // Cursor also runs the hooks it finds in Claude Code's settings. Its own hook does the job there.
  const inCursor = app === 'claude' && !!input.cursor_version;
  const chat = input.session_id || input.conversation_id;
  if (readSettings().strict === false || inCursor || !chat || (input.status && input.status !== 'completed')) return formatOutcome(app, {});
  const { pages, tries } = readSeen(chat);
  const folder = input.cwd || input.workspace_roots?.[0] || undefined;
  let outcome: Outcome = {};
  try {
    const turn = finishedWork(app, input, tries);
    if (turn) outcome = await checkWork(readers, turn, rulesFor(store, turn, folder, Object.keys(pages)), folder, tries);
  } catch (e) { outcome = { trouble: errorMessage(e), tell: `Samebook couldn't check this answer: ${errorMessage(e)}` }; }
  if (outcome.trouble) noteFailed(app, 'checks', outcome.trouble);
  else if (outcome.checked) noteWorked(app, 'checks');
  // Saved before the work goes back, so a chat can't be sent back forever.
  if (outcome.tries) writeSeen(chat, { ...readSeen(chat), tries: outcome.tries });
  return formatOutcome(app, outcome);
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

/** What to say back to the app, after noting whether Samebook could do its job. */
async function reply(app: HookApp, input: HookInput): Promise<string> {
  const event = input.hook_event_name;
  if (isDone(event)) return whenDone(app, openStore(), input, readersFrom(PROGRAMS[app]));
  // Cursor also runs the hooks in Claude Code's settings.
  const tool = input.cursor_version ? 'cursor' : app;
  try {
    const text = contextFor(openStore(), input, app);
    if (text || readProof(tool).rules?.problem) noteWorked(tool, 'rules');
    return formatFor(app, event, text);
  } catch (e) {
    // The chat goes on without the rules, and `samebook check` tells the person.
    noteFailed(tool, 'rules', errorMessage(e));
    return formatFor(app, event, '');
  }
}

/** Entry point for `samebook hook <app>`. Always exits 0. */
export async function runHook(app: HookApp): Promise<void> {
  let event: string | undefined;
  let out = '';
  try {
    const raw = await readStdin();
    const said = (raw.trim() ? JSON.parse(raw) : {}) as HookInput & AntigravityInput;
    const input = app === 'antigravity' ? fromAntigravity(said, (chat, message) => readSeen(chat).prompt !== fingerprint(message)) : said;
    event = input.hook_event_name;
    if (process.env[ASKED_BY_SAMEBOOK]) throw new Error('Samebook is asking this AI itself');
    out = await reply(app, input);
    if (momentOf(event) === 'start') updateGuidesInBackground();
    if (momentOf(event) !== 'act') backUpIfDue();
  } catch {
    out ||= isDone(event) ? formatOutcome(app, {}) : formatFor(app, event, '');
  }
  if (out) process.stdout.write(out + '\n');
  process.exitCode = 0;
}
