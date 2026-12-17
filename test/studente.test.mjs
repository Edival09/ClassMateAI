import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { studenteDaProfilo, descrizione } from '../src/studente.mjs';
import { salvaOrario, leggiOrario, buildOrario } from '../src/orario.mjs';

const db = () => { const d = new DatabaseSync(':memory:'); d.exec('CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT)'); return d; };

test('lo studente si legge dal profilo DidUP', () => {
  const s = studenteDaProfilo({ anno: { anno: '2026' }, alunno: { nome: 'MARIA ROSA', cognome: "DELL'ORTO" }, scheda: { anno: 2026, classe: { desDenominazione: '3', desSezione: 'B' }, corso: { descrizione: 'LICEO LINGUISTICO' }, scuola: { descrizione: 'I.I.S. ROSSI' } } });
  assert.deepEqual([s.nome, s.cognome, s.classe, s.anno], ['Maria Rosa', "Dell'Orto", '3B', '2026/27']);
  assert.match(descrizione(s), /Maria Rosa Dell'Orto \(classe 3B, Liceo Linguistico, I\.I\.S\. ROSSI, a\.s\. 2026\/27\)/);
  assert.equal(studenteDaProfilo({}), null);
  assert.equal(descrizione(null), 'uno studente');
});

test('orario: si salva solo con materie di DidUP e senza orario si chiede di inserirlo', () => {
  const d = db();
  assert.equal(leggiOrario(d), null);
  assert.equal(buildOrario({ oggi: '2026-11-09', diario: null, orario: null }).configurato, false);
  assert.throws(() => salvaOrario(d, { 1: ['Inventata'] }, ['Italiano']), /non valida/);
  assert.throws(() => salvaOrario(d, {}, ['Italiano']), /almeno un giorno/);
  salvaOrario(d, { 1: ['Italiano', 'Storia'], 3: ['Italiano'] }, ['Italiano', 'Storia']);
  const o = buildOrario({ oggi: '2026-11-08', diario: { giorni: [{ data: '2026-11-09', voci: [{ tipo: 'verifica', materia: 'Storia', titolo: 'v' }] }] }, giorni: 2, orario: leggiOrario(d), classe: '3B' });
  assert.equal(o.configurato, true);
  assert.deepEqual(o.giorni.map((g) => g.ore.length), [2, 1]);
  assert.equal(o.giorni[0].ore[1].verifica, true);
});
