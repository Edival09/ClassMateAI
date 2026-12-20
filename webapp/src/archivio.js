// L'archivio SQLite di ClassMate, nel browser: sql.js in memoria, salvato in IndexedDB di questo sito.
// Niente lascia il dispositivo: i dati vanno solo da DidUP a qui.
import initSqlJs from 'sql.js';
import { impostaArchivio, archivio } from './shims/sqlite.js';

const IDB = 'classmate', TABELLA = 'archivio', CHIAVE = 'db';

const apriIdb = () => new Promise((ok, ko) => {
  const r = indexedDB.open(IDB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(TABELLA);
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});
async function idb(modo, f) {
  const db = await apriIdb();
  try {
    return await new Promise((ok, ko) => {
      const t = db.transaction(TABELLA, modo), r = f(t.objectStore(TABELLA));
      t.oncomplete = () => ok(r?.result);
      t.onerror = () => ko(t.error);
    });
  } finally { db.close(); }
}

export async function apriArchivio(urlWasm) {
  const SQL = await initSqlJs({ locateFile: () => urlWasm });
  let byte = null;
  try { byte = await idb('readonly', (s) => s.get(CHIAVE)); } catch { /* primo avvio o IndexedDB non disponibile */ }
  impostaArchivio(byte ? new SQL.Database(new Uint8Array(byte)) : new SQL.Database());
  // chiede al browser di non cancellare i dati quando serve spazio (Safari li puo' togliere dopo settimane senza visite)
  try { await navigator.storage?.persist?.(); } catch { /* facoltativo */ }
}

let catena = Promise.resolve();
/** Salva l'archivio in IndexedDB (un salvataggio alla volta). */
export const salvaArchivio = () => (catena = catena.then(async () => {
  const db = archivio();
  if (db) await idb('readwrite', (s) => s.put(db.export(), CHIAVE));
}).catch((e) => console.warn('[archivio] non salvato:', e)));

/** Esporta l'archivio come file .db (copia di sicurezza o per passarlo a un altro dispositivo). */
export const esportaArchivio = () => archivio().export();

/** Cancella tutto: archivio, accesso, impostazioni. */
export async function cancellaTutto() {
  await idb('readwrite', (s) => s.clear());
  for (const k of Object.keys(localStorage)) if (k.startsWith('cm-')) localStorage.removeItem(k);
}
