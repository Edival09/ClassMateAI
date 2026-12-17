// Azioni che Claude puo' fare nell'app come l'utente a mano: spunte, voci nascoste, appunti, orario, aprire una pagina.
import { materieDisponibili, leggiOrario } from './orario.mjs';

const adesso = () => new Date().toISOString();
const setMeta = (db, key, value) => db.prepare('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
const getMeta = (db, key) => db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value ?? null;

/** Segna una voce del diario come fatta (o da fare). La chiave e' il campo "chiave" del diario. */
export function impostaFatto(db, chiave, fatto = true) {
  const k = String(chiave ?? '');
  if (!k || k.length > 200) throw new Error('chiave non valida');
  if (fatto) db.prepare('INSERT OR REPLACE INTO spunte(chiave, at) VALUES(?, ?)').run(k, adesso());
  else db.prepare('DELETE FROM spunte WHERE chiave=?').run(k);
}

/** Toglie dal diario una voce che arriva da DidUP (resta su DidUP e si puo' rimettere). */
export function nascondiVoce(db, { chiave, data, titolo }) {
  const k = String(chiave ?? '');
  if (!k || k.startsWith('u:')) throw new Error('per le voci aggiunte dall\'utente usa "rimuovi"');
  db.prepare('INSERT OR REPLACE INTO nascoste(chiave, data, titolo, at) VALUES(?,?,?,?)').run(k, data ?? null, String(titolo ?? '').slice(0, 200), adesso());
}
export function mostraVoce(db, chiave) { return db.prepare('DELETE FROM nascoste WHERE chiave=?').run(String(chiave ?? '')).changes > 0; }
export const elencoNascoste = (db) => db.prepare('SELECT chiave, data, titolo FROM nascoste ORDER BY data').all();

/** Ritocca una voce di DidUP solo nell'app (giorno, tipo, materia, titolo, dettagli); ripristina=true torna all'originale. */
export function ritoccaVoce(db, chiave, cambi) {
  const k = String(chiave ?? '');
  if (!k || k.startsWith('u:')) throw new Error('per le voci aggiunte dall\'utente serve l\'id ("mio")');
  if (cambi.ripristina) return { ripristinata: db.prepare('DELETE FROM ritocchi WHERE chiave=?').run(k).changes > 0 };
  const att = db.prepare('SELECT * FROM ritocchi WHERE chiave=?').get(k) ?? { chiave: k, data: null, tipo: null, materia: null, titolo: null, dettagli: null };
  const n = { ...att };
  if (cambi.data !== undefined) { const g = String(cambi.data); const dt = new Date(g + 'T12:00:00Z'); if (!/^\d{4}-\d{2}-\d{2}$/.test(g) || isNaN(dt) || dt.toISOString().slice(0, 10) !== g) throw new Error('data non valida (serve AAAA-MM-GG)'); n.data = g; }
  if (cambi.tipo !== undefined) { if (!['compito', 'verifica', 'promemoria'].includes(cambi.tipo)) throw new Error('tipo non valido'); n.tipo = cambi.tipo; }
  if (cambi.materia !== undefined) n.materia = /^(altro|nessuna)$/i.test(String(cambi.materia).trim()) ? '' : String(cambi.materia).trim().slice(0, 60);
  if (cambi.titolo !== undefined) { const t = String(cambi.titolo).trim().slice(0, 600); if (!t) throw new Error('il titolo non puo\' essere vuoto'); n.titolo = t; }
  if (cambi.dettagli !== undefined) n.dettagli = String(cambi.dettagli).trim().slice(0, 600);
  if (n.data === att.data && n.tipo === att.tipo && n.materia === att.materia && n.titolo === att.titolo && n.dettagli === att.dettagli) throw new Error('nessun cambiamento indicato');
  db.prepare('INSERT OR REPLACE INTO ritocchi(chiave,data,tipo,materia,titolo,dettagli,at) VALUES(?,?,?,?,?,?,?)').run(k, n.data, n.tipo, n.materia, n.titolo, n.dettagli, adesso());
  return { chiave: k, ...n };
}

/** Appunti (il foglio per le cose al volo). */
export function appunti(db, azione, testo = '') {
  const att = getMeta(db, 'appunti') ?? '';
  const nuovo = azione === 'aggiungi' ? (att.trimEnd() ? att.trimEnd() + '\n' : '') + String(testo).trim()
    : azione === 'sostituisci' ? String(testo)
    : azione === 'cancella' ? ''
    : att;
  if (nuovo.length > 100_000) throw new Error('appunti troppo lunghi');
  if (azione !== 'leggi') setMeta(db, 'appunti', nuovo);
  return nuovo;
}

/** Cambia le ore di UN giorno dell'orario (1 = lunedi' ... 6 = sabato); gli altri giorni restano com'erano. */
export function impostaOrarioGiorno(db, giorno, ore) {
  const g = Number(giorno);
  if (!Number.isInteger(g) || g < 1 || g > 6) throw new Error('giorno non valido (1 = lunedi\' ... 6 = sabato)');
  if ((ore ?? []).length > 12) throw new Error('Troppe ore in un giorno (massimo 12).');
  const att = leggiOrario(db) ?? { giorni: {}, materie: {} };
  const esistenti = att.materie ?? {};
  // nomi ammessi: materie di DidUP e le ore gia' presenti nell'orario (anche quelle doppie, "Matematica / Fisica")
  const ammesse = [...new Set([...materieDisponibili(db), ...Object.keys(esistenti)])];
  const trovate = (ore ?? []).map((o) => {
    const c = String(o).trim().toLowerCase();
    const esatte = ammesse.filter((m) => m.toLowerCase() === c);
    const simili = esatte.length ? esatte : ammesse.filter((m) => m.toLowerCase().includes(c));
    if (!c || simili.length !== 1) throw new Error(`materia "${String(o).slice(0, 40)}" non riconosciuta o ambigua: usa uno di questi nomi: ${ammesse.join(', ')}`);
    return simili[0];
  });
  const giorni = { ...(att.giorni ?? {}) }, materie = { ...esistenti };
  if (trovate.length) giorni[g] = trovate; else delete giorni[g];
  for (const m of trovate) materie[m] ??= { nome: m, alias: [m.toLowerCase().replace(/ - liceo$/, '').trim()] };
  if (!Object.keys(giorni).length) throw new Error('L\'orario deve avere almeno un giorno con delle ore.');
  setMeta(db, 'orario', JSON.stringify({ ...att, giorni, materie }));
  return giorni;
}

/** Claude chiede all'app di aprire una pagina: la pagina lo legge appena la risposta e' finita. */
export function chiediApertura(db, sezione, giorno) {
  setMeta(db, 'ui_comando', JSON.stringify({ sezione, giorno: giorno ?? null }));
}
export function prendiApertura(db) {
  const v = getMeta(db, 'ui_comando');
  if (!v) return null;
  db.prepare("DELETE FROM meta WHERE key='ui_comando'").run();
  try { return JSON.parse(v); } catch { return null; }
}
