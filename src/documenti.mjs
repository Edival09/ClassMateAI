// Documenti per Claude: cerca tra i file condivisi dai docenti e le circolari, li scarica nella cartella
// Download/ClassMate e, se richiesto, ne restituisce il testo. Il contenuto dei file e' DATO non attendibile.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { sha } from './normalizza.mjs';
import { pdfText } from './circolari.mjs';
import { MAX_FILE } from './api.mjs';

/** Scarica da DidUP i file indicati con UNA sola sessione del browser dedicato. */
export async function scaricaDaDidup(richieste) {
  const [{ withToken }, { openSession, scaricaDocumentoCondiviso, scaricaAllegatoBacheca }, { withSyncLock }] = await Promise.all([import('./auth.mjs'), import('./api.mjs'), import('./lock.mjs')]);
  return withSyncLock(() => withToken(async (token) => {
    const s = await openSession(token);
    const out = [];
    for (const r of richieste) out.push((r.kind === 'documento' ? await scaricaDocumentoCondiviso(s, r.pk) : await scaricaAllegatoBacheca(s, r.pk)).buffer);
    return out;
  }));
}

/** Identificativo scaricabile di una novita' (circolare con allegati o documento), altrimenti null. */
export function idScaricabile(db, entity, pk) {
  if (entity !== 'bacheca' && entity !== 'documenti') return null;
  const raw = db.prepare('SELECT raw FROM items WHERE entity=? AND pk=? AND deleted_at IS NULL').get(entity, pk)?.raw;
  if (!raw) return null;
  const r = JSON.parse(raw);
  if (entity === 'documenti') return r.file ? idDoc(r.pk) : null;
  return r.listaAllegati?.length ? idCirc(pk) : null;
}

export const DOWNLOAD_DIR = path.join(os.homedir(), 'Downloads', 'ClassMate');
const MAX_TESTO = 12_000;
const STOP = new Set('di da in con per tra fra una uno del della dei delle degli dal dalla il lo la le gli un che come cosa sono era ero mia mio miei nel nella sul sulla alla al ai agli all piu non ma ed ad se si mi ti ci vi'.split(' '));

const piano = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const parole = (q) => piano(q).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
const idDoc = (pk) => 'd:' + sha(pk).slice(0, 10);
const idCirc = (pk) => 'c:' + sha(pk).slice(0, 10);

/** Nome di file sicuro: solo il nome (mai percorsi), niente caratteri strani, mai sovrascrivere. */
export function nomeSicuro(nome, dir) {
  let base = path.basename(String(nome ?? 'documento')).replace(/[\u0000-\u001f<>:"\\|?*]/g, '_').replace(/^\.+/, '').trim() || 'documento';
  base = base.slice(0, 120);
  const { name, ext } = path.parse(base);
  let out = base, n = 2;
  while (fs.existsSync(path.join(dir, out))) out = `${name} (${n++})${ext}`;
  return out;
}

function testoCircolare(db, pk, files) {
  const t = db.prepare('SELECT testo FROM testi WHERE bacheca_pk=?').get(pk)?.testo;
  if (t) return t;
  const estratti = files.filter((f) => fs.existsSync(f.path)).map((f) => pdfText(f.path, 6000)).filter(Boolean);   // recupero per le analisi precedenti
  if (!estratti.length) return '';
  const testo = estratti.join('\n---\n');
  db.prepare('INSERT OR REPLACE INTO testi(bacheca_pk,testo,at) VALUES(?,?,?)').run(pk, testo, new Date().toISOString());
  return testo;
}

/** Cerca per parole chiave (accenti e maiuscole ignorati). Senza testo: i piu' recenti. */
export function cercaDocumenti(db, { testo, tipo = 'tutti', limite = 12 } = {}) {
  const q = parole(testo);
  const out = [];
  if (tipo !== 'circolari') {
    for (const r of db.prepare("SELECT raw FROM items WHERE entity='documenti' AND deleted_at IS NULL").all()) {
      const d = JSON.parse(r.raw);
      out.push({ id: idDoc(d.pk), tipo: 'documento', titolo: d.messaggio || d.file, file: d.file, cartella: d.cartella, docente: d.docente?.docente, data: d.data, hay: [d.messaggio, d.file, d.cartella, d.docente?.docente, d.docente?.desCognome].join(' ') });
    }
  }
  if (tipo !== 'documenti') {
    const allegati = new Map();
    for (const a of db.prepare('SELECT bacheca_pk, path, nome FROM allegati').all()) allegati.set(a.bacheca_pk, [...(allegati.get(a.bacheca_pk) ?? []), a]);
    const analisi = new Map(db.prepare('SELECT * FROM analisi').all().map((a) => [a.bacheca_pk, a]));
    const eventi = new Map();
    for (const e of db.prepare('SELECT bacheca_pk, titolo, dettaglio FROM eventi').all()) eventi.set(e.bacheca_pk, [...(eventi.get(e.bacheca_pk) ?? []), `${e.titolo} ${e.dettaglio ?? ''}`]);
    for (const r of db.prepare("SELECT pk, raw FROM items WHERE entity='bacheca'").all()) {
      const b = JSON.parse(r.raw);
      if (!(b.listaAllegati?.length)) continue;
      const files = allegati.get(r.pk) ?? [];
      const an = analisi.get(r.pk);
      out.push({
        id: idCirc(r.pk), tipo: 'circolare', titolo: String(b.messaggio ?? '').split('\n')[0].slice(0, 160), file: b.listaAllegati.map((a) => a.nomeFile).join(', '),
        docente: b.autore, data: b.data, riassunto: an?.riassunto || undefined,
        hay: [b.messaggio, an?.riassunto, an?.destinatari, (eventi.get(r.pk) ?? []).join(' '), q.length ? testoCircolare(db, r.pk, files) : (db.prepare('SELECT testo FROM testi WHERE bacheca_pk=?').get(r.pk)?.testo ?? '')].join(' '),
      });
    }
  }
  const ris = out.map((x) => {
    const h = piano(x.hay);
    const punti = q.reduce((n, w) => n + (h.includes(w) ? 1 : 0), 0);
    return { ...x, punti, hay: h };
  }).filter((x) => !q.length || x.punti > 0)
    .sort((a, b) => (b.punti - a.punti) || String(b.data).localeCompare(String(a.data)))
    .slice(0, Math.min(limite, 30));
  return ris.map(({ hay, punti, ...x }) => {
    const anteprima = q.length ? (() => { const i = hay.indexOf(q.find((w) => hay.includes(w))); return i < 0 ? undefined : hay.slice(Math.max(0, i - 60), i + 140).replace(/\s+/g, ' '); })() : undefined;
    return { ...x, corrispondenza: q.length ? `${punti}/${q.length} parole` : undefined, anteprima };
  });
}

/** Estrae il testo di un file (PDF, documenti Office/Pages-esportati, testo semplice). null se non leggibile. */
export function estraiTesto(file) {
  const ext = path.extname(file).toLowerCase();
  try {
    if (ext === '.pdf') return pdfText(file, MAX_TESTO + 1, 40);
    if (['.txt', '.md', '.csv', '.json', '.py', '.cpp', '.c', '.java', '.js'].includes(ext)) return fs.readFileSync(file, 'utf8').slice(0, MAX_TESTO + 1);
    if (['.doc', '.docx', '.odt', '.rtf', '.html', '.htm'].includes(ext)) return execFileSync('/usr/bin/textutil', ['-convert', 'txt', '-stdout', file], { encoding: 'utf8', maxBuffer: 8_000_000 }).slice(0, MAX_TESTO + 1);
  } catch { /* formato non leggibile */ }
  return null;
}

/**
 * Scarica (o copia, se il PDF e' gia' sul Mac) i file di un documento/circolare in Download/ClassMate.
 * `scarica([{kind, pk}])` -> [Buffer] e' iniettabile: per i test, o per usare la sessione reale (tools.mjs).
 */
export async function scaricaDocumento(db, { id, leggi = false }, { scarica, dir = DOWNLOAD_DIR } = {}) {
  const voci = [];   // { nome, daSalvare: () => Buffer }
  if (id.startsWith('d:')) {
    const r = db.prepare("SELECT raw FROM items WHERE entity='documenti'").all().map((x) => JSON.parse(x.raw)).find((d) => idDoc(d.pk) === id);
    if (!r) throw new Error('Documento non trovato: cerca di nuovo con documenti_cerca.');
    voci.push({ nome: r.file, rete: { kind: 'documento', pk: r.pk } });
  } else if (id.startsWith('c:')) {
    const riga = db.prepare("SELECT pk, raw FROM items WHERE entity='bacheca'").all().find((x) => idCirc(x.pk) === id);
    if (!riga) throw new Error('Circolare non trovata: cerca di nuovo con documenti_cerca.');
    const b = JSON.parse(riga.raw);
    const locali = new Map(db.prepare('SELECT pk, path FROM allegati WHERE bacheca_pk=?').all(riga.pk).map((a) => [a.pk, a.path]));
    for (const a of (b.listaAllegati ?? []).slice(0, 4)) {
      const p = locali.get(a.pk);
      voci.push(p && fs.existsSync(p) ? { nome: a.nomeFile, buffer: fs.readFileSync(p) } : { nome: a.nomeFile, rete: { kind: 'allegato', pk: a.pk } });
    }
  } else throw new Error('Identificativo non valido (deve iniziare con "d:" o "c:").');

  // una sola sessione DidUP per tutti i file che non sono gia' sul Mac
  const daRete = voci.filter((v) => v.rete);
  if (daRete.length) (await scarica(daRete.map((v) => v.rete))).forEach((b, i) => { daRete[i].buffer = b; });

  fs.mkdirSync(dir, { recursive: true });
  const file = [];
  for (const v of voci) {
    const buffer = v.buffer;
    if (buffer.length > MAX_FILE) throw new Error('File troppo grande (oltre 25 MB).');
    const nome = nomeSicuro(v.nome, dir);
    const percorso = path.join(dir, nome);
    fs.writeFileSync(percorso, buffer, { flag: 'wx' });
    file.push({ nome, percorso, byte: buffer.length, link: `/api/download/${encodeURIComponent(nome)}` });
  }
  let testo;
  if (leggi) {
    testo = file.map((f) => estraiTesto(f.percorso)).filter(Boolean).join('\n---\n');
  }
  return { file, cartella: dir, testo: testo ? testo.slice(0, MAX_TESTO) : undefined, testo_troncato: testo ? testo.length > MAX_TESTO : undefined, testo_leggibile: leggi ? !!testo : undefined };
}
