import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { salvaScambio, elencoChat, leggiChat, eliminaChat, togliUltimoScambio } from '../src/cronologia.mjs';
import { pulizia } from '../src/pulizia.mjs';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

test('cronologia: salva, rilegge, segue il cambio di sessione ed elimina', () => {
  const db = openDb(':memory:');
  salvaScambio(db, { session: A, domanda: 'Cosa devo fare domani?', risposta: 'Hai chimica.' });
  salvaScambio(db, { session: A, precedente: A, domanda: 'E dopodomani?', risposta: 'Nulla.' });
  assert.equal(leggiChat(db, A).msgs.length, 4);
  salvaScambio(db, { session: B, precedente: A, domanda: 'Grazie', risposta: 'Prego' });
  assert.equal(leggiChat(db, A), null);
  assert.equal(leggiChat(db, B).msgs.length, 6);
  assert.equal(elencoChat(db).length, 1);
  assert.equal(leggiChat(db, 'x'), null);
  assert.equal(eliminaChat(db, B), 1);
  assert.equal(elencoChat(db).length, 0);
});

test('pulizia: le chat oltre 15 giorni spariscono, le recenti restano', () => {
  const db = openDb(':memory:');
  const now = Date.parse('2026-11-15T12:00:00Z');
  salvaScambio(db, { session: A, domanda: 'vecchia', risposta: 'r', now: new Date(now - 16 * 864e5) });
  salvaScambio(db, { session: B, domanda: 'recente', risposta: 'r', now: new Date(now - 14 * 864e5) });
  const rep = pulizia(db, { oggi: '2026-11-15', now, circDir: '/nonexistent-classmate-test' });
  assert.equal(rep.chat, 1);
  assert.deepEqual(elencoChat(db).map((c) => c.id), [B]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM chat_msgs').get().n, 2);
});

test('cronologia: modificando l\'ultimo messaggio il vecchio scambio viene sostituito', () => {
  const db = openDb(':memory:');
  const C = '33333333-3333-3333-3333-333333333333';
  salvaScambio(db, { session: A, domanda: 'uno', risposta: 'r1' });
  salvaScambio(db, { session: B, precedente: A, domanda: 'due', risposta: 'r2' });
  // si rifa' il secondo scambio: parte dalla sessione A ma la conversazione salvata e' B
  togliUltimoScambio(db, B);
  salvaScambio(db, { session: C, precedente: B, domanda: 'due, corretto', risposta: 'r2b' });
  assert.deepEqual(leggiChat(db, C).msgs.map((m) => m.text), ['uno', 'r1', 'due, corretto', 'r2b']);
  assert.equal(elencoChat(db).length, 1);
  // modifica del primo messaggio: la conversazione resta vuota e viene tolta, poi se ne crea una nuova
  togliUltimoScambio(db, C); togliUltimoScambio(db, C);
  assert.equal(elencoChat(db).length, 0);
});
