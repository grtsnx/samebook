<div align="center">

# Samebook

**Tell one AI what you like, and all your AI tools remember it.**

![Claude Code](https://img.shields.io/badge/Claude_Code-supported-D97757?style=flat-square)
![Codex](https://img.shields.io/badge/Codex-supported-10A37F?style=flat-square)
![Cursor](https://img.shields.io/badge/Cursor-supported-000000?style=flat-square)
![Gemini](https://img.shields.io/badge/Gemini-supported-4285F4?style=flat-square)
![Antigravity](https://img.shields.io/badge/Antigravity-new-4285F4?style=flat-square)
![Bun](https://img.shields.io/badge/runs_on-Bun-fbf0df?style=flat-square&logo=bun&logoColor=black)
![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

<img src="docs/screenshot.png" alt="The memory map: You in the middle, with chapters around you and a coloured dot for each note" width="820">

</div>

Samebook is a small book of your likes and rules that lives on your computer. Claude Code, Codex, Cursor, Gemini and Antigravity all read the same copy, so you only explain yourself once.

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
    Book --> Antigravity["Antigravity"]

    style Book fill:#fef3c7,stroke:#d97706,color:#000
    style You fill:#dbeafe,stroke:#2563eb,color:#000
```

## Set it up

1. Open the Terminal, the app on your computer where you type commands.
2. Paste this and press Enter:

   ```bash
   curl -fsSL https://grtsnx.com/samebook | sh
   ```

3. Restart any AI tool you had open.

Samebook runs on [Bun](https://bun.sh), a free tool. If you don't have it, the installer asks before it adds it.

It then connects your AI tools and adds a few ready-made chapters. It also asks if you'd like [Taste](https://github.com/grtsnx/taste), my design guide.

<details>
<summary><b>Install it yourself instead</b></summary>

<br>

You need Bun 1.4 or newer.

```bash
bun install -g github:grtsnx/samebook
samebook setup
```

</details>

### Check that it worked

- **In any AI tool:** start a new chat and type `samebook check`. It should say that Samebook is connected, and list your guides.
- **In the Terminal:** type the same thing. An AI tool gets a tick once Samebook has given it your rules and checked its work in a real chat. A new tool has no tick until you've sent it a message.

<img src="docs/terminal/check.png" alt="samebook check: a tick next to Samebook, the book, its backup, each AI tool and the Taste guide" width="640">

If something is wrong, it says what, and offers to fix it.

> [!IMPORTANT]
> **Using Codex?** The next time you open it, it'll ask you to review some new hooks. Hooks are how Samebook hands your rules to Codex, so say yes.

> [!TIP]
> **Using Cursor?** It only lets Samebook in at the start of a chat. To help it remember later on, open **Cursor → Settings → Rules → User Rules** and paste this:
>
> ```text
> Before you do anything, follow my saved rules from Samebook (call samebook_recall with the folder and topic first). Save lasting preferences I state with samebook_remember.
> ```

## Use it

Just talk to your AI the way you already do. When you say something you'll want next time too, it gets written down:

- *"Never use purple gradients, they look cheap."*
- *"I like rounded corners and lots of white space. Put that in the design chapter."*
- *"We went with Postgres for the database."*

From then on, your AI tools are told to check the book before they start anything. You don't need to remind them.

**Changed your mind?** Say so. If the new rule clashes with an old one, your AI asks which one wins.

**Said something unclear?** Your AI should ask you a quick question before saving it.

### The four kinds of notes

| | | |
|---|---|---|
| 🔵 **Rule** | always do this | *Use the brand blue for main buttons* |
| 🟢 **Like** | my taste | *Rounded corners and lots of white space* |
| 🔴 **Avoid** | never do this | *No purple gradients* |
| 🟣 **Decision** | already decided, don't reopen it | *We use Postgres* |

## See your memory map

```bash
samebook memory
```

Inside Samebook, type `/memory`.

It asks where you want to see your map: **here in the terminal** or **in your browser**.

### In the terminal

<img src="docs/terminal/memory.png" alt="The memory map in the terminal: You in the middle, chapters around it, and a dot for each note" width="820">

- **You're in the middle,** with your chapters around you.
- **Each dot is a note.** Move with the arrow keys, and what you're on shows under the map.
- **Press <kbd>Enter</kbd>** on a note to change or forget it.
- **Hollow dots** are things your AI noticed. Nothing follows them until you put them in a chapter.

### In your browser

This is the bigger map you saw at the top. To go straight to it, run:

```bash
samebook ui map
```

Pull anything around and it bounces back. You can keep typing in Samebook while it's open.

## Check your code against your rules

```bash
samebook review
```

Samebook reads what you changed in your project, and asks your AI tool whether any of it breaks your rules.

<img src="docs/terminal/review.png" alt="samebook review: a purple gradient found in Hero.tsx, with the rule it breaks and how to fix it" width="720">

- `samebook review` checks everything you haven't committed yet.
- `samebook review --staged` checks only what's ready to commit.
- `samebook review main` checks everything since the `main` branch.

It never changes your code. It can miss things, so still read your code yourself.

> [!NOTE]
> Your changes go to the AI tool you're signed in to, like Claude Code or Codex. Lines that look like a password or key are hidden first, and `.env` files are left out.

**Want it to check before every commit?** On a Mac or Linux, run this once in your project:

```bash
echo 'samebook review --staged' >> .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
```

A commit that breaks a rule is stopped, and so is one Samebook couldn't check. To commit anyway, use `git commit --no-verify`.

## See what your AI noticed

You don't always say your rules out loud. When an AI tool notices one, such as the same correction twice, it saves it in a chapter called **Learning**.

Nothing in Learning is followed until you say so. To go through it:

```bash
samebook learning
```

<img src="docs/terminal/learning.png" alt="One thing in Learning, with the choices: put it in Design, choose another chapter, forget it, or decide later" width="640">

Samebook suggests the chapter. If you say "That's not me", it won't come up again.

## Chapters

Your AI doesn't need your favourite fonts while it's fixing a database. So the book is split into chapters, and Samebook opens the ones that fit the task.

`samebook setup` gives you these:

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

### Agent skills

A skill is a set of instructions you install for an AI tool. Yours are probably spread over several tools.

Samebook lists them all in one chapter, **Agent skills**. Now Codex can find a skill you installed for Claude.

```bash
samebook skills          # every skill on this computer
samebook skills deploy   # the ones about something
```

New skills show up on their own. Nothing is copied, so your backups don't include them.

Every AI tool you've connected can use every skill. If one fits what you just asked for, Samebook points your AI to it.

### What if your AI forgets in a long chat?

It happens. Your rules are read at the start, then hours of work pile up on top of them.

So Samebook brings them back:

- **When you send a message** in a chat that has grown long, your rules go with it.
- **Before your AI changes something,** if your rules are far behind, Samebook hands them over again. In Claude Code, Codex and Antigravity the step carries on. In Gemini and Cursor, Samebook has to hold that one step first.
- **When a helper joins in.** Some AI tools start other agents to help. Those get your rules too.

You may see "Samebook held this step" now and then, sometimes marked as an error. In Claude Code and Codex, that only happens when your AI still has to read a guide you added. That's it working, and you don't have to do anything.

### What if your AI breaks a rule anyway?

Reading a rule isn't the same as following it. So when your AI finishes, a second AI checks the work against your rules. If it breaks one, your AI has to fix it. This is called strict mode, and it's on from the start.

- **You'll still see the first answer.** The corrected one comes right after it. Read the last one.
- **It tries twice.** If a rule may still be broken after that, you're told which one.
- **It isn't perfect.** The second AI can miss a broken rule, or send back good work.
- **It works in Claude Code, Codex, Gemini, Cursor and Antigravity.** Codex asks you to approve Samebook's hooks first. Type `/hooks` inside Codex. `samebook check` tells you if it's still waiting for you.
- **Antigravity is new here.** It passes our tests, but it hasn't been used in a real chat yet. `samebook check` gives it a tick once it has worked in one.
- **The tool you're in does the check.** If it can't, because it isn't signed in or it's Antigravity, Samebook asks another AI tool on your computer. That tool then gets to read that piece of the chat. Lines that look like a password or key are hidden.

"Keep it short" means different things to different people. To have the words counted, put a limit on the rule:

```bash
samebook edit <id> --tags max-words:150
```

Don't want it? Turn it off with `samebook strict off`, and back on with `samebook strict on`.

### Does it slow things down or cost more?

Yes, a little. After each answer, the second AI needs about 5 to 10 seconds, and that uses some of your plan with that tool. If you pay per use, like with an OpenAI key in Codex, it adds to your bill. `samebook strict off` stops that.

Handing over your rules costs very little. AI tools charge by how much text they read, so Samebook sends as little as it can.

A small book is sent once, at the start of a chat. A bigger one is sent a chapter at a time, when a task needs it. In a short chat, nothing is sent twice unless it changed. In a long one, your rules are sent again from time to time so they aren't forgotten.

## Add a guide

A note is one line. A guide is a whole page of rules that someone else wrote and keeps up to date. It sits inside a chapter.

[Taste](https://github.com/grtsnx/taste) is one I made. It's a page in your Design chapter, and helps your AI design clean websites and apps:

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

Anyone can make one, for themselves or for everyone:

```bash
samebook guides new "My emails" -p writing --about "writing emails to customers"
```

- You get a folder with two files. Write your rules in `RULES.md`.
- Your AI tools can read it right away.
- `--about` tells them when they need it.

To share it, put the folder on GitHub. Other people run this, with your names in it:

```bash
samebook connect your-name/your-repo
```

When you change your rules, raise the `version` in `guide.json` too. People only get your changes when that number changes.

</details>

## Use the Terminal

You don't have to, but it's quick. Type `samebook` and it fills the window:

<img src="docs/terminal/home.png" alt="The Samebook home screen: an open book with one coloured line per note, then your notes, AI tools, guides, skills and what is waiting in Learning" width="640">

Each coloured line in the book is one of your notes, up to the newest 12. Press <kbd>Ctrl</kbd> + <kbd>C</kbd> to leave, and your terminal is back as it was.

### Just type it

Say it the way you'd say it to a friend:

<img src="docs/terminal/just-type.png" alt="Typing: stop using purple gradients, and i like big round buttons. Samebook sorts it into one thing to avoid and one like, both in Design, and asks before saving" width="640">

- An AI tool you're signed in to works out the kind and the chapter.
- You see the answer first. Nothing is saved until you say yes.
- You can ask too, like "what do I have about buttons?"

It uses Claude Code, Codex, Gemini or Cursor, whichever it finds first. What you type goes to that AI, and counts towards your plan with them.

### Or use a command

Type `/` to see the commands, or `/all` for every one. These work without an AI.

<img src="docs/terminal/commands.png" alt="The list of commands that opens when you type a slash" width="640">

You can also run any of them without opening Samebook first. Put `samebook` in front instead of `/`:

```bash
samebook avoid "purple gradients" -w "looks generic"
samebook like "soft shadows on cards"
samebook rule "small functions, early returns"
samebook decide "we use Postgres for the database"
```

Samebook picks the chapter from your words. To choose it yourself, add `-p design`.

To find things again:

```bash
samebook list            # your whole book
samebook list design     # one chapter
samebook find buttons    # search everything
samebook open "build the signup form"   # what your AI would get for that task
```

To change or remove a note, run `samebook edit` or `samebook rm` and pick it from the list. Removed the wrong one? `samebook undo` brings it back.

### Prefer a page to click around in?

Run `samebook ui`. It opens your book in the browser, and you can keep using Samebook in the terminal.

<img src="docs/chapter.png" alt="The Design chapter in the browser, with its rules, likes and things to avoid" width="820">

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
samebook history [id]
samebook open [task words]
samebook ui [map]                        # your book, or its map, in the browser
samebook memory                          # everything your AI tools know, as a map
samebook review [branch] [--staged]      # check your code changes against your rules
samebook learning                        # sort what your AI tools noticed
samebook skills [words]                  # agent skills on this computer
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

**Keep and share**

```bash
samebook backup [folder | private git repo]
samebook backup auto [hourly | daily | weekly | monthly | off]
samebook restore [backup | date | note id]
samebook import [backup | rule files]
samebook share [chapters]
samebook link <file | github-user/repo>
samebook backups          # list the daily copies
samebook sync             # send and get changes right now
samebook sync off
```

**Setup and care**

```bash
samebook setup            # start here
samebook check            # check that it's all connected and working
samebook update           # get the newest Samebook and guides
samebook connect <guide>  # add a guide, by name or github-user/repo
samebook disconnect <guide>
samebook guides [update | new <name>]
samebook connect all | disconnect all
samebook starter          # add the ready-made chapters
samebook completion install   # press Tab to fill in commands, chapters and notes
samebook help [command]
```

Add `--json` to `list` or `chapters` to get data for scripts. To turn colour off, set `NO_COLOR`.

</details>

## Back up your book

```bash
samebook backup
```

It asks where to save, then remembers your answer. You can also say where yourself:

```bash
samebook backup /Volumes/MyUSB      # a USB stick, iCloud Drive, or any folder
samebook backup you/my-samebook     # a private GitHub repository
```

- **A folder** gets a new file each time. Your older backups stay there.
- **A private GitHub repository** updates itself after every change.

Each backup comes with an `IMPORT.md`. It tells you how to bring your book back, step by step.

### Let it back up by itself

```bash
samebook backup auto
```

Pick every hour, day, week or month. If you'd rather do it yourself, pick "Never. Only when I ask".

- It happens while you use Samebook or an AI tool that's connected to it.
- If your book hasn't changed, it doesn't make another copy.
- If it can't save, for example because your USB stick isn't plugged in, `samebook check` tells you.

## Bring your book back

```bash
samebook restore
```

Pick a backup from the list. On a new computer, install Samebook and point to your backup:

```bash
samebook restore /Volumes/MyUSB
```

Restoring replaces the book you have, so it asks first. It also saves a copy of your current book, and tells you how to go back to it.

Guides aren't in the backup yet, so connect them again on a new computer.

## Use it on more than one computer

1. Create an empty **private** repository on GitHub. Only you can see what's in it.
2. On each computer, run this with your own GitHub name:

   ```bash
   samebook backup YOUR-NAME/my-samebook
   ```

Your computers now stay in step on their own. If you change the same note on two of them, the newest change wins.

To stop, run `samebook sync off`. Your book stays where it is.

> [!WARNING]
> Keep that repository private. It holds everything in your book.

## Add rules you already have

```bash
samebook import
```

- **Rules files:** it looks for `CLAUDE.md`, `AGENTS.md` and Cursor rules. You untick what you don't want.
- **A backup:** add its file name, and its notes join the ones you have. Nothing is taken away.

## Copy from someone else's Samebook

Your book is private, so nobody can copy from it unless you share something.

**To share,** pick the chapters:

```bash
samebook share design
```

You'll get a file called `samebook-design.json`. It only has the notes from that chapter. Read it, then send it to them or put it in a GitHub repository.

**To copy,** use the file or the repository:

```bash
samebook link samebook-design.json
samebook link ada/rules
```

<img src="docs/terminal/link.png" alt="Choosing which of five shared notes to copy" width="640">

You see every note first, and pick the ones you want. It's a copy, so their later changes won't reach you.

## Get new versions of Samebook

```bash
samebook update
```

It gets the newest Samebook and the newest version of your guides. `samebook check` tells you when there's a new one.

## Your data

Your book is saved in `~/.samebook` on your own computer. It only leaves when you back it up or share a chapter, and it only goes where you say. The AI tools you connect do read your rules, the same way they read your messages.

- **Passwords:** Samebook refuses to save anything that looks like a password or key.
- **Backups:** it keeps a copy of your book for each of the last 14 days you used it.
- **Your settings:** before it changes an AI tool's settings file, it saves a copy next to it. The name ends in `.samebook-backup`.

## If something goes wrong

| What you see | What to do |
|---|---|
| `command not found: samebook` | Close the Terminal and open it again. If that doesn't help, run the install command again. |
| Your AI ignores your rules | Run `samebook check`. If something has a yellow `!`, let it fix that, then restart the AI tool. |
| Everything has a tick, but it still ignores them | Tell your AI: "check my Samebook". |
| You removed a note by accident | Run `samebook undo`. For an older one, run `samebook restore` and pick it. |
| You lost a lot of notes | Run `samebook restore` and pick a day. |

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

- **Hooks.** The AI tool runs `samebook hook <app>` when a chat starts, on every message if it can, before a tool that changes something, and when the AI is done. The command prints the chapters the task needs. If the rules are far back in the chat, it passes them on again: next to the step in Claude Code, Codex and Antigravity, or by holding that one step in Gemini and Cursor. A guide that still has to be read holds a step in every app but Antigravity. When the AI is done, it checks the work and sends it back if it breaks a rule, twice at most. If anything goes wrong, the chat simply goes on.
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
| `src/hooks.ts` | What the hooks hand to the AI, and remembering what it already sent, and when to send it again |
| `src/proof.ts` | Proof that Samebook worked in each AI tool, for `samebook check` |
| `scripts/test-real.ts` | `bun run test:real`: starts a real chat in each AI tool and checks that it followed a rule |
| `src/server.ts` | The MCP server |
| `src/review.ts` | `samebook review`: reading code changes and checking them against your rules |
| `src/ai.ts` | Asking the AI tools on this computer a question |
| `src/guides.ts` | Guides: connecting them and getting new versions |
| `src/connect.ts` | Connecting to Claude Code, Codex, Cursor, Gemini and Antigravity |
| `src/antigravity.ts` | Turning what Antigravity's hooks say into what Samebook expects, and back |
| `src/skills.ts` | The Agent skills chapter: finding what's installed |
| `src/starter.ts` | The ready-made chapters |
| `src/backup.ts` | Backups: saving them, finding them and putting them back |
| `src/auto-backup.ts` | Backups that run by themselves |
| `src/import-guide.ts` | The `IMPORT.md` that comes with each backup |
| `src/share.ts` | Sharing chapters, and copying what someone shared |
| `src/sync.ts` | Keeping computers in step through git |
| `src/importer.ts` | Reading existing rule files |
| `src/ui.ts` | The small local server behind the browser page |
| `install.sh` | The installer, which asks before it adds Bun |
| `ui/` | The browser page: React, Tailwind and [coss ui](https://coss.com/ui) (Base UI components, added with the shadcn CLI). Built into `ui/dist`, which is committed |
| `ui/src/lib/memory-map.ts` | The memory map: where everything sits, and the springs that make it bounce |
| `src/cli/` | The terminal: colours, layouts, the full-window prompt, the memory map, and asking an AI to sort what you type |
| `src/types.ts` | Shared types |
| `bin/samebook.ts` | The `samebook` command |

</details>

---

<div align="center">

Made by [Abolade Greatness](https://grtsnx.com). Free to use, under the MIT license.

</div>
