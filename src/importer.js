// Turn existing rule files (CLAUDE.md, AGENTS.md, .cursorrules, .mdc ...) into Samepage notes.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const home = homedir();
export const KNOWN_GLOBAL_FILES = [
  join(home, '.claude', 'CLAUDE.md'),
  join(home, '.codex', 'AGENTS.md'),
  join(home, '.gemini', 'GEMINI.md'),
];
export const KNOWN_PROJECT_FILES = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.cursorrules', '.windsurfrules',
  '.github/copilot-instructions.md'];

// Lines that look like keys, tokens or passwords are never imported.
const SECRETY = /(sk[-_][a-z0-9]|api[_-]?key|secret|token|password|passwd|bearer\s|-----BEGIN|[a-f0-9]{32,})/i;

export function guessKind(text) {
  const t = text.toLowerCase();
  if (/^(never|don'?t|do not|avoid|no |stop |without )/.test(t) || /\b(never|avoid)\b/.test(t)) return 'avoid';
  if (/^(i |we )?(prefer|like|love|favou?r)\b/.test(t) || /\bprefer(red)?\b/.test(t)) return 'like';
  if (/^(we )?(chose|decided|picked|went with|use .+ for (the )?(backend|frontend|database|auth|hosting))/.test(t)) return 'decision';
  return 'rule';
}

export function parseRules(src) {
  const out = [];
  let heading = '';
  let inFence = false, inOurs = false, inFront = false;
  const lines = String(src).split('\n');
  lines.forEach((line, i) => {
    if (i === 0 && line.trim() === '---') { inFront = true; return; }
    if (inFront) { if (line.trim() === '---') inFront = false; return; }
    if (line.includes('samepage:start')) { inOurs = true; return; }
    if (line.includes('samepage:end')) { inOurs = false; return; }
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return; }
    if (inFence || inOurs) return;
    const h = line.match(/^#{1,6}\s+(.+)/);
    if (h) { heading = h[1].trim(); return; }
    const b = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.+)/);
    if (!b) return;
    let text = b[1].replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\[[ x]\]\s*/i, '').trim();
    if (text.length < 8 || text.length > 300 || SECRETY.test(text)) return;
    if (/^\[[^\]]*\]\([^)]*\)$/.test(text)) return; // a bare link
    const tag = heading.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().split(/\s+/).slice(0, 2).join('-');
    out.push({ kind: guessKind(text), text, tags: tag ? [tag] : [] });
  });
  return out;
}

export function filesToImport(paths, cwd = process.cwd()) {
  if (paths.length) return paths;
  const found = KNOWN_GLOBAL_FILES.filter((f) => existsSync(f));
  for (const f of KNOWN_PROJECT_FILES) if (existsSync(join(cwd, f))) found.push(join(cwd, f));
  const cursorDir = join(cwd, '.cursor', 'rules');
  if (existsSync(cursorDir)) {
    for (const f of readdirSync(cursorDir)) if (/\.(mdc|md)$/.test(f)) found.push(join(cursorDir, f));
  }
  return found;
}

export function readRules(file) {
  return parseRules(readFileSync(file, 'utf8')).map((r) => ({ ...r, file }));
}
