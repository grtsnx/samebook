#!/usr/bin/env bun
// The `samebook` command.
import { parseArgs } from 'node:util';
import { basename, dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  openStore, samebookHome, pageName, titleFrom, findNote, guessPage, backupsDir, listBackups, looksSecret, DEFAULT_PAGE, type Store,
} from '../src/store.ts';
import { KINDS, LEARNING_PAGE, isKind, errorMessage, type Kind, type Note, type NoteChanges, type Page, type Similar } from '../src/types.ts';
import { VERSION } from '../src/version.ts';
import { c, cmd, dim, dot, interactive, ok, bad, shortPath, skip, title, KIND_WORD } from '../src/cli/style.ts';
import { insideWindow, matchWindow } from '../src/cli/black.ts';
import { MapView, type MapContent, type Spot } from '../src/cli/map.ts';
import { placeGuides } from '../src/guides.ts';
import { listSkills, SKILLS_PAGE, skillsFor } from '../src/skills.ts';
import { findReaders, type Reader } from '../src/ai.ts';
import { understand } from '../src/cli/understand.ts';
import type { Choice } from '../src/cli/menu.ts';
import { renderChapters, renderHistory, renderCheck, renderHome, renderNotes, renderOpened, renderReview, renderSkills, noteLine, type CheckRow, type HelperState } from '../src/cli/render.ts';

// ---- options --------------------------------------------------------------------
const options = {
  page: { type: 'string', short: 'p' },
  chapter: { type: 'string', short: 'c' },
  kind: { type: 'string', short: 'k' },
  why: { type: 'string', short: 'w' },
  tags: { type: 'string', short: 't' },
  text: { type: 'string' },
  title: { type: 'string' },
  about: { type: 'string' },
  topic: { type: 'string' },
  search: { type: 'string', short: 's' },
  replaces: { type: 'string' },
  'move-to': { type: 'string' },
  includes: { type: 'string' },
  port: { type: 'string' },
  here: { type: 'boolean' },
  always: { type: 'boolean' },
  'topic-only': { type: 'boolean' },
  split: { type: 'boolean' },
  staged: { type: 'boolean' },
  all: { type: 'boolean' },
  json: { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  help: { type: 'boolean', short: 'h' },
} as const;
type Opts = ReturnType<typeof parseArgs<{ options: typeof options; allowPositionals: true }>>['values'];

interface Ctx { args: string[]; o: Opts; store: Store; kind?: Kind; chapter?: string }

interface Command {
  names: string[];
  group: 'Everyday' | 'Chapters' | 'Keep and share' | 'Setup and care' | 'Hidden';
  usage: string;
  summary: string;
  details?: string;
  run(ctx: Ctx): Promise<void> | void;
}

// ---- helpers --------------------------------------------------------------------
class UserError extends Error {}
const fail = (msg: string): never => { throw new UserError(msg); };
const print = (s = ''): void => console.log(s);

/** After a change, share it if sync is on. Quietly skips if offline. */
async function shareChange(store: Store): Promise<void> {
  const { isSyncSetUp, sync } = await import('../src/sync.ts');
  if (!isSyncSetUp()) return;
  try { await sync(store); } catch (e) { print(dim(`(not shared yet: ${errorMessage(e)})`)); }
}

/** Keep the book in a private git repo from now on. */
async function startSync(store: Store, url: string): Promise<void> {
  const { setupSync, sync } = await import('../src/sync.ts');
  await setupSync(url);
  const r = await sync(store);
  print(ok(`Your book is in that repo now, and every change will follow. Got ${r.pulled.added} new notes and chapters${r.pushed ? ', sent yours' : ''}.`));
  print(c.yellow('Keep that repository private: it holds your whole book.'));
}

/** Sets how often the book is backed up without being asked. Asks, if you didn't say. */
async function chooseBackupTime(given: string | undefined): Promise<void> {
  const { TIMES, isTime } = await import('../src/auto-backup.ts');
  const { readSettings, saveSettings } = await import('../src/backup.ts');
  const { auto, backupTo } = readSettings();
  const folder = shortPath(backupTo!);
  if (!given && !interactive()) return print(isTime(auto) ? `${TIMES[auto].label}, to ${folder}` : 'Only when you ask');
  const time = given ?? await (await import('../src/cli/prompts.ts')).askHowOften(auto);
  if (time !== 'off' && !isTime(time)) return fail(`"${time}" isn't a time. Use ${Object.keys(TIMES).join(', ')} or off`);
  saveSettings({ auto: time, triedAt: undefined, problem: undefined });
  print(ok(time === 'off' ? `Automatic backups are off. To back up yourself: ${cmd('samebook backup')}` : `${TIMES[time].label}, your book is saved to ${folder}`));
}

/** Turns strict mode on or off, or says which it is. */
async function setStrict(given: string | undefined): Promise<void> {
  const { readSettings, saveSettings } = await import('../src/backup.ts');
  if (!given) return print(readSettings().strict === false ? `Strict mode is off. Turn it on with ${cmd('samebook strict on')}` : `Strict mode is on. Turn it off with ${cmd('samebook strict off')}`);
  if (given !== 'on' && given !== 'off') return fail(`Use ${cmd('samebook strict on')} or ${cmd('samebook strict off')}`);
  saveSettings({ strict: given === 'on' });
  print(ok(given === 'on' ? 'Strict mode is on. Your AI tools get their work back when it breaks a rule.' : 'Strict mode is off.'));
}

/** The browser page, running in this process. */
interface BrowserPage { /** opens it in the browser and says where it is */ show(onMap: boolean): string; close(): void }

async function startPage(o: Opts, store?: Store): Promise<BrowserPage> {
  const port = o.port === undefined ? undefined : Number(o.port);
  if (port !== undefined && !(Number.isInteger(port) && port >= 0 && port < 65536)) fail(`"${o.port}" is not a port. Use a number like 4317.`);
  const { openBrowser, startUi } = await import('../src/ui.ts');
  const { url, close } = await startUi({ port, store });
  return {
    close,
    show(onMap) {
      const address = onMap ? `${url}#map` : url;
      openBrowser(address);
      return ok(`${onMap ? 'Your memory map' : 'Your book'} is open at ${c.underline(address)}`);
    },
  };
}

/** `samebook ui`. In a terminal it opens from Samebook's window, so they can keep typing. Anywhere else it runs until Ctrl+C. */
async function openInBrowser({ args, o, store }: Ctx): Promise<void> {
  if (interactive() && !insideWindow()) return home(store, ['ui', ...args, ...(o.port === undefined ? [] : ['--port', o.port])]);
  print((await startPage(o, store)).show(args[0] === 'map'));
  print(dim('Press Ctrl+C here to close it.'));
}

const mapContent = (store: Store): MapContent => ({ pages: store.pages(), notes: store.list(), guides: placeGuides(store), skills: listSkills().length });

const dailyBackups = (): string[] =>
  listBackups().filter((f) => f.startsWith('samebook-')).map((f) => f.replace(/^samebook-|\.db$/g, ''));

async function restoreWholeBook({ store, o }: Ctx, file: string): Promise<void> {
  const { readBackup, restoreBook } = await import('../src/backup.ts');
  const coming = readBackup(file).notes.filter((n) => !n.deleted_at && !n.superseded_by).length;
  const now = store.list().length;
  if (now && !o.yes) {
    const question = `Replace your book (${now} notes) with ${basename(file)} (${coming} notes)?`;
    if (!interactive()) fail(`${question} Run it again with --yes. To add the backup without replacing anything, use ${cmd('samebook import')}`);
    if (!await (await import('../src/cli/prompts.ts')).askYes(question)) return print(dim('Nothing changed.'));
  }
  const safety = restoreBook(store, file);
  print(ok(`Your book is back, with ${store.list().length} notes.`));
  print(dim(`  Changed your mind? samebook restore "${safety}"`));
  await shareChange(store);
}

/** Splits what was typed after connect or disconnect into AI helpers and guides. Fails on anything else. */
async function sortTargets(args: string[]): Promise<{ helpers: string[]; guides: string[] }> {
  const { TOOLS } = await import('../src/connect.ts');
  const { isGuideSource, knownGuides } = await import('../src/guides.ts');
  const helperNames = [...Object.keys(TOOLS), 'all'];
  const helpers = args.filter((a) => helperNames.includes(a));
  const guides = args.filter((a) => !helperNames.includes(a));
  const unknown = guides.find((g) => !isGuideSource(g));
  if (unknown !== undefined) {
    const near = closest(unknown, [...helperNames, ...knownGuides()]);
    fail(`I don't know "${unknown}".${near ? ` Did you mean ${cmd(near)}?` : ''} Use an AI helper (${Object.keys(TOOLS).join(', ')}), or a guide like ${cmd('taste')} or ${cmd('github-user/repo')}.`);
  }
  return { helpers, guides };
}

/** Get the newest version of every installed guide, and say what changed. */
async function refreshGuides(): Promise<void> {
  const { updateGuides } = await import('../src/guides.ts');
  for (const u of await updateGuides()) {
    if (u.error) { print(bad(`${u.name} stays on v${u.from}: ${u.error}`)); process.exitCode = 1; }
    else print(ok(u.from === u.to ? `${u.name} v${u.to} is the newest` : `${u.name} v${u.from} → v${u.to}`));
  }
}

/** The chapter pinned to the current folder, made (and pinned) if there isn't one. */
function herePage(store: Store): Page {
  const cwd = process.cwd();
  const found = store.pageForFolder(cwd);
  if (found) return found;
  const name = pageName(basename(cwd)) || 'project';
  const p = store.page(name) ? store.updatePage(name, { addFolder: cwd })
    : store.addPage({ name, folders: [cwd], about: `Notes for the ${basename(cwd)} project` });
  print(dim(`Chapter "${p.title}" now opens whenever you work in ${cwd}`));
  return p;
}

/** Levenshtein distance, for "did you mean". */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length]![b.length]!;
}
function closest(word: string, choices: string[]): string | undefined {
  const best = choices.map((x) => ({ x, d: distance(word, x) })).sort((a, b) => a.d - b.d)[0];
  return best && best.d <= Math.max(2, Math.floor(word.length / 3)) ? best.x : undefined;
}

/** A chapter name the user typed, checked. Suggests close matches. */
function chapterArg(store: Store, raw: string | undefined, { mustExist = true } = {}): string | undefined {
  if (raw === undefined) return undefined;
  const name = pageName(raw);
  if (!mustExist || store.page(name)) return name;
  const near = closest(name, store.pages().map((p) => p.name));
  return fail(`There's no chapter called "${raw}".${near ? ` Did you mean ${cmd(near)}?` : ''} See them all with ${cmd('samebook chapters')}`);
}

/** A note id the user typed, or a pick from a list when none was given. */
async function noteArg(ctx: Ctx, message: string, { inactive = false, verb = 'edit' } = {}): Promise<string> {
  const raw = ctx.args[0];
  if (raw) {
    const { note, matches } = findNote(ctx.store, raw);
    if (note) return note.id;
    if (matches.length > 1) {
      return fail(`More than one note starts with ${raw}:\n${matches.slice(0, 5).map((n) => noteLine(n)).join('\n')}\nType a few more letters of the id.`);
    }
    return fail(`No note with id ${raw.replace(/^#/, '')}. Find it with ${cmd('samebook list')} or ${cmd('samebook find <words>')}`);
  }
  if (!interactive()) fail(`Which note? Give its id (the first few letters are enough), e.g. ${cmd(`samebook ${verb} 3f9`)}`);
  const { pickNote } = await import('../src/cli/prompts.ts');
  return (await pickNote(ctx.store, message, { inactive })).id;
}

const counts = (store: Store): Map<string, number> => {
  const m = new Map<string, number>();
  for (const n of store.list()) m.set(n.page, (m.get(n.page) ?? 0) + 1);
  return m;
};

function clashText(similar: Similar[]): string {
  if (!similar.length) return '';
  return '\n' + c.yellow('Heads up, this may repeat or clash with:') + '\n' +
    similar.map((s) => `  ${dot(s.note.kind)} ${s.note.text} ${dim(`#${s.note.id} · ${s.note.page}`)}${s.opposite ? c.yellow(' ← looks like the opposite') : ''}`).join('\n') +
    `\n${dim('If the new one wins:')} ${cmd(`samebook rm ${similar[0]!.note.id}`)}`;
}

async function helperStates(): Promise<HelperState[]> {
  const { LABELS, TOOLS } = await import('../src/connect.ts');
  const { readSettings } = await import('../src/backup.ts');
  const { judge, readProof } = await import('../src/proof.ts');
  const strict = readSettings().strict !== false;
  return Object.entries(TOOLS).map(([name, t]): HelperState => {
    const label = LABELS[name] ?? name;
    if (!t.found()) return { name, label, state: 'missing' };
    const { plug, hooks, problems } = t.status();
    if (!plug) return { name, label, state: 'off', more: "It isn't connected" };
    if (problems.length) return { name, label, state: 'partial', more: `Something is off: ${problems.join('; ')}` };
    if (hooks === false) return { name, label, state: 'partial', more: "It isn't being handed your rules" };
    const { state, text } = judge(readProof(name), strict);
    return { name, label, state, more: text };
  });
}

const fixes = (helpers: HelperState[]): Choice[] => helpers.filter((h) => h.state === 'partial' || h.state === 'off')
  .map((h) => ({ label: `${h.state === 'off' ? 'Connect' : 'Fix'} ${h.label}`, args: ['connect', h.name] }));

/** Shows what they can do next: a menu in a terminal, a plain list anywhere else. */
async function offer(question: string, choices: Choice[]): Promise<void> {
  const { choiceLines, choose } = await import('../src/cli/menu.ts');
  print(` ${c.bold(question)}\n`);
  if (!interactive()) return print(choiceLines(choices.filter((x) => x.args.length), -1).join('\n') + '\n');
  const pick = await choose(choices);
  if (!pick?.args.length) return;
  print();
  process.exitCode = await runCommand(pick.args);
}

/** Runs another samebook command in this terminal. Ctrl+C stops that command, not this one. */
function runCommand(args: string[]): Promise<number> {
  const keepGoing = (): void => {};
  process.on('SIGINT', keepGoing);
  return new Promise<number>((done, failed) => {
    spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { stdio: 'inherit' })
      .on('error', failed)
      .on('exit', (code) => done(code ?? 1));
  }).finally(() => process.off('SIGINT', keepGoing));
}

/** Commands that only show something, so Samebook can keep their answer on screen and let people scroll it. */
const SHOWS = ['list', 'find', 'open', 'chapters', 'guides', 'skills', 'backups', 'help'];

/** What a command prints, with its colours. */
async function shown(args: string[]): Promise<string> {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, COLUMNS: String(process.stdout.columns || 80), ...(process.env.NO_COLOR ? {} : { FORCE_COLOR: '1' }) },
  });
  let out = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => { out += text; });
  await new Promise((done, failed) => child.on('close', done).on('error', failed));
  return out.trimEnd();
}

/** Shows the home screen. In a terminal, Samebook takes the whole window until they press Ctrl+C. `first` is a command to start with. */
async function home(store: Store, first?: string[]): Promise<void> {
  const screen = async (): Promise<string> =>
    renderHome({ version: VERSION, notes: store.list().filter((n) => n.page !== LEARNING_PAGE), learned: store.learned().length, pages: store.pages(), helpers: await helperStates(), guides: placeGuides(store), skills: listSkills().length, prefix: interactive() ? '/' : 'samebook ' });
  if (!interactive()) {
    const ideas: [string, string][] = [['samebook add', 'save a rule'], ['samebook list', 'read your book'], ['samebook ui', 'open it in the browser'], ['samebook help', 'everything else']];
    return print(`${await screen()}\n${ideas.map(([command, does]) => ` ${command.padEnd(16)}${dim(does)}`).join('\n')}\n`);
  }

  const { ask, clearScreen, takeOver } = await import('../src/cli/session.ts');
  const { isSnowing } = await import('../src/cli/snow.ts');
  const visible = COMMANDS.filter((x) => x.group !== 'Hidden');
  const commands = [
    ...visible.map((x) => ({ name: x.names[0]!, summary: x.summary })),
    { name: 'all', summary: 'see every command' },
    { name: 'exit', summary: 'leave Samebook' },
  ];
  const everything = [...new Set(visible.map((x) => x.group))].map((group) =>
    [` ${title(group)}`, ...visible.filter((x) => x.group === group).map((x) => `  ${`/${x.names[0]}`.padEnd(14)}${dim(x.summary)}`)].join('\n')).join('\n\n');
  // Looking for a signed-in AI takes a second or two, so the prompt doesn't wait for it.
  let readers: Reader[] | undefined;
  const looking = findReaders().then((found) => (readers = found));
  const reader = (): string | undefined => (readers ? readers[0]?.label : 'your AI');
  const history: string[] = [];

  // The browser page runs in here, so the prompt stays usable while it's open. Leaving Samebook closes it.
  let page: BrowserPage | undefined;
  const showPage = async (rest: string[], fromMap = false): Promise<string> => {
    try {
      const { values, positionals } = parseArgs({ args: rest, options, allowPositionals: true });
      page ??= await startPage(values, store);
      return `${page.show(fromMap || positionals[0] === 'map')}\n ${dim('You can keep using Samebook here. The page closes when you leave.')}`;
    } catch (e) { return `${c.red('✗')} ${errorMessage(e)}`; }
  };

  const leave = takeOver();
  try {
    let map: MapView | undefined, body: string | undefined, atHome = false;
    const goHome = async (): Promise<void> => { body = await screen(); atHome = true; };
    /** Asks where they want to see the map, then opens it there. */
    const openMemory = async (rest: string[]): Promise<void> => {
      const { choose } = await import('../src/cli/menu.ts');
      const here = { label: 'Here in the terminal', args: [] }, browser = { label: 'In my browser', args: ['ui', 'map'] };
      clearScreen();
      print(`\n ${c.bold('Where do you want to see your memory map?')}\n`);
      const pick = await choose([here, browser]);
      if (pick === here) map = new MapView(mapContent(store));
      else if (pick === browser) body = `\n ${await showPage(rest, true)}`;
      else await goHome();
    };

    if (first?.[0] === 'memory') await openMemory(first.slice(1));
    else if (first?.[0] === 'ui') body = `\n ${await showPage(first.slice(1))}`;
    else await goHome();
    for (;;) {
      const entry = await ask({ commands, history, reader, body, map, snow: atHome && isSnowing(), example: map ? 'Type /add, or move around with the arrows' : 'Never use purple gradients' });
      if (!entry) return;
      const spot = map?.spot;
      const wasMap = !!map;
      map = undefined;
      atHome = false;
      if (entry === 'home') { await goHome(); continue; }
      if (entry === 'picked') {
        if ('note' in spot!) {
          clearScreen();
          if (await changeNote(store, spot)) map = new MapView(mapContent(store), spot);
          body = undefined;
        } else body = `\n${await shown('chapter' in spot! ? ['list', spot.chapter.name] : 'guide' in spot! ? ['guides'] : ['skills'])}`;
        continue;
      }
      const typed = `\n ${dim(`› ${history.at(-1)}`)}\n\n`;
      let args: string[] | undefined;
      if ('words' in entry) {
        clearScreen();
        process.stdout.write(typed);
        args = await sortWords(store, await looking, entry.words);
        body = undefined;
        if (!args) continue;
      } else args = entry.command;
      const [name = '', ...rest] = args;
      if (name === 'exit' || name === 'quit') return;
      if (name === 'all') { body = typed + everything; continue; }
      const command = find(name);
      const wantsHelp = rest.some((x) => x === '--help' || x === '-h');
      if (!wantsHelp && command?.names[0] === 'memory') { await openMemory(rest); continue; }
      if (!wantsHelp && command?.names[0] === 'ui') { body = `${typed} ${await showPage(rest, wasMap)}`; continue; }
      if (!command || wantsHelp || (SHOWS.includes(command.names[0]!) && !['new', 'update'].includes(rest[0] ?? ''))) {
        body = typed + await shown(args);
        continue;
      }
      clearScreen();
      process.stdout.write(typed);
      await runCommand(args);
      body = undefined;
    }
  } finally { page?.close(); leave(); }
}

/** What to do with a note picked on the map. False when something went wrong, so what it said stays on screen. */
async function changeNote(store: Store, { note }: Extract<Spot, { note: Note }>): Promise<boolean> {
  const waiting = store.learned().find((x) => x.note.id === note.id);
  if (waiting) {
    await sortLearned(store, waiting, 'Back to the map');
    return true;
  }
  print(`\n ${dot(note.kind)} ${c.bold(note.text)}${note.why ? `\n   ${dim(`why: ${note.why}`)}` : ''}\n`);
  const { choose } = await import('../src/cli/menu.ts');
  const pick = await choose([{ label: 'Change it', args: ['edit', note.id] }, { label: 'Forget it', args: ['rm', note.id] }, { label: 'Back to the map', args: [] }]);
  if (!pick?.args.length) return true;
  print();
  return await runCommand(pick.args) === 0;
}

/** Shows one thing from Learning and asks where it belongs. False when they leave. */
async function sortLearned(store: Store, { note, suggested }: { note: Note; suggested: string }, laterLabel: string): Promise<boolean> {
  const { choose } = await import('../src/cli/menu.ts');
  const chapter = store.page(suggested)?.title ?? titleFrom(suggested);
  print(`\n ${dot(note.kind)} ${c.bold(note.text)} ${dim(`#${note.id}`)}${note.why ? `\n   ${dim(`why: ${note.why}`)}` : ''}`);
  if (!interactive()) { print(`   ${dim(`may belong in ${chapter}`)}`); return true; }
  print();
  const put = { label: `Put it in ${chapter}`, args: [] }, other = { label: 'Choose another chapter', args: [] };
  const drop = { label: "That's not me, forget it", args: [] }, later = { label: laterLabel, args: [] };
  const pick = await choose([put, other, drop, later]);
  if (!pick) return false;
  if (pick === later) return true;
  if (pick === drop) store.remove(note.id);
  else {
    const page = pick === put ? suggested : pageName(await (await import('../src/cli/prompts.ts')).askChapterName(store, 'Which chapter?', suggested));
    print(ok(`Saved to ${title(store.page(store.keep(note.id, page).page)!.title)}`));
  }
  await shareChange(store);
  return true;
}

const VERB: Record<Kind, string> = { rule: 'rule', like: 'like', avoid: 'avoid', decision: 'decide' };

/** Asks their AI what plain words mean, and saves only after a yes. Gives back a command when they asked to see something. */
async function sortWords(store: Store, readers: Reader[], words: string): Promise<string[] | undefined> {
  if (looksSecret(words)) return void print(` ${c.yellow('! That looks like a password or key, so it was not sent or saved.')}`);
  if (!readers.length) return void print(` ${c.yellow('! No signed-in AI was found on this computer.')} ${dim('Use a command instead, like /add')}`);
  const { choose } = await import('../src/cli/menu.ts');
  const pages = store.pages().filter((p) => p.name !== LEARNING_PAGE);
  process.stdout.write(` ${dim(`Asking ${readers[0]!.label}…`)}`);
  const stay = (): void => {};
  process.on('SIGINT', stay);
  let result;
  try { result = await understand(readers, words, pages, placeGuides(store)); }
  catch (e) { return void print(`\r\x1b[2K ${c.yellow(`! ${errorMessage(e)}`)}`); }
  finally { process.off('SIGINT', stay); }
  process.stdout.write('\r\x1b[2K');

  if (result.command) return result.command;
  if (!result.notes.length) return void print(` ${result.reply}`);
  for (const n of result.notes) print(` ${dot(n.kind)} ${KIND_WORD[n.kind].padEnd(8)}${n.text} ${dim(`· ${store.page(n.page)?.title ?? n.page}`)}`);
  print();
  const save = { label: result.notes.length === 1 ? 'Save it' : `Save all ${result.notes.length}`, args: [] };
  if (await choose([save, { label: "Don't save", args: [] }]) !== save) return void print(dim(' Nothing saved.'));
  print();
  for (const n of result.notes) await runCommand([VERB[n.kind], '-p', n.page, '--', n.text]);
  return undefined;
}

// ---- checking code ---------------------------------------------------------------
/** Leaves with 1 when a rule is broken and 2 when it couldn't check, so scripts can tell them apart. */
async function reviewChanges({ args, o, store }: Ctx): Promise<void> {
  const { changesIn, review, rulesFor } = await import('../src/review.ts');
  const say = (text: string): void => { if (!o.json) print(text); };
  try {
    const { root, changes } = await changesIn(process.cwd(), { staged: o.staged, since: args[0] });
    const rules = rulesFor(store, root, changes);
    const nothing = !changes.length ? 'No code changes to check.' : !rules.length ? 'None of your saved rules fit these changes.' : undefined;
    if (nothing) return print(o.json ? JSON.stringify({ problems: [], files: changes.length, rules: rules.length, unread: [] }) : dim(nothing));
    const readers = await findReaders();
    if (!readers.length) throw new Error('no signed-in AI tool was found. Sign in to Claude Code, Codex, Gemini or Cursor in your terminal first');
    say(dim(`${readers[0]!.label} is checking ${changes.length} ${changes.length === 1 ? 'file' : 'files'} against ${rules.length} ${rules.length === 1 ? 'rule' : 'rules'}. This can take a minute.`));
    const result = await review(readers, rules, changes);
    print(o.json ? JSON.stringify({ ...result, problems: result.problems.map(({ note, ...p }) => ({ rule: note.text, id: note.id, ...p })) }, null, 2) : renderReview(result));
    if (result.problems.length) process.exitCode = 1;
  } catch (e) {
    console.error(`${c.red('✗')} Couldn't check your changes: ${errorMessage(e)}`);
    process.exitCode = 2;
  }
}

// ---- saving notes ---------------------------------------------------------------
async function saveNote(ctx: Ctx, kindGiven: Kind | undefined, quick = false): Promise<void> {
  const { args, o, store } = ctx;
  let text = args.join(' ').trim();
  let kind = kindGiven;
  let page = o.here ? herePage(store).name : ctx.chapter;
  let guessed = false;
  let why = o.why;
  // Ask for whatever is missing: always the text; the kind and chapter too when using plain `add`.
  const missing = !text || (!quick && (!kind || !page));
  if (missing && interactive() && !o.yes) {
    const { askNote } = await import('../src/cli/prompts.ts');
    ({ text, kind, page, why } = await askNote(store, { text: text || undefined, kind, page, why }));
  } else if (!text) {
    fail(`What should be saved? e.g. ${cmd('samebook add "No purple gradients" -k avoid')}`);
  }
  if (!page) {
    page = guessPage(store, text);
    guessed = page !== DEFAULT_PAGE;
    // Nothing matched: in a terminal, ask rather than quietly using General.
    if (!guessed && interactive() && !o.yes && store.pages().length > 1) {
      const { askChapterName } = await import('../src/cli/prompts.ts');
      page = pageName(await askChapterName(store, 'Which chapter does it belong in?', DEFAULT_PAGE));
    }
  }
  const r = store.add({ page, kind: kind ?? 'rule', text, why, tags: o.tags, source: 'terminal', replaces: o.replaces });
  if (r.existed) return print(dim(`Already saved: ${r.note.text} #${r.note.id}`));
  const chapter = store.page(r.note.page)?.title ?? r.note.page;
  if (r.newPage) print(dim(`Made a new chapter, ${chapter}. It opens when a task is about it.`));
  print(ok(`Saved to ${title(chapter)}  ${dot(r.note.kind)} ${r.note.text} ${dim(`#${r.note.id}`)}`));
  if (guessed) print(dim(`  picked ${chapter} from your words. Wrong chapter? samebook edit ${r.note.id} -p <chapter>`));
  if (r.replaced) print(dim(`  replaces: ${r.replaced.text}`));
  if (r.similar.length && interactive() && !o.yes) {
    const { askClash } = await import('../src/cli/prompts.ts');
    const old = r.similar[0]!.note;
    const pick = await askClash(r.note, r.similar[0]!);
    if (pick === 'new') { store.remove(old.id); print(ok(`Forgot the old one  ${dot(old.kind)} ${old.text}`)); }
    if (pick === 'old') { store.remove(r.note.id); print(ok(`Kept the old one. The new note was not kept.`)); }
  } else {
    const warn = clashText(r.similar);
    if (warn) print(warn);
  }
  await shareChange(store);
}

// ---- the commands ---------------------------------------------------------------
const QUICK: { verb: string; kind: Kind; summary: string; names: string[] }[] = [
  { verb: 'rule', kind: 'rule', summary: 'quick save: something to always do', names: ['rule', 'do'] },
  { verb: 'like', kind: 'like', summary: 'quick save: your taste', names: ['like', 'prefer'] },
  { verb: 'avoid', kind: 'avoid', summary: 'quick save: something to never do', names: ['avoid', 'never', 'dont'] },
  { verb: 'decide', kind: 'decision', summary: 'quick save: a choice already made', names: ['decide', 'decision', 'decided'] },
];

const COMMANDS: Command[] = [
  {
    names: ['home'], group: 'Hidden', usage: 'samebook', summary: 'your book at a glance',
    run: ({ store }) => home(store),
  },
  {
    names: ['add', 'new', 'save'], group: 'Everyday', usage: 'samebook add [text] [-p chapter] [-k kind] [-w why]',
    summary: 'save a rule (asks for anything you leave out)',
    details: `Examples:
  samebook add                                      asks you step by step
  samebook add "Soft shadows on cards" -p design -k like
  samebook add "Uses Convex" --here -k decision     the chapter for this folder
Kinds: rule (always do), like (taste), avoid (never do), decision (already decided)`,
    run: (ctx) => saveNote(ctx, ctx.kind),
  },
  ...QUICK.map((q): Command => ({
    names: q.names, group: 'Everyday', usage: `samebook ${q.verb} <text> [-p chapter] [-w why]`, summary: q.summary,
    details: `Picks the chapter from your words (General if nothing fits). Choose it yourself with -p. Example: samebook ${q.verb} "…" -p design`,
    run: (ctx) => saveNote(ctx, q.kind, true),
  })),
  {
    names: ['list', 'ls', 'show'], group: 'Everyday', usage: 'samebook list [chapter] [-k kind] [--all]',
    summary: 'read your book (or one chapter)',
    details: '--all also shows forgotten and replaced notes. --json prints data for scripts.',
    run({ args, o, store, kind, chapter }) {
      if (args[0] === SKILLS_PAGE) return print(renderSkills(listSkills()));
      const ch = chapterArg(store, args[0]) ?? (chapter ? chapterArg(store, chapter) : undefined);
      const notes = store.list({ pages: ch ? [ch] : undefined, kind, query: o.search, inactive: o.all });
      if (o.json) return print(JSON.stringify(notes, null, 2));
      print(renderNotes(notes, store.pages(), { guides: o.kind ? [] : placeGuides(store).filter((g) => !ch || g.page === ch), empty: ch ? `Nothing in ${store.page(ch)?.title} yet. Add with: samebook add -p ${ch}` : 'Your book is empty. Start with: samebook add' }));
    },
  },
  {
    names: ['find', 'search'], group: 'Everyday', usage: 'samebook find <words>', summary: 'search every chapter',
    run({ args, store, o }) {
      if (!args.length) fail(`What should I look for? e.g. ${cmd('samebook find buttons')}`);
      const notes = store.list({ query: args.join(' '), inactive: o.all });
      print(notes.length ? renderNotes(notes, store.pages()) : dim(`Nothing matches "${args.join(' ')}".`));
    },
  },
  {
    names: ['edit', 'change'], group: 'Everyday', usage: 'samebook edit [id] [--text ..] [-k kind] [-p chapter] [-w why]',
    summary: 'change a note (pick it from a list if you leave out the id)',
    async run(ctx) {
      const { o, store, kind } = ctx;
      const id = await noteArg(ctx, 'Which note do you want to change?', { verb: 'edit' });
      let changes: NoteChanges = { text: o.text, kind, page: ctx.chapter, why: o.why, tags: o.tags };
      if (Object.values(changes).every((v) => v === undefined)) {
        if (!interactive()) fail(`What should change? e.g. ${cmd(`samebook edit ${id} --text "new wording"`)}`);
        const { askChanges } = await import('../src/cli/prompts.ts');
        changes = { ...changes, ...(await askChanges(store, store.get(id)!)) };
      }
      const n = store.update(id, changes);
      print(ok(`Updated in ${title(store.page(n.page)?.title ?? n.page)}  ${dot(n.kind)} ${n.text} ${dim(`#${n.id}`)}`));
      await shareChange(store);
    },
  },
  {
    names: ['rm', 'forget', 'remove', 'delete'], group: 'Everyday', usage: 'samebook rm [id]',
    summary: 'forget a note (you can bring it back)',
    async run(ctx) {
      const id = await noteArg(ctx, 'Which note should be forgotten?', { verb: 'rm' });
      const n = ctx.store.remove(id);
      print(ok(`Forgot  ${dot(n.kind)} ${n.text}`));
      print(dim(`  changed your mind? samebook undo`));
      await shareChange(ctx.store);
    },
  },
  {
    names: ['undo'], group: 'Everyday', usage: 'samebook undo', summary: 'bring back the note you forgot last',
    async run({ store }) {
      const last = store.list({ inactive: true }).filter((n) => n.deleted_at && !n.superseded_by)
        .sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''))[0];
      if (!last) return print(dim('Nothing to undo. No notes have been forgotten.'));
      const n = store.restore(last.id);
      print(ok(`Brought back  ${dot(n.kind)} ${n.text}`) + dim(`  (${store.page(n.page)?.title ?? n.page})`));
      await shareChange(store);
    },
  },
  {
    names: ['history'], group: 'Everyday', usage: 'samebook history [id]', summary: 'every change made to a note',
    async run(ctx) {
      const id = await noteArg(ctx, 'History of which note?', { verb: 'history' });
      print(renderHistory(ctx.store.get(id)!, ctx.store.pages()));
    },
  },
  {
    names: ['open', 'preview'], group: 'Everyday', usage: 'samebook open [task words] [--here]',
    summary: 'see what an AI helper gets for a task',
    details: 'Example: samebook open "build the signup form"',
    run({ args, o, store, chapter }) {
      const topic = o.topic ?? (args.join(' ') || undefined);
      print(renderOpened(store.open({ folder: o.here ? process.cwd() : undefined, topic, pages: chapter ? [chapter] : undefined }), placeGuides(store), topic));
    },
  },
  {
    names: ['ui', 'browser', 'web'], group: 'Everyday', usage: 'samebook ui [map] [--port 4317]', summary: 'open your book in the browser',
    run: openInBrowser,
  },
  {
    names: ['memory', 'map'], group: 'Everyday', usage: 'samebook memory', summary: 'see everything your AI tools know, as a map',
    details: `Asks where you want to see it: in the terminal or in your browser.
You're in the middle, with your chapters around you and a dot for each note.
In the terminal, move with the arrow keys. Press enter on a note to change or forget it.

samebook ui map              straight to the one in your browser`,
    run({ store }) {
      if (interactive() && !insideWindow()) return home(store, ['memory']);
      print(renderNotes(store.list(), store.pages(), { guides: placeGuides(store) }));
    },
  },
  {
    names: ['review'], group: 'Everyday', usage: 'samebook review [branch] [--staged] [--json]', summary: 'check your code changes against your rules',
    details: `Reads what you changed in this git project, and asks your AI tool whether it breaks any of your rules.
It changes nothing. Your changes go to that AI tool. Lines that look like a password or key are hidden, and .env files are left out.

samebook review              everything you haven't committed yet
samebook review --staged     only what's ready to commit
samebook review main         everything since the main branch`,
    run: reviewChanges,
  },

  {
    names: ['strict'], group: 'Everyday', usage: 'samebook strict [on | off]', summary: 'check finished work, and send it back if it breaks a rule',
    details: `When your AI finishes, a second AI checks the work against your rules. If it breaks one, your AI has to fix it.
After 2 tries it stops, and tells you which rule may still be broken.
It's on from the start, in every AI tool you connect. Each answer takes longer and uses more of your plan with that tool.

samebook strict on
samebook strict off

To have the length of answers counted, put a limit on a rule: samebook edit <id> --tags max-words:150`,
    run: ({ args }) => setStrict(args[0]),
  },
  {
    names: ['learning', 'learned'], group: 'Everyday', usage: 'samebook learning', summary: 'sort what your AI tools noticed about you',
    details: `Your AI tools save what they notice in a chapter called Learning. Nothing there is followed until you put it in a chapter.`,
    async run({ store }) {
      const waiting = store.learned();
      if (!waiting.length) return print(dim('Nothing to sort. Your AI tools add things here when they notice how you like to work.'));
      for (const [i, one] of waiting.entries()) {
        if (!await sortLearned(store, one, 'Decide later')) return print(dim(` Stopped. ${waiting.length - i} still waiting.`));
      }
      print();
    },
  },

  {
    names: ['skills', 'skill'], group: 'Everyday', usage: 'samebook skills [words]', summary: 'every agent skill on this computer',
    details: `The Agent skills chapter. It lists the skills installed for any of your AI tools, so all of them can find each one.

samebook skills              all of them
samebook skills pdf          the ones about something`,
    run({ args }) {
      const topic = args.join(' '), skills = skillsFor(topic);
      if (!skills.length) return print(dim(topic ? `No installed skill matches "${topic}".` : 'No agent skills on this computer yet.'));
      print(renderSkills(skills));
    },
  },

  // ---- chapters ----
  {
    names: ['chapters', 'pages'], group: 'Chapters', usage: 'samebook chapters', summary: 'list your chapters',
    run({ store, o }) {
      if (o.json) return print(JSON.stringify(store.pages(), null, 2));
      print(renderChapters(store.pages(), counts(store), placeGuides(store), listSkills().length));
    },
  },
  {
    names: ['chapter', 'page'], group: 'Chapters', usage: 'samebook chapter <add|edit|pin|unpin|include|exclude|rm> ...',
    summary: 'make or change a chapter',
    details: `samebook chapter add [name] [--about "..."] [--always] [--includes design,coding]
samebook chapter edit <name> [--title ..] [--about ..] [--always | --topic-only]
samebook chapter pin <name> [folder]       open it whenever you work in that folder (default: here)
samebook chapter unpin <name> [folder]
samebook chapter include <name> <other>    opening <name> also opens <other>
samebook chapter exclude <name> <other>
samebook chapter rm <name> [--move-to general]   its notes move to General`,
    async run({ args, o, store }) {
      const [sub, rawName, third] = args;
      if (!sub || sub === 'list' || sub === 'ls') return print(renderChapters(store.pages(), counts(store), placeGuides(store), listSkills().length));
      if (sub === 'add' || sub === 'new') {
        let spec = { name: rawName ?? '', title: o.title, about: o.about, opens: o.always ? 'always' as const : undefined as 'always' | 'topic' | undefined,
          includes: o.includes ? o.includes.split(',') : undefined as string[] | undefined };
        if (!rawName || (interactive() && !o.about && !o.yes)) {
          if (!interactive()) fail(`Name the chapter: ${cmd('samebook chapter add marketing --about "ads, launches"')}`);
          const { askChapter } = await import('../src/cli/prompts.ts');
          const a = await askChapter(store, { name: rawName, about: o.about, opens: spec.opens, includes: spec.includes });
          spec = { ...spec, name: a.name, about: a.about, opens: a.opens, includes: a.includes };
        }
        const p = store.addPage({ ...spec, opens: spec.opens ?? 'topic', folders: o.here ? [process.cwd()] : [] });
        print(ok(`Made the ${title(p.title)} chapter`) + dim(`  · ${p.opens === 'always' ? 'always open' : 'opens when a task is about it'}${p.includes.length ? ` · also opens ${p.includes.join(', ')}` : ''}`));
        print(dim(`  add to it with: samebook add -p ${p.name}`));
        return shareChange(store);
      }
      const name = chapterArg(store, rawName) ?? fail(`Which chapter? See them with ${cmd('samebook chapters')}`);
      const folder = third ?? process.cwd();
      let msg: string;
      if (sub === 'edit') {
        const p = store.updatePage(name, { title: o.title, about: o.about, opens: o.always ? 'always' : o['topic-only'] ? 'topic' : undefined });
        msg = `Updated ${title(p.title)}`;
      } else if (sub === 'pin') {
        const p = store.updatePage(name, { addFolder: folder });
        msg = `${title(p.title)} now opens whenever you work in ${folder}`;
      } else if (sub === 'unpin') {
        const p = store.updatePage(name, { removeFolder: folder });
        msg = `${title(p.title)} no longer opens on its own in ${folder}`;
      } else if (sub === 'include') {
        const p = store.updatePage(name, { addInclude: chapterArg(store, third, { mustExist: false }) ?? fail('Include which chapter?') });
        msg = `Opening ${title(p.title)} now also opens: ${p.includes.join(', ')}`;
      } else if (sub === 'exclude') {
        const p = store.updatePage(name, { removeInclude: third ?? fail('Stop including which chapter?') });
        msg = `${title(p.title)} now includes: ${p.includes.join(', ') || 'nothing'}`;
      } else if (sub === 'rm' || sub === 'remove' || sub === 'delete') {
        const to = o['move-to'] ?? DEFAULT_PAGE;
        const { page, moved } = store.removePage(name, { moveTo: to });
        msg = `Tore out ${title(page.title)}${moved ? `. ${moved} note${moved === 1 ? '' : 's'} moved to ${store.page(to)?.title ?? to}` : ''}`;
      } else {
        const near = closest(sub, ['add', 'edit', 'pin', 'unpin', 'include', 'exclude', 'rm']);
        return fail(`"${sub}" isn't a chapter command.${near ? ` Did you mean ${cmd(`samebook chapter ${near}`)}?` : ''}`);
      }
      print(ok(msg));
      await shareChange(store);
    },
  },

  // ---- setup and care ----
  {
    names: ['setup', 'start'], group: 'Setup and care', usage: 'samebook setup', summary: 'start here: connects your AI tools and fills in the basics',
    async run({ store }) {
      print(title('Plugging Samebook into your AI helpers'));
      (await import('../src/connect.ts')).run('connect', ['all']);
      const { addStarterPages } = await import('../src/starter.ts');
      const added = addStarterPages(store);
      if (added.length) print('\n' + ok(`Added ${added.length} chapters to your book`));
      const { connectGuide, listGuides } = await import('../src/guides.ts');
      if (interactive() && !listGuides().some((g) => g.name === 'taste')
        && await (await import('../src/cli/prompts.ts')).askYes('Add Taste too? It helps your AI design clean websites and apps.')) {
        const g = await connectGuide('taste');
        print(ok(`Connected ${g.title} v${g.version}`));
      }
      await shareChange(store);
      print('\n' + ok('Done. Restart any AI tool you have open, then type "samebook check" in it.'));
      print(dim('  Had a Samebook before? Bring it back with: samebook restore <your backup>'));
    },
  },
  {
    names: ['connect'], group: 'Setup and care', usage: 'samebook connect [all | <ai-helper> | <guide>]',
    summary: 'plug in your AI helpers, or add a guide',
    details: `samebook connect all              every AI helper on this computer
samebook connect codex            just one: claude, codex, cursor, gemini or antigravity
samebook connect taste            a guide for designing clean UI
samebook connect ada/my-guide     any guide on GitHub

Helpers follow what a guide says and get its new versions by themselves, so only connect ones you trust.`,
    async run({ args, store }) {
      const { helpers, guides } = await sortTargets(args);
      const { connectGuide } = await import('../src/guides.ts');
      for (const source of guides) {
        const g = await connectGuide(source);
        print(ok(`Connected ${g.title} v${g.version}`) + dim(`  · a page in ${placeGuides(store, [g])[0]!.chapterTitle}, for ${g.about}`));
        print(dim('  Your AI helpers get it in every new chat, and new versions arrive by themselves.'));
      }
      if (guides.length && !helpers.length) return;
      print(title('Plugging Samebook into your AI helpers'));
      (await import('../src/connect.ts')).run('connect', helpers);
      print('\n' + dim('Restart any AI helper that is already open so it picks up Samebook.'));
    },
  },
  {
    names: ['disconnect'], group: 'Setup and care', usage: 'samebook disconnect [all | <ai-helper> | <guide>]',
    summary: 'unplug a helper or remove a guide (your book stays)',
    async run({ args }) {
      const { helpers, guides } = await sortTargets(args);
      const { removeGuide } = await import('../src/guides.ts');
      for (const name of guides) { removeGuide(name); print(ok(`Removed ${name}`)); }
      if (guides.length && !helpers.length) return;
      print(title('Unplugging Samebook'));
      (await import('../src/connect.ts')).run('disconnect', helpers);
    },
  },
  {
    names: ['check', 'doctor', 'status'], group: 'Setup and care', usage: 'samebook check', summary: 'check that everything works',
    run: ({ store }) => doctor(store),
  },
  {
    names: ['starter'], group: 'Setup and care', usage: 'samebook starter',
    summary: 'add ready-made chapters (Design, Coding, Backend…)',
    async run({ store }) {
      const { addStarterPages } = await import('../src/starter.ts');
      const added = addStarterPages(store);
      print(added.length ? ok(`Added ${added.length} chapters`) : dim('You already have all the starter chapters.'));
      print('\n' + renderChapters(store.pages(), counts(store), placeGuides(store), listSkills().length) + '\n');
      print(dim('Now tell any AI helper your rules, e.g. "save in design: no purple gradients", or run ') + cmd('samebook add'));
      await shareChange(store);
    },
  },
  {
    names: ['import'], group: 'Keep and share', usage: 'samebook import [backup | rule files...] [-p chapter | --split] [--yes]',
    summary: 'add a backup or rule files to your book',
    details: `samebook import                      looks for CLAUDE.md, AGENTS.md and Cursor rules
samebook import samebook-2026-12-19.json   adds a backup to the book you have

From rule files, you choose what gets saved.`,
    async run({ args, o, store, chapter }) {
      const { filesToImport, readRules } = await import('../src/importer.ts');
      if (args.length === 1 && args[0]!.endsWith('.json')) {
        const { readBackup } = await import('../src/backup.ts');
        const { fromHome } = await import('../src/git.ts');
        const before = store.list().length;
        store.merge(readBackup(fromHome(args[0]!)));
        const more = store.list().length - before;
        print(ok(more > 0 ? `Added ${more} notes from that backup.` : 'Your book already has everything in that backup.'));
        return shareChange(store);
      }
      const files = filesToImport(args);
      if (!files.length) return print(dim('No rule files found here. Point at one: samebook import path/to/CLAUDE.md'));
      const found = files.flatMap((f) => { try { return readRules(f); } catch (e) { print(skip(`${f}: ${errorMessage(e)}`)); return []; } });
      const saved = new Set(store.list().map((n) => n.text.toLowerCase()));
      let fresh = found.filter((r) => !saved.has(r.text.toLowerCase()));
      print(dim(`Looked in ${files.map((f) => shortPath(f)).join(', ')}`));
      if (!fresh.length) return print(dim('Nothing new to bring in. (Only bullet points like "- use tabs" are picked up.)'));
      let split = !!o.split;
      if (!o.yes) {
        if (!interactive()) {
          for (const r of fresh) print(`  ${dot(r.kind)} ${r.text}${r.heading ? dim(`  (${r.heading})`) : ''}`);
          return print('\n' + dim(`${fresh.length} found, nothing saved yet. Run again with --yes to save them.`));
        }
        const { askImport } = await import('../src/cli/prompts.ts');
        const pick = await askImport(fresh);
        if (!pick) return print(dim('Nothing saved.'));
        fresh = pick.rules;
        split = pick.split;
      }
      for (const r of fresh) store.add({ ...r, page: (split && pageName(r.heading)) || chapter || DEFAULT_PAGE, source: 'import' });
      print(ok(`Saved ${fresh.length} notes.`) + dim(' Fix any with: samebook edit'));
      await shareChange(store);
    },
  },
  {
    names: ['guides', 'guide'], group: 'Setup and care', usage: 'samebook guides [update | new <name>]', summary: 'pages like Taste: see them, update them, make your own',
    details: `samebook guides              what you have
samebook guides update       get new versions now
samebook guides new emails   make your own page of rules, for you or for everyone

To change something in a page you didn't make, save it as a note. Your notes always win:
  samebook rule "In Taste: phone headlines are 34px" -p design`,
    async run({ args, o, store }) {
      if (args[0] === 'update') return refreshGuides();
      if (args[0] === 'new') {
        const { newGuide } = await import('../src/guides.ts');
        const text = args.slice(1).join(' ').trim() || fail(`What's it called? e.g. ${cmd('samebook guides new emails')}`);
        const g = placeGuides(store, [newGuide(text, process.cwd(), { about: o.about, chapter: o.page ?? o.chapter ?? guessPage(store, o.about ?? text) })])[0]!;
        print(ok(`Made ${title(g.title)}, a page in ${g.chapterTitle}. Your AI tools can already read it.`));
        print(`  ${dim('Write your rules in')} ${join(process.cwd(), g.name, g.file)}`);
        print(`  ${dim('To share it, put that folder on GitHub. Others run:')} ${cmd('samebook connect your-name/your-repo')}`);
        return;
      }
      if (args[0]) fail(`Did you mean ${cmd('samebook guides update')} or ${cmd('samebook guides new <name>')}?`);
      const guides = placeGuides(store);
      if (!guides.length) return print(dim('No guides yet. Try: ') + cmd('samebook connect taste'));
      for (const g of guides) print(`  ${c.bold(g.title)} ${dim(`v${g.version}  · a page in ${g.chapterTitle}, for ${g.about}`)}`);
    },
  },
  {
    names: ['sync'], group: 'Setup and care', usage: 'samebook sync [setup <git-url> | off]',
    summary: 'share your book between computers',
    details: 'Use a PRIVATE git repository. Run the same setup command on each computer.',
    async run({ args, store }) {
      const s = await import('../src/sync.ts');
      if (args[0] === 'setup') {
        const url = args[1] ?? fail(`Give a private git repo: ${cmd('samebook sync setup https://github.com/you/my-samebook.git')}`);
        await startSync(store, url);
      } else if (args[0] === 'off') {
        s.turnOffSync();
        print(ok('Sharing is off. Your book is still on this computer.'));
      } else {
        if (!s.isSyncSetUp()) {
          print(`Sharing is ${dim('off')}. Your book is only on this computer.`);
          return print(`Turn it on with a ${c.bold('private')} git repo: ${cmd('samebook sync setup https://github.com/you/my-samebook.git')}`);
        }
        const r = await s.sync(store);
        print(ok(`Synced. ${r.pulled.added} new, ${r.pulled.changed} changed${r.pushed ? '; yours were sent' : ''}.`));
      }
    },
  },
  {
    names: ['backup'], group: 'Keep and share', usage: 'samebook backup [folder | private git repo | auto]',
    summary: 'save your whole book wherever you like',
    details: `samebook backup                      asks where, then remembers it
samebook backup /Volumes/MyUSB       any folder: a USB stick, iCloud Drive, Dropbox…
samebook backup you/my-samebook      a private GitHub repo, kept up to date from then on
samebook backup auto                 choose how often it backs up by itself
samebook backup auto daily           or hourly, weekly, monthly, off

Every backup comes with an IMPORT.md that says how to put it back.
Bring it back with: samebook restore`,
    async run({ args, store }) {
      const { backupTo, readSettings, savedPlace, suggestedPlaces } = await import('../src/backup.ts');
      const choosingTime = args[0] === 'auto';
      if (choosingTime && savedPlace()) return chooseBackupTime(args[1]);
      if (choosingTime && (await import('../src/sync.ts')).isSyncSetUp()) return print(ok('Your private repo is already updated after every change.'));
      if (choosingTime && !interactive()) fail(`Say where your backups go first: ${cmd('samebook backup ~/Documents')}`);
      let place = choosingTime ? undefined : args[0] ?? savedPlace();
      if (!place) {
        if (!interactive()) fail(`Where to? e.g. ${cmd('samebook backup ~/Documents')}`);
        place = await (await import('../src/cli/prompts.ts')).askBackupPlace(suggestedPlaces());
      }
      const { fromHome, repoUrl } = await import('../src/git.ts');
      if (!existsSync(fromHome(place)) && repoUrl(place) !== fromHome(place) && /^(https?:|ssh:|git@)/.test(repoUrl(place))) return startSync(store, repoUrl(place));
      const file = backupTo(store, place);
      const saved = store.list().length;
      print(ok(`Saved ${saved} note${saved === 1 ? '' : 's'}`) + dim(`  · ${shortPath(file)}`));
      if (choosingTime || (interactive() && readSettings().auto === undefined)) await chooseBackupTime(choosingTime ? args[1] : undefined);
    },
  },
  {
    names: ['restore', 'unforget'], group: 'Keep and share', usage: 'samebook restore [backup | date | note id] [--yes]',
    summary: 'bring back your book, or one note',
    details: `samebook restore                     pick from a list
samebook restore ~/Documents         the newest backup in a folder
samebook restore samebook-2026-12-19.json
samebook restore 2026-12-19          the daily copy from that day
samebook restore 3f9                 one note you forgot, by its id

Your book as it is now is saved first, so you can always go back.`,
    async run(ctx) {
      const { args, store } = ctx;
      const { backupsIn, findBackup, savedPlace } = await import('../src/backup.ts');
      let what: string | undefined = args[0];
      if (!what && interactive()) {
        const place = savedPlace();
        const mine = place ? backupsIn(place).map((b) => ({ ...b, hint: 'your backup' })) : [];
        const daily = dailyBackups().map((d) => ({ file: join(backupsDir(), `samebook-${d}.db`), label: d, hint: 'daily copy' }));
        what = await (await import('../src/cli/prompts.ts')).askBackup([...mine, ...daily]);
      } else if (!what) fail(`What should come back? a backup file, a date, or a note's id`);
      const file = what && findBackup(what);
      if (file) return restoreWholeBook(ctx, file);
      if (what && (/^\d{4}-\d{2}-\d{2}$/.test(what) || /[/.~]/.test(what))) fail(`There's no backup at ${what}. See your daily copies with ${cmd('samebook backups')}`);
      const id = await noteArg(ctx, 'Which note should come back?', { inactive: true, verb: 'restore' });
      const n = store.restore(id);
      print(ok(`Brought back  ${dot(n.kind)} ${n.text}`));
      await shareChange(store);
    },
  },
  {
    names: ['share'], group: 'Keep and share', usage: 'samebook share [chapters...]',
    summary: 'make a file of chapters to give someone',
    details: `samebook share design writing

It only has the notes in the chapters you pick, with their reasons. Send the file to someone,
or put it in a GitHub repo. They copy what they like with: samebook link <file or repo>`,
    async run({ args, store }) {
      let chapters = args.map((a) => chapterArg(store, a)!);
      if (!chapters.length) {
        if (!interactive()) fail(`Which chapters? e.g. ${cmd('samebook share design')}`);
        chapters = await (await import('../src/cli/prompts.ts')).askChapters(store);
      }
      const { shareChapters } = await import('../src/share.ts');
      const { file, notes } = shareChapters(store, chapters, process.cwd());
      print(ok(`Put ${notes} notes in ${basename(file)}`));
      print(dim('  Read it before you send it. The other person runs: samebook link <the file>'));
    },
  },
  {
    names: ['link'], group: 'Keep and share', usage: 'samebook link <file | github-user/repo> [--yes]',
    summary: "copy notes from another person's Samebook",
    details: `samebook link samebook-design.json   a file someone sent you
samebook link ada/rules             a GitHub repo they put it in

You see every note first and pick the ones you want. It's a copy, so their later changes don't reach you.`,
    async run({ args, o, store }) {
      const source = args[0] ?? fail(`Whose? Give the file they sent, or their repo: ${cmd('samebook link ada/rules')}`);
      const { fetchShared, newToYou } = await import('../src/share.ts');
      let notes = newToYou(store, await fetchShared(source));
      if (!notes.length) return print(dim('Nothing new there. You have all of those notes already.'));
      if (!o.yes) {
        if (!interactive()) {
          for (const n of notes) print(`  ${dot(n.kind)} ${n.text} ${dim(`(${n.page})`)}`);
          return print('\n' + dim(`${notes.length} found, nothing copied yet. Run again with --yes to copy them all.`));
        }
        print(`\n ${c.bold(`${notes.length} note${notes.length === 1 ? '' : 's'} from ${existsSync(source) ? basename(source) : source}`)}\n Pick the ones you want in your book.\n`);
        notes = await (await import('../src/cli/menu.ts')).pickNotes(notes, (page) => store.page(page)?.title ?? titleFrom(page));
        if (!notes.length) return print(dim('Nothing copied.'));
      }
      const clashes = notes.flatMap((n) => store.add({ ...n, source: `link ${source}` }).similar.filter((s) => s.opposite));
      print(ok(`Copied ${notes.length} note${notes.length === 1 ? '' : 's'} into your book.`) + dim(' Change any with: samebook edit'));
      if (clashes.length) print(clashText(clashes));
      await shareChange(store);
    },
  },
  {
    names: ['auto-backup'], group: 'Hidden', usage: 'samebook auto-backup', summary: 'back up now if one is due (Samebook runs this itself)',
    async run({ store }) { (await import('../src/auto-backup.ts')).autoBackup(store); },
  },
  {
    names: ['backups'], group: 'Hidden', usage: 'samebook backups', summary: 'the copies Samebook makes each day',
    run({ args }) {
      if (args[0]) fail(`To bring one back: ${cmd(`samebook restore ${args[1] ?? '2026-12-19'}`)}`);
      const list = dailyBackups();
      if (!list.length) return print(dim('No daily copies yet. One is made each day the book is used.'));
      print(title('Daily copies') + dim(`  ${backupsDir()}`));
      for (const d of list) print(`  ${d}`);
      print('\n' + dim('Bring one back with: samebook restore <date>'));
    },
  },
  {
    names: ['update', 'upgrade'], group: 'Setup and care', usage: 'samebook update', summary: 'get the newest Samebook and guides',
    async run() {
      await refreshGuides();
      const { isNewer, latestVersion } = await import('../src/release.ts');
      const latest = await latestVersion();
      if (!latest) fail("Couldn't check for a new Samebook. Are you online?");
      if (!isNewer(latest!, VERSION)) return print(ok(`Samebook v${VERSION} is the newest`));
      const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
      if (existsSync(join(repo, '.git'))) return print(`Samebook v${latest} is out. You're using a local copy, so update it with: ${cmd(`cd ${repo} && git pull && bun install`)}`);
      print(title(`Getting Samebook v${latest}…`));
      const { TOOLS } = await import('../src/connect.ts');
      const connected = Object.keys(TOOLS).filter((t) => TOOLS[t]!.found() && TOOLS[t]!.status().plug);
      execFileSync(process.execPath, ['install', '-g', 'github:grtsnx/samebook'], { stdio: 'inherit' });
      if (connected.length) execFileSync(process.execPath, [join(repo, 'bin', 'samebook.ts'), 'connect', ...connected], { stdio: 'inherit' });
      print(ok(`Samebook v${VERSION} → v${latest}. Restart any AI tool you have open.`));
    },
  },
  {
    names: ['export'], group: 'Hidden', usage: 'samebook export [--json]', summary: 'print the whole book',
    run({ o, store }) { print(o.json ? JSON.stringify(store.dump(), null, 2) : renderNotes(store.list(), store.pages())); },
  },
  {
    names: ['where'], group: 'Setup and care', usage: 'samebook where', summary: 'where your book is saved',
    run() { print(join(samebookHome(), 'samebook.db')); },
  },
  {
    names: ['completion'], group: 'Setup and care', usage: 'samebook completion [install | zsh | bash | fish]',
    summary: 'press Tab to fill in commands, chapters and notes',
    details: `samebook completion install    set it up for your shell (zsh, bash or fish)
samebook completion zsh        print the script, if you'd rather add it yourself`,
    async run({ args }) {
      const { SHELLS, script, detectShell, install } = await import('../src/cli/complete.ts');
      const want = args[0];
      if (want && (SHELLS as readonly string[]).includes(want)) return void process.stdout.write(script(want as (typeof SHELLS)[number]));
      const shell = detectShell();
      if (want === 'install') {
        if (!shell) fail(`I can set up zsh, bash or fish. Your shell is ${process.env.SHELL ?? 'unknown'}.`);
        const r = install(shell!);
        print(ok(r.added ? `Tab completion is set up for ${shell}` : `Tab completion was already set up for ${shell}`) + dim(`  · ${shortPath(r.rc)}`));
        return print(dim(`  Open a new terminal window, then try: samebook <Tab>`));
      }
      if (want) fail(`Pick one of: install, ${SHELLS.join(', ')}`);
      print(`Turn on tab completion with: ${cmd('samebook completion install')}${shell ? dim(`  (for ${shell})`) : ''}`);
    },
  },
  {
    names: ['help'], group: 'Hidden', usage: 'samebook help [command]', summary: 'help',
    run({ args }) { print(args[0] ? commandHelp(args[0]) : mainHelp()); },
  },
];

const find = (name: string): Command | undefined => COMMANDS.find((x) => x.names.includes(name));
const QUICK_VERBS = new Set(QUICK.map((q) => q.verb));

function mainHelp(): string {
  const out = ['', `  ${c.bold('Samebook')} ${dim(`v${VERSION}`)}  ${dim('· one book of your taste, read by all your AI helpers')}`];
  for (const group of ['Everyday', 'Chapters', 'Keep and share', 'Setup and care'] as const) {
    out.push('', `  ${title(group)}`);
    for (const x of COMMANDS.filter((y) => y.group === group && !QUICK_VERBS.has(y.names[0]!))) {
      out.push(`    ${cmd(`samebook ${x.names[0]}`.padEnd(24))}${dim(x.summary)}`);
      if (x.names[0] === 'add') {
        out.push(`    ${cmd('samebook avoid <text>'.padEnd(24))}${dim('quick save. Also:')} ${cmd('like')}${dim(',')} ${cmd('rule')}${dim(',')} ${cmd('decide')}`);
      }
    }
  }
  out.push('', `  ${dim('Kinds of notes:')} ${KINDS.map((k) => `${dot(k)} ${KIND_WORD[k]}`).join('  ')}`,
    `  ${dim('Run')} ${cmd('samebook')} ${dim('for your book at a glance, or')} ${cmd('samebook help <command>')} ${dim('for details.')}`, '');
  return out.join('\n');
}

function commandHelp(name: string): string {
  const x = find(name);
  if (!x) return `No command called "${name}".\n${mainHelp()}`;
  const aliases = x.names.slice(1);
  // In the details, colour example commands and fade the notes beside them.
  const detail = (l: string): string => {
    const m = /^(\s*)(samebook .*?)(\s{2,}.*)?$/.exec(l);
    if (m) return `  ${m[1]}${cmd(m[2]!)}${m[3] ? dim(m[3]) : ''}`;
    return `  ${l.replace(/^([A-Z][a-z ]+:)/, (h) => title(h))}`;
  };
  return ['', `  ${cmd(x.usage)}`, '', `  ${x.summary}${aliases.length ? dim(`  (also: ${aliases.join(', ')})`) : ''}`,
    ...(x.details ? ['', ...x.details.split('\n').map(detail)] : []), ''].join('\n');
}

/** Check everything and say, in plain words, what to fix. */
async function doctor(store: Store): Promise<void> {
  const { isSyncSetUp, sync } = await import('../src/sync.ts');
  const { isNewer, latestVersion } = await import('../src/release.ts');
  const { backupsIn, readSettings } = await import('../src/backup.ts');
  const { TIMES, isTime } = await import('../src/auto-backup.ts');
  const synced = isSyncSetUp() ? sync(store).then(() => undefined, (e: unknown) => errorMessage(e)) : undefined;
  const { codexApproval } = await import('../src/codex-approval.ts');
  const [latest, syncError, helpers, approval] = await Promise.all([latestVersion(), synced, helperStates(), codexApproval()]);
  const choices = fixes(helpers);
  const codex = helpers.find((h) => h.name === 'codex');
  if (codex && !['missing', 'off', 'partial'].includes(codex.state) && approval === 'waiting') Object.assign(codex, { state: 'failing', more: 'Waiting for your approval. Open Codex, type /hooks and approve Samebook' });

  const outdated = !!latest && isNewer(latest, VERSION);
  if (outdated) choices.push({ label: `Get v${latest}`, args: ['update'] });
  const version: CheckRow = outdated ? { good: false, text: `v${VERSION}`, more: `v${latest} is out` }
    : latest ? { good: true, text: `v${VERSION}, the newest` }
    : { good: true, text: `v${VERSION}`, more: "couldn't check for a newer one" };

  const { backupTo: place, auto, problem } = readSettings(), last = place ? backupsIn(place)[0] : undefined;
  let backup: CheckRow;
  if (syncError) backup = { good: false, text: "Can't reach your repo", more: syncError.split('\n')[0] };
  else if (synced) backup = { good: true, text: 'Safe in your private repo' };
  else if (problem) backup = { good: false, text: "Couldn't back up by itself", more: problem };
  else if (last) backup = { good: true, text: `Saved on ${last.label.slice(0, 10)}`, more: isTime(auto) ? `and ${TIMES[auto].label.toLowerCase()} by itself` : undefined };
  else backup = { good: null, text: 'Only on this computer. To back it up: samebook backup' };

  const saved = store.list().filter((n) => n.page !== LEARNING_PAGE), chapters = new Set(saved.map((n) => n.page)).size, notes = saved.length;
  const some = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
  const label = (rows: CheckRow[], name: string): CheckRow[] => rows.map((x, i) => (i ? x : { ...x, label: name }));
  const groups: CheckRow[][] = [
    [{ ...version, label: 'Samebook' }, { label: 'Book', good: true, text: `${some(notes, 'note')} in ${some(chapters, 'chapter')}` }, { ...backup, label: 'Backup' }],
    label(helpers.map((h): CheckRow => h.state === 'missing'
      ? { good: null, text: `${h.label} isn't on this computer` } : { good: h.state === 'ok' ? true : h.state === 'unproven' ? null : false, text: h.label, more: h.more })
      .sort((a, b) => Number(a.good === false) - Number(b.good === false)), 'AI tools'),
    label(placeGuides(store).map((g): CheckRow => ({ good: true, text: g.title, more: `v${g.version}, a page in ${g.chapterTitle}` })), 'Guides'),
  ];
  print(renderCheck(groups));

  const problems = groups.flat().filter((x) => x.good === false).length;
  const unproven = helpers.filter((h) => h.state === 'unproven').map((h) => h.label);
  if (!problems && unproven.length) return print(` ${c.bold('Nothing is broken.')} To see if ${unproven.join(' and ')} really work${unproven.length === 1 ? 's' : ''}, send a message there, then check again.\n`);
  if (!problems) return print(` ${c.bold('Everything is working.')}\n`);
  process.exitCode = 1;
  const heading = problems === 1 ? 'One thing to fix' : `${problems} things to fix`;
  if (!choices.length) return print(` ${c.bold(heading)}\n`);
  await offer(heading, [...choices, { label: 'Leave it for now', args: [] }]);
}

// ---- main -----------------------------------------------------------------------
async function main(): Promise<void> {
  const [first, ...rest] = process.argv.slice(2);
  if (first === '--version' || first === '-v' || first === 'version') return print(VERSION);
  if (first === '--help' || first === '-h') return print(mainHelp());

  // Machine-facing commands: no parsing, no store opened up front.
  if (first === 'serve') return (await import('../src/server.ts')).serve();
  if (first === '__complete') {
    const { complete } = await import('../src/cli/complete.ts');
    let store: Store | undefined;
    try { print(complete(rest, COMMANDS, () => (store ??= openStore())).join('\n')); } catch { /* never break the shell */ }
    return;
  }
  if (first === 'hook') {
    const { runHook, isHookApp } = await import('../src/hooks.ts');
    return runHook(isHookApp(rest[0]) ? rest[0] : 'claude');
  }

  const command = first ? find(first) : find('home');
  if (!command) {
    const near = closest(first!, COMMANDS.filter((x) => x.group !== 'Hidden').flatMap((x) => x.names));
    return fail(`"${first}" isn't a samebook command.${near ? ` Did you mean ${cmd(`samebook ${near}`)}?` : ''} See all of them with ${cmd('samebook help')}`);
  }

  let parsed;
  try { parsed = parseArgs({ args: rest, options, allowPositionals: true }); }
  catch (e) { return fail(`${errorMessage(e).replace(/\. To specify.*$/s, '')}. See ${cmd(`samebook help ${first}`)}`); }
  const { values: o, positionals: args } = parsed;
  if (o.help) return print(commandHelp(command.names[0]!));

  let kind: Kind | undefined;
  if (o.kind !== undefined) {
    const k = o.kind === 'decided' || o.kind === 'decide' ? 'decision' : o.kind;
    if (!isKind(k)) fail(`--kind can be ${KINDS.join(', ')}`);
    kind = k as Kind;
  }
  const store = openStore();
  const chapterRaw = o.page ?? o.chapter;
  await command.run({ args, o, store, kind, chapter: chapterRaw === undefined ? undefined : pageName(chapterRaw) });
  if (command.names[0] !== 'auto-backup') (await import('../src/auto-backup.ts')).backUpIfDue();
}

matchWindow();
main().catch((e: unknown) => {
  const msg = errorMessage(e);
  console.error(e instanceof UserError ? `${c.red('✗')} ${msg}` : `${c.red('samebook:')} ${msg}`);
  process.exitCode = 1;
});
