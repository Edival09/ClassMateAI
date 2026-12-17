// Client minimale per le API del portale web DidUP Famiglia (le stesse che usa il sito).
// Non ufficiale e non documentata: puo' cambiare senza preavviso -> errori espliciti, mai dati inventati.
import fs from 'node:fs';
import path from 'node:path';
import { API_BASE } from './config.mjs';

async function call(p, { method = 'GET', token, headers = {}, body } = {}) {
  const res = await fetch(API_BASE + p, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'os-type': 'WEB', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),   // mai attese infinite; ampio perché Argo a volte impiega oltre un minuto
  });
  let json;
  try {
    json = await res.json();
  } catch {
    throw new Error(`Argo ${p}: risposta non JSON (HTTP ${res.status})`);
  }
  if (!res.ok || json.success === false) throw new Error(`Argo ${p}: HTTP ${res.status} ${json.msg || json.message || ''}`.trim());
  return json;
}

/** Sessione autenticata: sequenza del sito /login -> /profilo, poi un client per le altre chiamate. */
export async function openSession(token) {
  const login = (await call('/login', { method: 'POST', token, body: {} })).data?.[0];
  if (!login?.token || !login?.codMin) throw new Error('Argo /login: risposta inattesa (manca token/codMin)');
  const h = { 'x-auth-token': login.token, 'x-cod-min': login.codMin };
  const profilo = (await call('/profilo', { token, headers: h })).data;
  if (!profilo?.scheda) throw new Error('Argo /profilo: risposta inattesa');
  return { profilo, post: (p, body = {}) => call(p, { method: 'POST', token, headers: h, body }) };
}

export const MAX_FILE = 25 * 1024 * 1024;

/** Scarica un link temporaneo di DidUP in memoria (con limite di dimensione). */
async function scaricaUrl(url) {
  const f = await fetch(url, { signal: AbortSignal.timeout(45_000) });   // vale anche per la lettura del corpo
  if (!f.ok) throw new Error(`HTTP ${f.status}`);
  const buffer = Buffer.from(await f.arrayBuffer());
  if (!buffer.length) throw new Error('file vuoto');
  if (buffer.length > MAX_FILE) throw new Error('file troppo grande (oltre 25 MB)');
  return { buffer, tipo: f.headers.get('content-type') ?? '' };
}

/** Allegato di una comunicazione di bacheca (la risposta ha il link in `url`). */
export async function scaricaAllegatoBacheca(session, allegatoPk) {
  const r = await session.post('/famiglia/downloadallegatobacheca', { uid: allegatoPk, pkScheda: session.profilo.scheda.pk });
  if (!r.url) throw new Error('nessun link di scaricamento');
  return scaricaUrl(r.url);
}

/** File della "condivisione documenti" dei docenti (la risposta ha il link in `data.url`). */
export async function scaricaDocumentoCondiviso(session, pk) {
  const r = await session.post('/famiglia/downloaddocumentocondiviso', { pk, pkAllegato: null, pkFileAlunno: null, codDestinatario: 'DO' });
  const url = r.data?.url ?? r.url;
  if (!url) throw new Error('nessun link di scaricamento');
  return scaricaUrl(url);
}

/**
 * Scarica dashboard, tasse e (opzionalmente) gli allegati PDF richiesti.
 * selectDownloads(dati) -> [{ bachecaPk, allegatoPk, nome }]; i file vanno in saveDir/<allegatoPk>.pdf.
 */
export async function fetchAll(token, { since, selectDownloads, saveDir } = {}) {
  const s = await openSession(token);
  const pk = s.profilo.scheda.pk;
  const dash = await s.post('/dashboard/dashboard', {
    dataultimoaggiornamento: since ?? `${String(s.profilo.anno.dataInizio).slice(0, 10)} 00:00:00`,
    opzioni: null,
  });
  const dati = dash.data?.dati?.[0];
  if (!dati || !Array.isArray(dati.registro)) throw new Error('Argo /dashboard: struttura inattesa');

  if (Array.isArray(dati.fileCondivisi?.listaFile)) dati.documenti = dati.fileCondivisi.listaFile;   // condivisione documenti dei docenti

  const warnings = [];
  try {
    const t = await s.post('/pagamenti/listatassealunni', { pkScheda: pk });
    if (Array.isArray(t.data)) dati.tasse = t.data;
  } catch (e) {
    warnings.push(`pagamenti non letti: ${e.message}`);
  }

  const downloads = [];
  if (selectDownloads && saveDir) {
    fs.mkdirSync(saveDir, { recursive: true, mode: 0o700 });
    for (const d of selectDownloads(dati)) {
      try {
        const { buffer } = await scaricaAllegatoBacheca(s, d.allegatoPk);
        if (buffer.subarray(0, 4).toString() !== '%PDF') throw new Error('non e\' un PDF');
        const file = path.join(saveDir, `${d.allegatoPk}.pdf`);
        fs.writeFileSync(file, buffer, { mode: 0o600 });
        downloads.push({ ...d, path: file });
      } catch (e) {
        warnings.push(`allegato "${String(d.nome).slice(0, 50)}" non scaricato: ${e.message}`);
      }
    }
  }
  return { profilo: s.profilo, dati, downloads, warnings };
}
