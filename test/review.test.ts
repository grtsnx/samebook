import { test, expect } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Reader } from '../src/ai.ts';
import { changesIn, parseDiff, partsOf, readProblems, review, rulesFor, type Change } from '../src/review.ts';
import { openStore } from '../src/store.ts';

const tmp = (): string => mkdtempSync(join(tmpdir(), 'samebook-test-'));
const change = (file: string, ...text: string[]): Change => ({ file, lines: text.map((t, i) => `${i + 1} + ${t}`), added: new Set(text.map((_, i) => i + 1)) });
const reader = (label: string, answer: Reader['answer']): Reader => ({ label, program: label, ready: async () => true, answer });

function project(): { dir: string; git(...args: string[]): void; write(file: string, text: string): void } {
  const dir = tmp();
  const git = (...args: string[]): void => { execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, stdio: 'ignore' }); };
  const write = (file: string, text: string): void => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text); };
  git('init', '-q', '-b', 'main');
  return { dir, git, write };
}

test('review: reads a diff with the right line numbers, and leaves out what nobody wrote', () => {
  const [one, ...others] = parseDiff(`diff --git a/a.ts b/a.ts
index 1..2 100644
--- a/a.ts
+++ b/a.ts
@@ -1,3 +1,3 @@
 first
-old
+new
 last
@@ -10,0 +11,2 @@ here
+++ b/fake.ts
+eleven
diff --git a/gone.ts b/gone.ts
deleted file mode 100644
--- a/gone.ts
+++ /dev/null
@@ -1 +0,0 @@
-x
diff --git a/bun.lock b/bun.lock
--- a/bun.lock
+++ b/bun.lock
@@ -1 +1 @@
+x
diff --git a/a.png b/a.png
Binary files a/a.png and b/a.png differ
`);
  expect(others).toEqual([]);
  expect(one!.file).toBe('a.ts');
  expect(one!.lines).toEqual(['...', '1   first', '2 + new', '3   last', '...', '11 + ++ b/fake.ts', '12 + eleven']);
  expect([...one!.added]).toEqual([2, 11, 12]);
});

test('review: finds uncommitted, staged and branch changes, also before the first commit', async () => {
  const p = project();
  const files = async (what = {}, folder = p.dir): Promise<string[]> => (await changesIn(folder, what)).changes.map((x) => x.file).sort();
  p.write('src/first.ts', 'one\n');
  p.write('.env', 'KEY=1\n');
  expect(await files()).toEqual(['src/first.ts']);
  p.git('add', '-A');
  expect(await files()).toEqual(['src/first.ts']);
  p.git('commit', '-qm', 'one');
  expect(await files()).toEqual([]);

  p.git('checkout', '-qb', 'work');
  p.write('src/first.ts', 'two\n');
  p.git('commit', '-qam', 'two');
  expect(await files({ since: 'main' })).toEqual(['src/first.ts']);
  p.write('ready é.ts', 'x\n');
  p.git('add', '-A');
  p.write('later.ts', 'y\n');
  expect(await files({ staged: true })).toEqual(['ready é.ts']);
  expect(await files({}, join(p.dir, 'src'))).toEqual(['later.ts', 'ready é.ts']);
  await expect(changesIn(p.dir, { since: 'nope' })).rejects.toThrow('nope');
  await expect(changesIn(p.dir, { since: '--output=x' })).rejects.toThrow('no branch');
  await expect(changesIn(p.dir, { since: 'main', staged: true })).rejects.toThrow('Pick one');
  await expect(changesIn(tmp())).rejects.toThrow('not in a git project');
}, 20_000);

test('review: a secret in the code never reaches the AI', async () => {
  const p = project();
  const key = `sk-${'a1B2'.repeat(10)}`;
  p.write('a.ts', `const key = "${key}"\nconst b = 1\n`);
  const { changes } = await changesIn(p.dir);
  expect(changes[0]!.lines).toEqual(['1 + [hidden: looks like a secret]', '2 + const b = 1']);
  const hidden = '[hidden: looks like a secret]';
  p.write('a.ts', ['-----BEGIN RSA PRIVATE KEY-----', 'abc', '-----END RSA PRIVATE KEY-----', 'after'].join('\n'));
  expect((await changesIn(p.dir)).changes[0]!.lines).toEqual([`1 + ${hidden}`, `2 + ${hidden}`, `3 + ${hidden}`, '4 + after']);
});

test('review: keeps only problems about a real rule in a changed file', () => {
  const note = openStore(tmp()).add({ text: 'No purple', kind: 'avoid' }).note;
  const changes = [change('a.ts', 'purple', 'fine')];
  const found = readProblems({ problems: [
    { rule: `#${note.id}`, file: 'a.ts', line: 1, problem: 'It is\x1b[2J purple', fix: '' },
    { rule: note.id, file: 'a.ts', line: 3, problem: 'One off' },
    { rule: note.id, file: 'a.ts', line: 90, problem: 'Far off' },
    { rule: 'made-up', file: 'a.ts', line: 1, problem: 'x' },
    { rule: note.id, file: 'other.ts', line: 1, problem: 'x' },
    null,
  ] }, [note], changes);
  expect(found.map((p) => [p.line, p.problem])).toEqual([[1, 'It is [2J purple'], [2, 'One off'], [undefined, 'Far off']]);
  expect(() => readProblems({ hello: 1 }, [note], changes)).toThrow('right shape');
});

test('review: splits big changes, tries the next AI, and never calls a failure clean', async () => {
  const note = openStore(tmp()).add({ text: 'No purple', kind: 'avoid' }).note;
  const changes = Array.from({ length: 12 }, (_, i) => change(`f${i}.ts`, ...Array<string>(20).fill('y'.repeat(1_900))));
  expect(partsOf(changes).every((part) => part.reduce((n, x) => n + x.text.length, 0) <= 42_000)).toBe(true);
  expect(partsOf(changes).flat().map((x) => x.text).join('')).toBe(changes.flatMap((x) => x.lines.map((l) => `${l}\n`)).join(''));

  const broken = (): Reader => reader('broken', async () => { throw new Error('signed out'); });
  let asked = 0;
  const readers = [broken(), reader('good', async () => { asked++; return { problems: [{ rule: note.id, file: 'f0.ts', line: 1, problem: 'bad', fix: '' }] }; })];
  const result = await review(readers, [note], changes);
  expect(readers.map((r) => r.label)).toEqual(['good']);
  expect(asked).toBe(8);
  expect(result.problems).toHaveLength(1);
  expect(result.unread.length).toBeGreaterThan(0);
  await expect(review([broken()], [note], changes)).rejects.toThrow('signed out');
});

test('review: uses the rules that fit, and never what is still in Learning', () => {
  const store = openStore(tmp());
  store.addPage({ name: 'design', about: 'buttons, colors' });
  store.addPage({ name: 'cooking', about: 'recipes, food' });
  store.add({ text: 'Answer in English' });
  store.add({ text: 'No purple', kind: 'avoid', page: 'design' });
  store.add({ text: 'Less salt', page: 'cooking' });
  store.learn({ text: 'Likes pill buttons', page: 'design' });
  expect(rulesFor(store, tmp(), [change('src/PrimaryButton.tsx', 'const buttons = colors')]).map((n) => n.text).sort()).toEqual(['Answer in English', 'No purple']);
});
