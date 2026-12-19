// How things look in the terminal.
import { KINDS, type Kind, type Note, type OpenedBook, type Page } from '../types.ts';
import { c, cmd, colorOn, dim, dot, fit, KIND_WORD, legend, pad, termWidth, title, width } from './style.ts';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "opens every time" / "opens for design, buttons…" / "opens in ~/code/app" */
export function opensText(p: Page): string {
  const bits: string[] = [];
  if (p.opens === 'always') bits.push(c.green('always open'));
  else if (p.about) {
    const words = p.about.replace(/^[^:]*:\s*/, '').split(/,\s*/).slice(0, 4).join(', ');
    bits.push(`opens for ${words}…`);
  } else bits.push('opens when a task mentions it');
  if (p.folders.length) bits.push(c.yellow(`in ${p.folders.map((f) => f.replace(process.env.HOME ?? '', '~')).join(', ')}`));
  if (p.includes.length) bits.push(c.cyan(`also opens ${p.includes.join(', ')}`));
  return bits.join(dim(' · '));
}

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
export function renderNotes(notes: Note[], pages: Page[], { empty = 'No notes yet.' } = {}): string {
  if (!notes.length) return dim(empty);
  const out: string[] = [];
  const names = [...new Set([...pages.map((p) => p.name), ...notes.map((n) => n.page)])];
  for (const name of names) {
    const group = notes.filter((n) => n.page === name);
    if (!group.length) continue;
    const p = pages.find((x) => x.name === name);
    out.push('', `${colorOn ? c.cyan('▍') : ''}${title(p?.title ?? name)} ${dim(`· ${plural(group.length, 'note')}`)}`);
    for (const k of KINDS) for (const n of group.filter((x) => x.kind === k)) out.push(noteLine(n));
  }
  if (colorOn) out.push('', `  ${legend()}`);
  return out.join('\n').replace(/^\n/, '');
}

/** The chapters as a neat table. */
export function renderChapters(pages: Page[], counts: Map<string, number>): string {
  const nameW = Math.max(...pages.map((p) => p.title.length), 8) + 2;
  return pages.map((p) => {
    const n = counts.get(p.name) ?? 0;
    const count = n ? c.bold(String(n).padStart(3)) : dim('  0');
    return `  ${pad(title(p.title), nameW)}${count}  ${fitColored(opensText(p), termWidth() - nameW - 10)}`;
  }).join('\n') + `\n\n  ${dim('chapter names for commands:')} ${pages.map((p) => cmd(p.name)).join(dim(', '))}`;
}

/** What a helper would get for a task, laid out for a person. */
export function renderOpened(book: OpenedBook, topic?: string): string {
  const out: string[] = [];
  out.push(topic ? c.bold(`For ${c.italic(`"${topic}"`)} your AI helpers get:`) : c.bold('Your AI helpers get:'));
  for (const { page, why, notes } of book.pages) {
    const reason = why.replace(/"([^"]+)"/g, (_, w: string) => c.yellow(`"${w}"`));
    out.push('', `${colorOn ? c.cyan('▍') : ''}${title(page.title)} ${dim('·')} ${dim(reason)}`);
    if (!notes.length) out.push(dim('  (empty)'));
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

export interface HelperState { name: string; label: string; state: 'ok' | 'partial' | 'off' | 'missing' }

/** The screen you see when you just type `samebook`. */
export function renderHome(opts: {
  version: string; notes: Note[]; pages: Page[]; helpers: HelperState[]; syncOn: boolean;
}): string {
  const { version, notes, pages, helpers, syncOn } = opts;
  const counts = new Map<string, number>();
  for (const n of notes) counts.set(n.page, (counts.get(n.page) ?? 0) + 1);
  const byKind = (k: Kind): number => notes.filter((n) => n.kind === k).length;

  const out: string[] = [];
  out.push('', `  ${c.bold('Samebook')} ${dim(`v${version}`)}  ${dim('· one book of your taste, read by all your AI helpers')}`, '');

  if (!notes.length) {
    out.push(`  Your book is empty. Add your first rule:`, '', `    ${cmd('samebook add')}`, '');
    out.push(`  ${dim('or just tell any AI helper, e.g.')} ${c.italic('"remember: never use purple gradients"')}`);
  } else {
    const word: Record<Kind, [string, string]> = { rule: ['rule', 'rules'], like: ['like', 'likes'], avoid: ['to avoid', 'to avoid'], decision: ['decision', 'decisions'] };
    const kinds = (KINDS as readonly Kind[]).filter((k) => byKind(k))
      .map((k) => `${colorOn ? `${dot(k)} ` : ''}${byKind(k)} ${dim(word[k][byKind(k) === 1 ? 0 : 1])}`).join(colorOn ? '  ' : ', ');
    out.push(`  ${title('Book')}      ${plural(notes.length, 'note')} in ${plural(pages.filter((p) => counts.get(p.name)).length, 'chapter')}   ${kinds}`);
    const shown = pages.filter((p) => counts.get(p.name));
    const nameW = Math.max(...shown.map((p) => p.title.length), 8) + 2;
    for (const p of shown) out.push(`              ${pad(p.title, nameW)}${dim(String(counts.get(p.name)).padStart(3))}`);
    const emptyCh = pages.filter((p) => !counts.get(p.name));
    if (emptyCh.length) out.push(`              ${dim(`empty: ${emptyCh.map((p) => p.title).join(', ')}`)}`);
  }

  out.push('');
  const icon = (h: HelperState): string => (h.state === 'ok' ? c.green('✓') : h.state === 'partial' ? c.yellow('!') : h.state === 'off' ? c.red('✗') : dim('-'));
  const present = helpers.filter((h) => h.state !== 'missing');
  out.push(`  ${title('Helpers')}   ${present.map((h) => `${icon(h)} ${h.label}`).join('   ') || dim('none found')}`);
  if (helpers.some((h) => h.state === 'off' || h.state === 'partial')) out.push(`              ${c.yellow('Something needs fixing:')} ${cmd('samebook doctor')}`);
  out.push(`  ${title('Sharing')}   ${syncOn ? c.green('on') : dim('off · this computer only')}`);

  out.push('', `  ${title('Try')}`,
    `    ${pad(cmd('samebook add'), 26)}${dim('save a rule (it asks you the rest)')}`,
    `    ${pad(cmd('samebook list'), 26)}${dim('read your book')}`,
    `    ${pad(cmd('samebook ui'), 26)}${dim('open it in your browser')}`,
    `    ${pad(cmd('samebook help'), 26)}${dim('everything else')}`, '');
  return out.join('\n');
}
