import { test, expect } from 'bun:test';
import { drawMap, isDirection, layoutMap, MapView, nextNode, spring, type MapContent } from '../src/cli/map.ts';
import { width } from '../src/cli/style.ts';
import { KINDS, LEARNING_PAGE, type Note, type Page } from '../src/types.ts';

const page = (name: string): Page => ({ name, title: name[0]!.toUpperCase() + name.slice(1), opens: 'topic', folders: [], includes: [], created_at: '', updated_at: '' }) as unknown as Page;
const notesIn = (name: string, count: number): Note[] => Array.from({ length: count }, (_, i) =>
  ({ id: `${name}${i}`, page: name, kind: KINDS[i % 4]!, text: `Note ${i} in ${name}`, tags: [], created_at: '', updated_at: '', history: [] }));
const book = (counts: Record<string, number>): MapContent =>
  ({ pages: Object.keys(counts).map(page), notes: Object.entries(counts).flatMap(([name, n]) => notesIn(name, n)), guides: [], skills: 12 });
const plain = (lines: string[]): string => lines.join('\n').replace(/\x1b\[[0-9;]*m/g, '');

const SMALL = book({ general: 1, coding: 3, design: 5, [LEARNING_PAGE]: 1 });
const BIG = book({ general: 8, backend: 15, coding: 60, design: 90, marketing: 9, writing: 13, ops: 4, sales: 2, legal: 1 });

for (const [name, content] of [['small', SMALL], ['big', BIG]] as const) {
  for (const [columns, rows] of [[60, 14], [79, 20], [99, 26], [160, 50]] as const) {
    test(`map: a ${name} book fits ${columns} by ${rows}, and no two things touch`, () => {
      const map = layoutMap(content, columns, rows);
      if (!map) throw new Error('nothing was drawn');
      const taken = new Set<string>();
      for (const n of map.nodes) {
        const from = Math.round(n.x) - Math.floor(n.text.length / 2);
        for (let i = 0; i < n.text.length; i++) {
          const cell = `${from + i},${n.y}`;
          expect(taken.has(cell)).toBe(false);
          taken.add(cell);
          expect(from + i >= 0 && from + i < columns && n.y >= 0 && n.y < rows).toBe(true);
        }
      }
      const lines = drawMap(map);
      expect(lines).toHaveLength(rows);
      expect(Math.max(...lines.map(width))).toBeLessThanOrEqual(columns);
    });
  }
}

test('map: notes without room are counted next to their chapter', () => {
  const map = layoutMap(book({ general: 2, design: 400 }), 99, 26)!;
  const shown = map.nodes.filter((n) => n.spot && 'note' in n.spot && n.spot.note.page === 'design').length;
  expect(map.nodes.some((n) => n.text === `Design +${400 - shown}`)).toBe(true);
});

test('map: the arrow keys reach everything', () => {
  for (const content of [SMALL, BIG]) {
    const { nodes } = layoutMap(content, 119, 36)!;
    const first = nodes.find((n) => n.spot)!, seen = new Set([first]), todo = [first];
    for (let at = todo.pop(); at; at = todo.pop()) {
      for (const direction of ['up', 'down', 'left', 'right'] as const) {
        const next = nextNode(nodes, at, direction);
        if (!seen.has(next)) { seen.add(next); todo.push(next); }
      }
    }
    expect(nodes.filter((n) => n.spot && !seen.has(n)).map((n) => n.text)).toEqual([]);
  }
  expect(isDirection('up')).toBe(true);
  expect(isDirection('return')).toBe(false);
});

test('map: springs open once, and keeps your place', () => {
  expect([spring(0), spring(1)]).toEqual([0, 1]);
  expect(Math.max(...Array.from({ length: 20 }, (_, i) => spring(i / 20)))).toBeGreaterThan(1.02);
  const view = new MapView(SMALL);
  expect(plain(view.draw(99, 30))).toContain('What your AI tools know  9 notes, and 1 waiting in Learning');
  let ticks = 0;
  while (view.tick()) ticks++;
  expect(ticks).toBeGreaterThan(5);
  view.move('right');
  const { spot } = view;
  view.draw(140, 40);
  expect(view.spot).toEqual(spot);
  const again = new MapView(SMALL, spot);
  again.draw(80, 24);
  expect(again.spot).toEqual(spot);
  expect(again.tick()).toBe(false);
});

test('map: a tiny window and an empty book both say what to do', () => {
  expect(plain(new MapView(SMALL).draw(40, 10))).toContain('too small');
  const empty = new MapView({ pages: [page('general')], notes: [], guides: [], skills: 0 });
  expect(plain(empty.draw(99, 30))).toContain('/add');
  empty.move('up');
});
