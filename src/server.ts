// The "plug" (MCP server) that every AI helper connects to.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { openStore, formatOpened, formatSimilar, formatHistory, formatPages, DEFAULT_PAGE } from './store.ts';
import { sync, syncSoon, isSyncSetUp } from './sync.ts';
import { KINDS, OPENS, errorMessage } from './types.ts';
import { VERSION } from './version.ts';

const INSTRUCTIONS = `Samebook is the user's one shared book of likes, rules and design decisions. All of their AI helpers use it, so what one helper learns, the others follow too.

The book has pages (chapters). "General" is always open. Topic pages (like "design" or "coding") open when the task is about them. A page can include other pages ("frontend" includes design and coding), and can be pinned to a project folder.

- At the START of every task, call samebook_recall with "folder" (the project folder) and "topic" (a few words about the task). Follow what it returns: the user's saved rules beat your own defaults. If a closed page looks relevant, open it with "pages".
- When the user states a LASTING preference, rule or decision ("always...", "never...", "I prefer...", "we chose X over Y because..."), save it with samebook_remember: once, short, in the user's own words, on the page it belongs to (see samebook_pages). Use "general" if it applies to everything.
- If samebook_remember warns about a clash, ask the user which one wins. If the new one wins, save it again with "replaces" set to the old id.
- Do NOT save one-off task details, secrets, keys or personal data.`;

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] });
const fail = (e: unknown): CallToolResult => ({ content: [{ type: 'text', text: `Error: ${errorMessage(e)}` }], isError: true });
const kind = z.enum(KINDS);

export async function serve(): Promise<void> {
  const store = openStore();
  const server = new McpServer({ name: 'samebook', version: VERSION }, { instructions: INSTRUCTIONS });
  const who = (): string | undefined => server.server.getClientVersion()?.name;
  const changed = (): void => syncSoon(store);
  const pageList = (): string => {
    const counts = new Map<string, number>();
    for (const n of store.list()) counts.set(n.page, (counts.get(n.page) ?? 0) + 1);
    return formatPages(store.pages(), counts);
  };

  server.registerTool('samebook_recall', {
    title: 'Open the book',
    description: "Get the user's likes, rules, things to avoid and past decisions for this task. Call this at the start of every task and follow the results. Opens General plus the pages that fit the folder and topic.",
    inputSchema: {
      folder: z.string().optional().describe('Absolute path of the current project folder. Opens pages pinned to it.'),
      topic: z.string().optional().describe('A few words about the task, like "landing page design" or "postgres migration". Opens matching topic pages.'),
      pages: z.array(z.string()).optional().describe('Page names to open as well, e.g. ["writing"].'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ folder, topic, pages }) => {
    try { return text(formatOpened(store.open({ folder, topic, pages }))); }
    catch (e) { return fail(e); }
  });

  server.registerTool('samebook_remember', {
    title: 'Remember a like, rule or decision',
    description: "Save a lasting preference on a page of the book so every AI helper follows it from now on. Keep it short and in the user's words. Never save secrets. Warns if it clashes with something already saved.",
    inputSchema: {
      kind: kind.describe('rule = always do; like = taste/style; avoid = never do; decision = a choice already made'),
      text: z.string().min(1).describe('The note, e.g. "Use Tailwind, not plain CSS"'),
      page: z.string().optional().describe(`Which page it belongs on, e.g. "design". Defaults to "${DEFAULT_PAGE}". A new page is made if needed.`),
      why: z.string().optional().describe('The reason, if the user gave one'),
      tags: z.array(z.string()).optional().describe('Short topic words, e.g. ["buttons", "colors"]'),
      replaces: z.string().optional().describe('Id of an old note this one replaces (the old one is kept in history).'),
    },
  }, async (args) => {
    try {
      const { note, existed, similar, replaced, newPage } = store.add({ ...args, source: who() });
      if (existed) return text(`Already saved (id ${note.id}).`);
      changed();
      return text(`Saved on page "${note.page}" (id ${note.id}): ${note.text}` +
        (newPage ? `\n(Made a new page "${newPage.name}". It opens when a task is about it.)` : '') +
        (replaced ? `\nIt replaces: ${replaced.text}` : '') + formatSimilar(similar));
    } catch (e) { return fail(e); }
  });

  server.registerTool('samebook_pages', {
    title: 'List the pages',
    description: 'List the pages of the book: what each is about, how many notes it has, and when it opens.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => text(pageList()));

  server.registerTool('samebook_page', {
    title: 'Make or change a page',
    description: 'Make a new page, or change one: its title, what it is about, when it opens, which other pages it includes, or pin it to a folder. Only when the user asks or agrees.',
    inputSchema: {
      name: z.string().describe('Page name, e.g. "design"'),
      title: z.string().optional(),
      about: z.string().optional().describe('One line on what goes on this page. Helps open it for the right tasks.'),
      opens: z.enum(OPENS).optional().describe('"always" = open in every task; "topic" = only when the task is about it'),
      pin_folder: z.string().optional().describe('Absolute folder path where this page should always open'),
      unpin_folder: z.string().optional(),
      include: z.string().optional().describe('Another page that should open whenever this one opens, e.g. "design"'),
      exclude: z.string().optional().describe('Stop including this page'),
    },
  }, async ({ name, title, about, opens, pin_folder, unpin_folder, include, exclude }) => {
    try {
      const existing = store.page(name);
      let p = existing
        ? store.updatePage(name, { title, about, opens, addFolder: pin_folder, removeFolder: unpin_folder })
        : store.addPage({ name, title, about, opens, folders: pin_folder ? [pin_folder] : [], includes: include ? [include] : [] });
      if (existing && include) p = store.updatePage(name, { addInclude: include });
      if (exclude) p = store.updatePage(name, { removeInclude: exclude });
      changed();
      return text(`${existing ? 'Updated' : 'Made'} page "${p.name}" (${p.opens === 'always' ? 'always open' : 'opens by topic'}` +
        `${p.includes.length ? `, includes ${p.includes.join(' + ')}` : ''}` +
        `${p.folders.length ? `, pinned to ${p.folders.join(', ')}` : ''}).`);
    } catch (e) { return fail(e); }
  });

  server.registerTool('samebook_update', {
    title: 'Change a saved note',
    description: 'Change a saved note or move it to another page (use the id from samebook_recall). The old wording is kept in history. Only when the user asks or agrees.',
    inputSchema: {
      id: z.string(),
      text: z.string().optional(),
      kind: kind.optional(),
      page: z.string().optional().describe('Move it to this page'),
      why: z.string().optional(),
      tags: z.array(z.string()).optional(),
    },
  }, async ({ id, ...fields }) => {
    try { const n = store.update(id, fields); changed(); return text(`Updated (id ${n.id}, page ${n.page}): ${n.text}`); }
    catch (e) { return fail(e); }
  });

  server.registerTool('samebook_forget', {
    title: 'Forget a saved note',
    description: 'Forget a saved note (use the id from samebook_recall). It stays in history and can be brought back. Only when the user asks or agrees.',
    inputSchema: { id: z.string() },
    annotations: { destructiveHint: true },
  }, async ({ id }) => {
    try { const n = store.remove(id); changed(); return text(`Forgot: ${n.text}`); }
    catch (e) { return fail(e); }
  });

  server.registerTool('samebook_history', {
    title: 'See how a note changed',
    description: 'Show the history of one note: when it was saved, by which helper, and every change since.',
    inputSchema: { id: z.string() },
    annotations: { readOnlyHint: true },
  }, async ({ id }) => {
    const n = store.get(id);
    return n ? text(formatHistory(n)) : fail(new Error(`no note with id ${id}`));
  });

  await server.connect(new StdioServerTransport());
  // Get what other computers saved, without slowing down startup.
  if (isSyncSetUp()) sync(store).catch(() => {});
}
