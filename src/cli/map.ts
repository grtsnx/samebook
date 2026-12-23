// The memory map, drawn with characters: you in the middle, your chapters around you, and a dot for each note.
import type { PlacedGuide } from '../guides.ts';
import { LEARNING_PAGE, type Note, type Page } from '../types.ts';
import { c, dim, fit, KIND_COLOR } from './style.ts';

/** Something on the map you can stand on. */
export type Spot = { chapter: Page } | { note: Note } | { guide: PlacedGuide } | { skills: number };

/** Tells one spot from another, also after the map is laid out again. */
const keyOf = (spot: Spot): string => ('note' in spot ? `note ${spot.note.id}` : 'chapter' in spot ? `chapter ${spot.chapter.name}` : 'guide' in spot ? `guide ${spot.guide.name}` : 'skills');

interface Node {
  spot?: Spot;
  /** what it hangs from. "You" hangs from nothing. */
  parent?: Node;
  /** whether the line to its parent is drawn. Too many lines in one place turn into a smudge. */
  line: boolean;
  /** its middle */
  x: number;
  y: number;
  text: string;
  paint(text: string): string;
}

export interface MapContent { pages: Page[]; notes: Note[]; guides: PlacedGuide[]; skills: number }

export interface MapLayout {
  columns: number;
  rows: number;
  /** "You" comes first */
  nodes: Node[];
}

/** Smaller than this, the map can't be read. */
const LEAST = { columns: 60, rows: 14 };
/** Up to this many notes, a chapter gets plenty of room and a line to each note. */
const FEW = 6;
/** A character is about twice as tall as it is wide. */
const TALL = 2;

const left = (n: Node): number => Math.round(n.x) - Math.floor(n.text.length / 2);

/** Which character cells are taken. */
class Cells {
  private taken = new Set<number>();
  constructor(private columns: number, private rows: number) {}
  /** Whether a text fits with a free cell on each side of it. */
  fits(n: Node): boolean {
    const from = left(n), to = from + n.text.length;
    if (from < 0 || to > this.columns || n.y < 0 || n.y >= this.rows) return false;
    for (let x = from - 1; x <= to; x++) if (this.has(x, n.y)) return false;
    return true;
  }
  take(n: Node): void { for (let i = 0; i < n.text.length; i++) this.taken.add(n.y * this.columns + left(n) + i); }
  has(x: number, y: number): boolean { return x >= 0 && x < this.columns && this.taken.has(y * this.columns + x); }
}

/** Moves a node to the free place closest to where it wants to be. */
function settle(n: Node, cells: Cells): boolean {
  const { x, y } = n;
  for (let reach = 0; reach <= 12; reach++) {
    for (let dy = -reach; dy <= reach; dy++) {
      for (const dx of [-(reach - Math.abs(dy)) * TALL, (reach - Math.abs(dy)) * TALL]) {
        Object.assign(n, { x: x + dx, y: y + dy });
        if (cells.fits(n)) return true;
      }
    }
  }
  return false;
}

/** Puts a leaf on the first ring around its chapter with room, starting on the side that faces away from "You". */
function hang(leaf: Node, chapter: Node, away: number, cells: Cells, roomy: boolean): boolean {
  const first = roomy ? 4 : 2, turnBy = roomy ? Math.PI / 5 : Math.PI / 12;
  for (let ring = 0; ring < 5; ring++) {
    const down = first + ring, across = Math.max(chapter.text.length / 2 + 3, down * TALL) + ring * TALL;
    for (let step = 0; step < 24; step++) {
      const turn = Math.ceil(step / 2) * (step % 2 ? 1 : -1) * turnBy;
      // The last part of the ring stays empty: the line to "You" comes in there.
      if (Math.abs(turn) > Math.PI * 0.8) break;
      Object.assign(leaf, { x: Math.round(chapter.x + Math.cos(away + turn) * across), y: Math.round(chapter.y + Math.sin(away + turn) * down) });
      if (cells.fits(leaf)) return true;
    }
  }
  return roomy && hang(leaf, chapter, away, cells, false);
}

/**
 * Where everything goes. Undefined when the window is too small.
 * Chapters in `counted` have too many notes to show, so they keep room next to their name for how many are left.
 */
export function layoutMap(content: MapContent, columns: number, rows: number, counted: ReadonlySet<string> = new Set()): MapLayout | undefined {
  const { pages, notes, guides, skills } = content;
  if (columns < LEAST.columns || rows < LEAST.rows) return undefined;
  const cells = new Cells(columns, rows);
  const you: Node = { x: Math.round(columns / 2), y: Math.round(rows / 2), text: '(You)', line: false, paint: c.bold };
  cells.take(you);

  const branches = pages.map((page) => ({
    name: page.name,
    spot: { chapter: page } as Spot, text: page.title, paint: page.name === LEARNING_PAGE ? c.yellow : c.bold,
    leaves: [
      ...guides.filter((g) => g.page === page.name).map((guide) => ({ spot: { guide } as Spot, text: `▤ ${guide.title}`, paint: c.bold })),
      ...notes.filter((n) => n.page === page.name).map((note) => ({ spot: { note } as Spot, text: page.name === LEARNING_PAGE ? '○' : '●', paint: KIND_COLOR[note.kind] })),
    ],
  })).filter((b) => b.leaves.length);
  if (skills) branches.push({ name: '', spot: { skills }, text: `Agent skills ${skills}`, paint: c.bold, leaves: [] });

  const placed = branches.map((branch, i) => {
    const away = -Math.PI * 0.72 + (i / branches.length) * Math.PI * 2;
    const node: Node = { spot: branch.spot, text: fit(branch.text, 20) + (counted.has(branch.name) ? ` +${branch.leaves.length}` : ''), paint: branch.paint, parent: you, line: true,
      x: Math.round(you.x + Math.cos(away) * columns * 0.32), y: Math.round(you.y + Math.sin(away) * rows * 0.31) };
    if (!settle(node, cells)) return undefined;
    cells.take(node);
    return { node, away, name: branch.name, title: fit(branch.text, 20), waiting: [...branch.leaves], roomy: branch.leaves.length <= FEW };
  });
  if (placed.some((p) => !p)) return undefined;

  const nodes: Node[] = [you, ...placed.map((p) => p!.node)];
  // One leaf for each chapter in turn, so a big chapter can't take all the room.
  for (let more = true; more;) {
    more = false;
    for (const p of placed) {
      const next = p!.waiting[0];
      if (!next) continue;
      const leaf: Node = { ...next, parent: p!.node, line: p!.roomy, x: 0, y: 0 };
      if (!hang(leaf, p!.node, p!.away, cells, p!.roomy)) continue;
      p!.waiting.shift();
      cells.take(leaf);
      nodes.push(leaf);
      more = true;
    }
  }
  const full = placed.filter((p) => p!.waiting.length && !counted.has(p!.name)).map((p) => p!.name);
  if (full.length) return layoutMap(content, columns, rows, new Set([...counted, ...full]));
  for (const p of placed) {
    if (!counted.has(p!.name)) continue;
    const { node, title, waiting } = p!, from = left(node);
    node.text = waiting.length ? `${title} +${waiting.length}` : title;
    node.x = from + Math.floor(node.text.length / 2);
  }
  return { columns, rows, nodes };
}

// Lines are drawn with braille: each character holds 2 by 4 small dots.
const BRAILLE = [[1, 8], [2, 16], [4, 32], [64, 128]];

/** Opens like a spring: a little too far, then back. */
export const spring = (t: number): number => (t >= 1 ? 1 : t <= 0 ? 0 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2);

/** The map as lines of text. `open` goes from 0, everything on "You", to 1. */
export function drawMap({ columns, rows, nodes }: MapLayout, picked?: Node, open = 1): string[] {
  const you = nodes[0]!;
  const now = new Map(nodes.map((n) => [n, { ...n, x: Math.round(you.x + (n.x - you.x) * open), y: Math.round(you.y + (n.y - you.y) * open) }]));
  const lines = new Map<number, { bits: number; learning: boolean }>();
  for (const [n, end] of now) {
    const start = n.parent && now.get(n.parent);
    if (!start || !(n.line || n === picked)) continue;
    const across = (end.x - start.x) * 2, down = (end.y - start.y) * 4, steps = Math.max(Math.abs(across), Math.abs(down));
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(start.x * 2 + 1 + (across * i) / steps), y = Math.round(start.y * 4 + 2 + (down * i) / steps);
      const cx = x >> 1, cy = y >> 2;
      if (cx < 0 || cx >= columns || cy < 0 || cy >= rows) continue;
      const at = cy * columns + cx, line = lines.get(at) ?? { bits: 0, learning: false };
      line.bits |= BRAILLE[y & 3]![x & 1]!;
      line.learning ||= !!n.spot && 'chapter' in n.spot && n.spot.chapter.name === LEARNING_PAGE;
      lines.set(at, line);
    }
  }

  const cells: string[] = Array<string>(columns * rows).fill(' ');
  for (const [at, { bits, learning }] of lines) cells[at] = (learning ? c.yellow : dim)(String.fromCharCode(0x2800 + bits));
  const write = (n: Node, text: string, paint: (s: string) => string): void => {
    const from = left({ ...n, text });
    [...text].forEach((letter, i) => {
      if (from + i >= 0 && from + i < columns && n.y >= 0 && n.y < rows) cells[n.y * columns + from + i] = letter === ' ' ? ' ' : paint(letter);
    });
  };
  for (const n of now.values()) write(n, n.text.length > 1 ? ` ${n.text} ` : n.text, n.paint);
  const on = picked && now.get(picked);
  if (on) {
    write(on, `(${on.text})`, c.bold);
    write(on, on.text, on.paint);
  }
  return Array.from({ length: rows }, (_, y) => cells.slice(y * columns, (y + 1) * columns).join('').trimEnd());
}

const DIRECTIONS = ['up', 'down', 'left', 'right'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const isDirection = (key: string): key is Direction => (DIRECTIONS as readonly string[]).includes(key);

/** The closest thing in that direction, or the same one when there's nothing there. */
export function nextNode(nodes: Node[], from: Node, direction: Direction): Node {
  const sideways = direction === 'left' || direction === 'right', sign = direction === 'left' || direction === 'up' ? -1 : 1;
  let best = from, least = Infinity;
  for (const n of nodes) {
    if (n === from || !n.spot) continue;
    const across = n.x - from.x, down = (n.y - from.y) * TALL;
    const ahead = (sideways ? across : down) * sign, aside = Math.abs(sideways ? down : across);
    if (ahead <= 0) continue;
    const far = ahead + aside * 2.5;
    if (far < least) { least = far; best = n; }
  }
  return best;
}

/** One line on what's picked. */
export function describe(spot: Spot | undefined, pages: Page[], room: number): string {
  if (!spot) return dim('Nothing is saved yet. Type /add to save your first note.');
  if ('note' in spot) {
    const { note } = spot, chapter = pages.find((p) => p.name === note.page)?.title ?? note.page;
    const text = fit(note.text, room - 2), more = fit([note.why, chapter].filter(Boolean).join(' · '), Math.max(1, room - text.length - 4));
    return `${KIND_COLOR[note.kind](note.page === LEARNING_PAGE ? '○' : '●')} ${c.bold(text)}${room - text.length > 12 ? `  ${dim(more)}` : ''}`;
  }
  const [name, about] = 'chapter' in spot ? [spot.chapter.title, spot.chapter.about ?? 'A chapter in your book']
    : 'guide' in spot ? [spot.guide.title, `v${spot.guide.version} · a page for ${spot.guide.about}`]
      : ['Agent skills', `${spot.skills} installed, shared with every AI you've connected`];
  return `${c.bold(name)}  ${dim(fit(about, Math.max(1, room - name.length - 2)))}`;
}

/** Takes the whole space above the prompt, and moves with the arrow keys. */
export class MapView {
  private layout?: MapLayout;
  private picked?: Node;
  private opened: number;
  /** `at` is where they were before. The map only springs open when they weren't on it yet. */
  constructor(private content: MapContent, private at?: Spot) { this.opened = at ? 1 : 0; }

  /** Moves the opening along. True while there's more to come. */
  tick(): boolean {
    if (this.opened >= 1) return false;
    this.opened = Math.min(1, this.opened + 1 / 18);
    return true;
  }

  get spot(): Spot | undefined { return this.picked?.spot; }

  get hint(): string {
    if (!this.spot) return '/ for commands   esc for home   ctrl+c to exit';
    const enter = !('note' in this.spot) ? 'enter to read it' : this.spot.note.page === LEARNING_PAGE ? 'enter to sort it' : 'enter to edit or forget';
    return `arrows to move   ${enter}   /ui for the browser   esc for home`;
  }

  draw(columns: number, rows: number): string[] {
    const waiting = this.content.notes.filter((n) => n.page === LEARNING_PAGE).length, saved = this.content.notes.length - waiting;
    const head = ` ${c.bold('What your AI tools know')}  ${dim(`${saved} ${saved === 1 ? 'note' : 'notes'}${waiting ? `, and ${waiting} waiting in Learning` : ''}`)}`;
    const room = rows - 4;
    if (this.layout?.columns !== columns || this.layout.rows !== room) {
      this.layout = layoutMap(this.content, columns, room);
      const nodes = this.layout?.nodes ?? [];
      this.picked = nodes.find((n) => n.spot && this.at && keyOf(n.spot) === keyOf(this.at)) ?? nodes.find((n) => n.spot && 'note' in n.spot) ?? nodes[1];
    }
    if (!this.layout) return ['', head, '', ` ${dim('This window is too small for the map. Make it bigger, or type /ui to see it in the browser.')}`];
    return ['', head, ...drawMap(this.layout, this.picked, spring(this.opened)), ` ${describe(this.spot, this.content.pages, columns - 2)}`];
  }

  move(direction: Direction): void {
    if (!this.layout || !this.picked) return;
    this.picked = nextNode(this.layout.nodes, this.picked, direction);
    this.at = this.picked.spot;
  }
}
