// Cronologia delle chat con Claude: conversazioni e messaggi salvati nell'archivio locale.
// La pulizia (pulizia.mjs) elimina le conversazioni non aggiornate da piu' di REGOLE.chat_giorni.

const ID = /^[0-9a-f-]{36}$/;
export const idValido = (s) => typeof s === 'string' && ID.test(s);

/** Registra uno scambio. Se Claude ha cambiato id di sessione, la conversazione segue il nuovo id. */
export function salvaScambio(db, { session, precedente = null, domanda, risposta, now = new Date() }) {
  if (!idValido(session) || !domanda || !risposta) return;
  const at = now.toISOString();
  if (idValido(precedente) && precedente !== session && db.prepare('SELECT 1 FROM chats WHERE id=?').get(precedente)) {
    db.prepare('UPDATE chats SET id=? WHERE id=?').run(session, precedente);
    db.prepare('UPDATE chat_msgs SET chat_id=? WHERE chat_id=?').run(session, precedente);
  }
  if (db.prepare('SELECT 1 FROM chats WHERE id=?').get(session)) db.prepare('UPDATE chats SET updated_at=? WHERE id=?').run(at, session);
  else db.prepare('INSERT INTO chats(id,title,created_at,updated_at) VALUES(?,?,?,?)').run(session, domanda.replace(/\s+/g, ' ').slice(0, 70), at, at);
  const ins = db.prepare('INSERT INTO chat_msgs(chat_id,role,text,at) VALUES(?,?,?,?)');
  ins.run(session, 'user', domanda, at);
  ins.run(session, 'ai', risposta, at);
}

/** Messaggio modificato: toglie dalla conversazione l'ultimo scambio (domanda e risposta), che sta per essere rifatto.
 *  Se resta vuota la conversazione sparisce (la nuova ne crea una). */
export function togliUltimoScambio(db, id) {
  if (!idValido(id)) return;
  const ultimi = db.prepare('SELECT id FROM chat_msgs WHERE chat_id=? ORDER BY id DESC LIMIT 2').all(id);
  for (const m of ultimi) db.prepare('DELETE FROM chat_msgs WHERE id=?').run(m.id);
  if (!db.prepare('SELECT 1 FROM chat_msgs WHERE chat_id=?').get(id)) db.prepare('DELETE FROM chats WHERE id=?').run(id);
}

export const elencoChat = (db) => db.prepare('SELECT id, title, updated_at FROM chats ORDER BY updated_at DESC LIMIT 100').all();

export function leggiChat(db, id) {
  if (!idValido(id)) return null;
  const c = db.prepare('SELECT id, title, updated_at FROM chats WHERE id=?').get(id);
  return c ? { ...c, msgs: db.prepare('SELECT role, text FROM chat_msgs WHERE chat_id=? ORDER BY id').all(id) } : null;
}

export function eliminaChat(db, id) {
  if (!idValido(id)) return 0;
  db.prepare('DELETE FROM chat_msgs WHERE chat_id=?').run(id);
  return Number(db.prepare('DELETE FROM chats WHERE id=?').run(id).changes);
}

export function eliminaChatVecchie(db, limiteIso) {
  db.prepare('DELETE FROM chat_msgs WHERE chat_id IN (SELECT id FROM chats WHERE updated_at < ?)').run(limiteIso);
  return Number(db.prepare('DELETE FROM chats WHERE updated_at < ?').run(limiteIso).changes);
}
