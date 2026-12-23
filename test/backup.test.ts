import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDue } from '../src/auto-backup.ts';

const BIN = join(import.meta.dir, '..', 'bin', 'samebook.ts');
const HOUR = 3_600_000, DAY = 24 * HOUR;
const tmp = (): string => mkdtempSync(join(tmpdir(), 'samebook-backup-'));
const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();

interface Settings { backupTo?: string; auto?: string; savedAt?: string; triedAt?: string; problem?: string }

/** A computer with its own book, and a folder for its backups. */
function computer() {
  const home = tmp(), usb = tmp(), config = join(home, 'config.json');
  const run = (args: string[], input = ''): string => {
    const r = Bun.spawnSync([process.execPath, BIN, ...args], { env: { ...process.env, SAMEBOOK_HOME: home, NO_COLOR: '1' }, stdin: Buffer.from(input) });
    return r.stdout.toString() + r.stderr.toString();
  };
  const settings = (): Settings => JSON.parse(readFileSync(config, 'utf8')) as Settings;
  return {
    home, usb, run, settings,
    change: (s: Settings): void => writeFileSync(config, JSON.stringify({ ...settings(), ...s })),
    backups: (): string[] => readdirSync(usb).filter((f) => f.endsWith('.json')).sort(),
  };
}

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !done(); i++) await Bun.sleep(100);
  expect(done()).toBe(true);
}

test('backup: comes with an IMPORT.md, and never touches one of yours', () => {
  const a = computer();
  a.run(['rule', 'Use tabs']);
  a.run(['backup', a.usb]);
  const guide = readFileSync(join(a.usb, 'IMPORT.md'), 'utf8');
  expect(guide).toContain('samebook restore');
  expect(guide).toContain('grtsnx.com/samebook');
  a.run(['backup']);
  expect(readdirSync(a.usb).filter((f) => f.endsWith('.md'))).toEqual(['IMPORT.md']);

  // what the guide says works: point restore at the folder
  const b = computer();
  expect(b.run(['restore', a.usb])).toContain('Your book is back, with 1 notes');

  const c = computer();
  writeFileSync(join(c.usb, 'IMPORT.md'), '# My own import notes\n');
  c.run(['backup', c.usb]);
  expect(readFileSync(join(c.usb, 'IMPORT.md'), 'utf8')).toBe('# My own import notes\n');
  expect(existsSync(join(c.usb, 'SAMEBOOK-IMPORT.md'))).toBe(true);
});

test('sync: the private repo gets an IMPORT.md once, even one that was set up before', () => {
  const remote = join(tmp(), 'book.git'), a = computer();
  const git = (...args: string[]): string => Bun.spawnSync(['git', '--git-dir', remote, ...args]).stdout.toString().trim();
  Bun.spawnSync(['git', 'init', '-q', '--bare', '-b', 'main', remote]);
  a.run(['rule', 'Use tabs']);
  a.run(['sync', 'setup', remote]);
  expect(git('show', 'main:IMPORT.md')).toContain('Bring back your Samebook');

  const copy = tmp();
  Bun.spawnSync(['git', 'clone', '-q', remote, copy]);
  Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', '-C', copy, 'rm', '-q', 'IMPORT.md']);
  Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', '-C', copy, 'commit', '-q', '-m', 'as it was before']);
  Bun.spawnSync(['git', '-C', copy, 'push', '-q']);
  expect(git('ls-tree', '--name-only', 'main')).toBe('book.json');
  a.run(['sync']);
  expect(git('ls-tree', '--name-only', 'main')).toContain('IMPORT.md');
  const commits = git('rev-list', '--count', 'main');
  a.run(['sync']);
  expect(git('rev-list', '--count', 'main')).toBe(commits);
});

test('automatic backups: due only after the time you chose', () => {
  const due = (auto: string | undefined, savedAgo: number, more: Settings = {}): boolean => isDue({ backupTo: '/x', auto, savedAt: ago(savedAgo), ...more });
  expect(due('hourly', HOUR / 2)).toBe(false);
  expect(due('hourly', HOUR + 1000)).toBe(true);
  expect(due('daily', 23 * HOUR)).toBe(false);
  expect(due('daily', DAY + 1000)).toBe(true);
  expect(due('weekly', 6 * DAY)).toBe(false);
  expect(due('weekly', 8 * DAY)).toBe(true);
  expect(due('monthly', 29 * DAY)).toBe(false);
  expect(due('monthly', 31 * DAY)).toBe(true);
  expect(due('off', 900 * DAY)).toBe(false);
  expect(due(undefined, 900 * DAY)).toBe(false);
  expect(due('daily', 2 * DAY, { triedAt: ago(60_000) })).toBe(false); // just tried
  expect(due('daily', -5 * DAY)).toBe(true); // the clock was wrong when it was saved
  expect(isDue({ auto: 'daily' })).toBe(false); // no folder chosen
});

test('automatic backups: choosing a time, and turning it off', () => {
  const a = computer();
  expect(a.run(['backup', 'auto', 'daily'])).toContain('Say where your backups go first');
  a.run(['rule', 'Use tabs']);
  a.run(['backup', a.usb]);
  expect(a.run(['backup', 'auto'])).toContain('Only when you ask');
  expect(a.run(['backup', 'auto', 'sometimes'])).toContain(`isn't a time`);
  expect(a.run(['backup', 'auto', 'weekly'])).toContain('Every week');
  expect(a.run(['backup', 'auto'])).toContain('Every week');
  a.run(['backup']);
  expect(a.settings().auto).toBe('weekly'); // backing up by hand keeps the choice
  expect(a.run(['backup', 'auto', 'off'])).toContain('Automatic backups are off');
});

test('automatic backups: a chat or a command makes one when it is due', async () => {
  const a = computer();
  a.run(['rule', 'Use tabs']);
  a.run(['backup', a.usb]);
  a.run(['backup', 'auto', 'daily']);
  a.run(['rule', 'Added later']);
  await Bun.sleep(300);
  expect(a.backups().length).toBe(1); // not due yet

  a.change({ savedAt: ago(2 * DAY) });
  a.run(['hook', 'claude'], JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's' }));
  await until(() => a.backups().length === 2);
  await until(() => Date.now() - Date.parse(a.settings().savedAt!) < HOUR);

  a.change({ savedAt: ago(2 * DAY), triedAt: undefined });
  a.run(['list']);
  await until(() => Date.now() - Date.parse(a.settings().savedAt!) < HOUR);
  expect(a.backups().length).toBe(2); // nothing changed, so no new file

  a.run(['rule', 'Another one']);
  a.change({ savedAt: ago(2 * DAY), triedAt: undefined });
  await Promise.all([1, 2, 3, 4].map(() => Bun.spawn([process.execPath, BIN, 'auto-backup'], { env: { ...process.env, SAMEBOOK_HOME: a.home } }).exited));
  expect(a.backups().length).toBe(3); // four at once still make one
});

test('automatic backups: a missing folder is reported, and it works again when the folder is back', () => {
  const a = computer();
  a.run(['rule', 'Use tabs']);
  a.run(['backup', a.usb]);
  a.run(['backup', 'auto', 'hourly']);
  a.run(['rule', 'Added later']);
  renameSync(a.usb, `${a.usb}-away`);
  a.change({ savedAt: ago(DAY) });
  a.run(['auto-backup']);
  expect(a.settings().problem).toContain("there's no folder");
  expect(a.run(['check'])).toContain("Couldn't back up by itself");
  mkdirSync(a.usb);
  a.change({ triedAt: undefined });
  a.run(['auto-backup']);
  expect(a.settings().problem).toBeUndefined();
  expect(a.backups().length).toBe(1);
}, 30_000);
