// Whole-book backups: one readable JSON file, saved wherever you like.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fromHome } from './git.ts';
import { backupsDir, openStore, samebookHome, type BookData, type Store } from './store.ts';

const FORMAT = 'samebook-backup';
const BACKUP_FILE = /^samebook-\d{4}-\d{2}-\d{2}(-\d+)?\.json$/;

// ---- the place you chose last time ---------------------------------------------
const configFile = (): string => join(samebookHome(), 'config.json');

export function savedPlace(): string | undefined {
  try { return (JSON.parse(readFileSync(configFile(), 'utf8')) as { backupTo?: string }).backupTo; } catch { return undefined; }
}
const rememberPlace = (folder: string): void => writeFileSync(configFile(), JSON.stringify({ backupTo: folder }, null, 2) + '\n');

/** Folders on this computer that are good for backups. */
export function suggestedPlaces(home: string = homedir()): { label: string; folder: string }[] {
  const places = [
    { label: 'iCloud Drive', folder: join(home, 'Library/Mobile Documents/com~apple~CloudDocs') },
    { label: 'Dropbox', folder: join(home, 'Dropbox') },
    { label: 'OneDrive', folder: join(home, 'OneDrive') },
  ];
  const cloud = join(home, 'Library/CloudStorage');
  if (existsSync(cloud)) {
    for (const d of readdirSync(cloud)) {
      if (d.startsWith('GoogleDrive')) places.push({ label: 'Google Drive', folder: join(cloud, d, 'My Drive') });
      else if (d.startsWith('Dropbox')) places.push({ label: 'Dropbox', folder: join(cloud, d) });
      else if (d.startsWith('OneDrive')) places.push({ label: 'OneDrive', folder: join(cloud, d) });
    }
  }
  places.push({ label: 'Documents', folder: join(home, 'Documents') });
  return places.filter((x) => existsSync(x.folder));
}

// ---- saving ---------------------------------------------------------------------
/** Writes a file in one go, so a crash can't leave half a backup. Only you can read it. */
export function writeWhole(file: string, data: unknown): void {
  const temp = `${file}.part`;
  try {
    writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    renameSync(temp, file);
  } finally { rmSync(temp, { force: true }); }
}

/** Saves the whole book in a folder, never over an older backup. Returns the file. */
export function backupTo(store: Store, place: string): string {
  const folder = fromHome(place);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`there's no folder at ${place}`);
  const name = `samebook-${new Date().toISOString().slice(0, 10)}`;
  let file = join(folder, `${name}.json`);
  for (let i = 2; existsSync(file); i++) file = join(folder, `${name}-${i}.json`);
  writeWhole(file, { format: FORMAT, saved_at: new Date().toISOString(), ...store.dump() });
  rememberPlace(folder);
  return file;
}

// ---- reading --------------------------------------------------------------------
export interface BackupFile { file: string; label: string }

/** The backups in a folder, newest first. */
export function backupsIn(folder: string): BackupFile[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((f) => BACKUP_FILE.test(f))
    .map((f) => ({ file: join(folder, f), label: f.replace(/^samebook-|\.json$/g, ''), at: statSync(join(folder, f)).mtimeMs }))
    .sort((a, b) => b.at - a.at).map(({ file, label }) => ({ file, label }));
}

/** Finds the backup someone means: a file, a folder (its newest one), or the date of a daily copy. */
export function findBackup(what: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(what)) {
    const daily = join(backupsDir(), `samebook-${what}.db`);
    return existsSync(daily) ? daily : undefined;
  }
  const path = fromHome(what);
  if (!existsSync(path)) return undefined;
  return statSync(path).isDirectory() ? backupsIn(path)[0]?.file : path;
}

export const isBook = (data: unknown): data is BookData => {
  const d = data as { pages?: unknown; notes?: unknown } | null;
  return Array.isArray(d?.pages) && Array.isArray(d.notes);
};

export function readBackup(file: string): BookData {
  if (file.endsWith('.db')) {
    // Open a copy, so the backup itself is never changed.
    const temp = mkdtempSync(join(tmpdir(), 'samebook-read-'));
    try {
      copyFileSync(file, join(temp, 'samebook.db'));
      const copy = openStore(temp);
      try { return copy.dump(); } finally { copy.close(); }
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }
  if (!existsSync(file)) throw new Error(`there's no file at ${file}`);
  let data: unknown;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { data = undefined; }
  if (!isBook(data)) throw new Error(`${basename(file)} isn't a Samebook backup`);
  return data;
}

/** Puts the book back to how it was in a backup. Keeps a copy of today's book first and returns it. */
export function restoreBook(store: Store, file: string): string {
  const data = readBackup(file);
  const safety = join(backupsDir(), `before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  mkdirSync(dirname(safety), { recursive: true });
  store.saveCopy(safety);
  store.restoreFrom(data);
  return safety;
}
