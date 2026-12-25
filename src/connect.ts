// Plugs Samebook into each AI helper, three ways:
//   1. the plug (MCP server), so helpers can read and write the book
//   2. hooks, so the app itself hands the right pages to the AI on every chat and message
//   3. a short reminder in the helper's own instructions file (a backup for 1 and 2)
import { existsSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANTIGRAVITY_FOLDERS } from './antigravity.ts';
import { errorMessage } from './types.ts';
import { bad, c, dim, ok, skip } from './cli/style.ts';
import type { HookApp } from './hooks.ts';

export const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'samebook.ts');
// Full paths, so apps opened from the Dock (which don't see your shell PATH) still find it.
const CMD = { command: process.execPath, args: [BIN, 'serve'] };
const NAME = 'samebook';
const OLD_NAMES = ['samepage']; // earlier names of this project, cleaned up on connect
const home = homedir();

export const hookCommand = (app: HookApp): string => `${JSON.stringify(process.execPath)} ${JSON.stringify(BIN)} hook ${app}`;
export const isOurHook = (cmd: unknown): boolean => typeof cmd === 'string' && /same(book|page)\.(ts|js)"? hook\b/.test(cmd);

export type Action = 'connect' | 'disconnect';

export interface ToolStatus { plug: boolean; hooks: boolean | null; reminder: boolean | null; problems: string[] }

interface Tool {
  name: string;
  /** a word on where hooks live, for messages */
  hooksWhere: string;
  nudgeFile: string | null;
  found(): boolean;
  connect(): void;
  disconnect(): void;
  status(): ToolStatus;
}

type Json = Record<string, unknown>;

// ---- small file helpers -----------------------------------------------------------
function backup(file: string): void {
  if (existsSync(file)) copyFileSync(file, `${file}.samebook-backup`);
}
const readJson = (file: string): Json => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '{}') as Json : {});
function writeJson(file: string, data: Json): void {
  backup(file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}
function has(cmd: string): boolean {
  return Bun.which(cmd) !== null;
}
/** Does a stored command still point at files that exist? */
function pathsOk(command: unknown, args: unknown): boolean {
  const parts = [command, ...(Array.isArray(args) ? args : [])].filter((x): x is string => typeof x === 'string');
  return parts.filter((x) => isAbsolute(x)).every((x) => existsSync(x));
}

// ---- reminder block ---------------------------------------------------------------
export const NUDGE = `<!-- samebook:start -->
Before you do anything, follow my saved rules from Samebook (call samebook_recall first if they weren't given to you). Save lasting preferences I state with samebook_remember.
<!-- samebook:end -->`;
// Also matches blocks left by the old name (samepage).
const NUDGE_RE = /\n*<!-- same(?:book|page):start -->[\s\S]*?<!-- same(?:book|page):end -->\n*/g;

/** Text with exactly one reminder block at the end (running it twice changes nothing). */
export const withNudge = (src: string): string =>
  (src.replace(NUDGE_RE, '\n\n').trimEnd() + '\n\n' + NUDGE + '\n').replace(/^\n+/, '');
/** Text with the reminder block taken out. */
export const withoutNudge = (src: string): string => {
  const next = src.replace(NUDGE_RE, '\n\n').trim();
  return next ? next + '\n' : '';
};
function addNudge(file: string | null): void {
  if (!file) return;
  const src = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const next = withNudge(src);
  if (next === src) return;
  backup(file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, next);
}
function removeNudge(file: string | null): void {
  if (!file || !existsSync(file)) return;
  const src = readFileSync(file, 'utf8');
  if (!/<!-- same(book|page):start -->/.test(src)) return;
  backup(file);
  writeFileSync(file, withoutNudge(src));
}
const hasNudge = (file: string | null): boolean | null =>
  file ? existsSync(file) && readFileSync(file, 'utf8').includes('<!-- samebook:start -->') : null;

// ---- hooks in JSON settings (Claude Code, Gemini) ----------------------------------
/** The moments we hook into, each with the tools it's for ('' for all). */
export type Events = Record<string, string>;
/** The moment the AI is done, when its work is checked. That takes longer than the other moments. */
const DONE = /^(?:stop|AfterAgent)$/i;
const CHECK_SECONDS = 120;
interface HookGroup { matcher?: string; hooks?: { type?: string; command?: string; [k: string]: unknown }[]; [k: string]: unknown }

/** Settings with our hooks on the given events (other hooks untouched; running twice changes nothing). */
export function withJsonHooks(cfg: Json, events: Events, command: string, extra: Json = {}, whenDone: Json = {}): Json {
  const next = withoutJsonHooks(cfg);
  const hooks = { ...(next.hooks as Record<string, HookGroup[]> | undefined) };
  for (const [e, matcher] of Object.entries(events)) hooks[e] = [...(hooks[e] ?? []), { ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command, ...extra, ...(DONE.test(e) ? whenDone : {}) }] }];
  return { ...next, hooks };
}
/** Settings with our hooks taken out. */
export function withoutJsonHooks(cfg: Json): Json {
  const src = cfg.hooks as Record<string, HookGroup[]> | undefined;
  if (!src || typeof src !== 'object') return cfg;
  const hooks: Record<string, HookGroup[]> = {};
  for (const [event, groups] of Object.entries(src)) {
    const kept = (Array.isArray(groups) ? groups : [])
      .map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !isOurHook(h.command)) }))
      .filter((g) => g.hooks.length);
    if (kept.length) hooks[event] = kept;
  }
  const out = { ...cfg };
  if (Object.keys(hooks).length) out.hooks = hooks; else delete out.hooks;
  return out;
}
const hasJsonHooks = (cfg: Json, events: Events): boolean => Object.keys(events).every((e) =>
  ((cfg.hooks as Record<string, HookGroup[]> | undefined)?.[e] ?? []).some((g) => (g.hooks ?? []).some((h) => isOurHook(h.command))));

// ---- hooks in Cursor's hooks.json --------------------------------------------------
const CURSOR_EVENTS: Events = { sessionStart: '', preCompact: '', stop: '', preToolUse: '^(Write|Edit|StrReplace|Delete|Shell|Task|MCP.*)$' };
interface CursorHook { command?: string; [k: string]: unknown }
export function withCursorHooks(cfg: Json, command: string): Json {
  const next = withoutCursorHooks(cfg);
  const hooks = { ...(next.hooks as Record<string, CursorHook[]> | undefined) };
  for (const [e, matcher] of Object.entries(CURSOR_EVENTS)) hooks[e] = [...(hooks[e] ?? []), { command, ...(matcher ? { matcher } : {}), timeout: DONE.test(e) ? CHECK_SECONDS : 10 }];
  return { version: 1, ...next, hooks };
}
export function withoutCursorHooks(cfg: Json): Json {
  const src = cfg.hooks as Record<string, CursorHook[]> | undefined;
  if (!src || typeof src !== 'object') return cfg;
  const hooks: Record<string, CursorHook[]> = {};
  for (const [event, list] of Object.entries(src)) {
    const kept = (Array.isArray(list) ? list : []).filter((h) => !isOurHook(h.command));
    if (kept.length) hooks[event] = kept;
  }
  return { ...cfg, hooks };
}

// ---- hooks in Antigravity's hooks.json ---------------------------------------------
// Each tool has its own group there, so ours can be swapped or taken out whole.
const ANTIGRAVITY_EVENTS = ['SessionStart', 'PreInvocation', 'Stop'];
export function withAntigravityHooks(cfg: Json, command: string): Json {
  return { ...cfg, [NAME]: Object.fromEntries(ANTIGRAVITY_EVENTS.map((e) => [e, [{ type: 'command', command, timeout: DONE.test(e) ? CHECK_SECONDS : 10 }]])) };
}
export function withoutAntigravityHooks({ [NAME]: _ours, ...others }: Json): Json { return others; }
export function hasAntigravityHooks(cfg: Json): boolean {
  const ours = cfg[NAME] as Record<string, { command?: string }[] | undefined> & { enabled?: boolean } | undefined;
  return !!ours && ours.enabled !== false && ANTIGRAVITY_EVENTS.every((e) => ours[e]?.some((h) => isOurHook(h.command)));
}

// ---- TOML (Codex) -----------------------------------------------------------------
/** Removes a [mcp_servers.<name>] block (and its sub-tables) from a TOML file. */
export function stripTomlBlock(src: string, name: string = NAME): string {
  const out: string[] = [];
  let skipping = false;
  const re = new RegExp(`^mcp_servers\\.(${name}|"${name}")(\\.|$)`);
  for (const line of src.split('\n')) {
    const header = line.match(/^\s*\[\[?([^\]]+)\]\]?\s*(#.*)?$/);
    if (header?.[1]) skipping = re.test(header[1].trim());
    if (!skipping) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
const TOML_HOOKS_RE = /\n*# samebook-hooks:start[\s\S]*?# samebook-hooks:end\n*/g;
/** Codex sometimes rewrites its settings file and drops our markers, so our hooks are also found by their command. */
const TOML_HOOK_RE = /\n*\[\[hooks\.(\w+)\]\]\n+(?:matcher = .*\n+)?\[\[hooks\.\1\.hooks\]\]\ntype = "command"\ncommand = .*samebook\.ts.* hook codex.*(?=\n|$)/g;
export const withoutTomlHooks = (src: string): string =>
  src.replace(TOML_HOOKS_RE, '\n\n').replace(TOML_HOOK_RE, '\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
export function hasTomlHooks(src: string): boolean {
  const ours = new Set([...src.matchAll(TOML_HOOK_RE)].map((m) => m[1]));
  return Object.keys(CODEX_EVENTS).every((e) => ours.has(e));
}
export function withTomlHooks(src: string, command: string): string {
  const block = ['# samebook-hooks:start (added by "samebook connect"; remove with "samebook disconnect")',
    ...Object.entries(CODEX_EVENTS).flatMap(([e, matcher]) => [
      `[[hooks.${e}]]`, ...(matcher ? [`matcher = '${matcher}'`] : []), `[[hooks.${e}.hooks]]`, 'type = "command"', `command = '${command}'`, '']),
    '# samebook-hooks:end'].join('\n');
  return withoutTomlHooks(src) + '\n' + block + '\n';
}

// ---- the five tools ---------------------------------------------------------------
const claudeJson = join(home, '.claude.json');
const claudeSettings = join(home, '.claude', 'settings.json');
const claudeNudge = join(home, '.claude', 'CLAUDE.md');
// Every tool that changes something. Reading and searching are never held.
const CLAUDE_EVENTS: Events = { SessionStart: '', UserPromptSubmit: '', SubagentStart: '', Stop: '', PreToolUse: '^(Edit|Write|NotebookEdit|Bash|PowerShell|Agent|Task|mcp__.*)$' };
const CODEX_EVENTS: Events = { SessionStart: '', UserPromptSubmit: '', SubagentStart: '', Stop: '', PreToolUse: '^(apply_patch|Bash|mcp__.*)$' };
const claudeMcp = (args: string[]): void => { execFileSync(Bun.which('claude') ?? 'claude', ['mcp', ...args], { stdio: 'ignore' }); };
const claude: Tool = {
  name: 'claude', hooksWhere: '~/.claude/settings.json', nudgeFile: claudeNudge,
  found: () => has('claude'),
  connect() {
    for (const n of [NAME, ...OLD_NAMES]) { try { claudeMcp(['remove', '--scope', 'user', n]); } catch { /* not there */ } }
    claudeMcp(['add', '--scope', 'user', NAME, '--', CMD.command, ...CMD.args]);
    writeJson(claudeSettings, withJsonHooks(readJson(claudeSettings), CLAUDE_EVENTS, hookCommand('claude'), { timeout: 10 }, { timeout: CHECK_SECONDS }));
    addNudge(claudeNudge);
  },
  disconnect() {
    try { claudeMcp(['remove', '--scope', 'user', NAME]); } catch { /* not there */ }
    const cfg = readJson(claudeSettings);
    if (JSON.stringify(withoutJsonHooks(cfg)) !== JSON.stringify(cfg)) writeJson(claudeSettings, withoutJsonHooks(cfg));
    removeNudge(claudeNudge);
  },
  status() {
    const server = (readJson(claudeJson).mcpServers as Record<string, { command?: string; args?: string[] }> | undefined)?.[NAME];
    const problems: string[] = [];
    if (server && !pathsOk(server.command, server.args)) problems.push('the plug points at files that moved');
    return { plug: !!server, hooks: hasJsonHooks(readJson(claudeSettings), CLAUDE_EVENTS), reminder: hasNudge(claudeNudge), problems };
  },
};

const codexFile = join(home, '.codex', 'config.toml');
const codexNudge = join(home, '.codex', 'AGENTS.md');
const codex: Tool = {
  name: 'codex', hooksWhere: '~/.codex/config.toml', nudgeFile: codexNudge,
  found: () => existsSync(dirname(codexFile)) || has('codex'),
  connect() {
    let src = existsSync(codexFile) ? readFileSync(codexFile, 'utf8') : '';
    for (const n of [NAME, ...OLD_NAMES]) src = stripTomlBlock(src, n);
    src = withoutTomlHooks(src);
    backup(codexFile);
    const block = `\n[mcp_servers.${NAME}]\ncommand = ${JSON.stringify(CMD.command)}\nargs = ${JSON.stringify(CMD.args)}\n`;
    mkdirSync(dirname(codexFile), { recursive: true });
    writeFileSync(codexFile, withTomlHooks(src + block, hookCommand('codex')));
    addNudge(codexNudge);
  },
  disconnect() {
    if (existsSync(codexFile)) {
      const src = readFileSync(codexFile, 'utf8');
      const next = withoutTomlHooks(stripTomlBlock(src));
      if (next !== src) { backup(codexFile); writeFileSync(codexFile, next); }
    }
    removeNudge(codexNudge);
  },
  status() {
    const src = existsSync(codexFile) ? readFileSync(codexFile, 'utf8') : '';
    const problems: string[] = [];
    const m = src.match(/\[mcp_servers\.samebook\]\ncommand = (".*")\nargs = (\[.*\])/);
    if (m?.[1] && m[2] && !pathsOk(JSON.parse(m[1]), JSON.parse(m[2]))) problems.push('the plug points at files that moved');
    return { plug: !!m, hooks: hasTomlHooks(src), reminder: hasNudge(codexNudge), problems };
  },
};

function jsonApp(name: 'cursor' | 'gemini' | 'antigravity', found: () => boolean, mcpFile: string, nudgeFile: string | null, hooksFile: string,
  addHooks: (cfg: Json) => Json, removeHooks: (cfg: Json) => Json, hooksOn: (cfg: Json) => boolean): Tool {
  return {
    name, hooksWhere: hooksFile.replace(home, '~'), nudgeFile,
    found,
    connect() {
      const cfg = readJson(mcpFile);
      const servers = { ...(cfg.mcpServers as Json | undefined) };
      for (const o of OLD_NAMES) delete servers[o];
      servers[NAME] = { command: CMD.command, args: CMD.args };
      writeJson(mcpFile, { ...cfg, mcpServers: servers });
      writeJson(hooksFile, addHooks(readJson(hooksFile)));
      addNudge(nudgeFile);
    },
    disconnect() {
      const cfg = readJson(mcpFile);
      const servers = cfg.mcpServers as Json | undefined;
      if (servers?.[NAME]) { delete servers[NAME]; writeJson(mcpFile, cfg); }
      const h = readJson(hooksFile);
      if (hooksOn(h)) writeJson(hooksFile, removeHooks(h));
      removeNudge(nudgeFile);
    },
    status() {
      const server = (readJson(mcpFile).mcpServers as Record<string, { command?: string; args?: string[] }> | undefined)?.[NAME];
      const problems: string[] = [];
      if (server && !pathsOk(server.command, server.args)) problems.push('the plug points at files that moved');
      return { plug: !!server, hooks: hooksOn(readJson(hooksFile)), reminder: hasNudge(nudgeFile), problems };
    },
  };
}

const geminiSettings = join(home, '.gemini', 'settings.json');
const GEMINI_EVENTS: Events = { SessionStart: '', BeforeAgent: '', AfterAgent: '', PreCompress: '', BeforeTool: '^(write_file|replace|run_shell_command|mcp_.*)$' };
// The folder alone says nothing: Antigravity keeps its files there too.
const gemini = jsonApp('gemini', () => has('gemini'), geminiSettings, join(home, '.gemini', 'GEMINI.md'), geminiSettings,
  (cfg) => withJsonHooks(cfg, GEMINI_EVENTS, hookCommand('gemini'), { name: 'samebook', timeout: 10_000 }, { timeout: CHECK_SECONDS * 1000 }),
  withoutJsonHooks, (cfg) => hasJsonHooks(cfg, GEMINI_EVENTS));

const cursorHooks = join(home, '.cursor', 'hooks.json');
// Cursor keeps its global "User Rules" inside the app, not in a file, so it gets no reminder file.
// Cursor can add context when a chat starts and before an action, but not on each message.
const cursor = jsonApp('cursor', () => existsSync(join(home, '.cursor')), join(home, '.cursor', 'mcp.json'), null, cursorHooks,
  (cfg) => withCursorHooks(cfg, hookCommand('cursor')), withoutCursorHooks,
  (cfg) => Object.keys(CURSOR_EVENTS).every((e) => ((cfg.hooks as Record<string, CursorHook[]> | undefined)?.[e] ?? []).some((h) => isOurHook(h.command))));

// Antigravity's app, terminal command and editor all read these two files.
const antigravityFolder = join(home, '.gemini', 'config');
const antigravity = jsonApp('antigravity', () => has('agy') || ANTIGRAVITY_FOLDERS.some((folder) => existsSync(folder)),
  join(antigravityFolder, 'mcp_config.json'), join(home, '.gemini', 'GEMINI.md'), join(antigravityFolder, 'hooks.json'),
  (cfg) => withAntigravityHooks(cfg, hookCommand('antigravity')), withoutAntigravityHooks, hasAntigravityHooks);

export const TOOLS: Record<string, Tool> = { claude, codex, cursor, gemini, antigravity };
export const LABELS: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', gemini: 'Gemini', antigravity: 'Antigravity' };

export function run(action: Action, names: string[]): void {
  const picked = !names.length || names.includes('all') ? Object.keys(TOOLS) : names;
  for (const n of picked) {
    const tool = TOOLS[n];
    const label = (LABELS[n] ?? n).padEnd(12);
    if (!tool) { console.log(`  ${bad(`${n}: not one I know. Choose from ${Object.keys(TOOLS).join(', ')}`)}`); continue; }
    if (!tool.found()) { console.log(`  ${skip(`${label}not installed`)}`); continue; }
    try {
      tool[action]();
      console.log(action === 'connect'
        ? `  ${ok(`${c.bold(label)}${['plug', 'hooks', tool.nudgeFile ? 'reminder' : ''].filter(Boolean).join(dim(' · '))}`)}  ${dim(tool.hooksWhere)}`
        : `  ${ok(`${c.bold(label)}unplugged`)}`);
    } catch (e) {
      console.log(`  ${bad(`${c.bold(label)}${errorMessage(e)}`)}`);
    }
  }
  if (action !== 'connect') return;
  if (picked.includes('codex') && TOOLS.codex?.found()) {
    console.log(`\n  ${c.yellow('Codex:')} the first time you open Codex it will ask you to review the new hooks. Approve them`);
    console.log(dim('  (or type /hooks inside Codex). Until then Codex still uses the plug and the reminder.'));
  }
  if (picked.includes('cursor') && TOOLS.cursor?.found()) {
    console.log(`\n  ${c.cyan('Cursor:')} your book is handed over when a chat starts, and again before it acts. For best results also paste this into`);
    console.log(`  ${c.bold('Cursor > Settings > Rules > User Rules')}:`);
    console.log('  "Before you do anything, follow my saved rules from Samebook (call samebook_recall with the folder and topic first). Save lasting preferences I state with samebook_remember."');
  }
}
