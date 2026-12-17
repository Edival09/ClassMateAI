// Diario: agenda per giorni con tutto cio' che riguarda la classe, ricavato dall'archivio.
// Ogni voce nasce da un dato di DidUP (compiti, promemoria, bacheca, pagamenti) oppure da una data
// estratta da Claude da una circolare (con riferimento alla circolare originale e grado di certezza).
import { nomeBreve, espandiSigle } from './materie.mjs';
import { sha, chiaveCompito, chiavePromemoria, chiavePersonale, testoPersonale } from './normalizza.mjs';

export const isVerifica = (t) => /verific|interrog|compito in classe/i.test(String(t ?? ''));

// Circolari diverse che dicono la stessa cosa ("Scuola chiusa" e "Sospensione attivita' didattiche"): ne resta una.
// Solo titoli esatti, senza orario e che riguardano di sicuro la classe: una sospensione parziale non va confusa con la chiusura.
const CHIUSA = /^(scuola chiusa|chiusura (della |dell')?(scuola|istituto|istituzione scolastica))\.?$/i;
const SOSPESA = /^sospensione (delle |di tutte le )?(attivit(à|a'?) didattiche|lezioni)\.?$/i;
export function unisciChiusure(voci) {
  const vale = (v, re) => v.tipo === 'circolare' && !v.ora && v.riguarda === 'si' && re.test(String(v.titolo).trim());
  const chiusa = voci.find((v) => vale(v, CHIUSA));
  if (!chiusa) return voci;
  const doppie = voci.filter((v) => v !== chiusa && (vale(v, CHIUSA) || vale(v, SOSPESA)));
  if (!doppie.length) return voci;
  const unica = { ...chiusa, titolo: 'Scuola chiusa', cambio_orario: [chiusa, ...doppie].some((v) => v.cambio_orario) };
  return voci.filter((v) => !doppie.includes(v)).map((v) => (v === chiusa ? unica : v));
}

const ORDINE = { verifica: 0, pagamento: 1, circolare: 2, promemoria: 3, compito: 4, avviso: 5 };
const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const prima = (s, n = 140) => {
  const t = String(s ?? '').split('\n')[0].replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

export function buildDiario(db, { oggi, indietro = 7, avanti = 60 } = {}) {
  const da = add(oggi, -indietro), a = add(oggi, avanti);
  const q = (sql, ...p) => db.prepare(sql).all(...p);
  const giorni = new Map();
  const ritocchi = new Map(q('SELECT * FROM ritocchi').map((r) => [r.chiave, r]));
  const nascoste = new Set(q('SELECT chiave FROM nascoste').map((r) => r.chiave));
  const push = (data, voce) => {
    if (!data || data < da || data > a) return;
    if (voce.chiave && nascoste.has(voce.chiave)) return;
    const r = voce.chiave && ritocchi.get(voce.chiave);
    if (r) {   // ritocco locale dell'utente (o di Claude): vince su quello che dice DidUP
      data = r.data ?? data;
      if (r.tipo) voce.tipo = r.tipo;
      if (r.materia !== null) voce.materia = r.materia || null;
      if (r.titolo) voce.titolo = r.titolo;
      if (r.dettagli !== null) voce.testo = r.dettagli || null;
      voce.ritoccata = true;
      if (!data || data < da || data > a) return;
    }
    if (!giorni.has(data)) giorni.set(data, []);
    giorni.get(data).push(voce);
  };

  const fatte = new Set(q('SELECT chiave FROM spunte').map((r) => r.chiave));
  const norm = new Map(q('SELECT * FROM normalizzati').map((r) => [r.chiave, r]));
  const conNorm = (chiave, testo) => {
    const n = norm.get(chiave);
    return n && n.hash === sha(testo) ? n : null;   // versione decaduta se il docente ha cambiato il testo
  };
  // chiave breve e stabile (hash) per la spunta: le chiavi naturali contengono identificativi molto lunghi
  const base = (naturale) => { const chiave = 'd:' + sha(naturale); return { chiave, fatto: fatte.has(chiave) }; };

  // --- promemoria dei docenti: verifiche (in rosso) e altre scadenze
  for (const p of q('SELECT pk, data, ora_inizio, testo, docente FROM v_promemoria')) {
    const chiave = chiavePromemoria(p.pk), n = conNorm(chiave, p.testo);
    const verifica = n ? n.tipo === 'verifica' || n.tipo === 'interrogazione' : isVerifica(p.testo);
    push(p.data, {
      ...base(chiave),
      tipo: verifica ? 'verifica' : 'promemoria',
      titolo: espandiSigle(n ? n.titolo : p.testo),
      materia: n?.materia ? nomeBreve(n.materia) : null,
      argomento: espandiSigle(n?.argomento ?? null),
      testo: espandiSigle(n?.dettagli ?? null),
      modalita: n?.modalita ?? null,
      originale: n ? p.testo : null,
      ora: p.ora_inizio && p.ora_inizio !== '00:00' ? p.ora_inizio : null,
      docente: p.docente,
    });
  }

  // --- compiti: nel giorno di consegna
  for (const c of q('SELECT lezione_pk, consegna_il, assegnato_il, materia, docente, compito FROM v_compiti')) {
    const chiave = chiaveCompito(c.lezione_pk, c.compito), n = conNorm(chiave, c.compito);
    push(c.consegna_il, {
      ...base(chiave),
      tipo: 'compito',
      materia: nomeBreve(c.materia),
      titolo: n ? n.titolo : c.compito,
      testo: n?.dettagli ?? null,
      originale: n ? c.compito : null,
      docente: c.docente,
      assegnato_il: c.assegnato_il,
      per_verifica: n ? !!n.per_verifica : isVerifica(c.compito),
    });
  }

  // --- voci aggiunte dall'utente (chiave leggibile: l'id serve per toglierle)
  for (const u of q('SELECT * FROM personali')) {
    const chiave = chiavePersonale(u.id), testo = testoPersonale(u), n = conNorm(chiave, testo);   // riordinata da Claude, se gia' fatto
    push(u.data, {
      chiave,
      fatto: fatte.has(chiave),
      mio: u.id,
      tipo: u.tipo,   // il tipo lo sceglie l'utente
      materia: u.materia ?? (n?.materia ? nomeBreve(n.materia) : null),
      titolo: espandiSigle(n ? n.titolo : u.titolo),
      argomento: espandiSigle(n?.argomento ?? null),
      testo: n ? espandiSigle(n.dettagli) : u.dettagli,
      modalita: n?.modalita ?? null,
      per_verifica: n ? !!n.per_verifica : false,
      originale: n ? testo : null,
    });
  }

  // --- comunicazioni analizzate da Claude
  const bacheca = new Map(q("SELECT pk, raw FROM items WHERE entity='bacheca'").map((r) => [r.pk, JSON.parse(r.raw)]));
  const haPdf = new Set(q('SELECT DISTINCT bacheca_pk FROM allegati').map((r) => r.bacheca_pk));
  const fonte = (pk) => {
    const b = bacheca.get(pk);
    return b ? { pk, titolo: prima(b.messaggio, 160), pubblicata: b.data, ha_pdf: haPdf.has(pk) } : { pk, titolo: '(comunicazione non piu\' in bacheca)', pubblicata: null, ha_pdf: haPdf.has(pk) };
  };
  const attive = new Set(q("SELECT pk FROM items WHERE entity='bacheca' AND deleted_at IS NULL").map((r) => r.pk));
  const analisi = new Map(q('SELECT * FROM analisi').map((r) => [r.bacheca_pk, r]));
  const conEventi = new Set();
  for (const e of q('SELECT bacheca_pk, data, ora, titolo, dettaglio, certezza, cambio_orario FROM eventi ORDER BY data, ora')) {
    const an = analisi.get(e.bacheca_pk);
    if (!an || an.riguarda === 'no') continue;
    conEventi.add(e.bacheca_pk);
    push(e.data, {
      ...base(`e:${e.bacheca_pk}:${e.data}:${sha(e.titolo).slice(0, 8)}`),
      tipo: 'circolare',
      titolo: e.titolo,
      testo: e.dettaglio,
      ora: e.ora,
      certezza: e.certezza,
      cambio_orario: e.cambio_orario === 1,
      riguarda: an.riguarda,
      destinatari: an.destinatari,
      fonte: fonte(e.bacheca_pk),
    });
  }

  // --- comunicazioni senza date: compaiono nel giorno di pubblicazione
  let daAnalizzare = 0;
  const altre = [];
  for (const [pk, b] of bacheca) {
    if (!attive.has(pk)) continue;
    const an = analisi.get(pk);
    if (!an) {
      if (b.data >= da) { daAnalizzare++; push(b.data, { ...base(`a:${pk}`), tipo: 'avviso', titolo: prima(b.messaggio), completo: b.messaggio, pendente: true, fonte: fonte(pk) }); }
      continue;
    }
    if (an.riguarda === 'no') {
      if (b.data >= add(oggi, -14)) altre.push({ data: b.data, titolo: prima(b.messaggio), riassunto: an.riassunto, destinatari: an.destinatari, fonte: fonte(pk) });
      continue;
    }
    if (!conEventi.has(pk)) {
      push(b.data, { ...base(`a:${pk}`), tipo: 'avviso', titolo: an.riassunto || prima(b.messaggio), testo: prima(b.messaggio), completo: b.messaggio, riguarda: an.riguarda, destinatari: an.destinatari, fonte: fonte(pk) });
    }
  }

  // --- pagamenti (campi dedotti dal portale: non ancora verificati su dati reali)
  for (const t of q("SELECT raw FROM items WHERE entity='tasse' AND deleted_at IS NULL")) {
    const r = JSON.parse(t.raw);
    const scad = String(r.dataScadenza ?? r.scadenza ?? '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(scad) && !r.dataPagamento) {
      push(scad, { ...base(`$:${sha(t.raw).slice(0, 10)}`), tipo: 'pagamento', titolo: String(r.descrizione ?? r.causale ?? r.desTassa ?? 'Pagamento'), testo: r.importo != null ? `Importo: ${r.importo} €` : '' });
    }
  }

  giorni.set(oggi, giorni.get(oggi) ?? []);
  const out = [...giorni.entries()]
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([data, voci]) => ({
      data,
      voci: unisciChiusure(voci).sort((p, q2) => (ORDINE[p.tipo] - ORDINE[q2.tipo]) || String(p.ora ?? '99').localeCompare(String(q2.ora ?? '99'))),
    }));
  return { oggi, da, a, giorni: out, altre_circolari: altre.sort((x, y) => y.data.localeCompare(x.data)), da_analizzare: daAnalizzare };
}
