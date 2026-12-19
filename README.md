# Samepage

**Get all your AI helpers on the same page.**

Samepage is one shared notebook of your **likes, rules and design decisions** for
Claude Code, Codex, Cursor and Gemini. Tell one helper "never use purple gradients"
and every other helper follows it too. No copying .md files between tools.

## Setup

Needs [Bun](https://bun.sh) 1.2 or newer.

    bun install -g github:grtsnx/samepage
    samepage connect all

Then restart any AI helper that is open. That's it.

`connect` adds Samepage to each helper's global settings, plus a short reminder in
`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` and `~/.gemini/GEMINI.md` so the helpers
actually check it. Every file it touches gets a `.samepage-backup` copy first.

## How it works

- Your notes live in one small database on your computer: `~/.samepage/samepage.db`.
- `samepage serve` is an MCP server (a "plug"). Each helper starts it and gets 5 tools:
  `samepage_recall`, `samepage_remember`, `samepage_update`, `samepage_forget`, `samepage_history`.
- Helpers read your notes at the start of each task, and save lasting preferences
  when you say them ("always...", "never...", "I prefer...").

There are 4 kinds of notes:

| Kind | Means | Example |
|---|---|---|
| `rule` | always do | Use Tailwind, not plain CSS |
| `like` | taste and style | Rounded corners, lots of white space |
| `avoid` | never do | No purple gradients |
| `decision` | a choice already made | We use Convex for the backend |

## Use

    samepage add "No purple gradients" --kind avoid --why "looks generic"
    samepage add "We use Convex" --kind decision --here     # only in this folder
    samepage list
    samepage ui                                             # see and edit in your browser
    samepage edit <id> --text "..."
    samepage rm <id>              # forget (kept in history)
    samepage restore <id>         # bring it back
    samepage history <id>         # every change, and which helper made it

### Clashes

If a new note repeats or fights an old one, Samepage warns you:

    $ samepage add "I love purple gradients" --kind like
    Heads up, this may repeat or clash with:
    - No purple gradients {id: 3f9a1c} (looks like the opposite!)

AI helpers get the same warning and are told to ask you which one wins.
Use `--replaces <id>` to swap an old note for a new one (the old one stays in history).

### Bring in your existing rules

    samepage import               # preview: reads CLAUDE.md, AGENTS.md, GEMINI.md, .cursorrules, .cursor/rules
    samepage import --yes         # save them
    samepage import path/to/rules.md --yes

It picks up list items (`- use tabs`), guesses the kind, and skips code blocks
and anything that looks like a key or password.

### Share between computers or with a team

Make an empty **private** git repo, then on each computer:

    samepage sync setup git@github.com:you/my-samepage-notes.git

After that, changes are shared on their own (and `samepage sync` does it right away).
If two people change the same note, the newest change wins. Forgotten notes stay
forgotten everywhere. `samepage sync off` stops sharing.

## Undo everything

    samepage disconnect all

## Develop

Written in TypeScript. Bun runs it directly, so there is no build step.

    bun install
    bun run check     # type check (tsc) + tests
    bun link          # use your local copy as the `samepage` command

    src/types.ts      shared types
    src/store.ts      the notebook (SQLite), clashes, history, merge
    src/server.ts     the MCP plug
    src/connect.ts    plugging into Claude Code, Codex, Cursor, Gemini
    src/sync.ts       git sharing
    src/importer.ts   reading old rule files
    src/ui.ts         local web page (src/ui.html holds the page and its JavaScript)
    bin/samepage.ts   the command

MIT license.
