<div align="center">

# Samebook

**Tell one AI what you like, and all your AI tools remember it.**

![Claude Code](https://img.shields.io/badge/Claude_Code-supported-D97757?style=flat-square)
![Codex](https://img.shields.io/badge/Codex-supported-10A37F?style=flat-square)
![Cursor](https://img.shields.io/badge/Cursor-supported-000000?style=flat-square)
![Gemini](https://img.shields.io/badge/Gemini-supported-4285F4?style=flat-square)
![Bun](https://img.shields.io/badge/runs_on-Bun-fbf0df?style=flat-square&logo=bun&logoColor=black)
![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

<img src="docs/screenshot.png" alt="Samebook in the browser: a sidebar of chapters, and the Design chapter with its rules, likes, things to avoid and decisions" width="820">

</div>

Samebook is a small book of your likes and rules that lives on your computer. Claude Code, Codex, Cursor and Gemini all read the same copy, so you only explain yourself once.

## Why I made it

I use more than one AI. They're all good, but none of them know what the others have learned about me.

I'd tell Claude "no purple gradients, please". The next day, Cursor would cover a page in them. So I'd explain it again, and again.

Now I say it once.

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

## Set it up

It takes a few minutes. You'll paste some commands into the Terminal, the app on your computer where you type commands.

1. Install [Bun](https://bun.sh), the free tool that runs Samebook. Skip this if you have it.

   ```bash
   curl -fsSL https://bun.sh/install | bash
   ```

2. Close the Terminal and open it again.
3. Install Samebook:

   ```bash
   bun install -g github:grtsnx/samebook
   ```

4. Connect it to the AI tools on your computer:

   ```bash
   samebook connect all
   ```

5. Add a few ready-made chapters to your book:

   ```bash
   samebook starter
   ```

6. Restart any AI tool you had open.

### Check that it worked

- **In any AI tool:** start a new chat and type `samebook check`. It should say that Samebook is connected, and list your guides.
- **In the Terminal:** type the same thing. You'll see a tick next to each tool that's connected.

> [!IMPORTANT]
> **Using Codex?** The next time you open it, it'll ask you to review some new hooks. Hooks are how Samebook hands your rules to Codex, so say yes.

> [!TIP]
> **Using Cursor?** It only lets Samebook in at the start of a chat. To help it remember later on, open **Cursor → Settings → Rules → User Rules** and paste this:
>
> ```text
> Follow my saved rules from Samebook (call samebook_recall with the folder and topic at the start of a task). Save lasting preferences I state with samebook_remember.
> ```

## Use it

Just talk to your AI the way you already do. When you say something you'll want next time too, it gets written down:

- *"Never use purple gradients, they look cheap."*
- *"I like rounded corners and lots of white space. Put that in the design chapter."*
- *"We went with Postgres for the database."*

From then on, all your AI tools can follow it. You don't need to remind them to check the book.

**Changed your mind?** Say so. If the new rule clashes with an old one, your AI asks which one wins.

**Said something unclear?** Your AI should ask you a quick question before saving it.

### The four kinds of notes

| | | |
|---|---|---|
| 🔵 **Rule** | always do this | *Use the brand blue for main buttons* |
| 🟢 **Like** | my taste | *Rounded corners and lots of white space* |
| 🔴 **Avoid** | never do this | *No purple gradients* |
| 🟣 **Decision** | already decided, don't reopen it | *We use Postgres* |

## Chapters

Your AI doesn't need your favourite fonts while it's fixing a database. So the book is split into chapters, and Samebook opens the ones that fit the task.

`samebook starter` gives you these:

| Chapter | Opens when the task is about… |
|---|---|
| **General** | anything. This one is always open |
| **Design** | colours, layout, fonts, buttons, icons |
| **Coding** | code, bugs, errors, tests, functions |
| **Coding + Design** | components, screens, forms, React, CSS |
| **Backend** | APIs, databases, login, servers |
| **Writing** | emails, docs, READMEs, copy |

Here's what opens for a few real requests:

| You ask… | Chapters it gets |
|---|---|
| "make the pricing buttons look nicer" | General, Design |
| "fix the crash in the payment function" | General, Coding |
| "build the signup form component in React" | General, Design, Coding, Coding + Design |
| "add an API endpoint for invoices" | General, Backend, Coding |
| "write the launch email" | General, Writing |

A chapter can contain others. **Coding + Design** opens both Coding and Design, so your AI gets all three.

You can make your own chapter too. Just ask: "save this in a new *Marketing* chapter".

You can also pin a chapter to a project folder, and it'll open whenever you work there.

### Does it slow things down or cost more?

Barely. AI tools charge by how much text they read, so Samebook sends as little as it can.

A small book is sent once, at the start of a chat. A bigger one is sent a chapter at a time, when a task needs it. Nothing is sent twice in the same chat unless it changed.

## Add a guide

A note is one line. A guide is a whole document of rules that someone else wrote and keeps up to date.

[Taste](https://github.com/grtsnx/taste) is one I made. It helps your AI design clean websites and apps:

```bash
samebook connect taste
```

You'll see `Connected Taste` and its version. In your next chat, your AI will know about it and read it when you ask for a design.

- **New versions arrive on their own.** Samebook looks for one each time you start a chat.
- **You can change any rule.** Tell your AI: "Change this in Taste for me: phone headlines should be 34px."
- **Your changes always win.** They're saved in your own book, so a new version won't wipe them out.

```bash
samebook guides             # see what you have, and which version
samebook guides update      # check for new versions now
samebook disconnect taste   # remove it
```

> [!WARNING]
> Your AI follows what a guide says, and that includes new versions. Only connect guides from people you trust.

<details>
<summary><b>Make your own guide</b></summary>

<br>

1. Write your rules in a file, such as `RULES.md`.
2. Next to it, add a file called `guide.json`:

   ```json
   {
     "name": "my-emails",
     "title": "My emails",
     "version": "0.1.0",
     "file": "RULES.md",
     "about": "writing emails to customers"
   }
   ```

   Your AI reads `about` to decide when it needs the guide, so say what the guide is for.
3. Put both files in a GitHub repository.
4. Share the command, with your own names in it:

   ```bash
   samebook connect your-name/your-repo
   ```

When you change your rules, raise the `version` too. People only get your changes when that number changes.

</details>

## Use the Terminal

You don't have to, but it's quick. Type `samebook` on its own to see your book at a glance.

To save something, say what kind of note it is:

```bash
samebook avoid "purple gradients" -w "looks generic"
samebook like "soft shadows on cards"
samebook rule "small functions, early returns"
samebook decide "we use Postgres for the database"
```

Samebook picks the chapter from your words. To choose it yourself, add `-p design`. If you'd rather be asked step by step, type `samebook add`.

To find things again:

```bash
samebook list            # your whole book
samebook list design     # one chapter
samebook find buttons    # search everything
samebook open "build the signup form"   # what your AI would get for that task
```

To change or remove a note, run `samebook edit` or `samebook rm` and pick it from the list. Removed the wrong one? `samebook undo` brings it back.

### Prefer a page to click around in?

Run `samebook ui`. It opens the page you saw at the top, in your browser.

Press <kbd>⌘K</kbd> to search. Open **What helpers get** and type a task to see which chapters your AI would be given.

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
samebook check            # check that it's all connected and working
samebook import           # bring in rules you already wrote elsewhere
samebook backups          # list daily backups
samebook backups restore 2026-12-19
samebook connect <guide>   # add a guide, by name or github-user/repo
samebook guides [update]
samebook disconnect <guide>
samebook sync setup <private repo>
samebook update
samebook connect all | disconnect all
samebook completion install   # press Tab to fill in commands, chapters and notes
samebook help [command]
```

Add `--json` to `list` or `chapters` to get data for scripts. To turn colour off, set `NO_COLOR`.

</details>

## Bring in rules you already have

Maybe you've already written rules in a `CLAUDE.md`, `AGENTS.md` or Cursor rules file. Samebook can read them:

```bash
samebook import
```

It shows you the rules it found, and you untick the ones you don't want. It skips code examples and anything that looks like a password.

## Use it on more than one computer

Your book can travel through a private GitHub repository, which is a folder on GitHub that only you can see.

1. Create an empty **private** repository on GitHub. Call it something like `my-samebook`.
2. On each computer, run this with your own GitHub name:

   ```bash
   samebook sync setup https://github.com/YOUR-NAME/my-samebook.git
   ```

After that, changes travel on their own. To send them right away, run `samebook sync`.

If you change the same note on two computers, the newest change wins. To stop sharing, run `samebook sync off`. Your book stays where it is.

Guides don't travel with your book yet, so connect them on each computer.

> [!WARNING]
> Keep that repository private. It holds everything in your book.

## Your data

Your book is saved in `~/.samebook` on your own computer. It never leaves unless you turn on sharing, and then it only goes to your repository. The AI tools you connect do read your rules, the same way they read your messages.

- **Passwords:** Samebook refuses to save anything that looks like a password or key.
- **Backups:** it keeps a copy of your book for each of the last 14 days you used it.
- **Your settings:** before it changes an AI tool's settings file, it saves a copy next to it. The name ends in `.samebook-backup`.

## If something goes wrong

| What you see | What to do |
|---|---|
| `command not found: samebook` | Close the Terminal and open it again. If that doesn't help, install Bun and Samebook again. |
| Your AI ignores your rules | Run `samebook check`. If something has a cross, run `samebook connect all` and restart that AI tool. |
| Everything has a tick, but it still ignores them | Tell your AI: "check my Samebook". |
| You removed a note by accident | Run `samebook undo`. For an older one, run `samebook restore` and pick it. |
| You lost a lot of notes | Run `samebook backups` to see the dates, then `samebook backups restore <date>`. |

Still stuck? [Open an issue](https://github.com/grtsnx/samebook/issues) and tell me what happened. You can paste what `samebook check` says, but check it for anything private first.

To remove Samebook from your AI tools, run `samebook disconnect all`. Your book stays on your computer in case you change your mind.

## Work on Samebook

<details>
<summary><b>For developers</b></summary>

<br>

Samebook is written in TypeScript and runs on Bun. There's no build step, and your book is a small SQLite database.

To run your own copy, clone this repository and run these inside it:

```bash
bun install
bun run check    # type check and tests
bun link         # use your copy as the samebook command
bun run ui:build # rebuild the browser page after changing ui/
```

AI tools reach the book in two ways:

- **Hooks.** The AI tool runs `samebook hook <app>` when a chat starts, and on every message if it can. The command prints the chapters the task needs. If anything goes wrong, it prints nothing, so it never blocks a chat.
- **An [MCP](https://modelcontextprotocol.io) server.** MCP is a standard way to give an AI new tools. `samebook serve` gives it four:

| Tool | What it does |
|---|---|
| `samebook_recall` | Reads the book |
| `samebook_remember` | Saves a note |
| `samebook_note` | Changes, moves or forgets a note, or shows its history |
| `samebook_pages` | Lists chapters and sets them up |

Keep anything the AI reads short. It's sent in every chat, so each word costs people money.

| File | What's in it |
|---|---|
| `src/store.ts` | The book itself: chapters, notes, deciding what to open, clashes, history, merging |
| `src/hooks.ts` | What the hooks hand to the AI, and remembering what it already sent |
| `src/server.ts` | The MCP server |
| `src/guides.ts` | Guides: connecting them and getting new versions |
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

Made by [Abolade Greatness](https://grtsnx.com). Free to use, under the MIT license.

</div>
