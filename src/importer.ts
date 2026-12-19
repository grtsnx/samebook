// Turn existing rule files (CLAUDE.md, AGENTS.md, .cursorrules, .mdc ...) into Samebook notes.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Kind } from './types.ts';

export interface ImportedRule {
  kind: Kind;
  text: string;
  tags: string[];
  /** the heading it sat under, e.g. "Design" (can become a page) */
  heading: string;
  file?: string;
}

const home = homedir();
export const KNOWN_GLOBAL_FILES: string[] = [
  join(home, '.claude', 'CLAUDE.md'),
  join(home, '.codex', 'AGENTS.md'),
  join(home, '.gemini', 'GEMINI.md'),
];
export const KNOWN_PROJECT_FILES: string[] = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.cursorrules', '.windsurfrules',
  '.github/copilot-instructions.md'];

// Lines that look like keys, tokens or passwords are never imported.
const SECRETY = /(sk[-_][a-z0-9]|api[_-]?key|secret|token|password|passwd|bearer\s|-----BEGIN|[a-f0-9]{32,})/i;

export function guessKind(text: string): Kind {
  const t = text.toLowerCase();
  if (/^(never|don'?t|do not|avoid|no |stop |without )/.test(t) || /\b(never|avoid)\b/.test(t)) return 'avoid';
  if (/^(i |we )?(prefer|like|love|favou?r)\b/.test(t) || /\bprefer(red)?\b/.test(t)) return 'like';
  if (/^(we )?(chose|decided|picked|went with|use .+ for (the )?(backend|frontend|database|auth|hosting))/.test(t)) return 'decision';
  return 'rule';
}

export function parseRules(src: string): ImportedRule[] {
  const out: ImportedRule[] = [];
  let heading = '';
  let inFence = false, inOurs = false, inFront = false;
  src.split('\n').forEach((line, i) => {
    if (i === 0 && line.trim() === '---') { inFront = true; return; }
    if (inFront) { if (line.trim() === '---') inFront = false; return; }
    // Skip our own reminder block (and the one from the old name).
    if (/same(book|page):start/.test(line)) { inOurs = true; return; }
    if (/same(book|page):end/.test(line)) { inOurs = false; return; }
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return; }
    if (inFence || inOurs) return;
    const h = line.match(/^#{1,6}\s+(.+)/);
    if (h?.[1]) { heading = h[1].trim(); return; }
    const b = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.+)/);
    if (!b?.[1]) return;
    const text = b[1].replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\[[ x]\]\s*/i, '').trim();
    if (text.length < 8 || text.length > 300 || SECRETY.test(text)) return;
    if (/^\[[^\]]*\]\([^)]*\)$/.test(text)) return; // a bare link
    const tag = heading.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().split(/\s+/).slice(0, 2).join('-');
    out.push({ kind: guessKind(text), text, tags: tag ? [tag] : [], heading });
  });
  return out;
}

export function filesToImport(paths: string[], cwd: string = process.cwd()): string[] {
  if (paths.length) return paths;
  const found = KNOWN_GLOBAL_FILES.filter((f) => existsSync(f));
  for (const f of KNOWN_PROJECT_FILES) if (existsSync(join(cwd, f))) found.push(join(cwd, f));
  const cursorDir = join(cwd, '.cursor', 'rules');
  if (existsSync(cursorDir)) {
    for (const f of readdirSync(cursorDir)) if (/\.(mdc|md)$/.test(f)) found.push(join(cursorDir, f));
  }
  return found;
}

export function readRules(file: string): ImportedRule[] {
  return parseRules(readFileSync(file, 'utf8')).map((r) => ({ ...r, file }));
}
