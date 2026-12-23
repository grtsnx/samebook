// The Agent skills chapter: every skill installed for an AI tool on this computer, in one list.
// Nothing is copied. The files are read where they are, so the chapter always matches what's installed.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { words } from './store.ts';

export const SKILLS_PAGE = 'agent-skills';
export interface Skill { name: string; about: string; /** full path of its SKILL.md */ path: string; /** the AI tools that have it */ tools: string[] }

/** Where each AI tool keeps the skills a person installs. */
const FOLDERS: [tool: string, ...path: string[]][] = [
  ['Claude Code', '.claude', 'skills'],
  ['Codex', '.codex', 'skills'],
  ['Cursor', '.cursor', 'skills'],
  ['Cursor', '.cursor', 'skills-cursor'],
  ['Gemini', '.gemini', 'skills'],
  ['OpenCode', '.config', 'opencode', 'skills'],
  ['Copilot', '.copilot', 'skills'],
  ['Shared', '.agents', 'skills'],
];

/** The folders of Claude Code plugins that are installed now. Its cache also holds old versions, which don't count. */
function pluginFolders(home: string): string[] {
  try {
    const { plugins } = JSON.parse(readFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), 'utf8')) as { plugins?: Record<string, { installPath?: string }[]> };
    return Object.values(plugins ?? {}).flat().flatMap((p) => (p.installPath ? [join(p.installPath, 'skills')] : []));
  } catch { return []; }
}

/** Reads "name" and "description" from the top of a SKILL.md. Either can be quoted or run over several lines. */
export function skillHeader(text: string): { name?: string; about?: string } {
  const top = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
  if (!top) return {};
  const field = (key: string): string | undefined => {
    const found = new RegExp(`^${key}:[ \\t]*(.*(?:\\r?\\n(?:[ \\t]+.*|[ \\t]*(?=\\r?\\n[ \\t])))*)`, 'm').exec(top)?.[1];
    return found?.replace(/^[>|][+-]?\s*/, '').replace(/\s+/g, ' ').trim().replace(/^(["'])(.*)\1$/, '$2') || undefined;
  };
  // Control characters could redraw the terminal, so they're left out.
  const clean = (s?: string): string | undefined => s?.replace(/[\x00-\x1f\x7f-\x9f]/g, '');
  return { name: clean(field('name')), about: clean(field('description')) };
}

/** Every installed skill once, by name. A broken one is left out. */
export function listSkills(home: string = homedir()): Skill[] {
  const found = new Map<string, Skill>();
  const folders: [string, string][] = [
    ...FOLDERS.map(([tool, ...path]): [string, string] => [tool, join(home, ...path)]),
    ...pluginFolders(home).map((path): [string, string] => ['Claude Code', path]),
  ];
  for (const [tool, folder] of folders) {
    let names: string[] = [];
    try { names = readdirSync(folder); } catch { continue; }
    for (const entry of names) {
      const file = join(folder, entry, 'SKILL.md');
      try {
        if (entry.startsWith('.') || !existsSync(file)) continue;
        const { name = entry, about = '' } = skillHeader(readFileSync(file, 'utf8'));
        const have = found.get(name.toLowerCase());
        if (!have) found.set(name.toLowerCase(), { name, about, path: realpathSync(file), tools: [tool] });
        else if (!have.tools.includes(tool)) have.tools.push(tool);
      } catch { /* unreadable: leave it out */ }
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Skills that fit some words, best first. Everything when there are no words to go by. */
export function skillsFor(topic: string | undefined, skills: Skill[] = listSkills()): Skill[] {
  const wanted = [...words(topic ?? '')];
  if (!wanted.length) return skills;
  const score = (s: Skill): number => {
    const name = s.name.toLowerCase(), about = words(s.about);
    return wanted.reduce((n, w) => n + (name.includes(w) ? 3 : about.has(w) ? 1 : 0), 0);
  };
  return skills.map((s) => ({ s, n: score(s) })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.s);
}

/** Up to three skills whose name fits a message, leaving out ones this AI tool already has and ones already pointed out. */
export function skillsHint(message: string, skills: Skill[], app?: string, told: string[] = []): Skill[] {
  const wanted = words(message);
  const fits = (s: Skill): boolean => {
    const name = [...words(s.name.replace(/[-_:]/g, ' '))];
    const hits = name.filter((w) => wanted.has(w)).length;
    const about = [...words(s.about)].filter((w) => wanted.has(w)).length;
    // One shared word is often a coincidence, so it takes two, or a one-word name that the description backs up.
    return hits >= 2 || (hits === 1 && name.length === 1 && about >= 2);
  };
  const has = (s: Skill): boolean => s.tools.some((tool) => tool.split(' ')[0]!.toLowerCase() === app);
  return skills.filter((s) => !told.includes(s.name) && !has(s) && fits(s)).slice(0, 3);
}

const MOST = 30;
/** The chapter as an AI helper reads it: short, since each word costs. */
export function formatSkills(topic?: string): string {
  const fitting = skillsFor(topic);
  if (!fitting.length) return 'No installed skill matches that.';
  const cut = (s: string): string => (s.length > 120 ? `${s.slice(0, 119)}…` : s);
  return [`[Agent skills] To use one, read its file first.`, ...fitting.slice(0, MOST).map((s) => `- ${s.name}: ${cut(s.about)} (${s.path})`),
    ...(fitting.length > MOST ? [`${fitting.length - MOST} more. Ask again with a topic to narrow it down.`] : [])].join('\n');
}

/** One line at the start of a chat, so a helper knows the chapter is there. */
export const skillsLine = (count: number): string => count
  ? `${count} agent skills are installed on this computer, some for other AI tools. If one may fit a task, call samebook_recall with pages ["${SKILLS_PAGE}"] and a topic.` : '';
