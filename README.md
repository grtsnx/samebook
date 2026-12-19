# Samebook

One shared memory of your **likes, rules and design decisions** for all your AI helpers
(Claude Code, Codex, Cursor, Gemini). Tell one helper "never use purple gradients" and
every other helper follows it too. You don't copy any .md files between them.

## How it works

- Your memories live in one small database at `~/.samebook/samebook.db`.
- `samebook serve` is an MCP server (a "plug"). Each AI helper starts it and gets 4 tools:
  `samebook_recall`, `samebook_remember`, `samebook_update`, `samebook_forget`.
- The plug tells helpers to recall your rules at the start of each task, and to save
  lasting preferences when you say them ("always…", "never…", "I prefer…").

## Setup

    npm install -g --allow-git=all github:grtsnx/samebook
    samebook connect all

(`--allow-git=all` is needed on npm 12+, which blocks installs from git by default.
On older npm you can leave it out.)      # plugs into Claude Code, Codex, Cursor, Gemini (backs up their settings)

## Use

    samebook add "Use Tailwind, not plain CSS" --kind rule --tags ui
    samebook add "Rounded corners, lots of white space" --kind like
    samebook add "No purple gradients" --kind avoid --why "looks generic"
    samebook add "We use Convex for the backend" --kind decision --here   # only this folder
    samebook list
    samebook edit <id> --text "..."
    samebook rm <id>
    samebook export > rules.md   # for a helper that can't plug in

Kinds: `rule` (always do), `like` (taste), `avoid` (never do), `decision` (choice already made).

## Undo

    samebook disconnect all

Each settings file also has a `.samebook-backup` copy next to it.
Needs Node 22.13 or newer.
