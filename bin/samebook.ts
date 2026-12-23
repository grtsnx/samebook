#!/usr/bin/env bun
// The `samebook` command.
import { parseArgs } from 'node:util';
import { basename, dirname, join } from 'node:path';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  openStore, samebookHome, pageName, guessPage, findNote, backupsDir, listBackups, DEFAULT_PAGE, type Store,
} from '../src/store.ts';
import { KINDS, isKind, errorMessage, type Kind, type NoteChanges, type Page, type Similar } from '../src/types.ts';
import { VERSION } from '../src/version.ts';
import { c, cmd, dim, dot, interactive, ok, bad, skip, title, KIND_WORD } from '../src/cli/style.ts';
import { renderChapters, renderHistory, renderHome, renderNotes, renderOpened, noteLine, type HelperState } from '../src/cli/render.ts';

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
  all: { type: 'boolean' },
  json: { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  help: { type: 'boolean', short: 'h' },
} as const;
type Opts = ReturnType<typeof parseArgs<{ options: typeof options; allowPositionals: true }>>['values'];

interface Ctx { args: string[]; o: Opts; store: Store; kind?: Kind; chapter?: string }

interface Command {
  names: string[];
  group: 'Everyday' | 'Chapters' | 'Setup and care' | 'Hidden';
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
  const { TOOLS } = await import('../src/connect.ts');
  const labels: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', gemini: 'Gemini' };
  return Object.entries(TOOLS).map(([name, t]) => {
    if (!t.found()) return { name, label: labels[name] ?? name, state: 'missing' as const };
    const st = t.status();
    const state = !st.plug ? 'off' as const : st.hooks === false || st.problems.length ? 'partial' as const : 'ok' as const;
    return { name, label: labels[name] ?? name, state };
  });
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
    const pick = await askClash(r.note, old);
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
    async run({ store }) {
      const { isSyncSetUp } = await import('../src/sync.ts');
      print(renderHome({ version: VERSION, notes: store.list(), pages: store.pages(), helpers: await helperStates(), syncOn: isSyncSetUp() }));
    },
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
      const ch = chapterArg(store, args[0]) ?? (chapter ? chapterArg(store, chapter) : undefined);
      const notes = store.list({ pages: ch ? [ch] : undefined, kind, query: o.search, inactive: o.all });
      if (o.json) return print(JSON.stringify(notes, null, 2));
      print(renderNotes(notes, store.pages(), { empty: ch ? `Nothing in ${store.page(ch)?.title} yet. Add with: samebook add -p ${ch}` : 'Your book is empty. Start with: samebook add' }));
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
    names: ['restore', 'unforget'], group: 'Everyday', usage: 'samebook restore [id]', summary: 'bring a forgotten note back',
    async run(ctx) {
      const id = await noteArg(ctx, 'Which note should come back?', { inactive: true, verb: 'restore' });
      const n = ctx.store.restore(id);
      print(ok(`Brought back  ${dot(n.kind)} ${n.text}`));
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
      print(renderOpened(store.open({ folder: o.here ? process.cwd() : undefined, topic, pages: chapter ? [chapter] : undefined }), topic));
    },
  },
  {
    names: ['ui', 'browser', 'web'], group: 'Everyday', usage: 'samebook ui [--port 4317]', summary: 'open your book in the browser',
    async run({ o }) {
      const { startUi } = await import('../src/ui.ts');
      const { url } = await startUi({ port: o.port ? Number(o.port) : 4317 });
      print(ok(`Your book is open at ${c.underline(url)}`));
      print(dim('Press Ctrl+C here to close it.'));
    },
  },

  // ---- chapters ----
  {
    names: ['chapters', 'pages'], group: 'Chapters', usage: 'samebook chapters', summary: 'list your chapters',
    run({ store, o }) {
      if (o.json) return print(JSON.stringify(store.pages(), null, 2));
      print(renderChapters(store.pages(), counts(store)));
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
      if (!sub || sub === 'list' || sub === 'ls') return print(renderChapters(store.pages(), counts(store)));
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
    names: ['connect'], group: 'Setup and care', usage: 'samebook connect [all | <ai-helper> | <guide>]',
    summary: 'plug in your AI helpers, or add a guide',
    details: `samebook connect all              every AI helper on this computer
samebook connect codex            just one: claude, codex, cursor or gemini
samebook connect taste            a guide for designing clean UI
samebook connect ada/my-guide     any guide on GitHub

Helpers follow what a guide says and get its new versions by themselves, so only connect ones you trust.`,
    async run({ args }) {
      const { helpers, guides } = await sortTargets(args);
      const { connectGuide } = await import('../src/guides.ts');
      for (const source of guides) {
        const g = await connectGuide(source);
        print(ok(`Connected ${g.title} v${g.version}`) + dim(`  · for ${g.about}`));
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
      print('\n' + renderChapters(store.pages(), counts(store)) + '\n');
      print(dim('Now tell any AI helper your rules, e.g. "save in design: no purple gradients", or run ') + cmd('samebook add'));
      await shareChange(store);
    },
  },
  {
    names: ['import'], group: 'Setup and care', usage: 'samebook import [files...] [-p chapter | --split] [--yes]',
    summary: 'bring in rules from CLAUDE.md, AGENTS.md, Cursor rules…',
    details: 'With no files it looks in the usual places. You choose what gets saved.',
    async run({ args, o, store, chapter }) {
      const { filesToImport, readRules } = await import('../src/importer.ts');
      const files = filesToImport(args);
      if (!files.length) return print(dim('No rule files found here. Point at one: samebook import path/to/CLAUDE.md'));
      const found = files.flatMap((f) => { try { return readRules(f); } catch (e) { print(skip(`${f}: ${errorMessage(e)}`)); return []; } });
      const saved = new Set(store.list().map((n) => n.text.toLowerCase()));
      let fresh = found.filter((r) => !saved.has(r.text.toLowerCase()));
      print(dim(`Looked in ${files.map((f) => f.replace(process.env.HOME ?? '', '~')).join(', ')}`));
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
    names: ['guides', 'guide'], group: 'Setup and care', usage: 'samebook guides [update]', summary: 'your guides and their versions',
    async run({ args }) {
      const { listGuides } = await import('../src/guides.ts');
      if (args[0] === 'update') return refreshGuides();
      if (args[0]) fail(`Did you mean ${cmd('samebook guides update')}?`);
      const guides = listGuides();
      if (!guides.length) return print(dim('No guides yet. Try: ') + cmd('samebook connect taste'));
      for (const g of guides) print(`  ${c.bold(g.title)} ${dim(`v${g.version}  · for ${g.about}`)}`);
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
        await s.setupSync(url);
        const r = await s.sync(store);
        print(ok(`Sharing is on. Got ${r.pulled.added} new notes and chapters${r.pushed ? ', sent yours' : ''}.`));
        print(c.yellow('Keep that repository private: it holds your whole book.'));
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
    names: ['backups', 'backup'], group: 'Setup and care', usage: 'samebook backups [restore <date>]',
    summary: 'daily backups, and putting one back',
    run({ args, store }) {
      if (args[0] === 'restore') {
        const date = args[1] ?? fail(`Which day? e.g. ${cmd('samebook backups restore 2026-12-19')}`);
        const file = join(backupsDir(), `samebook-${date}.db`);
        if (!existsSync(file)) fail(`No backup from ${date}. See them with ${cmd('samebook backups')}`);
        const target = join(samebookHome(), 'samebook.db');
        store.saveCopy(join(backupsDir(), `before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`));
        store.close();
        for (const extra of [target + '-wal', target + '-shm']) rmSync(extra, { force: true });
        copyFileSync(file, target);
        return print(ok(`Your book is back to how it was on ${date}.`) + dim(' (Today’s version was saved too.)'));
      }
      const list = listBackups().filter((f) => f.startsWith('samebook-'));
      if (!list.length) return print(dim('No backups yet. One is made each day the book is used.'));
      print(title('Daily backups') + dim(`  ${backupsDir()}`));
      for (const f of list) print(`  ${f.replace(/^samebook-|\.db$/g, '')}`);
      print('\n' + dim('Put one back with: samebook backups restore <date>'));
    },
  },
  {
    names: ['update', 'upgrade'], group: 'Setup and care', usage: 'samebook update', summary: 'get the newest Samebook and guides',
    async run() {
      await refreshGuides();
      const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
      if (existsSync(join(repo, '.git'))) return print(dim(`You're using a local copy. Update it with: cd ${repo} && git pull && bun install`));
      print(title('Getting the newest Samebook…'));
      execFileSync('bun', ['install', '-g', 'github:grtsnx/samebook'], { stdio: 'inherit' });
      execFileSync(process.execPath, [join(repo, 'bin', 'samebook.ts'), 'connect', 'all'], { stdio: 'inherit' });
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
        print(ok(r.added ? `Tab completion is set up for ${shell}` : `Tab completion was already set up for ${shell}`) + dim(`  · ${r.rc.replace(process.env.HOME ?? '', '~')}`));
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
  for (const group of ['Everyday', 'Chapters', 'Setup and care'] as const) {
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
  const { TOOLS } = await import('../src/connect.ts');
  const { isSyncSetUp, sync } = await import('../src/sync.ts');
  let problems = 0;
  const line = (good: boolean | null, text: string): void => {
    if (good === false) problems++;
    print(`  ${good === null ? skip(text) : good ? ok(text) : bad(text)}`);
  };

  print('\n' + title('Your book'));
  line(true, `${store.list().length} notes in ${store.pages().length} chapters ${dim(`· ${join(samebookHome(), 'samebook.db')}`)}`);
  const backups = listBackups().filter((f) => f.startsWith('samebook-'));
  line(backups.length > 0, backups.length ? `${backups.length} daily backups ${dim(`· newest ${backups[0]?.replace(/^samebook-|\.db$/g, '')}`)}` : 'no backups yet');

  print('\n' + title('AI helpers'));
  const labels: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', gemini: 'Gemini' };
  for (const [name, tool] of Object.entries(TOOLS)) {
    const label = (labels[name] ?? name).padEnd(12);
    if (!tool.found()) { line(null, `${label}not installed`); continue; }
    const st = tool.status();
    const mark = (on: boolean | null, word: string): string | null => (on === null ? null : `${word} ${on ? c.green('✓') : c.red('✗')}`);
    const parts = [mark(st.plug, 'plug'), mark(st.hooks, 'hooks'), mark(st.reminder, 'reminder')].filter(Boolean).join(dim('  ·  '));
    line(st.plug && st.hooks !== false && st.problems.length === 0, `${label}${parts}${st.problems.length ? c.yellow(`  (${st.problems.join('; ')})`) : ''}`);
  }

  const { listGuides } = await import('../src/guides.ts');
  print('\n' + title('Guides'));
  const guides = listGuides();
  for (const g of guides) line(true, `${g.title} ${dim(`v${g.version}`)}`);
  if (!guides.length) line(null, 'none yet');

  print('\n' + title('Sharing'));
  if (!isSyncSetUp()) line(null, `off, this computer only ${dim('· turn on with: samebook sync setup <private repo>')}`);
  else {
    try { await sync(store); line(true, 'on, and the shared repository is reachable'); }
    catch (e) { line(false, `on, but syncing failed: ${errorMessage(e)}`); }
  }

  print('\n' + (problems ? `${c.yellow(`${problems} thing${problems === 1 ? '' : 's'} to fix.`)} Usually this does it: ${cmd('samebook connect all')}`
    : c.green('Everything looks good.')) + '\n');
  if (problems) process.exitCode = 1;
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
}

main().catch((e: unknown) => {
  const msg = errorMessage(e);
  console.error(e instanceof UserError ? `${c.red('✗')} ${msg}` : `${c.red('samebook:')} ${msg}`);
  process.exitCode = 1;
});
