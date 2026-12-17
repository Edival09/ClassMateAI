import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { leggiSessione, registraSessione } from '../src/sessione.mjs';
import { plistRinnovo } from '../src/setup.mjs';

const db = () => { const d = new DatabaseSync(':memory:'); d.exec('CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT)'); return d; };

test('sessione: un errore di rete non fa credere scaduto l\'accesso e non cancella l\'ultimo rinnovo', () => {
  const d = db();
  registraSessione(d, 'ok', null, new Date('2026-11-10T10:00:00Z'));
  registraSessione(d, 'errore', 'rete', new Date('2026-11-10T16:00:00Z'));
  const s = leggiSessione(d);
  assert.equal(s.esito, 'errore');
  assert.equal(s.ultimo_rinnovo, '2026-11-10T10:00:00.000Z');
  registraSessione(d, 'scaduta', 'login', new Date('2026-11-11T16:00:00Z'));
  assert.equal(leggiSessione(d).esito, 'scaduta');
  assert.equal(leggiSessione(d).cookie_scade, null);
});

test('attivita\' in background: elenco di programma valido e ogni 6 ore', () => {
  const p = plistRinnovo();
  assert.match(p, /<integer>21600<\/integer>/);
  assert.match(p, /<string>rinnova<\/string>/);
});
