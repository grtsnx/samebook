// The questions Samebook asks when you leave something out (only in a real terminal).
import * as p from '@clack/prompts';
import { isTime, TIMES, type Time } from '../auto-backup.ts';
import { guessKind, type ImportedRule } from '../importer.ts';
import { DEFAULT_PAGE, guessPage, pageName, type Store } from '../store.ts';
import { KINDS, type Kind, type NewNote, type NewPage, type Note, type NoteChanges, type Similar } from '../types.ts';
import { c, dim, dot, fit, KIND_HINT, KIND_WORD } from './style.ts';

const NEW = '__new__';

/** Stop cleanly when someone presses Ctrl+C or Esc. */
export function orQuit<T>(value: T, message = 'Nothing changed.'): Exclude<T, symbol> {
  if (p.isCancel(value)) { p.cancel(message); process.exit(0); }
  return value as Exclude<T, symbol>;
}

const kindOptions = (): { value: Kind; label: string; hint: string }[] =>
  KINDS.map((k) => ({ value: k, label: `${dot(k)} ${KIND_WORD[k][0]!.toUpperCase()}${KIND_WORD[k].slice(1)}`, hint: KIND_HINT[k] }));

export async function askChapterName(store: Store, message: string, initial: string): Promise<string> {
  const choice = orQuit(await p.select({
    message,
    initialValue: store.page(initial) ? initial : DEFAULT_PAGE,
    maxItems: 10,
    options: [
      ...store.pages().map((pg) => ({ value: pg.name, label: pg.title, hint: pg.opens === 'always' ? 'always open' : undefined })),
      { value: NEW, label: c.cyan('+ New chapter…') },
    ],
  }));
  if (choice !== NEW) return choice;
  const name = orQuit(await p.text({ message: 'Name of the new chapter', placeholder: 'e.g. Marketing',
    validate: (v) => (!v?.trim() ? 'Give it a name' : store.page(pageName(v)) ? 'That chapter already exists' : undefined) }));
  return name.trim();
}

/** Ask for a new note. Anything already given is not asked again. */
export async function askNote(store: Store, given: Partial<NewNote>): Promise<NewNote> {
  p.intro(c.inverse(' Add to your Samebook '));
  const text = given.text?.trim() || orQuit(await p.text({
    message: 'What should your AI helpers remember?',
    placeholder: 'e.g. No purple gradients',
    validate: (v) => (v?.trim() ? undefined : 'Type something to remember'),
  })).trim();
  const kind = given.kind ?? orQuit(await p.select({ message: 'What kind of note is it?', initialValue: guessKind(text), options: kindOptions() }));
  const page = given.page ?? await askChapterName(store, 'Which chapter?', guessPage(store, text));
  const why = given.why ?? (orQuit(await p.text({ message: `Why? ${dim('(optional, press Enter to skip)')}`, placeholder: 'helps helpers apply it well', defaultValue: '' })).trim() || undefined);
  return { text, kind, page, why };
}

/** A new note looks like it repeats or clashes with an old one: ask which wins. */
export async function askClash(newNote: Note, { note: old, opposite }: Similar): Promise<'new' | 'both' | 'old'> {
  p.log.warn(`${opposite ? 'This may clash with something you saved before' : 'You saved something like this before'}:\n${dot(old.kind)} ${old.text}`);
  return orQuit(await p.select({
    message: opposite ? 'Which one should your AI helpers follow?' : 'Which one do you want to keep?',
    initialValue: opposite ? 'new' as const : 'both' as const,
    options: [
      { value: 'new' as const, label: `The new one`, hint: `forget "${fit(old.text, 40)}"` },
      { value: 'both' as const, label: 'Keep both', hint: opposite ? 'they don’t really clash' : 'they say different things' },
      { value: 'old' as const, label: 'The old one', hint: `don’t keep "${fit(newNote.text, 40)}"` },
    ],
  }), 'Kept both.');
}

/** Pick a note from a searchable list. */
export async function pickNote(store: Store, message: string, { inactive = false } = {}): Promise<Note> {
  const notes = store.list({ inactive }).filter((n) => !inactive || n.deleted_at || n.superseded_by);
  if (!notes.length) { p.log.info(inactive ? 'Nothing has been forgotten.' : 'Your book is empty.'); process.exit(0); }
  const pages = store.pages();
  const id = orQuit(await p.autocomplete({
    message,
    placeholder: 'type to search',
    maxItems: 12,
    options: notes.map((n) => ({
      value: n.id,
      label: `${dot(n.kind)} ${fit(n.text, 70)}`,
      hint: pages.find((x) => x.name === n.page)?.title ?? n.page,
    })),
  }));
  return store.get(id)!;
}

/** Ask what to change about a note. */
export async function askChanges(store: Store, n: Note): Promise<NoteChanges> {
  const what = orQuit(await p.multiselect({
    message: `What do you want to change? ${dim('(space to pick, enter to go)')}`,
    required: true,
    options: [
      { value: 'text', label: 'The words', hint: fit(n.text, 40) },
      { value: 'kind', label: 'The kind', hint: KIND_WORD[n.kind] },
      { value: 'page', label: 'The chapter', hint: n.page },
      { value: 'why', label: 'The reason', hint: n.why ? fit(n.why, 40) : 'none yet' },
    ],
  }));
  const ch: NoteChanges = {};
  if (what.includes('text')) ch.text = orQuit(await p.text({ message: 'New wording', initialValue: n.text, validate: (v) => (v?.trim() ? undefined : 'Can’t be empty') }));
  if (what.includes('kind')) ch.kind = orQuit(await p.select({ message: 'Kind', initialValue: n.kind, options: kindOptions() }));
  if (what.includes('page')) ch.page = await askChapterName(store, 'Move to which chapter?', n.page);
  if (what.includes('why')) ch.why = orQuit(await p.text({ message: 'Why?', initialValue: n.why ?? '', defaultValue: '' }));
  return ch;
}

/** Ask for a new chapter. */
export async function askChapter(store: Store, given: Partial<NewPage>): Promise<NewPage> {
  p.intro(c.inverse(' New chapter '));
  const name = given.name ?? orQuit(await p.text({ message: 'Chapter name', placeholder: 'e.g. Marketing',
    validate: (v) => (!v?.trim() ? 'Give it a name' : store.page(pageName(v)) ? 'That chapter already exists' : undefined) }));
  const about = given.about ?? (orQuit(await p.text({
    message: `What goes in it? ${dim('(these words decide which tasks open it)')}`,
    placeholder: 'e.g. ads, landing pages, launch posts, pricing copy', defaultValue: '' })).trim() || undefined);
  const opens = given.opens ?? orQuit(await p.select({ message: 'When should it open?', options: [
    { value: 'topic' as const, label: 'When a task is about it', hint: 'recommended' },
    { value: 'always' as const, label: 'In every task' },
  ] }));
  const others = store.pages().filter((x) => x.name !== DEFAULT_PAGE);
  const includes = given.includes ?? (others.length ? orQuit(await p.multiselect({
    message: `Open other chapters with it? ${dim('(optional; space to pick, enter to skip)')}`,
    required: false,
    options: others.map((x) => ({ value: x.name, label: x.title })),
  })) : []);
  return { name, about, opens, includes };
}

/** Choose which found rules to import, and where. */
export async function askImport(found: ImportedRule[]): Promise<{ rules: ImportedRule[]; split: boolean } | null> {
  const picked = orQuit(await p.multiselect({
    message: `Found ${found.length} rules. Which should be saved? ${dim('(space to toggle, enter to save)')}`,
    initialValues: found.map((_, i) => i),
    required: false,
    maxItems: 14,
    options: found.map((r, i) => ({ value: i, label: `${dot(r.kind)} ${fit(r.text, 70)}`, hint: r.heading || undefined })),
  }));
  if (!picked.length) return null;
  const headings = new Set(found.map((r) => r.heading).filter(Boolean));
  const split = headings.size > 1 ? orQuit(await p.confirm({ message: `Put each heading in its own chapter? (${[...headings].slice(0, 4).join(', ')}${headings.size > 4 ? '…' : ''})`, initialValue: true })) : false;
  return { rules: picked.map((i) => found[i]!), split };
}

const GIT = '__git__', TYPED = '__typed__', ONE_NOTE = '__note__';

/** Where should backups go? Gives back a folder or the address of a git repo. */
export async function askBackupPlace(places: { label: string; folder: string }[]): Promise<string> {
  const choice = orQuit(await p.select({
    message: 'Where should your backup go?',
    options: [
      ...places.map((x) => ({ value: x.folder, label: x.label })),
      { value: GIT, label: 'A private GitHub repo', hint: 'also keeps your computers in step' },
      { value: TYPED, label: 'Somewhere else…', hint: 'a USB stick or any folder' },
    ],
  }), 'Nothing was backed up.');
  if (choice !== GIT && choice !== TYPED) return choice;
  return orQuit(await p.text({
    message: choice === GIT ? 'Address of your private repo' : 'Which folder?',
    placeholder: choice === GIT ? 'https://github.com/you/my-samebook.git' : '/Volumes/MyUSB',
    validate: (v) => (v?.trim() ? undefined : 'Type a place'),
  }), 'Nothing was backed up.').trim();
}

/** How often should it back up by itself? */
export async function askHowOften(now: string | undefined): Promise<Time | 'off'> {
  return orQuit(await p.select<Time | 'off'>({
    message: 'How often should Samebook back up by itself?',
    initialValue: isTime(now) || now === 'off' ? now : 'daily',
    options: [
      ...(Object.keys(TIMES) as Time[]).map((t) => ({ value: t, label: TIMES[t].label })),
      { value: 'off', label: 'Never. Only when I ask', hint: 'run samebook backup yourself' },
    ],
  }), 'Nothing changed. Choose any time with: samebook backup auto');
}

/** Which backup? Gives back its file, or undefined for "just one note". */
export async function askBackup(files: { file: string; label: string; hint: string }[]): Promise<string | undefined> {
  const choice = orQuit(await p.select({
    message: 'What do you want to bring back?', maxItems: 12,
    options: [
      { value: ONE_NOTE, label: 'Just one note I forgot' },
      ...files.map((f) => ({ value: f.file, label: `My whole book from ${f.label}`, hint: f.hint })),
    ],
  }));
  return choice === ONE_NOTE ? undefined : choice;
}

export const askYes = async (message: string): Promise<boolean> => orQuit(await p.confirm({ message, initialValue: false }));

/** Which chapters do you want to share? */
export async function askChapters(store: Store): Promise<string[]> {
  const full = store.pages().filter((x) => store.list({ pages: [x.name] }).length);
  if (!full.length) return [];
  return orQuit(await p.multiselect({
    message: `Which chapters do you want to share? ${dim('(space to pick, enter to go)')}`, required: true,
    options: full.map((x) => ({ value: x.name, label: x.title, hint: `${store.list({ pages: [x.name] }).length} notes` })),
  }), 'Nothing was shared.');
}
