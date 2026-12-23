// Whole-book backups: one readable JSON file, saved wherever you like.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { writeJson } from './files.ts';
import { fromHome } from './git.ts';
import { addFolderGuide } from './import-guide.ts';
import { backupsDir, openStore, samebookHome, type BookData, type Store } from './store.ts';

const FORMAT = 'samebook-backup';
const BACKUP_FILE = /^samebook-\d{4}-\d{2}-\d{2}(-\d+)?\.json$/;

// ---- what you chose last time --------------------------------------------------
export interface BackupSettings {
  /** The folder you chose. */
  backupTo?: string;
  /** How often to back up without being asked: hourly, daily, weekly, monthly or off. Missing if you were never asked. */
  auto?: string;
  /** When the book was last safe in that folder, and when we last tried. */
  savedAt?: string;
  triedAt?: string;
  /** Why the last try didn't work. */
  problem?: string;
  /** Strict mode: finished work is checked against the rules. On unless this is false. */
  strict?: boolean;
}

const settingsFile = (): string => join(samebookHome(), 'config.json');

export function readSettings(): BackupSettings {
  try { return JSON.parse(readFileSync(settingsFile(), 'utf8')) as BackupSettings; } catch { return {}; }
}
export const saveSettings = (changes: BackupSettings): void => writeJson(settingsFile(), { ...readSettings(), ...changes });
export const savedPlace = (): string | undefined => readSettings().backupTo;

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
/** Saves the whole book in a folder, never over an older backup. Returns the file. */
export function backupTo(store: Store, place: string): string {
  const folder = fromHome(place);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`there's no folder at ${place}`);
  const name = `samebook-${new Date().toISOString().slice(0, 10)}`;
  let file = join(folder, `${name}.json`);
  for (let i = 2; existsSync(file); i++) file = join(folder, `${name}-${i}.json`);
  const now = new Date().toISOString();
  writeJson(file, { format: FORMAT, saved_at: now, ...store.dump() });
  addFolderGuide(folder);
  saveSettings({ backupTo: folder, savedAt: now, problem: undefined });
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
