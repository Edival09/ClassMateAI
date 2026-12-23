import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { applySnapshot } from '../src/sync.mjs';
import { orarioDaRegistro } from '../src/orario.mjs';

// Settimane finte: lunedi' 2026-11-02, martedi' 2026-11-03 ...
const giorno = (sett, g) => new Date(Date.parse('2026-11-02T12:00:00Z') + ((sett * 7) + (g - 1)) * 864e5).toISOString().slice(0, 10);
const ORARIO = { 1: ['MATEMATICA', 'MATEMATICA', 'STORIA'], 2: ['LATINO', 'FISICA'], 3: ['STORIA', 'LATINO', 'FISICA', 'MATEMATICA'] };

function archivio(lezioni) {
  const db = openDb(':memory:');
  applySnapshot(db, {
    registro: lezioni.map((l, i) => ({ pk: 'L' + i, docente: 'X', attivita: '', compiti: [], ...l })),
    voti: [], bacheca: [], promemoria: [], noteDisciplinari: [], bachecaAlunno: [],
    listaMaterie: ['MATEMATICA', 'STORIA', 'LATINO', 'FISICA'].map((m) => ({ pk: m, materia: m })),
  });
  return db;
}
const settimane = (n, fn = () => {}) => {
  const out = [];
  for (let s = 0; s < n; s++) for (const [g, ore] of Object.entries(ORARIO)) ore.forEach((m, i) => { const l = { datGiorno: giorno(s, Number(g)), ora: i + 1, materia: m }; if (fn(l, s) !== false) out.push(l); });
  return out;
};

test('ricava l\'orario dalle lezioni firmate', () => {
  const r = orarioDaRegistro(archivio(settimane(4)));
  assert.deepEqual(r.giorni, ORARIO);
});

test('una supplenza o una firma dimenticata non cambiano il risultato', () => {
  const lez = settimane(4, (l, s) => (s === 1 && l.ora === 2 ? false : undefined));   // seconda settimana: 2a ora non firmata
  lez.push({ datGiorno: giorno(2, 1), ora: 1, materia: 'FISICA' });                    // supplenza
  assert.deepEqual(orarioDaRegistro(archivio(lez)).giorni, ORARIO);
});

test('un\'ora vista una volta sola resta vuota, un giorno visto una volta sola non si propone', () => {
  const lez = settimane(3);
  lez.push({ datGiorno: giorno(0, 1), ora: 5, materia: 'LATINO' });   // un'ora in piu' una volta: non e' orario
  lez.push({ datGiorno: giorno(1, 5), ora: 1, materia: 'STORIA' });   // venerdi' visto una volta
  const r = orarioDaRegistro(archivio(lez));
  assert.deepEqual(r.giorni[1], ORARIO[1]);
  assert.equal(r.giorni[5], undefined);
});

test('senza lezioni nessuna proposta', () => {
  assert.equal(orarioDaRegistro(archivio([])), null);
});

// --- orario da foto: parole con posizione come le restituisce il riconoscimento del testo ---
import { orarioDaParole, materiaDi } from '../src/orario-foto.mjs';
const MAT = ['LINGUA E LETTERATURA ITALIANA', 'MATEMATICA', 'FISICA', 'STORIA', 'Chimica / Biologia', 'SCIENZE MOTORIE E SPORTIVE', "DISEGNO E STORIA DELL'ARTE"];
const parola = (text, x, y) => ({ text, x0: x, x1: x + text.length * 12, y0: y, y1: y + 20 });

test('riconosce le sigle e i nomi letti male', () => {
  const K = MAT.map((m) => m);
  const prova = (t) => orarioDaParole([parola('LUN', 100, 0), parola('MAR', 300, 0), parola(t, 100, 50), parola(t, 100, 100)], K).giorni[1]?.[0] ?? '';
  assert.equal(prova('MAT'), 'MATEMATICA');
  assert.equal(prova('Matemetica'), 'MATEMATICA');
  assert.equal(prova('Sto.'), 'STORIA');
  assert.equal(prova('SCI'), 'Chimica / Biologia');
  assert.equal(prova('Ita'), 'LINGUA E LETTERATURA ITALIANA');
});

test('tabella con i giorni in colonna, un giorno non letto e un nome su due righe', () => {
  const w = [parola('Lunedì', 100, 0), /* martedi' illeggibile */ parola('Mercoledì', 500, 0),
    parola('Mat', 100, 50), parola('Fisica', 300, 50), parola('Storia', 500, 50),
    parola('Scienze', 100, 100), parola('motorie', 100, 122), parola('Ita', 300, 100), parola('Mat', 500, 100)];
  assert.deepEqual(orarioDaParole(w, MAT).giorni, {
    1: ['MATEMATICA', 'SCIENZE MOTORIE E SPORTIVE'], 2: ['FISICA', 'LINGUA E LETTERATURA ITALIANA'], 3: ['STORIA', 'MATEMATICA'],
  });
});

test('nel dubbio la casella resta vuota invece di indovinare', () => {
  assert.equal(materiaDi('xyz', MAT.map((m) => ({ m, proprie: [m.toLowerCase()], sin: [], cognomi: [] }))), null);
  assert.throws(() => orarioDaParole([parola('Pranzo', 0, 0)], MAT), /nessuna materia/);
});
