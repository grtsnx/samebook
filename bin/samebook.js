#!/usr/bin/env node
// The `samebook` command you type in the terminal.
import { parseArgs } from 'node:util';
import { join } from 'node:path';
import { openStore, formatMemories, samebookHome, KINDS } from '../src/store.js';

const HELP = `samebook: one shared memory of your likes, rules and decisions for all your AI helpers

  samebook add "<text>" [--kind rule|like|avoid|decision] [--why "..."] [--tags a,b] [--here]
  samebook list [--kind ...] [--search "words"] [--here]
  samebook edit <id> [--text "..."] [--kind ...] [--why "..."] [--tags a,b]
  samebook rm <id>
  samebook export [--here] [--json]     print everything (for a helper that can't plug in)
  samebook connect [claude|codex|cursor|gemini|all]      plug Samebook into your AI helpers
  samebook disconnect [claude|codex|cursor|gemini|all]   unplug it
  samebook where                        show where your memory is saved
  samebook serve                        run the plug (your AI helpers start this, not you)

  --here   only for the folder you are in right now (default: everywhere)
  kinds    rule = always do, like = taste/style, avoid = never do, decision = choice already made`;

const opts = {
  kind: { type: 'string', short: 'k' },
  why: { type: 'string', short: 'w' },
  tags: { type: 'string', short: 't' },
  text: { type: 'string' },
  search: { type: 'string', short: 's' },
  here: { type: 'boolean' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
};

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return console.log(HELP);

  if (cmd === 'serve') return (await import('../src/server.js')).serve();
  if (cmd === 'connect' || cmd === 'disconnect') {
    console.log(cmd === 'connect' ? 'Plugging Samebook into your AI helpers:' : 'Unplugging Samebook:');
    (await import('../src/connect.js')).run(cmd, rest);
    if (cmd === 'connect') console.log('\nRestart any AI helper that is already open so it picks up Samebook.');
    return;
  }

  const { values: o, positionals: args } = parseArgs({ args: rest, options: opts, allowPositionals: true });
  if (o.kind && !KINDS.includes(o.kind)) throw new Error(`--kind must be one of: ${KINDS.join(', ')}`);
  const store = openStore();
  const here = o.here ? process.cwd() : undefined;

  switch (cmd) {
    case 'add': {
      const text = args.join(' ');
      const { memory, existed } = store.add({ kind: o.kind, text, why: o.why, tags: o.tags, project: here, source: 'cli' });
      console.log(existed ? `Already saved (id ${memory.id}).` : `Saved ${memory.kind} (id ${memory.id}): ${memory.text}`);
      break;
    }
    case 'list':
    case 'ls':
      console.log(formatMemories(store.list({ project: here, kind: o.kind, query: o.search }), { heading: false }));
      break;
    case 'export': {
      const rows = store.list({ project: here ?? null });
      console.log(o.json ? JSON.stringify(rows, null, 2) : formatMemories(rows));
      break;
    }
    case 'edit': {
      const m = store.update(args[0], { text: o.text, kind: o.kind, why: o.why, tags: o.tags });
      console.log(`Updated (id ${m.id}): ${m.text}`);
      break;
    }
    case 'rm':
    case 'forget': {
      const m = store.remove(args[0]);
      console.log(`Forgot: ${m.text}`);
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

main().catch((e) => { console.error(`samebook: ${e.message}`); process.exitCode = 1; });
