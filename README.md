<div align="center">

# Samebook

**One book of your taste that all your AI helpers read.**

![Claude Code](https://img.shields.io/badge/Claude_Code-supported-D97757?style=flat-square)
![Codex](https://img.shields.io/badge/Codex-supported-10A37F?style=flat-square)
![Cursor](https://img.shields.io/badge/Cursor-supported-000000?style=flat-square)
![Gemini](https://img.shields.io/badge/Gemini-supported-4285F4?style=flat-square)
![Bun](https://img.shields.io/badge/runs_on-Bun-fbf0df?style=flat-square&logo=bun&logoColor=black)
![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

<img src="docs/screenshot.png" alt="Samebook open in a browser, showing the Design chapter with its rules, likes, things to avoid and decisions" width="820">

</div>

## Why this exists

I use more than one AI helper. Claude Code for some things, Cursor for others, Codex now and then.
They're all good, but none of them know what the others have learned about me.

So I'd tell Claude "no purple gradients, please", and the next day Cursor would cover a page in them.
I'd explain how I like my code written, then explain it again somewhere else. And again.

Samebook is my fix. It's a small book that lives on your computer, and every AI helper reads from
the same copy. Tell one of them something once, and the rest already know it.

```mermaid
flowchart LR
    You(["You"]) -- "no purple gradients, please" --> Claude["Claude Code"]
    Claude -- writes it down --> Book[("Samebook")]
    Book --> Cursor["Cursor"]
    Book --> Codex["Codex"]
    Book --> Gemini["Gemini"]

    style Book fill:#fef3c7,stroke:#d97706,color:#000
    style You fill:#dbeafe,stroke:#2563eb,color:#000
```

## Getting started

You'll need [Bun](https://bun.sh), a free tool that runs Samebook. If you don't have it yet,
paste this into the Terminal, then close and reopen the Terminal:

```bash
curl -fsSL https://bun.sh/install | bash
```

Then install Samebook and connect it to your AI helpers:

```bash
bun install -g github:grtsnx/samebook
samebook connect all
samebook starter
```

`connect` finds Claude Code, Codex, Cursor and Gemini on your computer and plugs Samebook into
each one. `starter` gives your book a few useful chapters to begin with (more on those below).

Restart any AI helper you had open, and you're done. If you want to double-check, run
`samebook doctor` and look for a row of ticks.

> [!IMPORTANT]
> **Codex users:** the first time you open Codex afterwards, it'll ask you to review some new hooks.
> Say yes. Codex asks this for every new hook, and it's a good habit.

> [!TIP]
> **Cursor users:** Cursor only lets Samebook in at the start of a chat, not on every message.
> To make up for that, paste this into **Cursor → Settings → Rules → User Rules**:
>
> `Follow my saved rules from Samebook (call samebook_recall with the folder and topic at the start of a task). Save lasting preferences I state with samebook_remember.`

## Using it

Mostly, you don't. You just talk to your AI helpers the way you already do.
When you say something you'll want next time too, it gets written down:

- *"Never use purple gradients, they look cheap."*
- *"I like rounded corners and lots of white space. Put that on the design page."*
- *"We went with Postgres for the database."*

From then on, every helper follows it. If you change your mind later ("actually, purple is fine"),
the helper will notice that it clashes with what you said before, and ask you which one wins.

You also don't need to remind anyone to check the book. Samebook hooks into each app, so the
app hands the right parts of the book to the AI before it starts thinking. That takes about
a twentieth of a second, and it never sends the same thing twice in one chat unless it changed.

It's also careful with tokens, since those cost you money and room in the AI's memory.
A small book (a few dozen notes) is sent once, in full, at the start of a chat, and after that
most messages cost nothing. Bigger books are sent a chapter at a time, only when a task needs
that chapter. In practice, a chat starts with well under a thousand tokens of Samebook in it.

### Four kinds of notes

Each note is one of these. The colours match the app.

| | | |
|---|---|---|
| 🔵 **Rule** | always do this | *Use the brand blue for main buttons* |
| 🟢 **Like** | my taste | *Rounded corners and lots of white space* |
| 🔴 **Avoid** | never do this | *No purple gradients* |
| 🟣 **Decision** | already decided, don't reopen it | *We use Postgres* |

## Chapters

A book with everything on one page gets noisy fast. Your AI helper doesn't need your font
preferences while it's fixing a database bug. So Samebook splits the book into chapters,
and only opens the ones a task actually needs.

`samebook starter` sets you up with these:

| Chapter | Opens when the task is about… |
|---|---|
| **General** | anything. This one is always open |
| **Design** | colours, layout, fonts, buttons, icons |
| **Coding** | code, bugs, errors, tests, functions |
| **Coding + Design** | components, screens, forms, React, CSS |
| **Backend** | APIs, databases, login, servers |
| **Writing** | emails, docs, READMEs, copy |

A chapter can also contain other chapters. **Coding + Design** includes both Design and Coding,
so when it opens, you get all three together. And when a task touches both design *and* code,
it opens on its own, even if you never mentioned it.

Here's what actually opens for a few real requests:

| You ask… | Chapters it gets |
|---|---|
| "make the pricing buttons look nicer" | General, Design |
| "fix the crash in the payment function" | General, Coding |
| "build the signup form component in React" | General, Design, Coding, Coding + Design |
| "add an API endpoint for invoices" | General, Backend, Coding |
| "write the launch email" | General, Writing |

Closed chapters aren't hidden, by the way. The AI is told they exist and can open one if it
decides it needs it.

You can make your own chapters too, either by asking ("save this on a new *Marketing* page")
or with `samebook page add`. You can also pin a chapter to a project folder, so your
project-specific notes show up whenever you're working in that project.

## Seeing your book

```bash
samebook ui
```

This opens the page in the screenshot above, in your browser. You can read, add, change and
delete notes there, and move them between chapters. It runs only on your computer.

If you prefer the terminal, `samebook open --topic "landing page"` shows exactly what an AI
helper would get for that task.

<details>
<summary><b>All the terminal commands</b></summary>

<br>

**Notes**

```bash
samebook add "No purple gradients" --kind avoid --why "looks generic"
samebook add "Soft shadows on cards" --page design --kind like
samebook add "Uses Convex" --kind decision --here    # the chapter pinned to this folder
samebook list                                        # everything
samebook list --page design                          # one chapter
samebook edit <id> --text "new wording"
samebook edit <id> --page backend                    # move it
samebook rm <id>                                     # forget it (can be undone)
samebook restore <id>                                # bring it back
samebook history <id>                                # every change, and who made it
```

The `<id>` is the short code shown next to each note, like `3f9a1c`.

**Chapters**

```bash
samebook pages
samebook page add writing --about "Emails, docs and copy"
samebook page add frontend --includes design,coding
samebook page include writing design     # opening Writing also opens Design
samebook page pin moduos ~/code/moduos   # open it whenever you work in that folder
samebook page edit design --always       # open it for every task
samebook page rm writing                 # its notes move to General
```

**Everything else**

```bash
samebook starter          # add the ready-made chapters
samebook doctor           # check that it's all connected and working
samebook ui               # open the book in your browser
samebook backups          # list daily backups
samebook backups restore 2026-12-19
samebook update           # get the latest version
samebook disconnect all   # unplug from every AI helper
samebook help
```

</details>

## Bringing in rules you already have

If you've already written rules in a `CLAUDE.md`, `AGENTS.md` or Cursor rules file, Samebook can
read them in:

```bash
samebook import                  # shows what it found, saves nothing yet
samebook import --split --yes    # saves them, one chapter per heading
```

It picks up bullet points, makes a reasonable guess at what kind of note each one is, and
skips code examples and anything that looks like a password or key.

## Using it on more than one computer

<details>
<summary><b>How to share your book between computers, or with a team</b></summary>

<br>

Create an empty **private** repository on GitHub (call it something like `my-samebook`).
Then on each computer, run:

```bash
samebook sync setup https://github.com/YOUR-NAME/my-samebook.git
```

After that, changes travel between computers on their own. Run `samebook sync` if you want
it to happen right away. If two people change the same note, the most recent change wins,
and anything you forget on one computer is forgotten on the others too.

`samebook sync off` stops sharing. Your book stays where it is.

> [!WARNING]
> Keep that repository private. It holds everything in your book.

</details>

## Your data

Your book lives in `~/.samebook` on your own computer. Nothing leaves it unless you turn on
sharing, and then it only goes to a repository you own.

A few other things worth knowing:

- Samebook won't save anything that looks like a password, API key or token, even if an AI
  tries to.
- It keeps a backup of your book every day, for the last 14 days. If something goes badly wrong,
  `samebook backups restore <date>` puts it back.
- Before it changes any of your AI helpers' settings files, it saves a copy next to them
  (ending in `.samebook-backup`).

To remove it from all your AI helpers, run `samebook disconnect all`. Your book stays on
disk in case you change your mind.

## Questions people ask

**Do I need to know how to code?**
No. After the three install commands you just talk to your AI helpers like normal.

**Does it cost anything?**
No. It's free and open source.

**Does it need the internet?**
Only if you turn on sharing between computers. Everything else runs locally.

**What if an AI helper still ignores something?**
Run `samebook doctor` first. If everything shows a tick, tell the helper to "check my Samebook".
Each app also gets a short reminder in its instructions file as a backup.

**I deleted something by accident.**
Run `samebook list --all` to find it, then `samebook restore <id>`. For bigger accidents there's
`samebook backups restore <date>`.

## How it's built

<details>
<summary><b>For developers</b></summary>

<br>

Samebook is written in TypeScript and runs on Bun, with no build step. Your book is a small
SQLite database. AI helpers get to it in two ways:

- **Hooks.** Each app runs `samebook hook <app>` when a chat starts (and, where the app allows it,
  on every message). It prints the chapters the task needs, in that app's format. It never blocks a
  chat: if anything goes wrong, it prints nothing.
- **An [MCP](https://modelcontextprotocol.io) server** (`samebook serve`), which gives helpers four tools:
  `samebook_recall` (read), `samebook_remember` (save), `samebook_note` (change, move, forget or
  show the history of a note) and `samebook_pages` (list or set up chapters).

Everything the AI reads is kept short on purpose. The text uses a compact one-line-per-note format,
leaves out note ids unless the AI asked for them, and lists closed chapters by name only.

```bash
bun install
bun run check    # type check and tests
bun link         # use your local copy as the samebook command
```

| File | What's in it |
|---|---|
| `src/store.ts` | The book itself: chapters, notes, deciding what to open, clashes, history, merging |
| `src/hooks.ts` | What the hooks hand to the AI, and remembering what it already sent |
| `src/server.ts` | The MCP server |
| `src/connect.ts` | Connecting to Claude Code, Codex, Cursor and Gemini |
| `src/starter.ts` | The ready-made chapters |
| `src/sync.ts` | Sharing through git |
| `src/importer.ts` | Reading existing rule files |
| `src/ui.ts`, `src/ui.html` | The browser page |
| `src/types.ts` | Shared types |
| `bin/samebook.ts` | The `samebook` command |

</details>

---

<div align="center">

Made by [grtsnx](https://github.com/grtsnx). MIT license.

</div>
