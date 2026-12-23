// Snow on the home screen, over the Christmas holidays every year.

/** 20 to 31 December. */
export const isSnowing = (now: Date = new Date()): boolean => now.getMonth() === 11 && now.getDate() >= 20;

const FLAKES = ['·', '·', '*', '•'];
/** A steady pseudo-random number from 0 to 1, so each flake keeps its own path. */
const chance = (n: number): number => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

/** Where each flake is at this moment, as "row,column" -> flake. */
function flakesAt(tick: number, rows: number, columns: number): Map<string, string> {
  const flakes = new Map<string, string>();
  for (let i = 0; i < Math.round((rows * columns) / 55); i++) {
    const speed = 0.25 + chance(i + 0.5) * 0.45;
    const row = Math.floor(chance(i) * rows + tick * speed) % rows;
    const column = Math.floor(chance(i + 0.25) * columns + Math.sin(tick / 9 + i) * 2);
    flakes.set(`${row},${column}`, FLAKES[i % FLAKES.length]!);
  }
  return flakes;
}

/** Adds snow to the empty parts of a screen. It never covers text, and falls behind the book. */
export function withSnow(lines: string[], columns: number, tick: number): string[] {
  const flakes = flakesAt(tick, lines.length, columns);
  return lines.map((line, row) => {
    const parts = line.split(/(\x1b\[[0-9;]*m)/);
    const plain = parts.filter((_, i) => i % 2 === 0).join('').padEnd(columns);
    const book = Math.max(...['│', '╮', '╯'].map((edge) => plain.lastIndexOf(edge)));
    let column = 0;
    const draw = (text: string): string => [...text].map((letter) => {
      const at = column++;
      const flake = flakes.get(`${row},${at}`);
      const free = at > book && plain.slice(Math.max(0, at - 3), at + 4).trim() === '';
      return flake && free ? `\x1b[2m${flake}\x1b[22m` : letter;
    }).join('');
    return parts.map((part, i) => (i % 2 ? part : draw(part))).join('') + draw(' '.repeat(Math.max(0, columns - column)));
  });
}
