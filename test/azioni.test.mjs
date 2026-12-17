import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { aggiungiVoce, modificaVoce } from '../src/personali.mjs';
import { impostaFatto, nascondiVoce, mostraVoce, elencoNascoste, appunti, chiediApertura, prendiApertura, impostaOrarioGiorno } from '../src/azioni.mjs';
import { buildDiario } from '../src/diario.mjs';
import { TOOLS } from '../src/tools.mjs';

const voci = (db) => buildDiario(db, { oggi: '2026-12-09' }).giorni.flatMap((g) => g.voci.map((v) => ({ ...v, data: g.data })));

test('modifica di una voce aggiunta: sposta, cambia tipo e titolo', () => {
  const db = openDb(':memory:');
  const v = aggiungiVoce(db, { data: '2026-12-10', titolo: 'es 3' });
  const m = modificaVoce(db, v.id, { data: '2026-12-15', tipo: 'verifica', titolo: 'Verifica di prova' });
  assert.equal(m.data, '2026-12-15');
  const x = voci(db).find((q) => q.mio === v.id);
  assert.equal(x.data, '2026-12-15'); assert.equal(x.tipo, 'verifica'); assert.equal(x.titolo, 'Verifica di prova');
  assert.throws(() => modificaVoce(db, v.id, { data: '2026-02-31' }), /data non valida/);
  assert.throws(() => modificaVoce(db, v.id, { titolo: '  ' }), /vuoto/);
  assert.throws(() => modificaVoce(db, 999, { titolo: 'x' }), /non trovata/);
});

test('fatto e nascondi/mostra', () => {
  const db = openDb(':memory:');
  const v = aggiungiVoce(db, { data: '2026-12-10', titolo: 'es 3' });
  impostaFatto(db, 'u:' + v.id);
  assert.equal(voci(db).find((q) => q.mio === v.id).fatto, true);
  impostaFatto(db, 'u:' + v.id, false);
  assert.equal(voci(db).find((q) => q.mio === v.id).fatto, false);
  assert.throws(() => nascondiVoce(db, { chiave: 'u:1' }), /rimuovi/);
  nascondiVoce(db, { chiave: 'd:abc', data: '2026-12-10', titolo: 'x' });
  assert.equal(elencoNascoste(db).length, 1);
  assert.equal(mostraVoce(db, 'd:abc'), true);
  assert.equal(mostraVoce(db, 'd:abc'), false);
});

test('appunti e comando di apertura', () => {
  const db = openDb(':memory:');
  assert.equal(appunti(db, 'leggi'), '');
  appunti(db, 'aggiungi', 'uno');
  assert.equal(appunti(db, 'aggiungi', 'due'), 'uno\ndue');
  assert.equal(appunti(db, 'sostituisci', 'nuovo'), 'nuovo');
  assert.equal(appunti(db, 'cancella'), '');
  chiediApertura(db, 'diario', '2026-12-10');
  assert.deepEqual(prendiApertura(db), { sezione: 'diario', giorno: '2026-12-10' });
  assert.equal(prendiApertura(db), null);
});

test('orario di un giorno: errore chiaro con materie non valide', () => {
  const db = openDb(':memory:');
  assert.throws(() => impostaOrarioGiorno(db, 9, []), /giorno non valido/);
  assert.throws(() => impostaOrarioGiorno(db, 1, ['Inesistente']), /non riconosciuta/);
});

test('gli strumenti nuovi sono registrati', () => {
  const nomi = TOOLS.map((t) => t.name);
  for (const n of ['modifica', 'fatto', 'nascondi', 'appunti', 'orario_modifica', 'apri', 'aggiungi', 'rimuovi']) assert.ok(nomi.includes(n), n);
});

import { ritoccaVoce } from '../src/azioni.mjs';
test('ritocco di una voce di DidUP: errori chiari', () => {
  const db = openDb(':memory:');
  assert.throws(() => ritoccaVoce(db, 'u:1', { titolo: 'x' }), /id/);
  assert.throws(() => ritoccaVoce(db, 'd:abc', {}), /nessun cambiamento/);
  assert.throws(() => ritoccaVoce(db, 'd:abc', { data: '2026-02-30' }), /data non valida/);
  assert.equal(ritoccaVoce(db, 'd:abc', { tipo: 'verifica' }).tipo, 'verifica');
  assert.equal(ritoccaVoce(db, 'd:abc', { ripristina: true }).ripristinata, true);
});
