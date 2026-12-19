<div align="center">

# 📖 Samebook

### One book of your taste, read by all your AI helpers.

Tell one AI helper what you like **once**, and every other helper remembers it too.

![Works with Claude Code](https://img.shields.io/badge/Claude_Code-works-D97757?style=for-the-badge)
![Works with Codex](https://img.shields.io/badge/Codex-works-10A37F?style=for-the-badge)
![Works with Cursor](https://img.shields.io/badge/Cursor-works-000000?style=for-the-badge)
![Works with Gemini](https://img.shields.io/badge/Gemini-works-4285F4?style=for-the-badge)

![Runs on Bun](https://img.shields.io/badge/runs_on-Bun-fbf0df?logo=bun&logoColor=black)
![TypeScript](https://img.shields.io/badge/written_in-TypeScript-3178C6?logo=typescript&logoColor=white)
![Free](https://img.shields.io/badge/price-free-2ea44f)
![MIT license](https://img.shields.io/badge/license-MIT-blue)

<img src="docs/screenshot.png" alt="The Samebook page in a browser, showing the Design page with its rules, likes, things to avoid and decisions" width="820">

</div>

---

## 🤔 What is this?

If you use more than one AI helper (like **Claude Code**, **Codex**, **Cursor** or **Gemini**),
you know this problem:

> 😩 You tell Claude *"please, no purple gradients"*.
> The next day Cursor puts purple gradients everywhere.
> So you say it again. And again. To every helper.

**Samebook fixes that.** It's a small book that lives on your computer.
Every AI helper gets the right pages of it **automatically** before it starts working,
and writes in it when you tell it something new.

```mermaid
flowchart LR
    You(["🙂 You"]) -- "No purple gradients, please" --> Claude["Claude Code"]
    Claude -- writes it down --> Book[("📖 Samebook")]
    Book -- reads it --> Cursor["Cursor"]
    Book -- reads it --> Codex["Codex"]
    Book -- reads it --> Gemini["Gemini"]

    style Book fill:#fef3c7,stroke:#d97706,color:#000
    style You fill:#dbeafe,stroke:#2563eb,color:#000
```

Say it once. Every helper follows it. ✅

---

## 🚀 Get started (2 minutes)

### Step 1: Install Bun (skip this if you have it)

Bun is the free tool that runs Samebook. Open the **Terminal** app and paste this:

```bash
curl -fsSL https://bun.sh/install | bash
```

Then close the Terminal and open it again.

### Step 2: Install Samebook and plug it into your AI helpers

```bash
bun install -g github:grtsnx/samebook
samebook connect all
```

### Step 3: Add the ready-made chapters (recommended)

```bash
samebook starter
```

This gives your book chapters for **Design**, **Coding**, **Coding + Design**, **Backend** and **Writing** (see [Chapters](#-chapters-the-right-rules-for-the-right-job) below).

### Step 4: Restart your AI helpers

Close and reopen Claude Code, Codex, Cursor or Gemini. **That's it.** 🎉

Not sure it worked? Run `samebook doctor`. Everything should have a ✓.

> [!IMPORTANT]
> **Using Codex?** The first time you open it, Codex asks you to **review new hooks**. Say yes.
> (You can also type `/hooks` inside Codex.) This is a safety step Codex does for every new hook.

> [!TIP]
> **Using Cursor?** For best results, open **Cursor → Settings → Rules → User Rules** and paste:
>
> `At the start of every task, call samebook_recall (with the folder and what the task is about) and follow it. Save lasting preferences with samebook_remember.`

---

## 💬 How do I use it?

**Just talk to your AI helper like normal.** When you say something you always want, it gets saved:

| You say to any helper… | What happens |
|---|---|
| *"Never use purple gradients, they look cheap."* | Saved. Every helper avoids purple gradients from now on. |
| *"I like rounded corners and lots of white space. Save that on the design page."* | Saved on your **Design** page. |
| *"We decided to use Postgres for the database."* | Saved as a decision, so no helper suggests something else. |
| *"Actually, purple is fine now."* | The helper asks which rule wins, then updates it. |

You don't need to learn any commands. The terminal commands further down are **optional**.

### ⚡ It's automatic

You don't have to tell a helper to "check the book". Samebook plugs into each app's **hooks**,
so the app itself hands the right pages to the AI:

| App | When a chat starts | On every message |
|---|---|---|
| Claude Code | ✅ General + your project's pages | ✅ adds any chapter the message needs |
| Codex | ✅ | ✅ |
| Gemini / Antigravity | ✅ | ✅ |
| Cursor | ✅ | ➖ (Cursor doesn't allow this yet) |

It never repeats itself: a chapter is only handed over again if something on it changed.
It takes about **0.05 seconds**, so you won't notice it.

---

## 🎨 The 4 kinds of notes

Every note in your book is one of these. The colours match what you see in the app.

| | Kind | Means | Example |
|---|---|---|---|
| 🔵 | **Rule** | Always do this | *Use the brand blue for main buttons* |
| 🟢 | **Like** | My taste and style | *Rounded corners and lots of white space* |
| 🔴 | **Avoid** | Never do this | *No purple gradients* |
| 🟣 | **Decision** | A choice we already made | *We use Postgres* |

---

## 📑 Chapters: the right rules for the right job

Your book has **chapters** (also called pages). That way a helper fixing a bug
doesn't get a long list of font rules it doesn't need.

`samebook starter` gives you these:

| Chapter | Opens when the task is about… | Example notes |
|---|---|---|
| 📌 **General** | **Every** task | 🔴 No purple gradients · 🔵 Always write TypeScript |
| 🎨 **Design** | colours, layout, fonts, buttons, icons… | 🟢 Soft shadows · 🔴 Max two fonts |
| 💻 **Coding** | code, bugs, errors, tests, functions… | 🔵 Small functions · 🔴 No `any` types |
| 🧩 **Coding + Design** | components, screens, forms, React, CSS… | 🔵 One component per file |
| 🗄️ **Backend** | APIs, databases, login, servers… | 🟣 We use Postgres |
| ✍️ **Writing** | emails, docs, READMEs, copy… | 🟢 Short, friendly sentences |

You can also make your own chapters, and pin one to a project folder so it opens whenever you work there.

### 🧩 Chapters inside chapters

**Coding + Design** *includes* the Design and Coding chapters. So when it opens, all three open together.
It also opens by itself when a task needs **both** design and code.

Here's what opens for some real tasks:

| You ask a helper to… | Chapters it gets |
|---|---|
| *"make the pricing buttons look nicer"* | 📌 General · 🎨 Design |
| *"fix the crash in the payment function"* | 📌 General · 💻 Coding |
| *"build the signup form component in React"* | 📌 General · 🎨 Design · 💻 Coding · 🧩 Coding + Design |
| *"add an API endpoint for invoices"* | 📌 General · 🗄️ Backend · 💻 Coding |
| *"write the launch email"* | 📌 General · ✍️ Writing |

Chapters that stay closed aren't hidden. The helper is told they exist and can open one if it needs it.

> [!NOTE]
> You don't have to make chapters first. Say *"save this on the writing page"*
> and the chapter is made for you.

---

## 🖥️ See your book in the browser

```bash
samebook ui
```

This opens the page you see in the picture at the top. There you can **read, add, edit and delete** notes and pages.
It only runs on your computer. Nobody else can see it.

---

## ⌨️ Terminal commands (optional)

<details>
<summary><b>Click to see all commands</b></summary>

<br>

**Notes**

| Command | What it does |
|---|---|
| `samebook add "No purple gradients" --kind avoid` | Add a note to General |
| `samebook add "Soft shadows" --page design --kind like` | Add a note to the Design page |
| `samebook add "Uses Convex" --kind decision --here` | Add a note to the page for the folder you're in |
| `samebook list` | Show all notes |
| `samebook list --page design` | Show one page |
| `samebook edit <id> --text "new words"` | Change a note |
| `samebook edit <id> --page backend` | Move a note to another page |
| `samebook rm <id>` | Forget a note (you can bring it back) |
| `samebook restore <id>` | Bring a forgotten note back |
| `samebook history <id>` | See every change made to a note |

**Pages**

| Command | What it does |
|---|---|
| `samebook pages` | List your pages |
| `samebook page add writing --about "Emails and docs"` | Make a new page |
| `samebook page pin moduos ~/code/moduos` | Open this page whenever you work in that folder |
| `samebook page edit design --always` | Open this page in every task |
| `samebook page add frontend --includes design,coding` | Make a chapter that includes others |
| `samebook page include writing design` | Opening Writing now also opens Design |
| `samebook page rm writing` | Tear out a page (its notes move to General) |

**Other**

| Command | What it does |
|---|---|
| `samebook starter` | Add the ready-made chapters |
| `samebook doctor` | Check that everything is plugged in and working |
| `samebook open --topic "landing page"` | See exactly what a helper would see for that task |
| `samebook backups` | List the daily backups |
| `samebook backups restore 2026-12-19` | Put your book back to how it was that day |
| `samebook update` | Get the newest Samebook |
| `samebook ui` | Open your book in the browser |
| `samebook connect all` | Plug into your AI helpers |
| `samebook disconnect all` | Unplug from your AI helpers |
| `samebook help` | Show every command |

The `<id>` is the short code next to each note, like `3f9a1c`.

</details>

---

## ⚠️ Clash warnings

If a new note fights an old one, Samebook tells you:

```text
$ samebook add "I love purple gradients" --kind like

Heads up, this may repeat or clash with:
- No purple gradients {id: 3f9a1c, page: general} (looks like the opposite!)
```

AI helpers get the same warning, and they're told to **ask you** which one wins.

---

## 📥 Already have rules in other files?

If you already wrote rules in files like `CLAUDE.md`, `AGENTS.md` or Cursor rules, Samebook can read them:

```bash
samebook import                 # shows what it found (saves nothing yet)
samebook import --split --yes   # saves them, one page per heading
```

> [!IMPORTANT]
> Anything that looks like a **password, key or token** is always skipped.

---

## 🔄 Share with your other computers or your team

<details>
<summary><b>Click to see how</b></summary>

<br>

1. Make a new, empty, **private** repository on GitHub (for example `my-samebook`).
2. On each computer, run:

   ```bash
   samebook sync setup https://github.com/YOUR-NAME/my-samebook.git
   ```

From then on, changes are shared on their own. Run `samebook sync` to share right away.

- If two people change the same note, the **newest change wins**.
- Forgotten notes stay forgotten everywhere.
- `samebook sync off` stops sharing. Your book stays on your computer.

> [!WARNING]
> Keep that repository **private**. It holds your whole book.

</details>

---

## 🔒 Is my data safe?

- ✅ Your book lives **on your computer** (`~/.samebook`), not on someone else's server.
- ✅ Nothing is shared unless **you** turn on sharing, and then only to **your own** private repository.
- ✅ Before Samebook changes any AI helper's settings file, it saves a backup copy next to it (`.samebook-backup`).
- ✅ Anything that looks like a **password, key or token is refused**. It can't be saved, even by mistake.
- ✅ Your book is **backed up every day** (the last 14 days are kept). Run `samebook backups` to see them.

---

## ↩️ Remove it

```bash
samebook disconnect all
```

This unplugs Samebook from every AI helper. Your book stays on your computer in case you want it back.

---

## ❓ Questions

<details>
<summary><b>Do I need to know how to code?</b></summary>
<br>
No. Install it once (3 commands), then just talk to your AI helpers like normal.
</details>

<details>
<summary><b>Does it cost money?</b></summary>
<br>
No. It's free and open source.
</details>

<details>
<summary><b>Does it work without internet?</b></summary>
<br>
Yes. Everything runs on your computer. Internet is only needed if you turn on sharing.
</details>

<details>
<summary><b>What if a helper forgets to check the book?</b></summary>
<br>
It can't really forget: the app itself hands over your book through hooks, before the AI even starts thinking. As extra backup there's also a short reminder in each helper's instructions. If something still seems off, run <code>samebook doctor</code>.
</details>

<details>
<summary><b>I deleted something by mistake!</b></summary>
<br>
Forgotten notes can be brought back with <code>samebook restore &lt;id&gt;</code> (run <code>samebook list --all</code> to find it). For bigger accidents, <code>samebook backups restore &lt;date&gt;</code> puts the whole book back to how it was that day.
</details>

<details>
<summary><b>Where exactly is my book saved?</b></summary>
<br>
Run <code>samebook where</code> to see the file.
</details>

---

## 🛠️ For developers

<details>
<summary><b>How it's built</b></summary>

<br>

Samebook is written in **TypeScript** and runs on **Bun** (no build step).
Your book is a small SQLite database. AI helpers reach it two ways:

- **Hooks** (`samebook hook <app>`): the app runs it when a chat starts and on each message,
  and it prints the right pages in that app's format. It never blocks a chat: on any error it prints nothing.
- **An [MCP](https://modelcontextprotocol.io) server** (`samebook serve`) with tools to read and write:
  `samebook_recall`, `samebook_remember`, `samebook_pages`, `samebook_page`,
  `samebook_update`, `samebook_forget`, `samebook_history`.

```bash
bun install
bun run check     # type check + tests
bun link          # use your local copy as the `samebook` command
```

| File | What it does |
|---|---|
| `src/types.ts` | Shared types (pages, notes) |
| `src/store.ts` | The book: pages, notes, which pages to open, clashes, history, merging |
| `src/server.ts` | The MCP server AI helpers talk to |
| `src/hooks.ts` | What the hooks hand to the AI (and never repeating it) |
| `src/starter.ts` | The ready-made chapters |
| `src/connect.ts` | Plugging the MCP server, hooks and reminders into Claude Code, Codex, Cursor and Gemini |
| `src/sync.ts` | Sharing through git |
| `src/importer.ts` | Reading old rule files |
| `src/ui.ts` + `src/ui.html` | The browser page |
| `bin/samebook.ts` | The `samebook` command |

</details>

---

<div align="center">

Made by [grtsnx](https://github.com/grtsnx) · MIT license

</div>
