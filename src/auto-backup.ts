// Backups that run by themselves, as often as you choose.
//
// Nothing is installed on the computer for this. Whenever you use Samebook, or an AI tool that has it, we look
// whether a backup is due. If it is, a separate process makes it, so nobody waits.
import { spawn } from 'node:child_process';
import { closeSync, openSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { backupTo, backupsIn, readBackup, readSettings, saveSettings, type BackupSettings } from './backup.ts';
import { samebookHome, type Store } from './store.ts';
import { errorMessage } from './types.ts';

const BIN = fileURLToPath(new URL('../bin/samebook.ts', import.meta.url));
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

export const TIMES = {
  hourly: { every: HOUR, label: 'Every hour' },
  daily: { every: DAY, label: 'Every day' },
  weekly: { every: 7 * DAY, label: 'Every week' },
  monthly: { every: 30 * DAY, label: 'Every month' },
} as const;
export type Time = keyof typeof TIMES;
export const isTime = (t: unknown): t is Time => typeof t === 'string' && Object.hasOwn(TIMES, t);

/** After a try, wait this long before the next one, so a missing USB stick isn't looked for all day. */
const TRY_AGAIN = 10 * MINUTE;
const LOCK_IS_OLD = 10 * MINUTE;

/** True when this long has passed. A date in the future means the clock was changed, so that counts too. */
const passed = (since: string | undefined, wait: number, now: number): boolean => {
  const ago = now - Date.parse(since ?? '');
  return !(ago >= 0 && ago < wait);
};

export const isDue = (s: BackupSettings, now = Date.now()): boolean =>
  !!s.backupTo && isTime(s.auto) && passed(s.savedAt, TIMES[s.auto].every, now) && passed(s.triedAt, TRY_AGAIN, now);

/** Makes a backup in a separate process if it's time for one. Never throws, never waits. */
export function backUpIfDue(): void {
  try {
    if (!isDue(readSettings())) return;
    const child = spawn(process.execPath, [BIN, 'auto-backup'], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch { /* a missed backup must never break anything */ }
}

/** Several chats can start at once. Only one of them gets to make the backup. */
function takeTurn(): (() => void) | undefined {
  const lock = join(samebookHome(), 'auto-backup.lock');
  try { if (Date.now() - statSync(lock).mtimeMs > LOCK_IS_OLD) rmSync(lock, { force: true }); } catch { /* no lock */ }
  try { closeSync(openSync(lock, 'wx')); } catch { return undefined; }
  return () => rmSync(lock, { force: true });
}

const sameBook = (store: Store, file: string): boolean => {
  try {
    const { pages, notes } = readBackup(file);
    return JSON.stringify({ pages, notes }) === JSON.stringify(store.dump());
  } catch { return false; }
};

/** Makes the backup if it's still due. When nothing changed since the last one, no new file is made. */
export function autoBackup(store: Store): void {
  const done = takeTurn();
  if (!done) return;
  try {
    const settings = readSettings();
    if (!isDue(settings)) return;
    saveSettings({ triedAt: new Date().toISOString() });
    try {
      const newest = backupsIn(settings.backupTo!)[0];
      if (newest && sameBook(store, newest.file)) saveSettings({ savedAt: new Date().toISOString(), problem: undefined });
      else backupTo(store, settings.backupTo!);
    } catch (e) { saveSettings({ problem: errorMessage(e) }); }
  } finally { done(); }
}
