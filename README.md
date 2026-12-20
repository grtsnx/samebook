<div align="center">

# Samebook

**One book of your taste that all your AI helpers read.**

![Claude Code](https://img.shields.io/badge/Claude_Code-supported-D97757?style=flat-square)
![Codex](https://img.shields.io/badge/Codex-supported-10A37F?style=flat-square)
![Cursor](https://img.shields.io/badge/Cursor-supported-000000?style=flat-square)
![Gemini](https://img.shields.io/badge/Gemini-supported-4285F4?style=flat-square)
![Bun](https://img.shields.io/badge/runs_on-Bun-fbf0df?style=flat-square&logo=bun&logoColor=black)
![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

<img src="docs/screenshot.png" alt="Samebook in the browser: a sidebar of chapters, and the Design chapter with its rules, likes, things to avoid and decisions" width="820">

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
And when something isn't clear (is this a lasting rule or just for today? which chapter does it
belong in?), the helper asks you a quick question instead of guessing.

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
or with `samebook chapter add`. You can also pin a chapter to a project folder, so your
project-specific notes show up whenever you're working in that project.

## The terminal

Type `samebook` on its own and you get your book at a glance: how many notes, which chapters,
and whether your AI helpers are connected.

The quickest way to save something is to say what kind of note it is:

```bash
samebook avoid "purple gradients" -w "looks generic"
samebook like "soft shadows on cards"
samebook rule "small functions, early returns"
samebook decide "we use Postgres for the database"
```

Samebook picks the chapter from your words, so those land in Design, Design, Coding and Backend.
If nothing fits, it asks you. To choose yourself, add `-p <chapter>`. And if a new note clashes
with an old one, it asks which one your helpers should follow.

Or just type `samebook add` and it walks you through it. It guesses the kind and the chapter
from what you wrote, so most of the time you only press Enter.

You never need to copy an id. `samebook edit` and `samebook rm` show a list you can search
and pick from, and when you do type an id, the first few letters are enough. Forgot something
by mistake? `samebook undo` brings it straight back. And if you mistype a command, it'll
suggest what you probably meant.

```bash
samebook list            # your whole book
samebook list design     # one chapter
samebook find buttons    # search everything
samebook open "build the signup form"   # what an AI helper would get for that task
samebook ui              # the same book, in your browser
```

Want the Tab key to fill in commands, chapter names and notes? Run this once, then open a new
terminal window:

```bash
samebook completion install
```

The browser view (`samebook ui`, the screenshot at the top) is handy for tidying up lots of notes
at once. Press <kbd>⌘K</kbd> to search, and open **What helpers get** to type a task and see exactly
which chapters an AI helper would be handed for it.

<details>
<summary><b>All the commands</b></summary>

<br>

**Notes**

```bash
samebook add [text] [-p chapter] [-k kind] [-w why]   # asks for whatever you leave out
samebook avoid | like | rule | decide <text> [-p chapter]   # picks the chapter if you don't
samebook list [chapter] [--all]          # --all includes forgotten notes
samebook find <words>
samebook edit [id]                       # pick from a list if you leave out the id
samebook rm [id]                         # forget (can be undone)
samebook undo                            # bring back the last note you forgot
samebook restore [id]                    # bring back any forgotten note
samebook history [id]
samebook open [task words]
samebook ui
```

**Chapters**

```bash
samebook chapters
samebook chapter add [name]                       # asks you the rest
samebook chapter add frontend --includes design,coding
samebook chapter include writing design           # opening Writing also opens Design
samebook chapter pin moduos ~/code/moduos         # open it whenever you work there
samebook chapter edit design --always             # open it for every task
samebook chapter rm writing                       # its notes move to General
```

**Everything else**

```bash
samebook starter          # add the ready-made chapters
samebook doctor           # check that it's all connected and working
samebook import           # bring in rules you already wrote elsewhere
samebook backups          # list daily backups
samebook backups restore 2026-12-19
samebook sync setup <private repo>
samebook update
samebook connect all | disconnect all
samebook completion install   # press Tab to fill in commands, chapters and notes
samebook help [command]
```

`--json` on `list` and `chapters` prints data for scripts. Colour turns off on its own when
the output goes to another program, or when `NO_COLOR` is set.

</details>

## Bringing in rules you already have

If you've already written rules in a `CLAUDE.md`, `AGENTS.md` or Cursor rules file, Samebook can
read them in:

```bash
samebook import
```

It finds your rule files, picks out the bullet points, guesses what kind of note each one is,
and shows you the list. You untick anything you don't want, and choose whether each heading
becomes its own chapter. Code examples and anything that looks like a password or key are skipped.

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
Run `samebook undo`. For something forgotten a while ago, `samebook restore` lets you pick it. For bigger accidents there's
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
bun run ui:build # rebuild the browser page after changing ui/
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
| `src/ui.ts` | The small local server behind the browser page |
| `ui/` | The browser page: React, Tailwind and [coss ui](https://coss.com/ui) (Base UI components, added with the shadcn CLI). Built into `ui/dist`, which is committed |
| `src/cli/` | The terminal: colours, layouts and the step-by-step questions |
| `src/types.ts` | Shared types |
| `bin/samebook.ts` | The `samebook` command |

</details>

---

<div align="center">

Made by [grtsnx](https://github.com/grtsnx). MIT license.

</div>
