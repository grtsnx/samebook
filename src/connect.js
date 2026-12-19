// Plugs Samebook into each AI helper's global (all-projects) settings.
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'samebook.js');
// Full paths, so apps opened from the Dock (which don't see your shell PATH) still find it.
const CMD = { command: process.execPath, args: [BIN, 'serve'] };
const home = homedir();

function backup(file) {
  if (existsSync(file)) copyFileSync(file, `${file}.samebook-backup`);
}

function has(cmd) {
  try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; }
}

function jsonTool(name, file) {
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '{}') : {});
  const write = (cfg) => { backup(file); writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n'); };
  return {
    name, file,
    found: () => existsSync(dirname(file)),
    connect() {
      const cfg = read();
      cfg.mcpServers = { ...cfg.mcpServers, samebook: { command: CMD.command, args: CMD.args } };
      write(cfg);
    },
    disconnect() {
      const cfg = read();
      if (!cfg.mcpServers?.samebook) return;
      delete cfg.mcpServers.samebook;
      write(cfg);
    },
  };
}

// Removes any [mcp_servers.samebook] block (and its sub-tables) from a TOML file.
function stripTomlBlock(src) {
  const out = [];
  let skipping = false;
  for (const line of src.split('\n')) {
    const header = line.match(/^\s*\[\[?([^\]]+)\]\]?\s*(#.*)?$/);
    if (header) skipping = /^mcp_servers\.(samebook|"samebook")(\.|$)/.test(header[1].trim());
    if (!skipping) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

const codexFile = join(home, '.codex', 'config.toml');
const codex = {
  name: 'codex', file: codexFile,
  found: () => existsSync(dirname(codexFile)) || has('codex'),
  connect() {
    const src = existsSync(codexFile) ? readFileSync(codexFile, 'utf8') : '';
    backup(codexFile);
    const block = `\n[mcp_servers.samebook]\ncommand = ${JSON.stringify(CMD.command)}\nargs = ${JSON.stringify(CMD.args)}\n`;
    writeFileSync(codexFile, stripTomlBlock(src) + block);
  },
  disconnect() {
    if (!existsSync(codexFile)) return;
    const src = readFileSync(codexFile, 'utf8');
    const next = stripTomlBlock(src);
    if (next !== src) { backup(codexFile); writeFileSync(codexFile, next); }
  },
};

const claude = {
  name: 'claude', file: '(claude mcp, user scope)',
  found: () => has('claude'),
  connect() {
    try { execFileSync('claude', ['mcp', 'remove', '--scope', 'user', 'samebook'], { stdio: 'ignore' }); } catch {}
    execFileSync('claude', ['mcp', 'add', '--scope', 'user', 'samebook', '--', CMD.command, ...CMD.args],
      { stdio: 'ignore' });
  },
  disconnect() {
    try { execFileSync('claude', ['mcp', 'remove', '--scope', 'user', 'samebook'], { stdio: 'ignore' }); } catch {}
  },
};

export const TOOLS = {
  claude,
  codex,
  cursor: jsonTool('cursor', join(home, '.cursor', 'mcp.json')),
  gemini: jsonTool('gemini', join(home, '.gemini', 'settings.json')),
};

export function run(action, names) {
  const picked = !names.length || names.includes('all') ? Object.keys(TOOLS) : names;
  for (const n of picked) {
    const tool = TOOLS[n];
    if (!tool) { console.log(`  ? ${n}: unknown (choose from ${Object.keys(TOOLS).join(', ')})`); continue; }
    if (!tool.found()) { console.log(`  - ${n}: not installed, skipped`); continue; }
    try {
      tool[action]();
      console.log(`  ✓ ${n}: ${action === 'connect' ? 'connected' : 'disconnected'}  ${tool.file}`);
    } catch (e) {
      console.log(`  ✗ ${n}: ${e.message}`);
    }
  }
}

export { stripTomlBlock };
