import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { aggiungiVoce, rimuoviVoce } from '../src/personali.mjs';
import { normalizzaTesti, chiavePersonale, daNormalizzare } from '../src/normalizza.mjs';
import { buildDiario } from '../src/diario.mjs';

test('voce scritta a mano: compare nel diario, Claude la riordina, si puo\' togliere', async () => {
  const db = openDb(':memory:');
  const v = aggiungiVoce(db, { data: '2026-12-10', tipo: 'compito', materia: 'altro', titolo: 'pag 120 es 3-5 matem' });
  assert.equal(v.materia, null);
  const voce = () => buildDiario(db, { oggi: '2026-12-09' }).giorni.find((g) => g.data === '2026-12-10')?.voci.find((x) => x.mio === v.id);
  assert.equal(voce().titolo, 'pag 120 es 3-5 matem');
  const ask = async (prompt, stdin) => {
    assert.match(stdin, /pag 120 es 3-5/);
    return { text: JSON.stringify([{ id: 'N1', tipo: 'compito', materia: 'Matematica', titolo: 'Svolgere gli esercizi 3-5', dettagli: 'Pagina 120, esercizi 3-5' }]) };
  };
  const rep = await normalizzaTesti(db, { oggi: '2026-12-09', ask, chiavi: [chiavePersonale(v.id)] });
  assert.equal(rep.normalizzati, 1);
  const r = voce();
  assert.equal(r.titolo, 'Svolgere gli esercizi 3-5');
  assert.equal(r.testo, 'Pagina 120, esercizi 3-5');
  assert.equal(r.materia, 'Matematica');
  assert.equal(r.tipo, 'compito');
  assert.equal(r.originale, 'pag 120 es 3-5 matem');
  assert.equal(rimuoviVoce(db, v.id), true);
  assert.equal(voce(), undefined);
  assert.throws(() => aggiungiVoce(db, { data: '2026-13-40', titolo: 'x' }), /data non valida/);
});

test('le voci scritte a mano vengono prima di quelle dei docenti e si possono isolare', () => {
  const db = openDb(':memory:');
  const a = aggiungiVoce(db, { data: '2026-12-10', titolo: 'es 3' });
  const b = aggiungiVoce(db, { data: '2026-12-11', titolo: 'es 4' });
  assert.deepEqual(daNormalizzare(db, '2026-12-09', [chiavePersonale(b.id)]).map((x) => x.chiave), [chiavePersonale(b.id)]);
  assert.equal(daNormalizzare(db, '2026-12-09').length, 2);
  assert.ok(a.id);
});
