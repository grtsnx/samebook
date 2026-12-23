// Samebook's own look while it has the window: full black, with colours that read well on it,
// whatever theme the terminal has. Nothing is changed in the terminal's settings.
import { format } from 'node:util';
import { colorOn } from './style.ts';

// Colours by number, which nearly every terminal knows. A theme can change "blue", but not number 75.
const BACK = '48;5;16'; // #000000
const TEXT = '38;5;255'; // #EEEEEE
const OURS: Record<string, string> = {
  31: '38;5;210', 32: '38;5;78', 33: '38;5;179', 34: '38;5;75', 35: '38;5;141', 36: '38;5;80', 90: '38;5;245',
  39: TEXT, 49: BACK, 0: `0;${BACK};${TEXT}`,
};

/** Swaps the terminal's own colours for ours, including the codes that would go back to its theme. */
export const onBlack = (text: string): string =>
  text.replace(/\x1b\[(\d*)m/g, (code, number: string) => (OURS[number || '0'] ? `\x1b[${OURS[number || '0']}m` : code));

/** Told to the commands Samebook runs inside its window, so they look the same. */
const FLAG = 'SAMEBOOK_BLACK';

/** Everything printed from here on is on black. */
export function goBlack(): void {
  if (!colorOn) return;
  process.env[FLAG] = '1';
  for (const stream of [process.stdout, process.stderr]) {
    if (!stream.isTTY) continue;
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    stream.write = ((text: unknown, ...rest: unknown[]) => write(typeof text === 'string' ? onBlack(text) : text, ...rest)) as typeof stream.write;
  }
  // Bun's console prints around stream.write, so it's sent through it.
  console.log = (...parts: unknown[]): void => { process.stdout.write(`${format(...parts)}\n`); };
  console.error = (...parts: unknown[]): void => { process.stderr.write(`${format(...parts)}\n`); };
  process.stdout.write('\x1b[0m');
}

/** Whether this command was started from Samebook's own window. */
export const insideWindow = (): boolean => !!process.env[FLAG];

/** For a command that may be running inside Samebook's window. */
export const matchWindow = (): void => { if (insideWindow()) goBlack(); };

// The window around the text: its title, and the background behind its edges. Terminals that don't know a code skip it.
const COVERS = ['📕', '📗', '📘', '📙'];
const OPEN_FOR = 12;
/** The window's title at this moment: an open book that flips through its covers now and then. */
export const titleAt = (tick: number): string => `${COVERS[(tick % (OPEN_FOR + COVERS.length)) - OPEN_FOR] ?? '📖'} Samebook`;
export const setTitle = (title: string): string => `\x1b]0;${title}\x07`;

/** Keeps their title aside, then sets ours, without the folder, and a black background. Their shell puts the folder back. */
export const OUR_FRAME = `\x1b[22;0t\x1b]7;\x07${setTitle(titleAt(0))}${colorOn ? '\x1b]11;#000000\x07' : ''}`;
/** Goes back to their theme's background and their title. */
export const THEIR_FRAME = `${colorOn ? '\x1b]111\x07' : ''}${setTitle('')}\x1b[23;0t`;

/** The code that drops every colour, untouched, for giving the terminal back. */
export const PLAIN = '\x1b[0;0m';
