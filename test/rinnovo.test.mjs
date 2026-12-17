import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { usaTokenRinnovo } from '../src/auth-app.mjs';

const finto = (t) => ({ t, leggi() { return this.t; }, salva(v) { this.t = v; }, cancella() { this.t = null; } });
const risposta = (status, body) => async () => new Response(JSON.stringify(body), { status });

test('rinnovo: salva il nuovo token di rinnovo e restituisce quello di accesso', async () => {
  const a = finto('vecchio');
  assert.equal(await usaTokenRinnovo(openDb(':memory:'), { archivio: a, richiesta: risposta(200, { access_token: 'acc', refresh_token: 'nuovo', expires_in: 3600 }) }), 'acc');
  assert.equal(a.t, 'nuovo');
});

test('rinnovo: rifiutato = serve il login; errore del server = token conservato', async () => {
  const a = finto('x');
  await assert.rejects(usaTokenRinnovo(openDb(':memory:'), { archivio: a, richiesta: risposta(503, {}) }));
  assert.equal(a.t, 'x');
  assert.equal(await usaTokenRinnovo(openDb(':memory:'), { archivio: a, richiesta: risposta(400, { error: 'invalid_grant' }) }), null);
  assert.equal(a.t, null);
});

test('rinnovo: un token di accesso ancora valido evita di consumare quello di rinnovo', async () => {
  const { tokenSilenzioso } = await import('../src/auth-app.mjs');
  const db = openDb(':memory:'); const a = finto('r1'); let chiamate = 0;
  const richiesta = async () => { chiamate++; return new Response(JSON.stringify({ access_token: 'acc' + chiamate, refresh_token: 'r' + (chiamate + 1), expires_in: 3600 }), { status: 200 }); };
  assert.equal(await tokenSilenzioso({ db, archivio: a, richiesta }), 'acc1');
  assert.equal(await tokenSilenzioso({ db, archivio: a, richiesta }), 'acc1');
  assert.equal(chiamate, 1);
  assert.equal(a.t, 'r2');
});

test('rinnovo: due richieste insieme usano il token di rinnovo una sola volta', async () => {
  const { tokenSilenzioso } = await import('../src/auth-app.mjs');
  const db = openDb(':memory:'); const a = finto('r1'); const usati = [];
  const richiesta = async (_u, o) => {
    const r = new URLSearchParams(o.body).get('refresh_token'); usati.push(r);
    await new Promise((ok) => setTimeout(ok, 30));
    return new Response(JSON.stringify({ access_token: 'acc-' + r, refresh_token: r + '+', expires_in: 3600 }), { status: 200 });
  };
  const [x, y] = await Promise.all([tokenSilenzioso({ db, archivio: a, richiesta }), tokenSilenzioso({ db, archivio: a, richiesta })]);
  assert.deepEqual(usati, ['r1']);
  assert.equal(x, y);
});
