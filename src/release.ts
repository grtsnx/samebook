// Finding out whether a newer Samebook has been published.
const LATEST = 'https://raw.githubusercontent.com/grtsnx/samebook/main/package.json';

/** The newest published version, or undefined when it can't be checked. */
export async function latestVersion(): Promise<string | undefined> {
  try {
    const r = await fetch(LATEST, { signal: AbortSignal.timeout(8_000) });
    const { version } = await r.json() as { version?: unknown };
    return typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version : undefined;
  } catch { return undefined; }
}

export function isNewer(a: string, b: string): boolean {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i]! > y[i]!;
}
