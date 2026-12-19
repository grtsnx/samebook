// Plugs Samepage into each AI helper's global (all-projects) settings,
// and adds a short reminder to each helper's own instructions file so it actually uses it.
import { existsSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'samepage.js');
// Full paths, so apps opened from the Dock (which don't see your shell PATH) still find it.
const CMD = { command: process.execPath, args: [BIN, 'serve'] };
const NAME = 'samepage';
const OLD_NAMES = ['samebook']; // earlier name of this project, cleaned up on connect
const home = homedir();

export const NUDGE = `<!-- samepage:start -->
## Samepage (shared likes and rules)
At the start of every task, call the \`samepage_recall\` tool (pass the project folder) and follow what it returns.
When I state a lasting preference ("always...", "never...", "I prefer...", "we chose X"), save it with \`samepage_remember\`.
If it clashes with something saved, ask me which one wins.
<!-- samepage:end -->`;
const NUDGE_RE = /\n*<!-- samepage:start -->[\s\S]*?<!-- samepage:end -->\n*/g;

function backup(file) {
  if (existsSync(file)) copyFileSync(file, `${file}.samepage-backup`);
}

function has(cmd) {
  try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; }
}

function addNudge(file) {
  if (!file) return;
  const src = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const next = (src.replace(NUDGE_RE, '\n\n').trimEnd() + '\n\n' + NUDGE + '\n').replace(/^\n+/, '');
  if (next === src) return;
  backup(file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, next);
}

function removeNudge(file) {
  if (!file || !existsSync(file)) return;
  const src = readFileSync(file, 'utf8');
  if (!src.includes('<!-- samepage:start -->')) return;
  backup(file);
  const next = src.replace(NUDGE_RE, '\n\n').trim();
  writeFileSync(file, next ? next + '\n' : '');
}

function jsonTool(name, file, nudgeFile) {
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '{}') : {});
  const write = (cfg) => { backup(file); writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n'); };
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

// Removes a [mcp_servers.<name>] block (and its sub-tables) from a TOML file.
export function stripTomlBlock(src, name = NAME) {
  const out = [];
  let skipping = false;
  const re = new RegExp(`^mcp_servers\\.(${name}|"${name}")(\\.|$)`);
  for (const line of src.split('\n')) {
    const header = line.match(/^\s*\[\[?([^\]]+)\]\]?\s*(#.*)?$/);
    if (header) skipping = re.test(header[1].trim());
    if (!skipping) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

const codexFile = join(home, '.codex', 'config.toml');
const codexNudge = join(home, '.codex', 'AGENTS.md');
const codex = {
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
const claudeMcp = (args) => execFileSync('claude', ['mcp', ...args], { stdio: 'ignore' });
const claude = {
  name: 'claude', file: '(claude mcp, user scope)', nudgeFile: claudeNudge,
  found: () => has('claude'),
  connect() {
    for (const n of [NAME, ...OLD_NAMES]) { try { claudeMcp(['remove', '--scope', 'user', n]); } catch {} }
    claudeMcp(['add', '--scope', 'user', NAME, '--', CMD.command, ...CMD.args]);
    addNudge(claudeNudge);
  },
  disconnect() {
    try { claudeMcp(['remove', '--scope', 'user', NAME]); } catch {}
    removeNudge(claudeNudge);
  },
};

export const TOOLS = {
  claude,
  codex,
  // Cursor keeps its global "User Rules" inside the app, not in a file, so it gets no reminder file.
  cursor: jsonTool('cursor', join(home, '.cursor', 'mcp.json'), null),
  gemini: jsonTool('gemini', join(home, '.gemini', 'settings.json'), join(home, '.gemini', 'GEMINI.md')),
};

export function run(action, names) {
  const picked = !names.length || names.includes('all') ? Object.keys(TOOLS) : names;
  for (const n of picked) {
    const tool = TOOLS[n];
    if (!tool) { console.log(`  ? ${n}: unknown (choose from ${Object.keys(TOOLS).join(', ')})`); continue; }
    if (!tool.found()) { console.log(`  - ${n}: not installed, skipped`); continue; }
    try {
      tool[action]();
      const note = tool.nudgeFile ? `  + reminder in ${tool.nudgeFile.replace(home, '~')}` : '';
      console.log(`  ✓ ${n}: ${action === 'connect' ? 'connected' : 'disconnected'}${action === 'connect' ? note : ''}`);
    } catch (e) {
      console.log(`  ✗ ${n}: ${e.message}`);
    }
  }
  if (action === 'connect' && picked.includes('cursor') && TOOLS.cursor.found()) {
    console.log('\n  Cursor tip: for best results, paste this into Cursor > Settings > Rules > User Rules:');
    console.log('  "At the start of every task, call samepage_recall and follow it. Save lasting preferences with samepage_remember."');
  }
}
