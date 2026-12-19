#!/usr/bin/env bun
// The `samepage` command you type in the terminal.
import { parseArgs } from 'node:util';
import { join } from 'node:path';
import { openStore, formatMemories, formatSimilar, formatHistory, samepageHome, type Store } from '../src/store.ts';
import { KINDS, isKind, errorMessage, type Kind } from '../src/types.ts';
import { VERSION } from '../src/version.ts';

const HELP = `samepage ${VERSION}: one shared notebook of your likes, rules and decisions for all your AI helpers

Notes
  samepage add "<text>" [--kind rule|like|avoid|decision] [--why "..."] [--tags a,b] [--here] [--replaces <id>]
  samepage list [--kind ...] [--search "words"] [--here] [--all]
  samepage edit <id> [--text "..."] [--kind ...] [--why "..."] [--tags a,b]
  samepage rm <id>                 forget a note (kept in history)
  samepage restore <id>            bring a forgotten note back
  samepage history <id>            see every change to a note
  samepage import [files...] [--yes] [--here]
                                   read rules from CLAUDE.md, AGENTS.md, .cursorrules...
                                   (no files = look in the usual places; without --yes it only shows a preview)
  samepage export [--here] [--json]
  samepage ui [--port 4317]        open a simple page in your browser to see and edit notes

AI helpers
  samepage connect [claude|codex|cursor|gemini|all]      plug Samepage in
  samepage disconnect [claude|codex|cursor|gemini|all]   unplug it

Sharing between computers or with a team
  samepage sync setup <git-url>    use a PRIVATE git repo to share notes
  samepage sync                    pull and push now (also happens on its own)
  samepage sync off                stop sharing (your notes stay on this computer)

Other
  samepage where                   where your notes are saved
  samepage serve                   the plug itself (your AI helpers start this, not you)

  --here   only for the folder you are in right now (default: everywhere)
  kinds    rule = always do, like = taste/style, avoid = never do, decision = choice already made`;

const options = {
  kind: { type: 'string', short: 'k' },
  why: { type: 'string', short: 'w' },
  tags: { type: 'string', short: 't' },
  text: { type: 'string' },
  search: { type: 'string', short: 's' },
  replaces: { type: 'string' },
  port: { type: 'string' },
  here: { type: 'boolean' },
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

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return console.log(HELP);
  if (cmd === '--version' || cmd === '-v') return console.log(VERSION);

  if (cmd === 'serve') return (await import('../src/server.ts')).serve();
  if (cmd === 'connect' || cmd === 'disconnect') {
    console.log(cmd === 'connect' ? 'Plugging Samepage into your AI helpers:' : 'Unplugging Samepage:');
    (await import('../src/connect.ts')).run(cmd, rest);
    if (cmd === 'connect') console.log('\nRestart any AI helper that is already open so it picks up Samepage.');
    return;
  }

  const { values: o, positionals: args } = parseArgs({ args: rest, options, allowPositionals: true });
  let kind: Kind | undefined;
  if (o.kind !== undefined) {
    if (!isKind(o.kind)) throw new Error(`--kind must be one of: ${KINDS.join(', ')}`);
    kind = o.kind;
  }
  const store = openStore();
  const here = o.here ? process.cwd() : undefined;
  const need = (what: string): string => {
    const id = args[0];
    if (!id) throw new Error(`which ${what}? e.g. samepage ${cmd} <id>`);
    return id;
  };

  switch (cmd) {
    case 'add': {
      const { memory, existed, similar, replaced } = store.add({ kind, text: args.join(' '), why: o.why,
        tags: o.tags, project: here, source: 'cli', replaces: o.replaces });
      if (existed) { console.log(`Already saved (id ${memory.id}).`); break; }
      console.log(`Saved ${memory.kind} (id ${memory.id}): ${memory.text}`);
      if (replaced) console.log(`It replaces: ${replaced.text}`);
      const warn = formatSimilar(similar);
      if (warn) console.log(warn.trimStart().replace('Ask the user which one wins. To replace an old one, forget it or save again with "replaces".',
        'If the new one wins: samepage rm <old id>  (or next time: --replaces <old id>)'));
      await shareChange(store);
      break;
    }
    case 'list':
    case 'ls': {
      const rows = store.list({ project: here, kind, query: o.search, inactive: o.all });
      console.log(formatMemories(rows, { heading: false }));
      break;
    }
    case 'export': {
      const rows = store.list({ project: here ?? null });
      console.log(o.json ? JSON.stringify(rows, null, 2) : formatMemories(rows));
      break;
    }
    case 'edit': {
      const m = store.update(need('note'), { text: o.text, kind, why: o.why, tags: o.tags });
      console.log(`Updated (id ${m.id}): ${m.text}`);
      await shareChange(store);
      break;
    }
    case 'rm':
    case 'forget': {
      const m = store.remove(need('note'));
      console.log(`Forgot: ${m.text}  (bring it back with: samepage restore ${m.id})`);
      await shareChange(store);
      break;
    }
    case 'restore': {
      const m = store.restore(need('note'));
      console.log(`Brought back: ${m.text}`);
      await shareChange(store);
      break;
    }
    case 'history': {
      const m = store.get(need('note'));
      if (!m) throw new Error(`no note with id ${args[0]}`);
      console.log(formatHistory(m));
      break;
    }
    case 'import': {
      const { filesToImport, readRules } = await import('../src/importer.ts');
      const files = filesToImport(args);
      if (!files.length) { console.log('No rule files found. Pass one: samepage import path/to/CLAUDE.md'); break; }
      const found = files.flatMap((f) => {
        try { return readRules(f); } catch (e) { console.log(`skip ${f}: ${errorMessage(e)}`); return []; }
      });
      const saved = new Set(store.list({ project: here ?? null }).map((m) => m.text.toLowerCase()));
      const fresh = found.filter((r) => !saved.has(r.text.toLowerCase()));
      console.log(`Looked in:\n${files.map((f) => `  ${f}`).join('\n')}\n`);
      if (!fresh.length) { console.log('Nothing new to import (only list items like "- use tabs" are picked up).'); break; }
      for (const r of fresh) console.log(`  [${r.kind}] ${r.text}`);
      if (!o.yes) { console.log(`\n${fresh.length} notes found. Nothing saved yet. Run again with --yes to save them.`); break; }
      for (const r of fresh) store.add({ ...r, project: here, source: 'import' });
      console.log(`\nSaved ${fresh.length} notes. Fix any wrong kind with: samepage edit <id> --kind like`);
      await shareChange(store);
      break;
    }
    case 'ui': {
      const { startUi } = await import('../src/ui.ts');
      const { url } = await startUi({ port: o.port ? Number(o.port) : 4317 });
      console.log(`Samepage is open at ${url}\nPress Ctrl+C to close it.`);
      break;
    }
    case 'sync': {
      const s = await import('../src/sync.ts');
      if (args[0] === 'setup') {
        const url = args[1];
        if (!url) throw new Error('give a private git repo url: samepage sync setup git@github.com:you/my-samepage.git');
        await s.setupSync(url);
        const r = await s.sync(store);
        console.log(`Sharing is on. Got ${r.pulled.added} new notes${r.pushed ? ', sent yours' : ''}.`);
        console.log('Keep that repo PRIVATE: it holds your notes. On another computer, run the same setup command.');
      } else if (args[0] === 'off') {
        s.turnOffSync();
        console.log('Sharing is off. Your notes are still on this computer.');
      } else {
        const r = await s.sync(store);
        console.log(`Synced. ${r.pulled.added} new and ${r.pulled.changed} changed notes came in${r.pushed ? '; yours were sent' : ''}.`);
      }
      break;
    }
    case 'where':
      console.log(join(samepageHome(), 'samepage.db'));
      break;
    default:
      console.log(`Unknown command "${cmd}".\n\n${HELP}`);
      process.exitCode = 1;
  }
}

main().catch((e: unknown) => { console.error(`samepage: ${errorMessage(e)}`); process.exitCode = 1; });
