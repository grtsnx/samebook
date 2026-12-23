// Writing files safely.
import { renameSync, rmSync, writeFileSync } from 'node:fs';

/** Writes a file in one go, so a crash can't leave half of it. Only you can read it. */
export function writeText(file: string, text: string): void {
  const temp = `${file}.${process.pid}.part`;
  try {
    writeFileSync(temp, text, { mode: 0o600 });
    renameSync(temp, file);
  } finally { rmSync(temp, { force: true }); }
}

export const writeJson = (file: string, data: unknown): void => writeText(file, JSON.stringify(data, null, 2) + '\n');
