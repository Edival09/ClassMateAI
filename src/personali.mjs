// Voci del diario aggiunte a mano (di solito chiedendolo a Claude): cose dette a voce e non presenti su DidUP.
// Stanno solo sul Mac: DidUP non viene toccato.
import { nomeBreve } from './materie.mjs';

export const TIPI = ['compito', 'verifica', 'promemoria'];

/** "mate" -> il nome usato da DidUP; se non corrisponde a una sola materia resta il testo dato. */
function materiaNota(db, m) {
  const cerca = String(m ?? '').trim();
  if (!cerca) return null;
  if (/^(altro|nessuna)$/i.test(cerca)) return null;
  const nomi = [...new Set(db.prepare('SELECT DISTINCT materia FROM v_lezioni WHERE materia IS NOT NULL').all().map((r) => nomeBreve(r.materia)))];
  const c = nomeBreve(cerca).toLowerCase();
  const esatta = nomi.find((n) => n.toLowerCase() === c);
  if (esatta) return esatta;
  const simili = nomi.filter((n) => n.toLowerCase().includes(c));
  return simili.length === 1 ? simili[0] : nomeBreve(cerca);
}

export function aggiungiVoce(db, { data, tipo = 'compito', materia, titolo, dettagli }) {
  const g = String(data ?? '');
  const dt = new Date(g + 'T12:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(g) || isNaN(dt) || dt.toISOString().slice(0, 10) !== g) throw new Error('data non valida (serve AAAA-MM-GG)');
  const t = String(titolo ?? '').trim().slice(0, 600);
  if (!t) throw new Error('manca cosa c\'è da fare');
  if (!TIPI.includes(tipo)) throw new Error('tipo non valido');
  const voce = { data: g, tipo, materia: materiaNota(db, materia), titolo: t, dettagli: String(dettagli ?? '').trim().slice(0, 600) || null };
  const r = db.prepare('INSERT INTO personali(data, tipo, materia, titolo, dettagli, at) VALUES(?,?,?,?,?,?)')
    .run(voce.data, voce.tipo, voce.materia, voce.titolo, voce.dettagli, new Date().toISOString());
  return { id: Number(r.lastInsertRowid), ...voce };
}

/** Cambia una voce aggiunta dall'utente: solo i campi dati; se non cambia nulla di sensato dice errore. */
export function modificaVoce(db, id, cambi) {
  const att = db.prepare('SELECT * FROM personali WHERE id=?').get(Number(id));
  if (!att) throw new Error('Voce non trovata.');
  const n = { ...att };
  if (cambi.data !== undefined) { const g = String(cambi.data); const dt = new Date(g + 'T12:00:00Z'); if (!/^\d{4}-\d{2}-\d{2}$/.test(g) || isNaN(dt) || dt.toISOString().slice(0, 10) !== g) throw new Error('data non valida (serve AAAA-MM-GG)'); n.data = g; }
  if (cambi.tipo !== undefined) { if (!TIPI.includes(cambi.tipo)) throw new Error('tipo non valido'); n.tipo = cambi.tipo; }
  if (cambi.materia !== undefined) n.materia = materiaNota(db, cambi.materia);
  if (cambi.titolo !== undefined) { const t = String(cambi.titolo).trim().slice(0, 600); if (!t) throw new Error('il titolo non puo\' essere vuoto'); n.titolo = t; }
  if (cambi.dettagli !== undefined) n.dettagli = String(cambi.dettagli).trim().slice(0, 600) || null;
  db.prepare('UPDATE personali SET data=?, tipo=?, materia=?, titolo=?, dettagli=? WHERE id=?').run(n.data, n.tipo, n.materia, n.titolo, n.dettagli, att.id);
  return { id: att.id, data: n.data, tipo: n.tipo, materia: n.materia, titolo: n.titolo, dettagli: n.dettagli };
}

export function rimuoviVoce(db, id) {
  const n = db.prepare('DELETE FROM personali WHERE id=?').run(Number(id)).changes;
  if (n) db.prepare('DELETE FROM spunte WHERE chiave=?').run('u:' + Number(id));
  return n > 0;
}
