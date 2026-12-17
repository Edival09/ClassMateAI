import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withFileLock } from '../src/lock.mjs';

test('blocco: le operazioni con lo stesso nome non si sovrappongono', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-lock-'));
  const traccia = [];
  const lavoro = (n) => withFileLock('x', async () => { traccia.push(`+${n}`); await new Promise((r) => setTimeout(r, 40)); traccia.push(`-${n}`); }, { dir });
  await Promise.all([lavoro(1), lavoro(2)]);
  assert.deepEqual(traccia, ['+1', '-1', '+2', '-2']);
  assert.equal(fs.existsSync(path.join(dir, 'x.lock')), false);
});

test('blocco: quello lasciato da un processo morto viene ignorato', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-lock-'));
  fs.writeFileSync(path.join(dir, 'x.lock'), '999999');
  assert.equal(await withFileLock('x', async () => 'ok', { dir, waitMs: 2000 }), 'ok');
});

test('blocco: quello di un processo vivo non viene tolto finche\' lavora', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-lock-'));
  fs.writeFileSync(path.join(dir, 'x.lock'), String(process.ppid));
  await assert.rejects(withFileLock('x', async () => 'ok', { dir, waitMs: 600, messaggio: 'occupato' }), /occupato/);
});
