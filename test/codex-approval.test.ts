import { test, expect } from 'bun:test';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexApproval, readApproval } from '../src/codex-approval.ts';

const hook = (trustStatus?: string, more: object = {}): object => ({ command: '"/bun" "/x/samebook.ts" hook codex', enabled: true, trustStatus, ...more });
const list = (...hooks: object[]): object => ({ data: [{ hooks }] });

test('codex approval: every Samebook hook has to be approved', () => {
  expect(readApproval(list(hook('trusted'), hook('managed')))).toBe('approved');
  expect(readApproval(list(hook('trusted'), hook('untrusted')))).toBe('waiting');
  expect(readApproval(list(hook('modified')))).toBe('waiting');
  expect(readApproval(list(hook('trusted', { enabled: false })))).toBe('waiting');
  // Someone else's hook doesn't count.
  expect(readApproval(list(hook('trusted'), { command: 'say hi', trustStatus: 'untrusted' }))).toBe('approved');
  for (const odd of [undefined, {}, list(), list(hook())]) expect(readApproval(odd)).toBe('unknown');
});

test.skipIf(process.platform === 'win32')('codex approval: asks Codex, and copes when it cannot answer', async () => {
  const codex = (script: string): string => {
    const file = join(mkdtempSync(join(tmpdir(), 'samebook-test-')), 'codex');
    writeFileSync(file, `#!/bin/sh\n${script}\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const answers = `read a; echo '{"id":1,"result":{}}'; read b; read c; echo '{"id":2,"result":${JSON.stringify(list(hook('trusted')))}}'`;
  expect(await codexApproval(codex(answers))).toBe('approved');
  expect(await codexApproval(codex('exit 1'))).toBe('unknown');
  expect(await codexApproval('/nowhere/codex')).toBe('unknown');
  expect(await codexApproval(null)).toBe('unknown');
});
