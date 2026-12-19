#!/usr/bin/env bun
// The `samebook` command you type in the terminal.
import { parseArgs } from 'node:util';
import { basename, dirname, join } from 'node:path';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  openStore, formatNotes, formatOpened, formatPages, formatSimilar, formatHistory, samebookHome, pageName,
  backupsDir, listBackups, DEFAULT_PAGE, type Store,
} from '../src/store.ts';
import { KINDS, isKind, errorMessage, type Kind, type Page } from '../src/types.ts';
import { VERSION } from '../src/version.ts';

const HELP = `samebook ${VERSION}: one shared book of your likes, rules and decisions for all your AI helpers

The book has pages (chapters). "general" is always open. Topic pages (design, coding...)
open when a task is about them. A page can include others ("frontend" = design + coding),
and any page can be pinned to a folder.

Start here
  samebook starter                 add ready-made chapters: Design, Coding, Coding + Design, Backend, Writing
  samebook doctor                  check that everything is plugged in and working

Notes
  samebook add "<text>" [--page design] [--kind rule|like|avoid|decision] [--why "..."] [--tags a,b] [--replaces <id>]
                                   (--here instead of --page = the page pinned to this folder, made if needed)
  samebook list [--page design] [--kind ...] [--search "words"] [--all]
  samebook edit <id> [--text "..."] [--page ...] [--kind ...] [--why "..."] [--tags a,b]
  samebook rm <id>                 forget a note (kept in history)
  samebook restore <id>            bring a forgotten note back
  samebook history <id>            see every change to a note

Pages
  samebook pages                   list the pages
  samebook page add <name> [--about "..."] [--always] [--here] [--includes design,coding]
  samebook page edit <name> [--title "..."] [--about "..."] [--always | --topic-only]
  samebook page pin <name> [folder]      open this page whenever you work in that folder (default: here)
  samebook page unpin <name> [folder]
  samebook page include <name> <other>   opening <name> also opens <other>
  samebook page exclude <name> <other>
  samebook page rm <name> [--move-to general]

Reading
  samebook open [--topic "landing page"] [--here]   what an AI helper would see for that task
  samebook export [--json]
  samebook ui [--port 4317]        open your book in the browser

Bringing in old rules
  samebook import [files...] [--page name | --split] [--yes]
                                   reads CLAUDE.md, AGENTS.md, .cursorrules... (no files = the usual places)
                                   --split puts each heading on its own page; without --yes it only previews

AI helpers
  samebook connect [claude|codex|cursor|gemini|all]      plug Samebook in
  samebook disconnect [claude|codex|cursor|gemini|all]   unplug it

Sharing between computers or with a team
  samebook sync setup <git-url>    use a PRIVATE git repo to share your book
  samebook sync                    pull and push now (also happens on its own)
  samebook sync off                stop sharing (your book stays on this computer)

Keeping it safe and up to date
  samebook backups                 list the daily backups (the last 14 days are kept)
  samebook backups restore <date>  put a backup back, e.g. samebook backups restore 2026-12-19
  samebook update                  get the newest Samebook

Other
  samebook where                   where your book is saved
  samebook serve                   the plug itself (your AI helpers start this, not you)
  samebook hook <app>              what the hooks run (your AI apps start this, not you)

  kinds    rule = always do, like = taste/style, avoid = never do, decision = choice already made`;

const options = {
  page: { type: 'string', short: 'p' },
  kind: { type: 'string', short: 'k' },
  why: { type: 'string', short: 'w' },
  tags: { type: 'string', short: 't' },
  text: { type: 'string' },
  title: { type: 'string' },
  about: { type: 'string' },
  includes: { type: 'string' },
  topic: { type: 'string' },
  search: { type: 'string', short: 's' },
  replaces: { type: 'string' },
  'move-to': { type: 'string' },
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

/** After a change, share it if sync is on. Quietly skips if offline. */
async function shareChange(store: Store): Promise<void> {
  const { isSyncSetUp, sync } = await import('../src/sync.ts');
  if (!isSyncSetUp()) return;
  try { await sync(store); } catch (e) { console.log(`(not shared yet: ${errorMessage(e)})`); }
}

/** The page pinned to the current folder, made (and pinned) if there isn't one. */
function herePage(store: Store): Page {
  const cwd = process.cwd();
  const found = store.pageForFolder(cwd);
  if (found) return found;
  const name = pageName(basename(cwd)) || 'project';
  const existing = store.page(name);
  const p = existing ? store.updatePage(name, { addFolder: cwd }) : store.addPage({ name, folders: [cwd],
    about: `Notes for the ${basename(cwd)} project` });
  console.log(`(Page "${p.name}" now opens whenever you work in ${cwd})`);
  return p;
}

/** Check everything and say, in plain words, what to fix. */
async function doctor(store: Store): Promise<void> {
  const { TOOLS } = await import('../src/connect.ts');
  const { isSyncSetUp, sync } = await import('../src/sync.ts');
  const ok = (good: boolean | null, text: string): string => `${good === null ? '  -' : good ? '  ✓' : '  ✗'} ${text}`;
  let problems = 0;
  const flag = (good: boolean | null, text: string): void => { if (good === false) problems++; console.log(ok(good, text)); };

  console.log('Your book');
  flag(true, `saved at ${join(samebookHome(), 'samebook.db')}`);
  flag(true, `${store.pages().length} pages, ${store.list().length} notes`);
  const backups = listBackups();
  flag(backups.length > 0, backups.length ? `${backups.length} daily backups (newest ${backups[0]?.replace(/^samebook-|\.db$/g, '')})` : 'no backups yet');

  console.log('\nAI helpers');
  for (const [name, tool] of Object.entries(TOOLS)) {
    if (!tool.found()) { console.log(ok(null, `${name}: not installed`)); continue; }
    const st = tool.status();
    const parts = [st.plug ? 'plug ✓' : 'plug ✗', st.hooks === null ? null : st.hooks ? 'hooks ✓' : 'hooks ✗',
      st.reminder === null ? null : st.reminder ? 'reminder ✓' : 'reminder ✗'].filter(Boolean).join('  ');
    const good = st.plug && st.hooks !== false && st.problems.length === 0;
    flag(good, `${name}: ${parts}${st.problems.length ? `  (${st.problems.join('; ')})` : ''}`);
  }

  console.log('\nSharing');
  if (!isSyncSetUp()) console.log(ok(null, 'off (only this computer). Turn on with: samebook sync setup <private repo>'));
  else {
    try { await sync(store); flag(true, 'on, and the shared repo is reachable'); }
    catch (e) { flag(false, `on, but syncing failed: ${errorMessage(e)}`); }
  }

  console.log(problems ? `\n${problems} thing(s) need fixing. Usually this fixes it: samebook connect all` : '\nEverything looks good.');
  if (problems) process.exitCode = 1;
}

const pageCounts = (store: Store): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const n of store.list()) counts.set(n.page, (counts.get(n.page) ?? 0) + 1);
  return counts;
};

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return console.log(HELP);
  if (cmd === '--version' || cmd === '-v') return console.log(VERSION);

  if (cmd === 'serve') return (await import('../src/server.ts')).serve();
  if (cmd === 'hook') {
    const { runHook, isHookApp } = await import('../src/hooks.ts');
    return runHook(isHookApp(rest[0]) ? rest[0] : 'claude');
  }
  if (cmd === 'connect' || cmd === 'disconnect') {
    console.log(cmd === 'connect' ? 'Plugging Samebook into your AI helpers:' : 'Unplugging Samebook:');
    (await import('../src/connect.ts')).run(cmd, rest);
    if (cmd === 'connect') console.log('\nRestart any AI helper that is already open so it picks up Samebook.');
    return;
  }

  const { values: o, positionals: args } = parseArgs({ args: rest, options, allowPositionals: true });
  let kind: Kind | undefined;
  if (o.kind !== undefined) {
    if (!isKind(o.kind)) throw new Error(`--kind must be one of: ${KINDS.join(', ')}`);
    kind = o.kind;
  }
  const store = openStore();
  const need = (what: string, i = 0): string => {
    const v = args[i];
    if (!v) throw new Error(`which ${what}? see: samebook help`);
    return v;
  };

  switch (cmd) {
    case 'add': {
      const page = o.here ? herePage(store).name : o.page ?? DEFAULT_PAGE;
      const { note, existed, similar, replaced, newPage } = store.add({ page, kind, text: args.join(' '), why: o.why,
        tags: o.tags, source: 'terminal', replaces: o.replaces });
      if (existed) { console.log(`Already saved (id ${note.id}).`); break; }
      if (newPage) console.log(`(Made a new page "${newPage.name}". It opens when a task is about it.)`);
      console.log(`Saved ${note.kind} on page "${note.page}" (id ${note.id}): ${note.text}`);
      if (replaced) console.log(`It replaces: ${replaced.text}`);
      const warn = formatSimilar(similar);
      if (warn) console.log(warn.trimStart().replace('Ask the user which one wins. To replace an old one, forget it or save again with "replaces".',
        'If the new one wins: samebook rm <old id>  (or next time: --replaces <old id>)'));
      await shareChange(store);
      break;
    }
    case 'list':
    case 'ls': {
      const notes = store.list({ pages: o.page ? [o.page] : undefined, kind, query: o.search, inactive: o.all });
      console.log(formatNotes(notes, store.pages()));
      break;
    }
    case 'open': {
      console.log(formatOpened(store.open({ folder: o.here ? process.cwd() : undefined, topic: o.topic,
        pages: o.page ? [o.page] : undefined })));
      break;
    }
    case 'export': {
      console.log(o.json ? JSON.stringify(store.dump(), null, 2) : formatNotes(store.list(), store.pages()));
      break;
    }
    case 'edit': {
      const n = store.update(need('note'), { text: o.text, kind, why: o.why, tags: o.tags, page: o.page });
      console.log(`Updated (id ${n.id}, page ${n.page}): ${n.text}`);
      await shareChange(store);
      break;
    }
    case 'rm':
    case 'forget': {
      const n = store.remove(need('note'));
      console.log(`Forgot: ${n.text}  (bring it back with: samebook restore ${n.id})`);
      await shareChange(store);
      break;
    }
    case 'restore': {
      const n = store.restore(need('note'));
      console.log(`Brought back: ${n.text}`);
      await shareChange(store);
      break;
    }
    case 'history': {
      const n = store.get(need('note'));
      if (!n) throw new Error(`no note with id ${args[0]}`);
      console.log(formatHistory(n));
      break;
    }
    case 'pages': {
      console.log(formatPages(store.pages(), pageCounts(store)));
      break;
    }
    case 'page': {
      const sub = need('page command (add, edit, pin, unpin, rm)');
      if (sub === 'list' || sub === 'ls') { console.log(formatPages(store.pages(), pageCounts(store))); break; }
      const name = need('page name', 1);
      const folder = args[2] ?? process.cwd();
      let msg = '';
      if (sub === 'add') {
        const p = store.addPage({ name, title: o.title, about: o.about, opens: o.always ? 'always' : 'topic',
          folders: o.here ? [process.cwd()] : [], includes: o.includes ? o.includes.split(',') : [] });
        msg = `Made page "${p.name}" (${p.opens === 'always' ? 'always open' : 'opens when a task is about it'}` +
          `${p.includes.length ? `, includes ${p.includes.join(' + ')}` : ''}).`;
      } else if (sub === 'edit') {
        const p = store.updatePage(name, { title: o.title, about: o.about,
          opens: o.always ? 'always' : o['topic-only'] ? 'topic' : undefined });
        msg = `Updated page "${p.name}".`;
      } else if (sub === 'pin') {
        const p = store.updatePage(name, { addFolder: folder });
        msg = `Page "${p.name}" now opens whenever you work in ${folder}.`;
      } else if (sub === 'unpin') {
        const p = store.updatePage(name, { removeFolder: folder });
        msg = `Page "${p.name}" no longer opens on its own in ${folder}.`;
      } else if (sub === 'include') {
        const p = store.updatePage(name, { addInclude: need('page to include', 2) });
        msg = `Opening "${p.name}" now also opens: ${p.includes.join(', ')}.`;
      } else if (sub === 'exclude') {
        const p = store.updatePage(name, { removeInclude: need('page to take out', 2) });
        msg = `"${p.name}" now includes: ${p.includes.join(', ') || 'nothing'}.`;
      } else if (sub === 'rm') {
        const { page, moved } = store.removePage(name, { moveTo: o['move-to'] ?? DEFAULT_PAGE });
        msg = `Tore out page "${page.name}". ${moved} notes moved to "${o['move-to'] ?? DEFAULT_PAGE}".`;
      } else {
        throw new Error(`unknown page command "${sub}" (use add, edit, pin, unpin, include, exclude, rm)`);
      }
      console.log(msg);
      await shareChange(store);
      break;
    }
    case 'import': {
      const { filesToImport, readRules } = await import('../src/importer.ts');
      const files = filesToImport(args);
      if (!files.length) { console.log('No rule files found. Pass one: samebook import path/to/CLAUDE.md'); break; }
      const found = files.flatMap((f) => {
        try { return readRules(f); } catch (e) { console.log(`skip ${f}: ${errorMessage(e)}`); return []; }
      });
      const saved = new Set(store.list().map((n) => n.text.toLowerCase()));
      const target = (heading: string): string => (o.split && pageName(heading)) || o.page || DEFAULT_PAGE;
      const fresh = found.filter((r) => !saved.has(r.text.toLowerCase()));
      console.log(`Looked in:\n${files.map((f) => `  ${f}`).join('\n')}\n`);
      if (!fresh.length) { console.log('Nothing new to import (only list items like "- use tabs" are picked up).'); break; }
      for (const r of fresh) console.log(`  [${target(r.heading)}] (${r.kind}) ${r.text}`);
      if (!o.yes) { console.log(`\n${fresh.length} notes found. Nothing saved yet. Run again with --yes to save them.`); break; }
      for (const r of fresh) store.add({ ...r, page: target(r.heading), source: 'import' });
      console.log(`\nSaved ${fresh.length} notes. Fix any wrong kind or page with: samebook edit <id> --kind like --page design`);
      await shareChange(store);
      break;
    }
    case 'ui': {
      const { startUi } = await import('../src/ui.ts');
      const { url } = await startUi({ port: o.port ? Number(o.port) : 4317 });
      console.log(`Your Samebook is open at ${url}\nPress Ctrl+C to close it.`);
      break;
    }
    case 'sync': {
      const s = await import('../src/sync.ts');
      if (args[0] === 'setup') {
        const url = need('private git repo url', 1);
        await s.setupSync(url);
        const r = await s.sync(store);
        console.log(`Sharing is on. Got ${r.pulled.added} new notes and pages${r.pushed ? ', sent yours' : ''}.`);
        console.log('Keep that repo PRIVATE: it holds your book. On another computer, run the same setup command.');
      } else if (args[0] === 'off') {
        s.turnOffSync();
        console.log('Sharing is off. Your book is still on this computer.');
      } else {
        const r = await s.sync(store);
        console.log(`Synced. ${r.pulled.added} new and ${r.pulled.changed} changed came in${r.pushed ? '; yours were sent' : ''}.`);
      }
      break;
    }
    case 'starter': {
      const { addStarterPages } = await import('../src/starter.ts');
      const added = addStarterPages(store);
      console.log(added.length ? `Added ${added.length} chapters:\n` : 'You already have all the starter chapters.\n');
      console.log(formatPages(store.pages(), pageCounts(store)));
      console.log('\nNow just tell any AI helper your rules, e.g. "save on the design page: no purple gradients".');
      await shareChange(store);
      break;
    }
    case 'doctor': {
      await doctor(store);
      break;
    }
    case 'backups': {
      if (args[0] === 'restore') {
        const date = need('backup date, e.g. 2026-12-19', 1);
        const file = join(backupsDir(), `samebook-${date}.db`);
        if (!existsSync(file)) throw new Error(`no backup from ${date}. See: samebook backups`);
        const target = join(samebookHome(), 'samebook.db');
        // Save the book as it is right now, close it, then put the backup in its place.
        store.saveCopy(join(backupsDir(), `before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`));
        store.close();
        for (const extra of [target + '-wal', target + '-shm']) rmSync(extra, { force: true });
        copyFileSync(file, target);
        console.log(`Your book is back to how it was on ${date}. (The book from just now was saved too, in ${backupsDir()}.)`);
        break;
      }
      const list = listBackups();
      console.log(list.length ? `Daily backups in ${backupsDir()}:\n${list.map((f) => `  ${f.replace(/^samebook-|\.db$/g, '')}`).join('\n')}\n\nPut one back with: samebook backups restore <date>`
        : 'No backups yet. One is made each day the book is used.');
      break;
    }
    case 'update': {
      const repo = join(dirname(new URL(import.meta.url).pathname), '..');
      if (existsSync(join(repo, '.git'))) {
        console.log(`You're using a local copy in ${repo}. Update it with: cd ${repo} && git pull && bun install`);
        break;
      }
      console.log('Getting the newest Samebook...');
      execFileSync('bun', ['install', '-g', 'github:grtsnx/samebook'], { stdio: 'inherit' });
      execFileSync(process.execPath, [join(repo, 'bin', 'samebook.ts'), 'connect', 'all'], { stdio: 'inherit' });
      break;
    }
    case 'where':
      console.log(join(samebookHome(), 'samebook.db'));
      break;
    default:
      console.log(`Unknown command "${cmd}".\n\n${HELP}`);
      process.exitCode = 1;
  }
}

main().catch((e: unknown) => { console.error(`samebook: ${errorMessage(e)}`); process.exitCode = 1; });
