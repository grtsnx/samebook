// The prompt you type into while Samebook stays open. "/" runs a command.
// Plain words go to the AI tool they already have. Without one, everything starts with "/".
import { emitKeypressEvents, type Key } from 'node:readline';
import { PassThrough } from 'node:stream';
import { goBlack, OUR_FRAME, PLAIN, setTitle, THEIR_FRAME, titleAt } from './black.ts';
import { isDirection, type MapView } from './map.ts';
import { withSnow } from './snow.ts';
import { c, dim, fit } from './style.ts';

export interface SlashCommand { name: string; summary: string }

/** What they typed: a command to run, or plain words for the AI to sort. */
export type Entry = { command: string[] } | { words: string };

const HINT = '/ for commands   /all to see every one   ctrl+c to exit';

const MENU_ROWS = 7;
const NAME_WIDTH = 14;

/** Splits a typed line the way a shell would: `find "two words" -p design`. */
export function splitWords(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!);
}

/** Commands that fit what's typed after "/": names that start with it, then ones that contain it. */
export function matching(typed: string, commands: SlashCommand[]): SlashCommand[] {
  if (!typed.startsWith('/') || /\s/.test(typed)) return [];
  const word = typed.slice(1).toLowerCase();
  const starts = commands.filter((x) => x.name.startsWith(word));
  return [...starts, ...commands.filter((x) => !starts.includes(x) && x.name.includes(word))];
}

/** The command and its words, or undefined when there's nothing to run yet. */
export function readCommand(line: string): string[] | undefined {
  const words = splitWords(line.trim().replace(/^\//, ''));
  return line.startsWith('/') && words.length ? words : undefined;
}

/** One line of text with a cursor in it. */
export class Line {
  private chars: string[] = [];
  private at = 0;
  get text(): string { return this.chars.join(''); }
  set(text: string): void { this.chars = [...text]; this.at = this.chars.length; }

  /** Handles a typing or moving key. */
  press(name: string, typed: string, ctrl: boolean): void {
    if (name === 'left') this.at = Math.max(0, this.at - 1);
    else if (name === 'right') this.at = Math.min(this.chars.length, this.at + 1);
    else if (name === 'home' || (ctrl && name === 'a')) this.at = 0;
    else if (name === 'end' || (ctrl && name === 'e')) this.at = this.chars.length;
    else if (name === 'backspace') { if (this.at) this.chars.splice(--this.at, 1); }
    else if (name === 'delete') this.chars.splice(this.at, 1);
    else if (ctrl && name === 'u') { this.chars.splice(0, this.at); this.at = 0; }
    else if (ctrl && name === 'w') {
      const start = this.chars.slice(0, this.at).join('').replace(/\S+\s*$/, '');
      const from = [...start].length;
      this.chars.splice(from, this.at - from);
      this.at = from;
    } else if (typed) { this.chars.splice(this.at, 0, ...typed); this.at += [...typed].length; }
  }

  /** The part that fits in `room`, with the cursor shown. */
  draw(room: number): string {
    const from = Math.max(0, this.at - room + 1);
    const seen = this.chars.slice(from, from + room);
    const cursor = this.at - from;
    return seen.slice(0, cursor).join('') + c.inverse(seen[cursor] ?? ' ') + seen.slice(cursor + 1).join('');
  }
}

// The mouse wheel is ours while the prompt is open. Otherwise the terminal moves its own view, and the prompt slides out of sight.
const WHEEL_ON = '\x1b[?1000h\x1b[?1006h';
const WHEEL_OFF = '\x1b[?1006l\x1b[?1000l';
const MOUSE = /\x1b\[<(\d+);\d+;\d+[Mm]/g;
const SNOW_EVERY = 160;
const TITLE_EVERY = 200;
const OPEN_EVERY = 33;
/** An open window nobody is using shouldn't keep the computer busy. */
const MOVE_FOR = 3 * 60_000;

/** Samebook gets the whole window. The person's own terminal is kept underneath, and comes back when they leave. */
export function takeOver(): () => void {
  let inside = true;
  const leave = (): void => {
    if (!inside) return;
    inside = false;
    process.stdout.write(`${WHEEL_OFF}${PLAIN}\x1b[?25h\x1b[?1049l${THEIR_FRAME}`);
  };
  process.stdout.write(`\x1b[?1049h${OUR_FRAME}`);
  goBlack();
  clearScreen();
  process.once('exit', leave);
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.once(signal, () => process.exit(1));
  return leave;
}

/** Clears by erasing. The usual "clear" code makes some terminals push an empty page into their history. */
export const clearScreen = (): void => { process.stdout.write('\x1b[0m\x1b[H\x1b[0J'); };

/** The most rows the prompt can need: two rules, the line, the open menu and the hint. */
const PROMPT_ROWS = 3 + MENU_ROWS;
/** The prompt with its menu closed: the box and the hint. The map gets the rest of the window. */
const CLOSED_ROWS = 4;

/** Shows the prompt at the bottom of the window and waits for one entry. Undefined when they leave with Ctrl+C. */
export function ask(opts: {
  commands: SlashCommand[];
  /** Shown while nothing is typed. */
  example: string;
  /** What fills the window above the prompt. Undefined keeps what a command just wrote there. */
  body?: string;
  /** The memory map, in place of `body`. The arrow keys move on it while nothing is typed. */
  map?: MapView;
  /** Let it snow on the empty parts. */
  snow?: boolean;
  /** The AI tool that sorts plain words, if they have one. Asked again on every key, since finding one takes a moment. */
  reader(): string | undefined;
  /** Earlier entries, oldest first. The new one is added. */
  history: string[];
}): Promise<Entry | 'home' | 'picked' | undefined> {
  const { commands, example, reader, history, map } = opts;
  const { stdin, stdout } = process;
  const line = new Line();
  const body = map ? [] : opts.body?.split('\n');
  let picked = 0, back = history.length, needsSlash = false, scrolled = 0, tick = 0, lastKey = Date.now();
  /** Where the prompt was last drawn, for when the window changes size. */
  let drawn = { top: Infinity, columns: process.stdout.columns || 80 };
  // Keys reach us through here, with the mouse taken out.
  const keys = new PassThrough();

  const rows = (): number => stdout.rows || 24;
  const entry = (): Entry | undefined => {
    const command = readCommand(line.text), words = line.text.trim();
    return command ? { command } : reader() && words && !words.startsWith('/') ? { words } : undefined;
  };
  const options = (): SlashCommand[] => matching(line.text, commands);
  const hidden = (promptRows: number): number => Math.max(0, (body?.length ?? 0) - (rows() - promptRows));

  const prompt = (): string[] => {
    const wide = Math.max(20, (stdout.columns || 80) - 1);
    const rule = dim('─'.repeat(wide));
    const text = line.text ? line.draw(wide - 3) : `${c.inverse(' ')}${dim(fit(example, wide - 4))}`;
    const box = [rule, `${c.bold('›')} ${text}`, rule];
    const found = options();
    if (found.length) {
      const from = Math.max(0, Math.min(picked - MENU_ROWS + 1, found.length - MENU_ROWS));
      return [...box, ...found.slice(from, from + MENU_ROWS).map((x, i) => {
        const name = `/${x.name}`.padEnd(NAME_WIDTH);
        const summary = fit(x.summary, Math.max(1, wide - NAME_WIDTH - 2));
        return from + i === picked ? `  ${c.bold(name)}${summary}` : `  ${dim(name + summary)}`;
      })];
    }
    if (needsSlash) return [...box, `  ${c.yellow('Start with /')}${dim(', like /add or /list')}`];
    const command = readCommand(line.text);
    const known = command && commands.find((x) => x.name === command[0]);
    let hint = HINT;
    if (command) hint = known ? known.summary : 'No command with that name. Type /all to see every one';
    else if (line.text && !line.text.startsWith('/')) hint = `enter asks ${reader()} where it goes`;
    else if (map) hint = map.hint;
    else if (hidden(box.length + 1)) hint = '↑↓ to scroll   esc for home   ctrl+c to exit';
    else if (history.length) hint = '/ for commands   esc for home   ctrl+c to exit';
    return [...box, `  ${dim(fit(hint, wide - 2))}`];
  };

  /** Draws the whole window in one go, so nothing flickers. */
  const paint = (): void => {
    // The map comes first: the hint in the prompt says what you can do with what's picked on it.
    const drawnMap = map?.draw((stdout.columns || 80) - 1, rows() - CLOSED_ROWS);
    const bottom = prompt();
    if (body) {
      const room = Math.max(0, rows() - bottom.length);
      scrolled = Math.max(0, Math.min(scrolled, hidden(bottom.length)));
      // The map keeps its size while the menu is open, and the menu covers the end of it.
      const seen = drawnMap?.slice(0, room) ?? body.slice(scrolled, scrolled + room);
      const above = [...seen, ...Array<string>(room - seen.length).fill('')];
      const all = [...(opts.snow ? withSnow(above, (stdout.columns || 80) - 1, tick) : above), ...bottom];
      stdout.write(`\x1b[?25l\x1b[0m\x1b[H${all.map((l) => `${l}\x1b[K`).join('\r\n')}`);
    } else {
      const top = Math.max(1, rows() - PROMPT_ROWS + 1), columns = stdout.columns || 80;
      // The window grew: clear the old prompt, and the new space beside what the command wrote.
      const wider = columns > drawn.columns ? Array.from({ length: top }, (_, i) => `\x1b[${i + 1};${drawn.columns + 1}H\x1b[K`).join('') : '';
      const from = Math.min(top, drawn.top);
      drawn = { top, columns };
      stdout.write(`\x1b[?25l\x1b[0m${wider}\x1b[${from};1H\x1b[0J\x1b[${Math.max(1, rows() - bottom.length + 1)};1H${bottom.join('\r\n')}`);
    }
  };

  return new Promise((done) => {
    const finish = (result: Entry | 'home' | 'picked' | undefined): void => {
      clearInterval(snowing);
      clearInterval(opening);
      clearInterval(flipping);
      stdin.off('data', input);
      stdout.off('resize', paint);
      stdin.setRawMode(false);
      stdin.pause();
      if (typeof result === 'object' && history.at(-1) !== line.text) history.push(line.text);
      stdout.write(`${WHEEL_OFF}\x1b[?25h${setTitle(titleAt(0))}`);
      done(result);
    };
    const key = (text: string | undefined, k: Key): void => {
      const name = k.name ?? '', ctrl = !!k.ctrl;
      const found = options();
      const page = Math.max(1, rows() - PROMPT_ROWS);
      // Like other prompts: Ctrl+C first clears what's typed, then leaves.
      if (ctrl && name === 'c') { if (!line.text) return finish(undefined); line.set(''); }
      else if (ctrl && name === 'd') { if (!line.text) return finish(undefined); }
      else if (name === 'escape') { if (!line.text) return finish('home'); line.set(''); }
      else if (name === 'return' || name === 'enter') {
        if (found[picked]) line.set(`/${found[picked].name}`);
        const result = entry();
        if (result) return finish(result);
        if (map?.spot && !line.text) return finish('picked');
      } else if (name === 'tab') { if (found[picked]) line.set(`/${found[picked].name} `); }
      else if (name === 'pageup' || name === 'pagedown') scrolled += name === 'pageup' ? -page : page;
      else if (map && !line.text && isDirection(name)) map.move(name);
      else if (name === 'up' || name === 'down') {
        const by = name === 'up' ? -1 : 1;
        if (found.length) {
          picked = (picked + found.length + by) % found.length;
          return paint();
        }
        // Terminals send a mouse wheel as arrow keys here, so arrows scroll when there's more to see.
        if (!line.text && hidden(4)) scrolled += by;
        else {
          back = Math.max(0, Math.min(history.length, back + by));
          line.set(history[back] ?? '');
        }
      } else {
        const typed = text && !ctrl && !k.meta && text >= ' ' && text !== '\x7f' ? text : '';
        needsSlash = !reader() && !!typed && !line.text && typed !== '/';
        if (!needsSlash) line.press(name, typed, ctrl);
        // Without an AI, deleting the "/" clears the rest, so the line always starts with one.
        if (!reader() && line.text && !line.text.startsWith('/')) line.set('');
        picked = 0;
        return paint();
      }
      needsSlash = false;
      picked = 0;
      paint();
    };
    const input = (data: Buffer | string): void => {
      lastKey = Date.now();
      const text = data.toString();
      for (const [, button] of text.matchAll(MOUSE)) {
        if (button !== '64' && button !== '65') continue;
        scrolled += button === '64' ? -3 : 3;
        paint();
      }
      const typed = text.replace(MOUSE, '');
      if (typed) keys.write(typed);
    };
    const snowing = opts.snow ? setInterval(() => {
      if (Date.now() - lastKey > MOVE_FOR) return;
      tick++;
      paint();
    }, SNOW_EVERY) : undefined;
    const opening = map ? setInterval(() => {
      if (map.tick()) paint();
      else clearInterval(opening);
    }, OPEN_EVERY) : undefined;
    let page = 0;
    const flipping = setInterval(() => {
      const before = titleAt(page);
      // Once nobody is using it, the book comes to rest open.
      page = Date.now() - lastKey > MOVE_FOR ? 0 : page + 1;
      if (titleAt(page) !== before) stdout.write(setTitle(titleAt(page)));
    }, TITLE_EVERY);
    emitKeypressEvents(keys);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    stdin.on('data', input);
    keys.on('keypress', key);
    stdout.write(WHEEL_ON);
    stdout.on('resize', paint);
    // Push what a command wrote up, out of the prompt's way.
    if (!body) stdout.write('\n'.repeat(PROMPT_ROWS));
    paint();
  });
}
