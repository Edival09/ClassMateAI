// Avvio della web app: prepara l'archivio, poi risponde alle chiamate /api/... di web/index.html.
import './shims/globali.js';
import { apriArchivio, esportaArchivio, cancellaTutto } from './archivio.js';
import { rispondi } from './server.js';
import { ascoltaSegnalibro, apriPortale, segnalibro, quandoArrivaAccesso, accessoValido, leggiAccesso, dimenticaAccesso } from './accesso.js';
import { FORNITORI, leggiIa, salvaIa, elencoModelli, completa, iaPronta } from './ia.js';
import { orarioDaFoto } from './foto.js';

ascoltaSegnalibro();
const pronto = apriArchivio(new URL('sql-wasm.wasm', document.baseURI).href);

// le chiamate della pagina a /api/... non vanno in rete: le serve server.js
const fetchRete = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!/^\/api\//.test(url)) return fetchRete(input, init);
  await pronto;
  return rispondi((init.method || 'GET').toUpperCase(), url, typeof init.body === 'string' ? init.body : null);
};

/** Apre i file di DidUP: la finestra si apre subito (sul telefono i popup aperti dopo un'attesa vengono bloccati). */
async function apriFile(id) {
  const w = window.open('', '_blank');
  try {
    const r = await window.fetch('/api/link', { method: 'POST', body: JSON.stringify({ id }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
    if (w) w.location.href = j.file[0].url; else location.href = j.file[0].url;
    for (const f of j.file.slice(1)) window.open(f.url, '_blank');
    return j.file;
  } catch (e) {
    w?.close();
    throw e;
  }
}

/** Aspetta che il segnalibro rimandi il token (max 10 minuti). */
function attendiAccesso(ms = 10 * 60_000) {
  return new Promise((ok, ko) => {
    if (accessoValido()) return ok();
    const t = setTimeout(() => { stop(); ko(new Error('Accesso non completato.')); }, ms);
    const stop = quandoArrivaAccesso(() => { clearTimeout(t); stop(); ok(); });
  });
}

function scaricaArchivio() {
  const blob = new Blob([esportaArchivio()], { type: 'application/x-sqlite3' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `classmate-${new Date().toISOString().slice(0, 10)}.db` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

async function provaIa() {
  const m = await completa([{ role: 'user', content: 'Rispondi solo: ok' }]);
  return String(m.content ?? '').trim();
}

window.CMWeb = {
  orarioDaFoto,
  pronto, apriPortale, segnalibro, attendiAccesso, accessoValido, leggiAccesso, dimenticaAccesso, quandoArrivaAccesso,
  apriFile, scaricaArchivio, cancellaTutto,
  FORNITORI, leggiIa, salvaIa, elencoModelli, iaPronta, provaIa,
};

// app da schermata Home: aggiornamenti e funzionamento senza rete
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
