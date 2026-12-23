import { expect, test } from 'bun:test';
import { layoutMap, Springs, YOU, type Cluster, type MapLayout, type Point } from '../ui/src/lib/memory-map.ts';

const TITLES = ['General', 'Design', 'Coding', 'Coding + Design', 'Backend', 'Writing', 'Learning', 'Marketing', 'Ops', 'A very long chapter name'];

/** A book with this many notes in each chapter. The second chapter also holds a whole page, like Taste. */
const book = (counts: number[]): Cluster[] => counts.map((count, i) => ({
  id: `chapter:${i}`,
  width: Math.min(168, TITLES[i % TITLES.length]!.length * 7.6 + 32),
  leaves: [...(i === 1 ? [{ id: 'guide', wide: true }] : []), ...Array.from({ length: count }, (_, n) => ({ id: `${i}-${n}` }))],
}));

/** Where each thing rests on the page. */
function spots({ places }: MapLayout): Map<string, Point> {
  const at = (id: string): Point => {
    const { parent, rest } = places.get(id)!;
    const from = parent ? at(parent) : { x: 0, y: 0 };
    return { x: from.x + rest.x, y: from.y + rest.y };
  };
  return new Map([...places.keys()].map((id) => [id, at(id)]));
}

const BOOKS: Record<string, number[]> = {
  'one note': [1],
  'a new book': [2, 1, 1],
  'a normal book': [2, 5, 3, 1, 1, 1, 2],
  'one huge chapter': [2, 90, 3],
  'a big book': [12, 40, 35, 9, 20, 15, 6, 11, 4, 18],
};

for (const [name, counts] of Object.entries(BOOKS)) {
  for (const width of [343, 720, 960, 1180, 1680]) {
    test(`memory map: ${name} fits ${width}px, and nothing touches`, () => {
      const clusters = book(counts), layout = layoutMap(clusters, width, 640), all = [...spots(layout)];
      expect(all.length).toBe(1 + clusters.reduce((n, c) => n + 1 + c.leaves.length, 0));
      expect(layout.height).toBeGreaterThanOrEqual(640);
      for (const [id, { x, y }] of all) {
        const half = (clusters.find((c) => c.id === id)?.width ?? 16) / 2;
        expect(x - half, `${id} left`).toBeGreaterThanOrEqual(0);
        expect(x + half, `${id} right`).toBeLessThanOrEqual(width);
        expect(y, `${id} top`).toBeGreaterThanOrEqual(8);
        expect(y, `${id} bottom`).toBeLessThanOrEqual(layout.height - 8);
      }
      const label = (id: string): number => (id === YOU ? 32 : (clusters.find((c) => c.id === id)?.width ?? 0) / 2);
      for (const [i, [a, p]] of all.entries()) for (const [b, q] of all.slice(i + 1)) {
        const wide = Math.max(label(a), label(b)) + 8, tall = label(a) || label(b) ? 24 : 0;
        const clear = Math.hypot(p.x - q.x, p.y - q.y) >= 22 && (Math.abs(p.x - q.x) >= wide || Math.abs(p.y - q.y) >= tall);
        expect(clear, `${a} and ${b}`).toBe(true);
      }
    });
  }
}

test('memory map: an empty book still shows You', () => {
  for (const width of [343, 1200]) expect([...layoutMap([], width, 500).places.keys()]).toEqual([YOU]);
});

test('memory map: things grow out of the middle, bounce past their place, then settle', () => {
  const layout = layoutMap(book([2, 5, 3]), 1000, 640), rest = spots(layout), world = new Springs();
  world.arrange(layout.places);
  const you = rest.get(YOU)!, body = world.bodies.get('chapter:1')!, home = rest.get('chapter:1')!;
  expect([body.x, body.y]).toEqual([you.x, you.y]);
  const full = Math.hypot(home.x - you.x, home.y - you.y);
  let furthest = 0;
  for (let t = 0; t < 4; t += 1 / 60) {
    world.step(1 / 60, t);
    furthest = Math.max(furthest, Math.hypot(body.x - you.x, body.y - you.y));
  }
  expect(furthest).toBeGreaterThan(full * 1.05);
  for (const [id, p] of rest) expect(Math.hypot(world.bodies.get(id)!.x - p.x, world.bodies.get(id)!.y - p.y)).toBeLessThan(12);
});

test('memory map: pulling a chapter brings its notes, and letting go sends them back', () => {
  const layout = layoutMap(book([2, 5, 3]), 1000, 640), rest = spots(layout), world = new Springs();
  world.arrange(layout.places, true);
  const note = world.bodies.get('1-0')!, home = rest.get('1-0')!, from = rest.get('chapter:1')!;
  expect(Math.hypot(note.x - home.x, note.y - home.y)).toBeLessThan(0.01);
  world.hold('chapter:1', { x: from.x + 200, y: from.y });
  for (let t = 0; t < 2; t += 1 / 60) world.step(1 / 60, t);
  expect(note.x - home.x).toBeGreaterThan(180);
  world.release();
  for (let t = 2; t < 6; t += 1 / 60) world.step(1 / 60, t);
  expect(Math.hypot(note.x - home.x, note.y - home.y)).toBeLessThan(12);
});

test('memory map: a note that moves chapter keeps its place and flies over, and a forgotten one goes', () => {
  const world = new Springs();
  world.arrange(layoutMap(book([1, 2]), 1000, 640).places, true);
  const before = { ...world.bodies.get('0-0')! };
  const [first, second] = book([1, 1]);
  const moved = layoutMap([{ ...first!, leaves: [] }, { ...second!, leaves: [...second!.leaves, { id: '0-0' }] }], 1000, 640);
  world.arrange(moved.places);
  expect(world.bodies.get('0-0')).toMatchObject({ x: before.x, y: before.y, place: { parent: 'chapter:1' } });
  expect(world.bodies.has('1-1')).toBe(false);
});

test('memory map: a slow page never throws things off the screen', () => {
  const world = new Springs();
  world.arrange(layoutMap(book([2, 5, 3]), 1000, 640).places);
  for (let t = 0; t < 40; t++) world.step(0.5, t / 2);
  for (const { x, y } of world.bodies.values()) {
    expect(x).toBeWithin(-20, 1020);
    expect(y).toBeWithin(-20, 660);
  }
});
