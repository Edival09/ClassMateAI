import test from 'node:test';
import assert from 'node:assert/strict';
import { unisciChiusure } from '../src/diario.mjs';

const v = (titolo, extra = {}) => ({ tipo: 'circolare', titolo, riguarda: 'si', ora: null, ...extra });

test('chiusura e sospensione dello stesso giorno diventano una sola voce', () => {
  const out = unisciChiusure([v('Sospensione attività didattiche', { cambio_orario: true }), v('Scuola chiusa'), v('Coro')]);
  assert.deepEqual(out.map((x) => x.titolo), ['Scuola chiusa', 'Coro']);
  assert.equal(out[0].cambio_orario, true);
});

test('non unisce sospensioni da sole, con orario o dubbie', () => {
  for (const voci of [[v('Sospensione attività didattiche')], [v('Scuola chiusa'), v('Sospensione lezioni', { ora: '11:00' })], [v('Scuola chiusa'), v('Sospensione lezioni', { riguarda: 'forse' })]]) {
    assert.equal(unisciChiusure(voci).length, voci.length);
  }
});
