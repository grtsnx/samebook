// How things look in the terminal.
import type { PlacedGuide } from '../guides.ts';
import type { Review } from '../review.ts';
import type { Skill } from '../skills.ts';
import { KINDS, type Kind, type Note, type OpenedBook, type Page } from '../types.ts';
import { c, cmd, colorOn, dim, dot, fit, KIND_COLOR, KIND_WORD, legend, pad, shortPath, termWidth, title, width } from './style.ts';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "opens every time" / "opens for design, buttons…" / "opens in ~/code/app" */
export function opensText(p: Page): string {
  const bits: string[] = [];
  if (p.opens === 'always') bits.push(c.green('always open'));
  else if (p.about) {
    const words = p.about.replace(/^[^:]*:\s*/, '').split(/,\s*/).slice(0, 4).join(', ');
    bits.push(`opens for ${words}…`);
  } else bits.push('opens when a task mentions it');
  if (p.folders.length) bits.push(c.yellow(`in ${p.folders.map((f) => shortPath(f)).join(', ')}`));
  if (p.includes.length) bits.push(c.cyan(`also opens ${p.includes.join(', ')}`));
  return bits.join(dim(' · '));
}

/** A guide is a whole page of rules, so lists show its name instead of what's in it. */
const guideName = (g: PlacedGuide): string => `${g.title} ${dim(`v${g.version} · a page for ${g.about}`)}`;
const guideLine = (g: PlacedGuide): string => `  ${colorOn ? c.cyan('▤') : '[page]'} ${guideName(g)}`;

/** One note on one line: ● text — why   #id */
export function noteLine(n: Note, { indent = '  ', showPage = false, pages = [] as Page[] } = {}): string {
  const why = n.why ? dim(` — ${n.why}`) : '';
  const where = showPage ? dim(`  (${pages.find((p) => p.name === n.page)?.title ?? n.page})`) : '';
  const gone = n.deleted_at ? dim(' (forgotten)') : n.superseded_by ? dim(` (replaced by #${n.superseded_by})`) : '';
  const left = `${indent}${dot(n.kind)} ${n.text}${why}${where}${gone}`;
  const id = dim(`#${n.id}`);
  if (!colorOn) return `${left}  #${n.id}`;
  const room = termWidth() - 9;
  return width(left) >= room ? `${left}  ${id}` : `${pad(left, room)} ${id}`;
}

/** Notes grouped by chapter, kinds in order inside each. */
export function renderNotes(notes: Note[], pages: Page[], { empty = 'No notes yet.', guides = [] as PlacedGuide[] } = {}): string {
  if (!notes.length && !guides.length) return dim(empty);
  const out: string[] = [];
  const names = [...new Set([...pages.map((p) => p.name), ...notes.map((n) => n.page)])];
  for (const name of names) {
    const group = notes.filter((n) => n.page === name);
    const inside = guides.filter((g) => g.page === name);
    if (!group.length && !inside.length) continue;
    const p = pages.find((x) => x.name === name);
    out.push('', `${colorOn ? c.cyan('▍') : ''}${title(p?.title ?? name)} ${dim(`· ${plural(group.length, 'note')}`)}`);
    out.push(...inside.map(guideLine));
    for (const k of KINDS) for (const n of group.filter((x) => x.kind === k)) out.push(noteLine(n));
  }
  if (colorOn) out.push('', `  ${legend()}`);
  return out.join('\n').replace(/^\n/, '');
}

/** The chapters as a neat table, with the guides inside them. */
export function renderChapters(pages: Page[], counts: Map<string, number>, guides: PlacedGuide[], skills = 0): string {
  const nameW = Math.max(...pages.map((p) => p.title.length), 'Agent skills'.length) + 2;
  const skillsRow = skills ? `\n  ${pad(title('Agent skills'), nameW)}${c.bold(String(skills).padStart(3))}  ${dim('see them with: samebook skills')}` : '';
  return pages.flatMap((p) => {
    const n = counts.get(p.name) ?? 0;
    const count = n ? c.bold(String(n).padStart(3)) : dim('  0');
    return [`  ${pad(title(p.title), nameW)}${count}  ${fitColored(opensText(p), termWidth() - nameW - 10)}`,
      ...guides.filter((g) => g.page === p.name).map((g) => `  ${dim('└')} ${guideName(g)}`)];
  }).join('\n') + skillsRow + `\n\n  ${dim('chapter names for commands:')} ${pages.map((p) => cmd(p.name)).join(dim(', '))}`;
}

/** The Agent skills chapter: a name and what it's for. Every connected AI can use each one, so where it sits isn't shown. */
export function renderSkills(skills: Skill[]): string {
  const nameW = Math.min(32, Math.max(...skills.map((s) => s.name.length))) + 2;
  const rows = skills.map((s) => {
    const room = termWidth() - nameW - 4;
    return `  ${pad(fit(s.name, nameW - 2), nameW)}${room > 20 ? dim(fit(s.about, room)) : ''}`;
  });
  return [`${title('Agent skills')} ${dim(`· ${skills.length}, shared with every AI you've connected`)}`, '', ...rows].join('\n');
}

/** What a helper would get for a task, laid out for a person. */
export function renderOpened(book: OpenedBook, guides: PlacedGuide[], topic?: string): string {
  const out: string[] = [];
  out.push(topic ? c.bold(`For ${c.italic(`"${topic}"`)} your AI helpers get:`) : c.bold('Your AI helpers get:'));
  for (const { page, why, notes } of book.pages) {
    const reason = why.replace(/"([^"]+)"/g, (_, w: string) => c.yellow(`"${w}"`));
    out.push('', `${colorOn ? c.cyan('▍') : ''}${title(page.title)} ${dim('·')} ${dim(reason)}`);
    const inside = guides.filter((g) => g.page === page.name);
    out.push(...inside.map(guideLine));
    if (!notes.length && !inside.length) out.push(dim('  (empty)'));
    for (const k of KINDS) for (const n of notes.filter((x) => x.kind === k)) out.push(noteLine(n));
  }
  if (book.closed.length) out.push('', dim(`Not needed for this task: ${book.closed.map((p) => p.title).join(', ')}`));
  return out.join('\n');
}

/** Like fit(), but for text that already has colour in it: fades it all when too long. */
function fitColored(s: string, n: number): string {
  return width(s) <= n ? s : dim(fit(s.replace(/\x1b\[[0-9;]*m/g, ''), n));
}

const when = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** A note's story, newest last. */
export function renderHistory(n: Note, pages: Page[]): string {
  const chapter = (name: string): string => pages.find((p) => p.name === name)?.title ?? name;
  const status = n.deleted_at ? c.red('forgotten') : n.superseded_by ? c.yellow(`replaced by #${n.superseded_by}`) : c.green('active');
  const out = ['', `  ${dot(n.kind)} ${c.bold(n.text)}  ${dim(`#${n.id}`)}`, `  ${dim(`${chapter(n.page)} ·`)} ${status}`, ''];
  out.push(`  ${dim(when(n.created_at))}  ${c.green('saved')}${n.source ? dim(` from ${n.source}`) : ''}`);
  // Each history entry holds what the note looked like *before* that change.
  for (const h of n.history) {
    const verb = h.change === 'forgotten' ? c.red(h.change) : h.change === 'brought back' ? c.green(h.change) : h.change.startsWith('replaced') ? c.yellow(h.change) : c.cyan(h.change);
    const before = [h.text !== n.text ? `"${h.text}"` : '', h.kind !== n.kind ? KIND_WORD[h.kind] : '', h.page !== n.page ? `in ${chapter(h.page)}` : '']
      .filter(Boolean).join(', ');
    out.push(`  ${dim(when(h.at))}  ${verb}${before ? dim(`  · was ${before}`) : ''}`);
  }
  return out.join('\n') + '\n';
}

/** "partial" and "off" are fixed by connecting again. "failing" needs the person. "unproven" is set up, but hasn't done its job in a chat yet. */
export interface HelperState { name: string; label: string; state: 'ok' | 'unproven' | 'failing' | 'partial' | 'off' | 'missing'; more?: string }

// ---- the book, drawn with characters ---------------------------------------------
const PAGE_LINES = 6;
const BOOK_WIDTH = 31;
const GAP = 5;

/** An open book. Each coloured line is one of your newest notes; longer notes get longer lines. */
export function drawBook(notes: Note[]): string[] {
  const newest = notes.slice(-PAGE_LINES * 2);
  const line = (n: Note | undefined): string => {
    if (!n) return dim('┈'.repeat(9));
    const length = Math.min(9, 4 + Math.floor(n.text.length / 20));
    return KIND_COLOR[n.kind]('━'.repeat(length)) + ' '.repeat(9 - length);
  };
  const rows = Array.from({ length: PAGE_LINES }, (_, i) =>
    ` ${dim('│')}  ${line(newest[i])}  ${dim('│')}  ${line(newest[i + PAGE_LINES])}  ${dim('│')} `);
  return [dim(' ╭────────────╮ ╭────────────╮ '), dim(' │            ╰┬╯            │ '), ...rows,
    dim(' │            ╭┴╮            │ '), dim(' ╰────────────╯ ╰────────────╯ ')];
}

/** Puts short pieces on one line, starting a new line when they don't fit. */
function flow(items: string[], room: number, joiner: string): string[] {
  const lines: string[] = [];
  for (const item of items) {
    const last = lines.at(-1);
    if (last !== undefined && width(last) + joiner.length + width(item) <= room) lines[lines.length - 1] = `${last}${joiner}${item}`;
    else lines.push(item);
  }
  return lines;
}

/** The top of the screen you see when you just type `samebook`. */
export function renderHome(opts: {
  version: string; notes: Note[]; pages: Page[]; helpers: HelperState[]; /** how many things wait in Learning */ learned: number; /** installed agent skills */ skills: number; guides: PlacedGuide[];
  /** How commands are typed here: "/" inside Samebook, "samebook " outside it. */
  prefix: string;
}): string {
  const { version, notes, pages, helpers, guides, learned, skills, prefix } = opts;
  const withBook = colorOn && termWidth() >= 72;
  const room = withBook ? termWidth() - BOOK_WIDTH - GAP : termWidth() - 1;
  const word: Record<Kind, [string, string]> = { rule: ['rule', 'rules'], like: ['like', 'likes'], avoid: ['to avoid', 'to avoid'], decision: ['decided', 'decided'] };
  const kinds = (KINDS as readonly Kind[]).flatMap((k) => {
    const n = notes.filter((x) => x.kind === k).length;
    return n ? [`${colorOn ? `${dot(k)} ` : ''}${n} ${word[k][n === 1 ? 0 : 1]}`] : [];
  });
  const chapters = pages.filter((p) => notes.some((n) => n.page === p.name)).length;
  // Each row says what it is, what you have, and what to type to see it.
  const labelW = 10, valueW = Math.min(36, room - labelW - '  /learning'.length);
  const row = (label: string, items: string[], command: string): string[] => {
    const lines = flow(items, valueW - 1, ', ');
    return lines.map((l, i) => {
      const value = i < lines.length - 1 ? `${l},` : l;
      return dim((i ? '' : label).padEnd(labelW)) + (i || prefix !== '/' ? value : `${pad(value, valueW)}  ${dim(`/${command}`)}`);
    });
  };
  const working = helpers.filter((h) => h.state === 'ok' || h.state === 'unproven').map((h) => h.label);
  const text = [
    `${c.bold('Samebook')}  ${dim(`v${version}`)}`,
    'The same book for every AI.',
    '',
    ...row('Book', [notes.length ? `${plural(notes.length, 'note')} in ${plural(chapters, 'chapter')}` : 'Empty for now'], 'list'),
    ...(notes.length ? flow(kinds, room - labelW, '  ').map((l) => ' '.repeat(labelW) + l) : [' '.repeat(labelW) + 'Each rule you save adds a line.']),
    ...(notes.length ? row('Memory', ['all of it, as a map'], 'memory') : []),
    ...row('AI tools', working.length ? working : ['None connected'], 'check'),
    ...(guides.length ? row('Guides', guides.map((g) => `${g.title} (${g.chapterTitle})`), 'guides') : []),
    ...(skills ? row('Skills', [`${skills} installed`], 'skills') : []),
    ...(learned ? row('Learning', [c.magenta(`${learned} to sort`)], 'learning') : []),
    ...helpers.filter((h) => h.state === 'partial' || h.state === 'off').map((h) => `${c.yellow(`! ${h.label} ${h.state === 'off' ? "isn't connected" : 'needs a fix'}`)}  ${dim(`${prefix}connect ${h.name}`)}`),
    ...helpers.filter((h) => h.state === 'failing').map((h) => `${c.yellow(`! ${h.label} isn't working`)}  ${dim(`${prefix}check`)}`),
  ];
  if (!withBook) return ['', ...text.map((l) => (l ? ` ${l}` : '')), ''].join('\n');
  const book = drawBook(notes);
  const lines = Array.from({ length: Math.max(book.length, text.length) }, (_, i) =>
    `${book[i] ?? ' '.repeat(BOOK_WIDTH)}${' '.repeat(GAP)}${text[i] ?? ''}`.trimEnd());
  return ['', ...lines, ''].join('\n');
}

/** A row in `samebook check`. good: true is fine, false needs fixing, null is just information. */
export interface CheckRow { label?: string; good: boolean | null; text: string; more?: string }

export function renderCheck(groups: CheckRow[][]): string {
  const row = (r: CheckRow): string => {
    const text = r.more && r.good === false ? r.text.padEnd(14) : r.text;
    const mark = r.good === false ? c.yellow(`! ${text}`) : r.good ? `✓ ${text}` : dim(`- ${text}`);
    return ` ${dim((r.label ?? '').padEnd(12))}${mark}${r.more ? ` ${r.good === false ? r.more : dim(r.more)}` : ''}`;
  };
  return ['', ...groups.filter((g) => g.length).flatMap((g, i) => [...(i ? [''] : []), ...g.map(row)]), ''].join('\n');
}

/** What `samebook review` found, file by file. */
export function renderReview({ problems, files, rules, unread }: Review): string {
  const out: string[] = [''];
  for (const file of new Set(problems.map((p) => p.file))) {
    out.push(` ${c.bold(file)}`);
    for (const p of problems.filter((x) => x.file === file).sort((a, b) => (a.line ?? 0) - (b.line ?? 0))) {
      out.push(`   ${dim(p.line ? `line ${p.line}`.padEnd(10) : ' '.repeat(10))}${p.problem}`);
      if (p.fix) out.push(`   ${' '.repeat(10)}${dim(`fix: ${p.fix}`)}`);
      out.push(`   ${' '.repeat(10)}${dot(p.note.kind)} ${dim(`${p.note.text}  #${p.note.id}`)}`, '');
    }
  }
  if (unread.length) out.push(` ${c.yellow(`! Too much changed to check it all. Not checked: ${unread.join(', ')}`)}`, '');
  const checked = `${plural(files - unread.length, 'file')} against ${plural(rules, 'rule')}`;
  out.push(problems.length ? ` ${c.red('✗')} ${plural(problems.length, 'problem')} found. Checked ${checked}.` : ` ${c.green('✓')} No broken rules found. Checked ${checked}.`, '');
  return out.join('\n');
}
