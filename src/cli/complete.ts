// Tab completion. The shell asks `samebook __complete <words so far>` and prints one
// suggestion per line as "value:description". The shell scripts below do the rest.
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { TIMES } from '../auto-backup.ts';
import { knownGuides } from '../guides.ts';
import { listBackups, samebookHome, type Store } from '../store.ts';
import { KINDS } from '../types.ts';

export interface CompletableCommand { names: string[]; group: string; summary: string }

const NOTE_COMMANDS = new Set(['edit', 'change', 'rm', 'forget', 'remove', 'delete', 'history']);
const CHAPTER_SUBS: Record<string, string> = {
  add: 'make a chapter', edit: 'change a chapter', pin: 'open it in a folder', unpin: 'stop opening it in a folder',
  include: 'open another chapter with it', exclude: 'stop opening another chapter with it', rm: 'remove a chapter',
};
const FLAGS: Record<string, string> = {
  '--page': 'chapter', '--kind': 'rule, like, avoid or decision', '--why': 'the reason', '--here': 'the chapter for this folder',
  '--all': 'include forgotten notes', '--json': 'data for scripts', '--yes': 'don’t ask', '--help': 'help for this command',
};
const HELPERS = ['claude', 'codex', 'cursor', 'gemini', 'antigravity', 'all'];

const clean = (s: string): string => s.replace(/[:\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

/** Suggestions for the last word in `words` (which may be empty). */
export function complete(words: string[], commands: CompletableCommand[], store: () => Store): string[] {
  const cur = words.at(-1) ?? '';
  const before = words.slice(0, -1);
  const prev = before.at(-1);
  const cmdName = before[0];
  const command = cmdName ? commands.find((x) => x.names.includes(cmdName)) : undefined;
  const main = command?.names[0];
  const positional = before.slice(1).filter((w) => !w.startsWith('-'));

  const chapters = (): string[] => store().pages().map((p) => `${p.name}:${clean(p.title)}`);
  const notes = (inactive = false): string[] => store().list({ inactive })
    .filter((n) => !inactive || n.deleted_at)
    .map((n) => `${n.id}:${clean(`${n.kind} · ${n.text}`)}`);

  const daily = (): string[] => listBackups().filter((f) => f.startsWith('samebook-')).map((f) => `${f.replace(/^samebook-|\.db$/g, '')}:daily copy`);

  let out: string[] = [];
  if (!cmdName) {
    out = commands.filter((x) => x.group !== 'Hidden').map((x) => `${x.names[0]}:${clean(x.summary)}`);
    out.push('help:help for any command');
  } else if (prev === '-p' || prev === '--page' || prev === '-c' || prev === '--chapter') out = chapters();
  else if (prev === '-k' || prev === '--kind') out = KINDS.map((k) => `${k}:`);
  else if (cur.startsWith('-')) out = Object.entries(FLAGS).map(([f, d]) => `${f}:${d}`);
  else if (main === 'list' || main === 'chapters') out = positional.length ? [] : chapters();
  else if (main && NOTE_COMMANDS.has(main)) out = positional.length ? [] : notes();
  else if (main === 'restore') out = positional.length ? [] : [...daily(), ...notes(true)];
  else if (main === 'chapter') {
    if (!positional.length) out = Object.entries(CHAPTER_SUBS).map(([s, d]) => `${s}:${d}`);
    else if (positional.length === 1 && positional[0] !== 'add') out = chapters();
    else if (positional.length === 2 && (positional[0] === 'include' || positional[0] === 'exclude')) out = chapters();
  } else if (main === 'connect' || main === 'disconnect') out = positional.length ? [] : [...HELPERS, ...knownGuides()].map((h) => `${h}:`);
  else if (main === 'help') out = positional.length ? [] : commands.filter((x) => x.group !== 'Hidden').map((x) => `${x.names[0]}:`);
  else if (main === 'sync') out = positional.length ? [] : ['setup:share through a private git repo', 'off:stop sharing'];
  else if (main === 'backup') out = !positional.length ? ['auto:choose how often it backs up by itself']
    : positional.length === 1 && positional[0] === 'auto' ? [...Object.entries(TIMES).map(([t, { label }]) => `${t}:${label}`), 'off:only when you ask'] : [];
  else if (main === 'share') out = chapters();
  else if (main === 'completion') out = positional.length ? [] : ['zsh:', 'bash:', 'fish:', 'install:set it up for your shell'];
  return out.filter((x) => x.startsWith(cur));
}

// ---- shell scripts --------------------------------------------------------------
export const SHELLS = ['zsh', 'bash', 'fish'] as const;
export type Shell = (typeof SHELLS)[number];

export function script(shell: Shell): string {
  if (shell === 'zsh') return `# samebook tab completion (zsh)
(( $+functions[compdef] )) || { autoload -Uz compinit && compinit; }
_samebook() {
  local -a items
  items=("\${(@f)$(samebook __complete "\${(@)words[2,CURRENT]}" 2>/dev/null)}")
  [[ -n "\${items[1]}" ]] && _describe -V samebook items
}
compdef _samebook samebook
`;
  if (shell === 'bash') return `# samebook tab completion (bash)
_samebook() {
  local IFS=$'\\n'
  COMPREPLY=($(samebook __complete "\${COMP_WORDS[@]:1:COMP_CWORD}" 2>/dev/null | cut -d: -f1))
}
complete -F _samebook samebook
`;
  return `# samebook tab completion (fish)
complete -c samebook -f -a '(samebook __complete (commandline -opc)[2..-1] (commandline -ct) 2>/dev/null | string replace ":" \\t)'
`;
}

export function detectShell(): Shell | undefined {
  const sh = (process.env.SHELL ?? '').split('/').at(-1);
  return SHELLS.find((s) => s === sh);
}

/** Save the script under ~/.samebook and load it from the shell's startup file. */
export function install(shell: Shell): { file: string; rc: string; added: boolean } {
  const dir = samebookHome();
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `completion.${shell}`);
  writeFileSync(file, script(shell));
  const home = homedir();
  const rc = shell === 'zsh' ? join(process.env.ZDOTDIR ?? home, '.zshrc')
    : shell === 'bash' ? join(home, process.platform === 'darwin' ? '.bash_profile' : '.bashrc')
    : join(home, '.config', 'fish', 'conf.d', 'samebook.fish');
  const line = shell === 'fish' ? `source ${file}` : `[ -f "${file}" ] && source "${file}"  # samebook tab completion`;
  const current = existsSync(rc) ? readFileSync(rc, 'utf8') : '';
  if (current.includes(file)) return { file, rc, added: false };
  mkdirSync(join(rc, '..'), { recursive: true });
  appendFileSync(rc, `${current && !current.endsWith('\n') ? '\n' : ''}${line}\n`);
  return { file, rc, added: true };
}
