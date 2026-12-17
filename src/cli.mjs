#!/usr/bin/env node
// Riga di comando (login, sync, status, changes, sql) e sincronizzazione completa usata anche da web e MCP.
import { DatabaseSync } from 'node:sqlite';
import { openDb } from './db.mjs';
import { DB_PATH, PROFILE_DIR, ASSISTENTE_DIR, oggi } from './config.mjs';
import { withToken, NeedLoginError } from './auth.mjs';
import { fetchAll } from './api.mjs';
import { applySnapshot } from './sync.mjs';
import { selectDownloads, registerDownloads, analizzaCircolari, CIRC_DIR } from './circolari.mjs';
import { normalizzaTesti } from './normalizza.mjs';
import { pulizia, CARTELLE_SESSIONI } from './pulizia.mjs';
import { withSyncLock } from './lock.mjs';
import { salvaStudente } from './studente.mjs';
import { registraSessione, rinnova, avvisoScaduta } from './sessione.mjs';
import { preparaAssistente } from './assistente.mjs';

/**
 * Sincronizza con DidUP: scarica i dati e i PDF nuovi, rileva le novita', fa leggere a Claude le comunicazioni
 * e i testi nuovi dei docenti e infine pulisce. Un errore di Claude NON rovina la sincronizzazione.
 */
export async function runSync() {
  const T = oggi();
  const pre = openDb();
  const select = selectDownloads(pre, T);
  pre.close();
  const snapshot = await withSyncLock(() => withToken((token) => fetchAll(token, { selectDownloads: select, saveDir: CIRC_DIR }))).catch((e) => {
    if (e instanceof NeedLoginError) { const d = openDb(); try { registraSessione(d, 'scaduta', e.message); } finally { d.close(); } }
    throw e;
  });
  const db = openDb();
  try {
    registraSessione(db, 'ok');
    const rep = applySnapshot(db, snapshot.dati);
    registerDownloads(db, snapshot.downloads);
    salvaStudente(db, snapshot.profilo);   // nome, classe e scuola dal profilo DidUP
    try { preparaAssistente(); } catch { /* non blocca la sincronizzazione */ }
    rep.warnings.push(...snapshot.warnings);
    const errore = (e) => ({ analizzate: 0, normalizzati: 0, eventi: 0, errori: [e.message], da_fare: 0 });
    rep.circolari = await analizzaCircolari(db, { oggi: T }).catch(errore);
    rep.normalizzati = await normalizzaTesti(db, { oggi: T }).catch(errore);
    try {
      rep.pulizia = pulizia(db, { oggi: T, sessioniDirs: CARTELLE_SESSIONI(ASSISTENTE_DIR), profileDir: PROFILE_DIR });
    } catch (e) {
      rep.warnings.push(`pulizia non riuscita: ${e.message}`);
    }
    return rep;
  } finally {
    db.close();
  }
}

const [, , cmd, ...args] = process.argv;

async function main() {
  switch (cmd) {
    case 'login': {
      console.log('Si apre una finestra di Chrome: entra con SPID/CIE e SPUNTA "Ricordami".');
      console.log('Appena vedi la home di DidUP la finestra si chiude da sola (max 5 minuti).');
      await withToken(async () => {}, { headed: true });
      const db = openDb();
      try { registraSessione(db, 'ok'); } finally { db.close(); }
      console.log('Login completato: sessione salvata nel profilo dedicato.');
      break;
    }
    case 'sync': {
      const rep = await runSync();
      if (args.includes('--json')) return console.log(JSON.stringify(rep, null, 2));
      console.log(rep.baseline ? 'Prima sincronizzazione (fotografia iniziale):' : 'Sincronizzazione completata:');
      for (const [k, c] of Object.entries(rep.counts))
        console.log(`  ${k.padEnd(17)} totale ${String(c.total).padStart(4)}  +${c.new} ~${c.changed} -${c.removed}`);
      for (const w of rep.warnings) console.log('  ATTENZIONE:', w);
      if (rep.normalizzati) console.log(`  testi riscritti: ${rep.normalizzati.normalizzati}/${rep.normalizzati.da_fare}${rep.normalizzati.errori.length ? ' · errori: ' + rep.normalizzati.errori.join(' | ') : ''}`);
      if (rep.pulizia) console.log(`  pulizia: PDF ${rep.pulizia.pdf}, eventi ${rep.pulizia.eventi}, sessioni Claude ${rep.pulizia.sessioni}, liberati ${rep.pulizia.liberati_mb} MB`);
      if (rep.circolari) console.log(`  circolari analizzate: ${rep.circolari.analizzate}/${rep.circolari.da_fare} (eventi trovati: ${rep.circolari.eventi})${rep.circolari.errori.length ? ' · errori: ' + rep.circolari.errori.join(' | ') : ''}`);
      if (!rep.baseline) {
        console.log(rep.changes.length ? `\nNovità (${rep.changes.length}):` : '\nNessuna novità dall\'ultima sincronizzazione.');
        for (const c of rep.changes) console.log(`  [${c.kind}] ${c.entity}: ${c.summary}`);
      }
      break;
    }
    case 'rinnova': {   // accesso silenzioso: rinnova l'accesso senza scaricare dati (usato anche dall'attivita' in background)
      const r = await rinnova();
      console.log(r.esito === 'ok' ? 'Accesso rinnovato.' : `Accesso non rinnovato (${r.esito}): ${r.errore}`);
      if (r.esito === 'scaduta') { avvisoScaduta(); process.exit(2); }
      if (r.esito === 'errore') process.exit(1);
      break;
    }
    case 'status': {
      const db = openDb();
      const last = db.prepare("SELECT * FROM syncs WHERE status='ok' ORDER BY id DESC LIMIT 1").get();
      const n = db.prepare('SELECT entity, COUNT(*) n FROM items WHERE deleted_at IS NULL GROUP BY entity').all();
      console.log('Ultima sync riuscita:', last ? last.finished_at : 'mai');
      for (const r of n) console.log(`  ${r.entity}: ${r.n}`);
      break;
    }
    case 'changes': {
      const db = openDb();
      const rows = db.prepare('SELECT at, kind, entity, summary FROM changes ORDER BY id DESC LIMIT ?').all(Number(args[0] ?? 30));
      for (const r of rows) console.log(`${r.at.slice(0, 16)} [${r.kind}] ${r.entity}: ${r.summary}`);
      if (!rows.length) console.log('Nessuna modifica registrata.');
      break;
    }
    case 'sql': {
      const q = args.join(' ').trim();
      if (!/^select\b/i.test(q)) throw new Error('Solo query SELECT.');
      const ro = new DatabaseSync(DB_PATH, { readOnly: true });
      console.table(ro.prepare(q).all());
      break;
    }
    default:
      console.log('Uso: node src/cli.mjs <login|sync [--json]|status|changes [n]|sql "SELECT ..."> ');
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof NeedLoginError ? `\n⚠ ${e.message}` : `Errore: ${e.message}`);
    process.exit(e instanceof NeedLoginError ? 2 : 1);
  });
}
