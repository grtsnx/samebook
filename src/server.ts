// The "plug" (MCP server) that every AI helper connects to.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { openStore, formatMemories, formatSimilar, formatHistory } from './store.ts';
import { sync, syncSoon, isSyncSetUp } from './sync.ts';
import { KINDS, errorMessage } from './types.ts';
import { VERSION } from './version.ts';

const INSTRUCTIONS = `Samepage is the user's one shared notebook of likes, rules and design decisions. All of their AI helpers use it, so what one helper learns, the others follow too.

- At the START of every task, call samepage_recall (pass the project folder as "project"). Follow what it returns: the user's saved rules beat your own defaults.
- When the user states a LASTING preference, rule or decision ("always...", "never...", "I prefer...", "we chose X over Y because..."), save it with samepage_remember: once, short, in the user's own words. Pass "project" only if it applies to this project alone.
- If samepage_remember warns about a clash, ask the user which one wins. If the new one wins, save it again with "replaces" set to the old id.
- Do NOT save one-off task details, secrets, keys or personal data.`;

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] });
const fail = (e: unknown): CallToolResult => ({ content: [{ type: 'text', text: `Error: ${errorMessage(e)}` }], isError: true });
const kind = z.enum(KINDS);

export async function serve(): Promise<void> {
  const store = openStore();
  const server = new McpServer({ name: 'samepage', version: VERSION }, { instructions: INSTRUCTIONS });
  const who = (): string | undefined => server.server.getClientVersion()?.name;
  const changed = (): void => syncSoon(store);

  server.registerTool('samepage_recall', {
    title: 'Recall saved likes and rules',
    description: "Get the user's saved likes, rules, things to avoid and past decisions. Call this at the start of every task and follow the results.",
    inputSchema: {
      project: z.string().optional().describe('Absolute path of the current project folder. Adds rules saved for this project.'),
      topic: z.string().optional().describe('Optional words to narrow the results, like "colors buttons". Leave out to get everything.'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ project, topic }) => {
    try { return text(formatMemories(store.list({ project: project ?? null, query: topic }))); }
    catch (e) { return fail(e); }
  });

  server.registerTool('samepage_remember', {
    title: 'Remember a like, rule or decision',
    description: "Save a lasting preference so every AI helper follows it from now on. Keep it short and in the user's words. Never save secrets. Warns if it clashes with something already saved.",
    inputSchema: {
      kind: kind.describe('rule = always do; like = taste/style; avoid = never do; decision = a choice already made'),
      text: z.string().min(1).describe('The memory, e.g. "Use Tailwind, not plain CSS"'),
      why: z.string().optional().describe('The reason, if the user gave one'),
      tags: z.array(z.string()).optional().describe('Short topic words, e.g. ["ui", "colors"]'),
      project: z.string().optional().describe('Absolute project folder path, ONLY if this applies to one project. Leave out for everywhere.'),
      replaces: z.string().optional().describe('Id of an old memory this one replaces (the old one is kept in history).'),
    },
  }, async (args) => {
    try {
      const { memory, existed, similar, replaced } = store.add({ ...args, source: who() });
      if (existed) return text(`Already saved (id ${memory.id}).`);
      changed();
      return text(`Saved (id ${memory.id}): ${memory.text}` +
        (replaced ? `\nIt replaces: ${replaced.text}` : '') + formatSimilar(similar));
    } catch (e) { return fail(e); }
  });

  server.registerTool('samepage_update', {
    title: 'Change a saved memory',
    description: 'Change a saved like, rule or decision (use the id from samepage_recall). The old wording is kept in history. Only do this when the user asks or agrees.',
    inputSchema: {
      id: z.string(),
      text: z.string().optional(),
      kind: kind.optional(),
      why: z.string().optional(),
      tags: z.array(z.string()).optional(),
    },
  }, async ({ id, ...fields }) => {
    try { const m = store.update(id, fields); changed(); return text(`Updated (id ${m.id}): ${m.text}`); }
    catch (e) { return fail(e); }
  });

  server.registerTool('samepage_forget', {
    title: 'Forget a saved memory',
    description: 'Forget a saved like, rule or decision (use the id from samepage_recall). It stays in history and can be brought back. Only do this when the user asks or agrees.',
    inputSchema: { id: z.string() },
    annotations: { destructiveHint: true },
  }, async ({ id }) => {
    try { const m = store.remove(id); changed(); return text(`Forgot: ${m.text}`); }
    catch (e) { return fail(e); }
  });

  server.registerTool('samepage_history', {
    title: 'See how a memory changed',
    description: 'Show the history of one saved memory: when it was saved, by which helper, and every change since.',
    inputSchema: { id: z.string() },
    annotations: { readOnlyHint: true },
  }, async ({ id }) => {
    const m = store.get(id);
    return m ? text(formatHistory(m)) : fail(new Error(`no memory with id ${id}`));
  });

  await server.connect(new StdioServerTransport());
  // Get what other computers saved, without slowing down startup.
  if (isSyncSetUp()) sync(store).catch(() => {});
}
