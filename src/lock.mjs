// Blocchi tra processi (app web, server MCP, riga di comando, attivita' in background). File con il PID:
// il blocco di un processo morto viene ignorato.
//  - sync.lock: il profilo Chrome dedicato non puo' essere usato da due processi insieme.
//  - rinnovo.lock: il token di rinnovo di Argo cambia a ogni uso; due rinnovi in parallelo con lo stesso
//    token fanno scattare la protezione del server, che annulla l'accesso (serve di nuovo SPID/CIE).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ensureDataDir } from './config.mjs';

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/**
 * Esegue fn tenendo il blocco `nome`. Il blocco di un altro processo viene tolto d'ufficio solo se quel
 * processo e' morto o se il blocco e' piu' vecchio di staleMs (processo bloccato), mai mentre lavora.
 */
export async function withFileLock(nome, fn, { waitMs = 90_000, staleMs = 20 * 60_000, dir = DATA_DIR, messaggio } = {}) {
  if (dir === DATA_DIR) ensureDataDir();
  const file = path.join(dir, `${nome}.lock`);
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 });
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let pid = NaN, age = 0;
      try { pid = Number(fs.readFileSync(file, 'utf8')); age = Date.now() - fs.statSync(file).mtimeMs; } catch { continue; /* appena liberato */ }
      if (!alive(pid) || age > staleMs) { try { fs.unlinkSync(file); } catch { /* altro processo */ } continue; }
      if (Date.now() > deadline) throw new Error(messaggio ?? 'Un\'altra operazione e\' in corso da troppo tempo.');
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  try {
    return await fn();
  } finally {
    try { fs.unlinkSync(file); } catch { /* gia' rimosso */ }
  }
}

export const withSyncLock = (fn, { waitMs = 90_000 } = {}) =>
  withFileLock('sync', fn, { waitMs, messaggio: 'Un\'altra sincronizzazione e\' in corso da troppo tempo.' });

/** Serializza ogni uso del token di rinnovo tra tutti i processi di ClassMate. */
export const withRinnovoLock = (fn) =>
  withFileLock('rinnovo', fn, { waitMs: 120_000, staleMs: 5 * 60_000, messaggio: 'Un altro rinnovo dell\'accesso e\' in corso.' });
