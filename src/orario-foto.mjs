// Orario da una foto: dalle parole lette nell'immagine (testo e posizione) ricostruisce la tabella giorni x ore.
// Non serve capire testo libero: le materie possibili sono gia' note (quelle di DidUP), quindi per ogni casella
// basta riconoscere QUALE materia e' scritta, anche abbreviata ("Mat.", "Sc. mot.") o col solo cognome del docente.
// Il risultato e' una proposta: lo studente la controlla nell'editor prima di salvarla.

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const parole = (s) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);

// Parole che non distinguono una materia dall'altra
const VUOTE = new Set('e ed di del della dell delle dei degli lingua cultura straniera letteratura lettere opz opzione liceo materia ora'.split(' '));
// Abbreviazioni comuni che non sono l'inizio del nome della materia
const SINONIMI = [
  [/religion|^irc$/, ['irc', 'rel', 'relig']],
  [/motori|educazione fisica|^ed\.? fisica/, ['ginn', 'ginnastica', 'edfis', 'mot', 'motoria', 'motorie', 'sport']],
  [/ingles/, ['eng', 'english']],
  [/civica/, ['ec', 'civ', 'civica']],
  [/chimic|biolog|scienze naturali/, ['bio', 'chim', 'scienze', 'sci', 'nat']],
  [/disegno|arte/, ['arte', 'dis', 'disegno', 'sda']],
  [/italian/, ['ita', 'ital', 'lett', 'lettere']],
];

const GIORNI = [/^lun(edi)?$/, /^mar(tedi)?$/, /^mer(coledi)?$/, /^gio(vedi)?$/, /^ven(erdi)?$/, /^sab(ato)?$/];

function distanza(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prec = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prec + (a[i - 1] === b[j - 1] ? 0 : 1)); prec = t; }
  }
  return d[b.length];
}

/** Per ogni materia: le sue parole chiave, i sinonimi e i cognomi dei docenti. */
function chiavi(materie, docenti = {}) {
  return materie.map((m) => {
    const n = norm(m);
    const proprie = parole(m).filter((w) => w.length >= 3 && !VUOTE.has(w));
    const sin = SINONIMI.filter(([re]) => re.test(n)).flatMap(([, s]) => s);
    const cognomi = (docenti[m] ?? []).flatMap((d) => parole(d)).filter((w) => w.length >= 4 && !/^prof/.test(w));
    return { m, proprie, sin, cognomi };
  });
}

/** Quanto una parola letta somiglia a una materia (0 = per niente). */
function punteggio(w, k) {
  if (w.length < 2) return 0;
  let best = 0;
  if (k.sin.includes(w)) best = 0.9;
  if (k.cognomi.includes(w)) best = Math.max(best, 0.85);
  for (const p of k.proprie) {
    if (w === p) return 1;
    if (w.length >= 3 && p.startsWith(w)) best = Math.max(best, 0.6 + 0.3 * (w.length / p.length));   // "mat" -> matematica
    if (w.length >= 5 && distanza(w, p) <= Math.floor(p.length / 5)) best = Math.max(best, 0.8);    // errori di lettura
  }
  for (const c of k.cognomi) if (w.length >= 5 && distanza(w, c) <= 1) best = Math.max(best, 0.75);
  return best;
}

/** La materia scritta in una casella (testo di piu' parole), o null se non e' chiaro. */
export function materiaDi(testo, K) {
  const ws = parole(testo).filter((w) => !VUOTE.has(w));
  if (!ws.length) return null;
  // a parita' di parole riconosciute vince la materia dal nome piu' corto: "Sto." e' Storia, non "Disegno e storia dell'arte"
  // (la penalita' vale solo per le parole del nome: una sigla nota come "Sci." o un cognome contano per intero)
  const tot = K.map((k) => {
    const nome = ws.reduce((a, w) => a + punteggio(w, k), 0) / (1 + 0.2 * Math.max(0, k.proprie.length - 1));
    const sigle = ws.reduce((a, w) => a + (k.sin.includes(w) ? 0.9 : k.cognomi.includes(w) ? 0.85 : 0), 0);
    return { m: k.m, p: Math.max(nome, sigle) };
  }).sort((a, b) => b.p - a.p);
  if (tot[0].p < 0.6) return null;
  if (tot[1] && tot[1].p >= tot[0].p - 0.15) return null;   // due materie quasi alla pari: meglio lasciare vuoto
  return tot[0].m;
}

const centro = (b) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, h: b.y1 - b.y0 });
const mediana = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** Parole vicine sulla stessa riga diventano un'unica casella ("Sc." "motorie"). */
function caselle(words) {
  const h = mediana(words.map((w) => w.y1 - w.y0)) || 10;
  const ord = [...words].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const out = [];
  for (const w of ord) {
    const c = out.find((c) => Math.abs((c.y0 + c.y1) / 2 - (w.y0 + w.y1) / 2) < h * 0.6 && w.x0 - c.x1 < h * 1.8 && w.x0 >= c.x0 - h * 0.5);
    if (c) { c.testo += ' ' + w.text; c.x1 = Math.max(c.x1, w.x1); c.y0 = Math.min(c.y0, w.y0); c.y1 = Math.max(c.y1, w.y1); }
    else out.push({ testo: w.text, x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1 });
  }
  // testo andato a capo nella stessa casella ("Scienze" / "motorie"): righe vicine e sovrapposte in orizzontale
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const a = out[i], c = out[j];
    if (!c || c.unito) continue;
    const gap = c.y0 - a.y1, sovrap = Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0);
    if (gap >= -h * 0.2 && gap < h * 1.1 && sovrap > 0.3 * Math.min(a.x1 - a.x0, c.x1 - c.x0)) {
      a.testo += ' ' + c.testo; a.x0 = Math.min(a.x0, c.x0); a.x1 = Math.max(a.x1, c.x1); a.y1 = c.y1; c.unito = true;
    }
  }
  return { celle: out.filter((c) => !c.unito), h };
}

/** Raggruppa posizioni vicine (righe o colonne): restituisce i centri dei gruppi, ordinati. */
function gruppi(valori, soglia) {
  const s = [...valori].sort((a, b) => a - b), g = [];
  for (const v of s) { const u = g.at(-1); if (u && v - u.max <= soglia) { u.max = v; u.tot += v; u.n++; } else g.push({ max: v, tot: v, n: 1 }); }
  return g.map((x) => x.tot / x.n);
}
const vicino = (centri, v) => centri.reduce((best, c, i) => (Math.abs(c - v) < Math.abs(centri[best] - v) ? i : best), 0);

/**
 * words: [{ text, x0, y0, x1, y1 }] lette dalla foto; materie: nomi di DidUP; docenti: { materia: [nomi] }.
 * Restituisce { giorni: {1..6: [materia|'']}, riconosciute, giorniTrovati }.
 */
export function orarioDaParole(words, materie, docenti = {}, debug = null) {
  const K = chiavi(materie, docenti);
  const { celle, h } = caselle(words.filter((w) => String(w.text ?? '').trim()));

  // intestazioni dei giorni (la prima trovata per ciascuno)
  const intest = [];
  for (const c of celle) {
    const g = GIORNI.findIndex((re) => re.test(parole(c.testo)[0] ?? ''));
    if (g >= 0 && parole(c.testo).length <= 2 && !intest.some((x) => x.g === g + 1)) intest.push({ g: g + 1, ...centro(c), c });
  }
  let tutte = celle.map((c) => ({ m: materiaDi(c.testo, K), t: c.testo, c, ...centro(c) }));
  if (intest.length >= 2) {
    // foto un po' storta: si raddrizza usando la riga (o colonna) delle intestazioni
    const xs = intest.map((i) => i.x), ys = intest.map((i) => i.y);
    const orizz = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
    const [u, v] = orizz ? [xs, ys] : [ys, xs];
    const mu = u.reduce((a, b) => a + b) / u.length, mv = v.reduce((a, b) => a + b) / v.length;
    const den = u.reduce((a, b) => a + (b - mu) ** 2, 0);
    const pend = den ? u.reduce((a, b, i) => a + (b - mu) * (v[i] - mv), 0) / den : 0;
    const dritto = (p) => (orizz ? { ...p, y: p.y - pend * (p.x - mu) } : { ...p, x: p.x - pend * (p.y - mu) });
    tutte = tutte.map(dritto);
    for (let i = 0; i < intest.length; i++) intest[i] = dritto(intest[i]);
    // giorni letti male ("SAR" per "SAB"): caselle sulla riga delle intestazioni che non sono materie
    const linea = mediana(intest.map((i) => (orizz ? i.y : i.x)));
    const ord = [...intest].sort((a, b) => a.g - b.g), pos = (i) => (orizz ? i.x : i.y);
    const passoG = (pos(ord.at(-1)) - pos(ord[0])) / (ord.at(-1).g - ord[0].g || 1);
    for (const c of tutte) {
      if (c.m || intest.some((i) => i.c === c.c) || Math.abs((orizz ? c.y : c.x) - linea) > h) continue;
      const g = Math.round(ord[0].g + (pos(c) - pos(ord[0])) / passoG);
      if (g >= 1 && g <= 6 && !intest.some((i) => i.g === g) && parole(c.t).length <= 2) intest.push({ g, x: c.x, y: c.y, h: c.h, c: c.c });
    }
  }
  const trovate = tutte.filter((c) => (debug?.push(c), c.m));
  if (!trovate.length) throw new Error('Nella foto non ho riconosciuto nessuna materia: prova con una foto più dritta e nitida.');

  // giorni in colonna (intestazioni su una riga) oppure in riga (intestazioni una sotto l'altra)
  const inRiga = intest.length >= 3 && (Math.max(...intest.map((i) => i.y)) - Math.min(...intest.map((i) => i.y))) > (Math.max(...intest.map((i) => i.x)) - Math.min(...intest.map((i) => i.x)));
  const lungoGiorni = (p) => (inRiga ? p.y : p.x), lungoOre = (p) => (inRiga ? p.x : p.y);
  const dopoIntest = intest.length >= 2 ? trovate.filter((c) => (inRiga ? c.x > Math.min(...intest.map((i) => i.x)) + h : c.y > Math.min(...intest.map((i) => i.y)) + h * 0.5)) : trovate;
  if (!dopoIntest.length) throw new Error('Non ho capito come è disposta la tabella: prova a fotografare solo l’orario.');

  // a quale giorno appartiene ogni casella
  let giornoDi;
  if (intest.length >= 2) {
    // posizione = a*giorno + b (retta dalle intestazioni): un giorno non letto ("LUN" sfocato) resta al suo posto
    // invece di finire sotto l'intestazione piu' vicina
    const gs = intest.map((i) => i.g), ps = intest.map(lungoGiorni);
    const mg = gs.reduce((x, y) => x + y) / gs.length, mp = ps.reduce((x, y) => x + y) / ps.length;
    const a = gs.reduce((s, g, i) => s + (g - mg) * (ps[i] - mp), 0) / gs.reduce((s, g) => s + (g - mg) ** 2, 0);
    giornoDi = (c) => Math.round(mg + (lungoGiorni(c) - mp) / a);
  } else {
    // senza intestazioni: le colonne da sinistra a destra sono lunedi', martedi'...
    const col = gruppi(dopoIntest.map(lungoGiorni), h * 2);
    if (col.length > 6) throw new Error('Non trovo i giorni della settimana nella foto: inquadra anche la riga con lunedì, martedì…');
    giornoDi = (c) => vicino(col, lungoGiorni(c)) + 1;
  }

  // le ore: se ci sono le etichette ("1ª", "2° ora") si usano quelle, altrimenti gruppi di posizioni lungo l'altro asse
  const etichette = tutte.filter((c) => !c.m && /^\d{1,2}\s*([°ªa^*'’.]|o\b|ora\b)?/i.test(c.t.trim()) && parole(c.t).length <= 2)
    .map((c) => ({ n: parseInt(c.t, 10), p: lungoOre(c), q: lungoGiorni(c) })).filter((e) => e.n >= 1 && e.n <= 12);
  // devono stare tutte su una riga (o colonna) prima della tabella e crescere con la posizione
  const qMin = Math.min(...dopoIntest.map(lungoGiorni));
  const ets = etichette.filter((e) => e.q < qMin).sort((a, b) => a.p - b.p);
  const crescenti = ets.length >= 3 && ets.every((e, i) => !i || e.n > ets[i - 1].n);
  const passo = h * 1.3;
  const ore = crescenti
    ? Array.from({ length: Math.max(...ets.map((e) => e.n)) }, (_, i) => { const e = ets.find((x) => x.n === i + 1); if (e) return e.p; const [a, b] = [ets[0], ets.at(-1)]; return a.p + (b.p - a.p) * (i + 1 - a.n) / (b.n - a.n); })
    : gruppi(dopoIntest.map(lungoOre), passo);
  // etichette lette solo in parte (l'ultima non riconosciuta): si continua col passo fino all'ultima casella
  if (crescenti && ore.length >= 2) {
    const dp = (ore.at(-1) - ore[0]) / (ore.length - 1), ultima = Math.max(...dopoIntest.map(lungoOre));
    while (ore.length < 12 && ultima > ore.at(-1) + dp / 2) ore.push(ore.at(-1) + dp);
  }
  if (ore.length > 12) throw new Error('Ho trovato troppe righe: prova a fotografare solo la tabella dell’orario.');

  const giorni = {};
  let riconosciute = 0;
  for (const c of dopoIntest) {
    const g = giornoDi(c), o = vicino(ore, lungoOre(c));
    if (!(g >= 1 && g <= 6)) continue;
    const lista = (giorni[g] ??= Array(ore.length).fill(''));
    if (!lista[o]) { lista[o] = c.m; riconosciute++; }
  }
  for (const g of Object.keys(giorni)) { const l = giorni[g]; while (l.length && !l.at(-1)) l.pop(); }
  return { giorni, riconosciute, giorniTrovati: intest.length };
}

/**
 * Prepara l'immagine per la lettura: scala di grigi, bianco e nero (soglia di Otsu) e cancella le righe della
 * tabella, che confondono il riconoscimento del testo. img = { data: RGBA, width, height } (ImageData o simile);
 * restituisce un nuovo oggetto dello stesso tipo.
 */
export function preparaImmagine(img) {
  const { width: W, height: H, data } = img;
  const grigio = new Uint8Array(W * H), ist = new Array(256).fill(0);
  for (let i = 0; i < W * H; i++) { const v = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000 | 0; grigio[i] = v; ist[v]++; }
  // soglia di Otsu
  let somma = 0; for (let i = 0; i < 256; i++) somma += i * ist[i];
  let sB = 0, wB = 0, max = 0, soglia = 128;
  for (let t = 0; t < 256; t++) {
    wB += ist[t]; if (!wB) continue; const wF = W * H - wB; if (!wF) break;
    sB += t * ist[t]; const mB = sB / wB, mF = (somma - sB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > max) { max = v; soglia = t; }
  }
  const nero = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) nero[i] = grigio[i] <= soglia ? 1 : 0;
  // righe della tabella: tratti neri continui molto lunghi (orizzontali o verticali) -> bianco
  const cancella = new Uint8Array(W * H);
  const minO = Math.max(40, W * 0.12), minV = Math.max(40, H * 0.12);
  for (let y = 0; y < H; y++) for (let x = 0; x < W;) {
    if (!nero[y * W + x]) { x++; continue; }
    let f = x; while (f < W && nero[y * W + f]) f++;
    if (f - x >= minO) for (let k = x; k < f; k++) cancella[y * W + k] = 1;
    x = f;
  }
  for (let x = 0; x < W; x++) for (let y = 0; y < H;) {
    if (!nero[y * W + x]) { y++; continue; }
    let f = y; while (f < H && nero[f * W + x]) f++;
    if (f - y >= minV) for (let k = y; k < f; k++) cancella[k * W + x] = 1;
    y = f;
  }
  const out = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { const v = nero[i] && !cancella[i] ? 0 : 255; out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v; out[i * 4 + 3] = 255; }
  return { data: out, width: W, height: H };
}
