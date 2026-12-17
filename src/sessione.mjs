// Tiene d'occhio l'accesso a DidUP.
// Il rinnovo silenzioso usa il token di rinnovo (auth-app.mjs) e, se manca, il cookie SSO del profilo
// dedicato (auth.mjs). Se nessuno dei due funziona l'esito diventa 'scaduta' e la pagina chiede di rifare
// il login SPID/CIE.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DATA_DIR } from './config.mjs';
import { withToken, NeedLoginError, sessione } from './auth.mjs';
import { withSyncLock } from './lock.mjs';
import { openDb } from './db.mjs';

const setMeta = (db, v) => db.prepare("INSERT INTO meta(key,value) VALUES('sessione',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(v));

export function leggiSessione(db) {
  try { const v = db.prepare("SELECT value FROM meta WHERE key='sessione'").get()?.value; return v ? JSON.parse(v) : null; } catch { return null; }
}

/** esito: 'ok' | 'scaduta' | 'errore' (rete o portale: non vuol dire che l'accesso sia perso). */
export function registraSessione(db, esito, errore = null, now = new Date()) {
  const prev = leggiSessione(db) ?? {};
  setMeta(db, {
    esito, errore,
    controllata: now.toISOString(),
    ultimo_rinnovo: esito === 'ok' ? now.toISOString() : (prev.ultimo_rinnovo ?? null),
    cookie_scade: esito === 'ok' ? (sessione.cookieScade ? new Date(sessione.cookieScade).toISOString() : null) : (esito === 'scaduta' ? null : (prev.cookie_scade ?? null)),
  });
}

/** Accesso silenzioso con il profilo dedicato: rinnova il cookie e registra l'esito. */
export async function rinnova() {
  let esito = 'ok', errore = null;
  try {
    await withSyncLock(() => withToken(async () => {}), { waitMs: 15_000 });
  } catch (e) {
    esito = e instanceof NeedLoginError ? 'scaduta' : 'errore';
    errore = e.message;
  }
  const db = openDb();
  try { registraSessione(db, esito, errore); } finally { db.close(); }
  // storico minimo: data, esito, fonte del token (token_app o browser) ed eventuale scadenza del cookie
  try {
    const fonte = esito === 'ok' ? (sessione.fonte ?? '-') : '-';
    fs.appendFileSync(path.join(DATA_DIR, 'sessione.log'), `${new Date().toISOString()} ${esito} fonte=${fonte} cookie_scade=${sessione.cookieScade ? new Date(sessione.cookieScade).toISOString() : '-'}\n`, { mode: 0o600 });
  } catch { /* non essenziale */ }
  return { esito, errore };
}

export function avvisoScaduta() {
  try { execFileSync('osascript', ['-e', 'display notification "L\'accesso a DidUP è scaduto: apri ClassMate e premi Accedi (basta una conferma da SPID o CIE)." with title "ClassMate"'], { stdio: 'ignore' }); } catch { /* ignore */ }
}
