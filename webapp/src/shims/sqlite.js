// node:sqlite nel browser: stessa interfaccia di DatabaseSync (quella che usa src/db.mjs) sopra sql.js (SQLite in WebAssembly).
// C'e' un solo archivio in memoria per tutta la pagina; archivio.js lo carica e lo salva in IndexedDB.
let condiviso = null;
export const impostaArchivio = (db) => { condiviso = db; };
export const archivio = () => condiviso;

const valore = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'bigint' ? Number(v) : v);
const parametri = (p) => (p.length === 1 && p[0] && typeof p[0] === 'object' && !Array.isArray(p[0]) && !(p[0] instanceof Uint8Array)
  ? Object.fromEntries(Object.entries(p[0]).map(([k, v]) => [/^[:@$]/.test(k) ? k : ':' + k, valore(v)]))
  : p.map(valore));

class Istruzione {
  constructor(db, sql) { this.db = db; this.sql = sql; }
  // ogni chiamata prepara e libera: sql.js libera le istruzioni aperte quando l'archivio viene esportato
  #esegui(p, f) {
    const s = this.db.prepare(this.sql);
    try { if (p.length) s.bind(parametri(p)); return f(s); } finally { s.free(); }
  }
  all(...p) { return this.#esegui(p, (s) => { const out = []; while (s.step()) out.push(s.getAsObject()); return out; }); }
  get(...p) { return this.#esegui(p, (s) => (s.step() ? s.getAsObject() : undefined)); }
  run(...p) {
    this.#esegui(p, (s) => { while (s.step()); });
    const changes = this.db.getRowsModified();
    const lastInsertRowid = this.db.exec('SELECT last_insert_rowid()')[0]?.values[0][0] ?? 0;
    return { changes, lastInsertRowid };
  }
}

export class DatabaseSync {
  constructor() {
    if (!condiviso) throw new Error('Archivio non ancora pronto.');
    this.db = condiviso;
  }
  exec(sql) { this.db.exec(sql); }
  prepare(sql) { return new Istruzione(this.db, sql); }
  location() { return ':memory:'; }
  close() { /* archivio condiviso: resta aperto */ }
}
export default { DatabaseSync };
