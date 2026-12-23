// Orario settimanale della classe proiettato sui prossimi giorni di scuola,
// con le verifiche e SOLO i cambi di orario (ingressi/uscite modificati) delle circolari dello stesso giorno. Gli orari di inizio delle ore
// non sono noti: mostriamo solo "1a ora, 2a ora, ...".
// L'orario lo inserisce lo studente al primo avvio (e lo puo' modificare): sta nell'archivio, tabella meta.
import { nomeBreve } from './materie.mjs';

export function leggiOrario(db) {
  try { const v = db.prepare("SELECT value FROM meta WHERE key='orario'").get()?.value; return v ? JSON.parse(v) : null; } catch { return null; }
}

/** Materie scelte dallo studente per ogni ora (nomi brevi come in DidUP): giorni 1-6 = lunedi'-sabato. */
export function materieDisponibili(db) {
  const nomi = db.prepare("SELECT raw FROM items WHERE entity='materie' AND deleted_at IS NULL").all().map((r) => nomeBreve(JSON.parse(r.raw).materia));
  return [...new Set(nomi)].sort((a, b) => a.localeCompare(b, 'it'));
}

/** Per ogni materia (nome breve) i docenti che DidUP riporta nelle lezioni, da quello con piu' lezioni. */
export function docentiPerMateria(db) {
  const conta = new Map();
  for (const r of db.prepare('SELECT materia, docente, COUNT(*) AS n FROM v_lezioni GROUP BY materia, docente').all()) {
    if (!r.materia || !r.docente) continue;
    const m = nomeBreve(r.materia), d = conta.get(m) ?? new Map();
    conta.set(m, d.set(r.docente, (d.get(r.docente) ?? 0) + r.n));
  }
  return Object.fromEntries([...conta].map(([m, d]) => [m, [...d].sort((a, b) => b[1] - a[1]).map(([nome]) => nome)]));
}

export function salvaOrario(db, giorni, ammesse = materieDisponibili(db)) {
  const out = {}, materie = {};
  for (let g = 1; g <= 6; g++) {
    const ore = giorni?.[g] ?? giorni?.[String(g)];
    if (!Array.isArray(ore) || !ore.length) continue;
    if (ore.length > 12) throw new Error('Troppe ore in un giorno (massimo 12).');
    for (const m of ore) if (!ammesse.includes(m)) throw new Error(`Materia non valida: ${String(m).slice(0, 40)}`);
    out[g] = ore;
    for (const m of ore) materie[m] = { nome: m, alias: [norm(m)] };
  }
  if (!Object.keys(out).length) throw new Error('Inserisci almeno un giorno con le sue ore.');
  db.prepare("INSERT INTO meta(key,value) VALUES('orario',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify({ giorni: out, materie }));
}

/**
 * Orario ricavato dalle lezioni firmate sul registro: per ogni giorno della settimana e ogni ora vince la materia
 * firmata piu' spesso nelle ultime settimane (supplenze e firme sbagliate perdono). Solo una proposta: lo studente
 * la controlla e la salva dall'editor. Restituisce { giorni: {1..6: [materia|'']}, settimane } oppure null.
 */
export function orarioDaRegistro(db, { settimane = 8, ammesse = materieDisponibili(db) } = {}) {
  const ultima = db.prepare('SELECT MAX(data) AS d FROM v_lezioni').get()?.d;
  if (!ultima) return null;
  const da = add(String(ultima).slice(0, 10), -7 * settimane);
  const conteggi = {}, date = {};
  for (const r of db.prepare('SELECT data, ora, materia FROM v_lezioni WHERE data >= ?').all(da)) {
    const d = String(r.data).slice(0, 10), g = new Date(d + 'T12:00:00Z').getUTCDay(), ora = parseInt(r.ora, 10), m = nomeBreve(r.materia);
    if (g < 1 || g > 6 || !(ora >= 1 && ora <= 12) || !ammesse.includes(m)) continue;
    (date[g] ??= new Set()).add(d);
    const slot = ((conteggi[g] ??= {})[ora] ??= {});
    slot[m] = (slot[m] ?? 0) + 1;
  }
  const giorni = {};
  for (const [g, ore] of Object.entries(conteggi)) {
    const nGiorni = date[g].size;
    if (nGiorni < 2) continue;   // un giorno visto una volta sola non basta per dire che e' il suo orario
    const lista = [];
    for (let ora = 1; ora <= 12; ora++) {
      const slot = ore[ora];
      const [m, n] = slot ? Object.entries(slot).sort((a, b) => b[1] - a[1])[0] : [null, 0];
      const tot = slot ? Object.values(slot).reduce((a, b) => a + b, 0) : 0;
      // la materia deve ripetersi, essere la maggioranza in quell'ora e l'ora deve esserci almeno in un giorno su tre
      lista.push(m && n >= 2 && n / tot >= 0.5 && tot / nGiorni >= 1 / 3 ? m : '');
    }
    while (lista.length && !lista.at(-1)) lista.pop();
    if (lista.some(Boolean)) giorni[g] = lista;
  }
  return Object.keys(giorni).length ? { giorni, settimane } : null;
}

/** Giorni dell'orario come liste di nomi, per la modifica nella pagina (le voci non riconoscibili restano vuote). */
export function giorniModificabili(orario, ammesse) {
  const out = {};
  for (const [g, ore] of Object.entries(orario?.giorni ?? {})) out[g] = ore.map((k) => { const n = orario.materie?.[k]?.nome; return ammesse.includes(n) ? n : ''; });
  return out;
}

const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const norm = (s) => String(s ?? '').toLowerCase().replace(/ - liceo$/, '').trim();

// Giorni senza lezione (le domeniche non hanno ore nell'orario). Natale e Pasqua: calendario Toscana 2026/27.
const FESTE = ['11-01', '12-08', '04-25', '05-01', '06-02'];
const VACANZE = [['2026-12-24', '2027-01-06'], ['2027-03-25', '2027-03-30']];
const festivo = (d, voci) => FESTE.includes(d.slice(5)) || VACANZE.some(([da, a]) => d >= da && d <= a)
  || voci.some((v) => v.tipo === 'circolare' && !v.ora && /^scuola chiusa/i.test(v.titolo));

/** diario = risultato di buildDiario (per verifiche ed eventi con orario). */
export function buildOrario({ oggi, diario, giorni = 12, orario, classe = null }) {
  if (!orario) return { classe, configurato: false, giorni: [], nota: 'Orario non ancora inserito.' };
  const voci = new Map((diario?.giorni ?? []).map((g) => [g.data, g.voci]));
  const out = [];
  for (let i = 0, d = oggi; out.length < giorni && i < 60; i++, d = add(d, 1)) {
    const wd = new Date(d + 'T12:00:00Z').getUTCDay();   // 0 = domenica
    const slots = orario.giorni[String(wd)];
    const del = voci.get(d) ?? [];
    if (!slots || festivo(d, del)) continue;
    const verifiche = del.filter((v) => v.tipo === 'verifica');
    const ore = slots.map((k, idx) => {
      const m = orario.materie[k];
      const verifica = verifiche.some((v) => v.materia && m.alias.includes(norm(v.materia)));
      return { ora: idx + 1, codice: k, nome: m.nome, doppia: k.includes('/'), verifica };
    });
    out.push({
      data: d,
      ore,
      // trovata = la materia della verifica compare nell'orario di quel giorno (altrimenti la mostriamo comunque)
      verifiche: verifiche.map((v) => ({ titolo: v.titolo, materia: v.materia, modalita: v.modalita, trovata: slots.some((k) => v.materia && orario.materie[k].alias.includes(norm(v.materia))) })),
      eventi: del.filter((v) => v.tipo === 'circolare' && v.cambio_orario).map((v) => ({ ora: v.ora ?? null, titolo: v.titolo, certezza: v.certezza })),
    });
  }
  return { classe: classe ?? orario.classe ?? null, configurato: true, giorni: out, nota: 'Gli orari di inizio delle ore non sono inseriti: si vedono solo 1a ora, 2a ora, ...' };
}
