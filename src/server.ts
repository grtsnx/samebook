// The "plug" (MCP server) that every AI helper connects to.
// Kept small on purpose: every word here is sent to the AI at the start of each chat.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { openStore, formatCompact, formatSimilar, formatHistory, formatPages, guessPage, DEFAULT_PAGE } from './store.ts';
import { formatSkills, SKILLS_PAGE } from './skills.ts';
import { formatGuides, placeGuides } from './guides.ts';
import { sync, syncSoon, isSyncSetUp } from './sync.ts';
import { KINDS, OPENS, errorMessage } from './types.ts';
import { VERSION } from './version.ts';

const INSTRUCTIONS = `Samebook is the user's book of likes and rules, shared by all their AI helpers, split into chapters (general, design, coding...). Before you act on any task, have the relevant chapters: they are usually given to you automatically; if not, call samebook_recall first. Save lasting preferences the user states with samebook_remember. If it reports a clash, ask the user which wins. When unsure (is it lasting or just for this task? which chapter? what does a vague rule mean?), ask the user one short question before saving. Never save secrets. When you notice how the user likes to work without them saying it as a rule (they correct the same thing twice, or choose the same way again), save it once with noticed=true: it waits in their Learning chapter until they sort it, so don't follow it as a rule or interrupt them about it. If the user says "samebook check", call samebook_recall and say whether it worked and which guides it lists, with their versions.`;

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] });
const fail = (e: unknown): CallToolResult => ({ content: [{ type: 'text', text: `Error: ${errorMessage(e)}` }], isError: true });
const kind = z.enum(KINDS);

export async function serve(): Promise<void> {
  const store = openStore();
  const server = new McpServer({ name: 'samebook', version: VERSION }, { instructions: INSTRUCTIONS });
  const who = (): string | undefined => server.server.getClientVersion()?.name;
  const changed = (): void => syncSoon(store);

  server.registerTool('samebook_recall', {
    description: "Get the user's saved rules for a task: General plus chapters matching the folder, topic or names. Lines end with #id for editing.",
    inputSchema: {
      folder: z.string().optional(),
      topic: z.string().optional().describe('a few words about the task'),
      pages: z.array(z.string()).optional().describe('chapter or guide names to open, or agent-skills for installed skills'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ folder, topic, pages }) => {
    try {
      const guides = placeGuides(store);
      const asked = guides.filter((g) => pages?.includes(g.name));
      if (pages?.length === 1 && pages[0] === SKILLS_PAGE) return text(formatSkills(topic));
      const out = [
        formatGuides(guides.filter((g) => !asked.includes(g))),
        formatCompact(store.open({ folder, topic, pages }), { ids: true }),
        ...asked.map((g) => `[Guide: ${g.title} v${g.version}, a page in ${g.chapterTitle}]\n${readFileSync(g.path, 'utf8')}`),
        pages?.includes(SKILLS_PAGE) ? formatSkills(topic) : '',
      ].filter(Boolean).join('\n');
      return text(out || 'Nothing saved yet.');
    } catch (e) { return fail(e); }
  });

  server.registerTool('samebook_remember', {
    description: "Save a lasting preference the user stated, short and in their words, so every helper follows it. kind: rule=always do, like=taste, avoid=never do, decision=already decided.",
    inputSchema: {
      kind,
      text: z.string().min(1),
      page: z.string().optional().describe('chapter, e.g. design (default: best match, else general; made if new)'),
      why: z.string().optional(),
      noticed: z.boolean().optional().describe('true when you noticed it and they did not state it; page is then your suggestion, why is what you saw'),
      replaces: z.string().optional().describe('id of a note this replaces'),
    },
  }, async ({ noticed, ...args }) => {
    try {
      if (noticed) {
        const note = store.learn({ ...args, source: who() });
        if (!note) return text('They already have that, or said no to it before.');
        changed();
        return text(`Waiting in Learning #${note.id}`);
      }
      const page = args.page ?? guessPage(store, args.text);
      const { note, existed, similar, replaced, newPage } = store.add({ ...args, page, source: who() });
      if (existed) return text(`Already saved #${note.id}`);
      changed();
      return text(`Saved on ${note.page} #${note.id}` + (newPage ? ' (new chapter)' : '') +
        (replaced ? `, replacing #${replaced.id}` : '') + formatSimilar(similar) +
        (!args.page && page === DEFAULT_PAGE && store.pages().length > 1
          ? '\nNo chapter matched, so it went to general. If it may belong in another chapter, ask the user and move it with samebook_note.' : ''));
    } catch (e) { return fail(e); }
  });

  server.registerTool('samebook_note', {
    description: 'Change, move, forget or show the history of a saved note by id. Only when the user asks or agrees.',
    inputSchema: {
      id: z.string(),
      action: z.enum(['update', 'forget', 'history']),
      text: z.string().optional(),
      kind: kind.optional(),
      page: z.string().optional().describe('move to this chapter'),
      why: z.string().optional(),
    },
  }, async ({ id, action, ...fields }) => {
    try {
      if (action === 'history') {
        const n = store.get(id);
        return n ? text(formatHistory(n)) : fail(new Error(`no note #${id}`));
      }
      if (action === 'forget') { const n = store.remove(id); changed(); return text(`Forgot: ${n.text}`); }
      const n = store.update(id, fields);
      changed();
      return text(`Updated #${n.id} (${n.page}): ${n.text}`);
    } catch (e) { return fail(e); }
  });

  server.registerTool('samebook_pages', {
    description: 'List chapters. With a name: make or change that chapter (only when the user asks).',
    inputSchema: {
      name: z.string().optional(),
      about: z.string().optional().describe('what belongs here; its words decide which tasks open it'),
      opens: z.enum(OPENS).optional().describe('always, or only when the topic matches'),
      include: z.string().optional().describe('another chapter to open with this one'),
      exclude: z.string().optional(),
      pin_folder: z.string().optional().describe('always open in this folder'),
      unpin_folder: z.string().optional(),
    },
  }, async ({ name, about, opens, include, exclude, pin_folder, unpin_folder }) => {
    try {
      if (name) {
        let p = store.page(name)
          ? store.updatePage(name, { about, opens, addFolder: pin_folder, removeFolder: unpin_folder })
          : store.addPage({ name, about, opens, folders: pin_folder ? [pin_folder] : [] });
        if (include) p = store.updatePage(p.name, { addInclude: include });
        if (exclude) p = store.updatePage(p.name, { removeInclude: exclude });
        changed();
      }
      const counts = new Map<string, number>();
      for (const n of store.list()) counts.set(n.page, (counts.get(n.page) ?? 0) + 1);
      return text(formatPages(store.pages(), counts));
    } catch (e) { return fail(e); }
  });

  await server.connect(new StdioServerTransport());
  // Get what other computers saved, without slowing down startup.
  if (isSyncSetUp()) sync(store).catch(() => {});
}
