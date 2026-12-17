import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.mjs';
import { applySnapshot } from '../src/sync.mjs';
import { buildDiario } from '../src/diario.mjs';
import { normalizzaTesti, parseNormalizzati, daNormalizzare } from '../src/normalizza.mjs';
import { pulizia } from '../src/pulizia.mjs';

const OGGI = '2026-11-10';
const snap = (compito = 'portare tavola periodica e calcolcolatrice') => ({
  registro: [{ pk: 'L1', datGiorno: '2026-11-09', ora: 3, materia: 'SCIENZE NATURALI - Liceo', docente: 'F', attivita: '', compiti: [{ compito, dataConsegna: '2026-11-11' }] }],
  voti: [], noteDisciplinari: [], bachecaAlunno: [], listaDocentiClasse: [], listaMaterie: [], listaPeriodi: [],
  promemoria: [{ pk: 'P1', datGiorno: '2026-11-12', oraInizio: '00:00', desAnnotazioni: 'verifica stor. mer 12 - fino a p.55', docente: 'DS' }],
  bacheca: [], tasse: [],
});
const risposta = (extra = {}) => JSON.stringify([
  { id: 'N1', tipo: 'compito', materia: 'Chimica', titolo: 'Portare tavola periodica e calcolatrice', argomento: null, dettagli: null, modalita: null, per_verifica: false, ...extra },
  { id: 'N2', tipo: 'verifica', materia: 'Storia', titolo: 'Verifica di Storia', argomento: null, dettagli: 'Studiare fino a pag. 55', modalita: 'scritta', per_verifica: false },
]);

test('compiti e verifiche riscritti in forma uniforme, con originale conservato', async () => {
  const db = openDb(':memory:'); applySnapshot(db, snap());
  const rep = await normalizzaTesti(db, { oggi: OGGI, ask: async () => ({ text: risposta() }) });
  assert.equal(rep.normalizzati, 2);
  const g = buildDiario(db, { oggi: OGGI }).giorni;
  const compito = g.find((x) => x.data === '2026-11-11').voci[0];
  assert.equal(compito.titolo, 'Portare tavola periodica e calcolatrice');
  assert.equal(compito.originale, 'portare tavola periodica e calcolcolatrice');
  const ver = g.find((x) => x.data === '2026-11-12').voci[0];
  assert.equal(ver.tipo, 'verifica'); assert.equal(ver.titolo, 'Verifica di Storia'); assert.equal(ver.modalita, 'scritta');
  assert.equal(daNormalizzare(db, OGGI).length, 0, 'gia\' tutto normalizzato: nessuna nuova chiamata');
});

test('se il docente cambia il testo, la versione riscritta decade e va rifatta', async () => {
  const db = openDb(':memory:'); applySnapshot(db, snap());
  await normalizzaTesti(db, { oggi: OGGI, ask: async () => ({ text: risposta() }) });
  applySnapshot(db, snap('portare anche il righello'));
  const todo = daNormalizzare(db, OGGI);
  assert.equal(todo.length, 1);
  const v = buildDiario(db, { oggi: OGGI }).giorni.find((x) => x.data === '2026-11-11').voci[0];
  assert.equal(v.titolo, 'portare anche il righello', 'finche\' non e\' rifatta mostra l\'originale, mai una versione vecchia');
});

test('output di Claude non valido: scartato senza rompere nulla; se Claude non risponde resta l\'originale', async () => {
  assert.equal(parseNormalizzati('[{"id":"N1","tipo":"boh","titolo":"x"},{"id":"N2","tipo":"compito","titolo":"Studiare"}]').length, 1);
  const db = openDb(':memory:'); applySnapshot(db, snap());
  const rep = await normalizzaTesti(db, { oggi: OGGI, ask: async () => { throw new Error('Claude non ha risposto in tempo.'); } });
  assert.equal(rep.normalizzati, 0);
  const v = buildDiario(db, { oggi: OGGI }).giorni.find((x) => x.data === '2026-11-12').voci[0];
  assert.equal(v.tipo, 'verifica'); assert.equal(v.titolo, 'verifica stor. mer 12 - fino a p.55');
});

test('le spunte "fatto" si vedono sulla voce e non cambiano nient\'altro', () => {
  const db = openDb(':memory:'); applySnapshot(db, snap());
  const prima = buildDiario(db, { oggi: OGGI });
  const chiave = prima.giorni.find((x) => x.data === '2026-11-11').voci[0].chiave;
  db.prepare("INSERT INTO spunte(chiave, at) VALUES(?, '2026-11-10T08:00:00Z')").run(chiave);
  const dopo = buildDiario(db, { oggi: OGGI });
  assert.equal(dopo.giorni.find((x) => x.data === '2026-11-11').voci[0].fatto, true);
  assert.equal(dopo.giorni.flatMap((x) => x.voci).length, prima.giorni.flatMap((x) => x.voci).length);
});

test('pulizia: via PDF vecchi e file orfani, restano quelli recenti o con date future', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-')); const sess = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-s-'));
  const db = openDb(':memory:');
  const bach = (pk, data) => ({ pk, categoria: 'Circolari', messaggio: 'c ' + pk, autore: 'x', data, listaAllegati: [] });
  applySnapshot(db, { ...snap(), bacheca: [bach('VEC', '2026-08-01'), bach('REC', '2026-11-01'), bach('FUT', '2026-08-01')] });
  for (const [pk, b] of [['a1', 'VEC'], ['a2', 'REC'], ['a3', 'FUT']]) {
    const f = path.join(dir, pk + '.pdf'); fs.writeFileSync(f, 'x'.repeat(1000));
    db.prepare("INSERT INTO allegati(pk,bacheca_pk,nome,path,downloaded_at) VALUES(?,?,?,?,'x')").run(pk, b, pk, f);
  }
  db.prepare("INSERT INTO analisi(bacheca_pk,analyzed_at,riguarda) VALUES('FUT','x','si')").run();
  db.prepare("INSERT INTO eventi(bacheca_pk,data,titolo) VALUES('FUT','2026-12-01','evento futuro')").run();
  fs.writeFileSync(path.join(dir, 'orfano.pdf'), 'zzz');
  const vecchia = path.join(sess, 'vecchia.jsonl'), nuova = path.join(sess, 'nuova.jsonl'), altro = path.join(sess, 'nota.txt');
  for (const f of [vecchia, nuova, altro]) fs.writeFileSync(f, '{}');
  const t = new Date(Date.now() - 30 * 864e5); fs.utimesSync(vecchia, t, t); fs.utimesSync(altro, t, t);
  const rep = pulizia(db, { oggi: OGGI, circDir: dir, sessioniDirs: [sess] });
  assert.equal(rep.pdf, 2);   // VEC + orfano
  assert.deepEqual(fs.readdirSync(dir).sort(), ['a2.pdf', 'a3.pdf']);
  assert.deepEqual(fs.readdirSync(sess).sort(), ['nota.txt', 'nuova.jsonl']);   // solo le conversazioni .jsonl vecchie
  assert.equal(rep.sessioni, 1);
});
