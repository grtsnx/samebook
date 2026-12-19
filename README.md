# Samebook

**One book of your taste, read by all your AI helpers.**

Samebook keeps your **likes, rules and design decisions** in one place for
Claude Code, Codex, Cursor and Gemini. Tell one helper "never use purple gradients"
and every other helper follows it too. No copying .md files between tools.

## Pages

Your book has pages, so the right rules show up for the right task:

| Page | Opens | Example notes |
|---|---|---|
| **General** | in every task | No purple gradients. Always write TypeScript. |
| **Design** | when the task is about design, buttons, colors... | Rounded corners. Soft shadows. Max two fonts. |
| **Backend** | when the task is about APIs or databases | We use Postgres. |
| **moduos** | whenever you work in that project folder | Moduos uses Convex. |

A helper working on "redesign the pricing buttons" opens General and Design.
Backend stays closed, but the helper is told it exists and can open it if needed.

## Setup

Needs [Bun](https://bun.sh) 1.2 or newer.

    bun install -g github:grtsnx/samebook
    samebook connect all

Then restart any AI helper that is open. That's it.

`connect` adds Samebook to each helper's global settings, plus a short reminder in
`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` and `~/.gemini/GEMINI.md` so the helpers
actually check it. Every file it touches gets a `.samebook-backup` copy first.

## How it works

- Your book lives in one small database on your computer: `~/.samebook/samebook.db`.
- `samebook serve` is an MCP server (a "plug"). Each helper starts it and gets these tools:
  `samebook_recall` (open the right pages), `samebook_remember`, `samebook_pages`, `samebook_page`,
  `samebook_update`, `samebook_forget`, `samebook_history`.
- Helpers open the book at the start of each task and save lasting preferences
  when you say them ("always...", "never...", "I prefer...") on the page they belong to.

There are 4 kinds of notes:

| Kind | Means | Example |
|---|---|---|
| `rule` | always do | Use Tailwind, not plain CSS |
| `like` | taste and style | Rounded corners, lots of white space |
| `avoid` | never do | No purple gradients |
| `decision` | a choice already made | We use Convex for the backend |

## Use

    samebook add "No purple gradients" --kind avoid --why "looks generic"     # goes on General
    samebook add "Soft shadows on cards" --page design --kind like             # makes the Design page if needed
    samebook add "Moduos uses Convex" --kind decision --here                   # page pinned to this folder

    samebook pages                                    # list pages
    samebook page add writing --about "Emails, docs and copy"
    samebook page pin moduos ~/code/moduos            # open this page whenever you work there
    samebook page edit design --always                # open it in every task
    samebook page rm writing                          # tear out; its notes move to General

    samebook open --topic "landing page"              # see exactly what a helper would see
    samebook list --page design
    samebook ui                                       # read and edit your book in the browser
    samebook edit <id> --page backend                 # move a note to another page
    samebook rm <id>      /  samebook restore <id>  /  samebook history <id>

### Clashes

If a new note repeats or fights an old one (on any page), Samebook warns you:

    $ samebook add "I love purple gradients" --page design --kind like
    Heads up, this may repeat or clash with:
    - No purple gradients {id: 3f9a1c, page: general} (looks like the opposite!)

AI helpers get the same warning and are told to ask you which one wins.
Use `--replaces <id>` to swap an old note for a new one (the old one stays in history).

### Bring in your existing rules

    samebook import                   # preview: reads CLAUDE.md, AGENTS.md, GEMINI.md, .cursorrules, .cursor/rules
    samebook import --split --yes     # save them, one page per heading
    samebook import rules.md --page design --yes

It picks up list items (`- use tabs`), guesses the kind, and skips code blocks
and anything that looks like a key or password.

### Share between computers or with a team

Make an empty **private** git repo, then on each computer:

    samebook sync setup git@github.com:you/my-samebook.git

After that, changes to pages and notes are shared on their own (`samebook sync` does it right away).
If two people change the same thing, the newest change wins. Forgotten notes and
torn-out pages stay gone everywhere. `samebook sync off` stops sharing.

## Undo everything

    samebook disconnect all

## Develop

Written in TypeScript. Bun runs it directly, so there is no build step.

    bun install
    bun run check     # type check (tsc) + tests
    bun link          # use your local copy as the `samebook` command

    src/types.ts      shared types (pages, notes)
    src/store.ts      the book (SQLite): pages, notes, which pages to open, clashes, history, merge
    src/server.ts     the MCP plug
    src/connect.ts    plugging into Claude Code, Codex, Cursor, Gemini
    src/sync.ts       git sharing
    src/importer.ts   reading old rule files
    src/ui.ts         local web page (src/ui.html holds the page and its JavaScript)
    bin/samebook.ts   the command

MIT license.
