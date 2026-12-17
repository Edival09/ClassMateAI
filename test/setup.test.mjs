import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

process.env.CLASSMATE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-setup-'));
const { _test, stato } = await import('../src/setup.mjs');
const { preparaAssistente } = await import('../src/assistente.mjs');

const serve = (body) => new Promise((ok) => {
  const s = http.createServer((q, r) => { r.writeHead(200); r.end(body); }).listen(0, '127.0.0.1', () => ok(s));
});

test('scaricamento del modello: accetta solo il file con dimensione e hash attesi', async () => {
  const dati = crypto.randomBytes(5000);
  const sha = crypto.createHash('sha256').update(dati).digest('hex');
  const s = await serve(dati); const url = `http://127.0.0.1:${s.address().port}/m.bin`;
  const dest = path.join(process.env.CLASSMATE_HOME, 'm', 'ok.bin');
  await _test.scaricaModello(url, dest, { byte: dati.length, sha });
  assert.equal(fs.statSync(dest).size, dati.length);
  assert.equal(fs.existsSync(dest + '.part'), false);
  const cattivo = path.join(process.env.CLASSMATE_HOME, 'm', 'ko.bin');
  await assert.rejects(_test.scaricaModello(url, cattivo, { byte: dati.length, sha: 'x'.repeat(64) }), /diverso/);
  assert.equal(fs.existsSync(cattivo), false);
  assert.equal(fs.existsSync(cattivo + '.part'), false);
  s.close();
});

test('lo stato descrive cio che manca su un Mac senza dati', async () => {
  const s = await stato();
  assert.equal(s.didup.collegato, false);
  assert.equal(s.dettatura.modello, false);
  assert.ok('installato' in s.claude && 'trovato' in s.browser);
});

test('la cartella dell\'assistente punta al Node e al codice in uso', () => {
  const d = preparaAssistente();
  const mcp = JSON.parse(fs.readFileSync(path.join(d, '.mcp.json'), 'utf8'));
  assert.equal(mcp.mcpServers['classmate-ai'].command, process.execPath);
  assert.ok(fs.existsSync(mcp.mcpServers['classmate-ai'].args[0]));
  assert.match(fs.readFileSync(path.join(d, 'CLAUDE.md'), 'utf8'), /REGOLE/);
});
