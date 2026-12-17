// Dati dello studente letti da DidUP (profilo): nome, classe, scuola. Niente e' scritto a mano nel codice.
const titolo = (s) => String(s ?? '').toLowerCase().replace(/(^|[\s'’-])\p{L}/gu, (m) => m.toUpperCase()).trim();
const getMeta = (db, k) => db.prepare('SELECT value FROM meta WHERE key=?').get(k)?.value;
const setMeta = (db, k, v) => db.prepare('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);

export function studenteDaProfilo(p) {
  const a = p?.alunno, sc = p?.scheda;
  if (!a || !sc) return null;
  const anno = Number(p.anno?.anno ?? sc.anno);
  return {
    nome: titolo(a.nome), cognome: titolo(a.cognome),
    classe: `${sc.classe?.desDenominazione ?? ''}${sc.classe?.desSezione ?? ''}`.trim() || null,
    corso: titolo(sc.corso?.descrizione) || null,
    scuola: String(sc.scuola?.descrizione ?? '').replace(/\\?"/g, '"').trim() || null,
    sede: titolo(sc.sede?.descrizione) || null,
    anno: anno ? `${anno}/${String(anno + 1).slice(2)}` : null,
  };
}

export function salvaStudente(db, profilo) {
  const s = studenteDaProfilo(profilo);
  if (s) setMeta(db, 'studente', JSON.stringify(s));
  return s;
}

export function leggiStudente(db) {
  try { const v = getMeta(db, 'studente'); return v ? JSON.parse(v) : null; } catch { return null; }
}

/** "Mario Rossi (classe 4E, Scientifico opz. scienze applicate, I.S.I.S. ..., a.s. 2026/27)" */
export function descrizione(s) {
  if (!s) return 'uno studente';
  const dettagli = [s.classe && `classe ${s.classe}`, s.corso, s.scuola, s.anno && `a.s. ${s.anno}`].filter(Boolean).join(', ');
  return `${s.nome} ${s.cognome}`.trim() + (dettagli ? ` (${dettagli})` : '');
}
