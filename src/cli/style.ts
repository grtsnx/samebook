// Colours and symbols for the terminal. Colour turns off by itself when the output isn't
// a terminal (piped into another program) or when NO_COLOR is set.
import { homedir } from 'node:os';
import { sep } from 'node:path';
import pc from 'picocolors';
import type { Kind } from '../types.ts';

export const interactive = (): boolean => !!process.stdout.isTTY && !!process.stdin.isTTY && !process.env.CI;
const force = !!process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0';
export const colorOn = !process.env.NO_COLOR && (force || (pc.isColorSupported && !!process.stdout.isTTY));
const c = pc.createColors(colorOn);
export { c };

export const KIND_COLOR: Record<Kind, (s: string) => string> = {
  rule: c.blue,
  like: c.green,
  avoid: c.red,
  decision: c.magenta,
};
export const KIND_WORD: Record<Kind, string> = { rule: 'rule', like: 'like', avoid: 'avoid', decision: 'decided' };
export const KIND_HINT: Record<Kind, string> = {
  rule: 'always do this',
  like: 'my taste',
  avoid: 'never do this',
  decision: 'already decided',
};

/** A coloured dot in a terminal, a short word otherwise. */
export const dot = (k: Kind): string => (colorOn ? KIND_COLOR[k]('●') : `[${KIND_WORD[k]}]`);

/** A path as people write it: ~ for their home folder. */
export const shortPath = (path: string, home = homedir()): string => (path === home || path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path);

export const ok = (s: string): string => `${c.green('✓')} ${s}`;
export const bad = (s: string): string => `${c.red('✗')} ${s}`;
export const skip = (s: string): string => `${c.dim('-')} ${c.dim(s)}`;
export const title = (s: string): string => c.bold(s);
export const dim = (s: string): string => c.dim(s);
export const cmd = (s: string): string => c.cyan(s);

export const legend = (): string =>
  (['rule', 'like', 'avoid', 'decision'] as Kind[]).map((k) => `${dot(k)} ${c.dim(KIND_WORD[k])}`).join('  ');

/** Visible width of a string (ignores colour codes). */
export const width = (s: string): number => s.replace(/\x1b\[[0-9;]*m/g, '').length;
export const pad = (s: string, n: number): string => s + ' '.repeat(Math.max(0, n - width(s)));
export const termWidth = (): number => Math.max(60, Math.min(process.stdout.columns || Number(process.env.COLUMNS) || 100, 120));

/** Shorten long text to fit, with an ellipsis. */
export const fit = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, Math.max(1, n - 1)) + '…');
