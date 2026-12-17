import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { applySnapshot } from '../src/sync.mjs';

const base = () => ({
  registro: [
    { pk: 'L1', datGiorno: '2026-11-04', ora: 2, materia: 'CHIMICA', docente: 'X', attivita: 'Equilibri', compiti: [{ compito: 'Es. 1-5', dataConsegna: '2026-11-09' }] },
    { pk: 'L2', datGiorno: '2026-11-05', ora: 1, materia: 'FISICA', docente: 'Y', attivita: 'Ottica', compiti: [] },
  ],
  voti: [{ pk: 'V1', desMateria: 'FISICA', valore: 6, descrizioneVoto: 'sei', datGiorno: '2026-10-10', descrizioneProva: 'Verifica' }],
  appello: [], bacheca: [], promemoria: [], noteDisciplinari: [], bachecaAlunno: [],
  listaDocentiClasse: [], listaMaterie: [], listaPeriodi: [], mediaGenerale: 6,
});
const clone = (o) => JSON.parse(JSON.stringify(o));

test('prima sync = baseline senza changes; seconda identica = 0 differenze', () => {
  const db = openDb(':memory:');
  const a = applySnapshot(db, base());
  assert.equal(a.baseline, true);
  assert.equal(a.changes.length, 0);
  const b = applySnapshot(db, base());
  assert.equal(b.baseline, false);
  assert.equal(b.changes.length, 0, 'nessun falso positivo su dati identici');
});

test('rileva nuovo compito, voto modificato, lezione rimossa, media cambiata', () => {
  const db = openDb(':memory:');
  applySnapshot(db, base());
  const s = clone(base());
  s.registro.push({ pk: 'L3', datGiorno: '2026-11-06', ora: 3, materia: 'LATINO', docente: 'Z', attivita: 'Seneca', compiti: [{ compito: 'Tradurre', dataConsegna: '2026-11-10' }] });
  s.voti[0].valore = 7;
  s.registro = s.registro.filter((r) => r.pk !== 'L2');
  s.mediaGenerale = 6.5;
  const r = applySnapshot(db, s);
  const kinds = r.changes.map((c) => `${c.entity}:${c.kind}`).sort();
  assert.deepEqual(kinds, ['media:changed', 'registro:new', 'registro:removed', 'voti:changed']);
  const compiti = db.prepare('SELECT materia, compito, consegna_il FROM v_compiti ORDER BY consegna_il').all();
  assert.equal(compiti.length, 2);
  assert.equal(compiti[1].materia, 'LATINO');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM v_lezioni').get().n, 2); // L2 non piu' attiva
});

test('lista vuota sospetta non cancella lo storico', () => {
  const db = openDb(':memory:');
  const s = base();
  s.registro = Array.from({ length: 8 }, (_, i) => ({ pk: 'R' + i, datGiorno: '2026-10-0' + (i + 1), ora: 1, materia: 'M', docente: 'D', attivita: 'a', compiti: [] }));
  applySnapshot(db, s);
  const e = clone(s); e.registro = [];
  const r = applySnapshot(db, e);
  assert.equal(r.counts.registro.removed, 0);
  assert.ok(r.warnings.some((w) => w.includes('registro')));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM v_lezioni').get().n, 8);
});

test('pk duplicato nella stessa lista non perde record', () => {
  const db = openDb(':memory:');
  const s = base(); s.registro = [{ ...s.registro[0] }, { ...s.registro[0], attivita: 'altro' }];
  applySnapshot(db, s);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM v_lezioni').get().n, 2);
});
