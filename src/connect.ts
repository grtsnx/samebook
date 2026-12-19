// Plugs Samebook into each AI helper's global (all-projects) settings,
// and adds a short reminder to each helper's own instructions file so it actually uses it.
import { existsSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { errorMessage } from './types.ts';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'samebook.ts');
// Full paths, so apps opened from the Dock (which don't see your shell PATH) still find it.
const CMD = { command: process.execPath, args: [BIN, 'serve'] };
const NAME = 'samebook';
const OLD_NAMES = ['samebook', 'samepage']; // earlier names of this project, cleaned up on connect
const home = homedir();

export type Action = 'connect' | 'disconnect';

interface Tool {
  name: string;
  file: string;
  nudgeFile: string | null;
  found(): boolean;
  connect(): void;
  disconnect(): void;
}

interface McpJsonConfig {
  mcpServers?: Record<string, unknown>;
  [key: string]: unknown;
}

export const NUDGE = `<!-- samebook:start -->
## Samebook (my shared likes and rules)
At the start of every task, call the \`samebook_recall\` tool with the project folder and a few words about the task, and follow what it returns.
It opens the right pages of my book (General is always open; topic pages like Design open when the task is about them).
When I state a lasting preference ("always...", "never...", "I prefer...", "we chose X"), save it with \`samebook_remember\` on the page it belongs to.
If it clashes with something saved, ask me which one wins.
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

function backup(file: string): void {
  if (existsSync(file)) copyFileSync(file, `${file}.samebook-backup`);
}

function has(cmd: string): boolean {
  try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; }
}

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

function jsonTool(name: string, file: string, nudgeFile: string | null): Tool {
  const read = (): McpJsonConfig => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '{}') as McpJsonConfig : {});
  const write = (cfg: McpJsonConfig): void => { backup(file); writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n'); };
  return {
    name, file, nudgeFile,
    found: () => existsSync(dirname(file)),
    connect() {
      const cfg = read();
      const servers = { ...cfg.mcpServers };
      for (const o of OLD_NAMES) delete servers[o];
      servers[NAME] = { command: CMD.command, args: CMD.args };
      cfg.mcpServers = servers;
      write(cfg);
      addNudge(nudgeFile);
    },
    disconnect() {
      const cfg = read();
      if (cfg.mcpServers?.[NAME]) { delete cfg.mcpServers[NAME]; write(cfg); }
      removeNudge(nudgeFile);
    },
  };
}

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

const codexFile = join(home, '.codex', 'config.toml');
const codexNudge = join(home, '.codex', 'AGENTS.md');
const codex: Tool = {
  name: 'codex', file: codexFile, nudgeFile: codexNudge,
  found: () => existsSync(dirname(codexFile)) || has('codex'),
  connect() {
    let src = existsSync(codexFile) ? readFileSync(codexFile, 'utf8') : '';
    for (const n of [NAME, ...OLD_NAMES]) src = stripTomlBlock(src, n);
    backup(codexFile);
    const block = `\n[mcp_servers.${NAME}]\ncommand = ${JSON.stringify(CMD.command)}\nargs = ${JSON.stringify(CMD.args)}\n`;
    writeFileSync(codexFile, src + block);
    addNudge(codexNudge);
  },
  disconnect() {
    if (existsSync(codexFile)) {
      const src = readFileSync(codexFile, 'utf8');
      const next = stripTomlBlock(src);
      if (next !== src) { backup(codexFile); writeFileSync(codexFile, next); }
    }
    removeNudge(codexNudge);
  },
};

const claudeNudge = join(home, '.claude', 'CLAUDE.md');
const claudeMcp = (args: string[]): void => { execFileSync('claude', ['mcp', ...args], { stdio: 'ignore' }); };
const claude: Tool = {
  name: 'claude', file: '(claude mcp, user scope)', nudgeFile: claudeNudge,
  found: () => has('claude'),
  connect() {
    for (const n of [NAME, ...OLD_NAMES]) { try { claudeMcp(['remove', '--scope', 'user', n]); } catch { /* not there */ } }
    claudeMcp(['add', '--scope', 'user', NAME, '--', CMD.command, ...CMD.args]);
    addNudge(claudeNudge);
  },
  disconnect() {
    try { claudeMcp(['remove', '--scope', 'user', NAME]); } catch { /* not there */ }
    removeNudge(claudeNudge);
  },
};

export const TOOLS: Record<string, Tool> = {
  claude,
  codex,
  // Cursor keeps its global "User Rules" inside the app, not in a file, so it gets no reminder file.
  cursor: jsonTool('cursor', join(home, '.cursor', 'mcp.json'), null),
  gemini: jsonTool('gemini', join(home, '.gemini', 'settings.json'), join(home, '.gemini', 'GEMINI.md')),
};

export function run(action: Action, names: string[]): void {
  const picked = !names.length || names.includes('all') ? Object.keys(TOOLS) : names;
  for (const n of picked) {
    const tool = TOOLS[n];
    if (!tool) { console.log(`  ? ${n}: unknown (choose from ${Object.keys(TOOLS).join(', ')})`); continue; }
    if (!tool.found()) { console.log(`  - ${n}: not installed, skipped`); continue; }
    try {
      tool[action]();
      const note = action === 'connect' && tool.nudgeFile ? `  + reminder in ${tool.nudgeFile.replace(home, '~')}` : '';
      console.log(`  ✓ ${n}: ${action === 'connect' ? 'connected' : 'disconnected'}${note}`);
    } catch (e) {
      console.log(`  ✗ ${n}: ${errorMessage(e)}`);
    }
  }
  if (action === 'connect' && picked.includes('cursor') && TOOLS.cursor?.found()) {
    console.log('\n  Cursor tip: for best results, paste this into Cursor > Settings > Rules > User Rules:');
    console.log('  "At the start of every task, call samebook_recall (with the folder and what the task is about) and follow it. Save lasting preferences with samebook_remember."');
  }
}
