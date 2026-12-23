// Menus you move through with the arrow keys. Only used in a real terminal.
import { emitKeypressEvents, type Key } from 'node:readline';
import type { SharedNote } from '../share.ts';
import { c, dim, fit, KIND_COLOR, KIND_WORD } from './style.ts';

export interface Choice { label: string; /** what to run, without "samebook" */ args: string[] }

const columns = (): number => process.stdout.columns || 80;
const LABEL = 26;

/** Draws, waits for a key, draws again, until onKey says it's done. Ctrl+C always leaves. */
function live(draw: () => string[], onKey: (name: string) => 'done' | 'leave' | void): Promise<boolean> {
  const { stdin, stdout } = process;
  let height = 0;
  const paint = (): void => {
    const lines = draw();
    stdout.write(`${height ? `\x1b[${height}A\x1b[0J` : ''}${lines.join('\n')}\n`);
    height = lines.length;
  };
  return new Promise((done) => {
    const finish = (chosen: boolean): void => {
      stdin.off('keypress', key);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\x1b[?25h');
      done(chosen);
    };
    const key = (_: string | undefined, k: Key): void => {
      if (k.ctrl && (k.name === 'c' || k.name === 'd')) return finish(false);
      const next = onKey(k.name ?? '');
      if (next) return finish(next === 'done');
      paint();
    };
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('keypress', key);
    stdout.write('\x1b[?25l');
    paint();
  });
}

const step = (at: number, name: string, length: number): number =>
  name === 'up' ? (at + length - 1) % length : name === 'down' || name === 'tab' ? (at + 1) % length : at;
const keys = (text: string): string[] => ['', ` ${dim(fit(text, columns() - 2))}`];

export function choiceLines(choices: Choice[], at: number): string[] {
  return choices.map((x, i) => {
    const command = x.args.length ? `samebook ${x.args.join(' ')}` : '';
    const label = x.label.padEnd(LABEL);
    return ` ${i === at ? '›' : ' '} ${i === at ? c.bold(label) : label}${3 + LABEL + command.length < columns() ? dim(command) : ''}`.trimEnd();
  });
}

/** Pick one thing to do. Undefined when they leave. */
export async function choose(choices: Choice[]): Promise<Choice | undefined> {
  let at = 0;
  const chosen = await live(() => [...choiceLines(choices, at), ...keys('↑↓ move   enter choose   esc leave')], (name) => {
    if (name === 'return') return 'done';
    if (name === 'escape') return 'leave';
    at = step(at, name, choices.length);
  });
  return chosen ? choices[at] : undefined;
}

/** Pick which of someone else's notes to copy. Nothing is ticked at first, so each one is a choice. */
export async function pickNotes(notes: SharedNote[], chapterTitle: (page: string) => string): Promise<SharedNote[]> {
  const sorted = [...notes].sort((a, b) => a.page.localeCompare(b.page));
  const picked = new Set<number>();
  let at = 0;
  const draw = (): string[] => {
    const lines: string[] = [];
    let cursor = 0;
    sorted.forEach((n, i) => {
      if (n.page !== sorted[i - 1]?.page) lines.push(...(i ? [''] : []), `   ${dim(chapterTitle(n.page))}`);
      if (i === at) cursor = lines.length;
      const on = picked.has(i), colour = on ? KIND_COLOR[n.kind] : dim;
      lines.push(` ${i === at ? '›' : ' '} ${colour(`${on ? '●' : '○'} ${KIND_WORD[n.kind].padEnd(8)}`)}${fit(n.text, columns() - 14)}`);
    });
    // A long list scrolls with the cursor, so it never grows past the window.
    const room = Math.max(6, (process.stdout.rows || 24) - 10);
    const from = Math.max(0, Math.min(cursor - Math.floor(room / 2), lines.length - room));
    const count = picked.size ? `${c.bold(`${picked.size} picked`)}, saved as your own copy` : 'Nothing picked yet';
    return [...lines.slice(from, from + room), '', ` ${count}`, ...keys('space pick   a all   enter copy   esc leave')];
  };
  const chosen = await live(draw, (name) => {
    if (name === 'return') return 'done';
    if (name === 'escape') return 'leave';
    if (name === 'space') { if (!picked.delete(at)) picked.add(at); }
    else if (name === 'a') { if (picked.size === sorted.length) picked.clear(); else sorted.forEach((_, i) => picked.add(i)); }
    else at = step(at, name, sorted.length);
  });
  return chosen ? sorted.filter((_, i) => picked.has(i)) : [];
}
