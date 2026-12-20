// Sincronizzazione nel browser: come runSync in src/cli.mjs, ma senza PDF da scaricare e senza Claude Code.
// I testi dei docenti vengono riscritti solo se le funzioni IA sono accese.
import { openDb } from '../../src/db.mjs';
import { oggi } from '../../src/config.mjs';
import { fetchAll } from '../../src/api.mjs';
import { applySnapshot } from '../../src/sync.mjs';
import { salvaStudente } from '../../src/studente.mjs';
import { registraSessione } from '../../src/sessione.mjs';
import { normalizzaTesti } from '../../src/normalizza.mjs';
import { withToken, NeedLoginError } from './accesso.js';
import { withSyncLock } from './lock.js';
import { iaPronta } from './ia.js';
import { salvaArchivio } from './archivio.js';

export async function runSync() {
  const T = oggi();
  let snapshot;
  try {
    snapshot = await withSyncLock(() => withToken((token) => fetchAll(token, {})));
  } catch (e) {
    if (e instanceof NeedLoginError) { registraSessione(openDb(), 'scaduta', e.message); await salvaArchivio(); }
    throw e;
  }
  const db = openDb();
  registraSessione(db, 'ok');
  const rep = applySnapshot(db, snapshot.dati);
  salvaStudente(db, snapshot.profilo);
  rep.warnings.push(...snapshot.warnings);
  await salvaArchivio();
  if (iaPronta()) {
    rep.normalizzati = await normalizzaTesti(db, { oggi: T }).catch((e) => ({ normalizzati: 0, errori: [e.message], da_fare: 0 }));
    await salvaArchivio();
  }
  return rep;
}
