#!/usr/bin/env node
// Interfaccia web locale: dati dall'archivio SQLite + chat con Claude Code (abbonamento, nessun costo API).
// Ascolta SOLO su 127.0.0.1. Ogni richiesta /api richiede il token casuale generato all'avvio
// (incorporato nella pagina) e un Host locale: un sito qualsiasi aperto nel browser non puo' leggere i dati
// ne' far partire Claude.
import { rimuoviVoce, aggiungiVoce } from './personali.mjs';
import { prendiApertura } from './azioni.mjs';
import { normalizzaTesti, chiavePersonale } from './normalizza.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.mjs';
import { oggi, ASSISTENTE_DIR, DATA_DIR, ensureDataDir } from './config.mjs';
import { buildDiario } from './diario.mjs';
import { buildOrario, leggiOrario, salvaOrario, materieDisponibili, giorniModificabili, docentiPerMateria, orarioDaRegistro } from './orario.mjs';
import { leggiStudente } from './studente.mjs';
import { leggiSessione, rinnova } from './sessione.mjs';
import { aggiornaRinnovoInBackground } from './setup.mjs';
import { pulizia, CARTELLE_SESSIONI } from './pulizia.mjs';
import { nomeBreve } from './materie.mjs';
import { DOWNLOAD_DIR, scaricaDocumento, scaricaDaDidup, idScaricabile } from './documenti.mjs';
import { disponibile as trascrizioneDisponibile, trascrivi, MAX_AUDIO } from './trascrizione.mjs';
import { findClaude } from './claude.mjs';
import { salvaScambio, elencoChat, leggiChat, eliminaChat, togliUltimoScambio } from './cronologia.mjs';
import { preparaAssistente } from './assistente.mjs';
import { stato as statoSetup, avvia as avviaSetup } from './setup.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.CLASSMATE_PORT || 4747);
const TOKEN = crypto.randomBytes(24).toString('hex');
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

// ---------- dati ----------

/** File condivisi dai docenti, con la materia ricavata dal docente (chi insegna due materie: "Matematica / Fisica"). */
function allegatiDocenti(db) {
  const materie = new Map();
  for (const r of db.prepare('SELECT DISTINCT docente, materia FROM v_lezioni').all()) {
    const m = nomeBreve(r.materia);
    if (/^(educazione civica|orientamento)$/i.test(m)) continue;
    materie.set(r.docente, [...(materie.get(r.docente) ?? []), m]);
  }
  const etichetta = (doc) => {
    const l = [...new Set(materie.get(doc) ?? [])];
    return l.includes('Matematica') && l.includes('Fisica') ? 'Matematica / Fisica' : (l[0] ?? null);
  };
  return db.prepare("SELECT pk, raw FROM items WHERE entity='documenti' AND deleted_at IS NULL").all().map((r) => {
    const d = JSON.parse(r.raw);
    const nome = path.basename(String(d.file ?? ''));
    return {
      id: idScaricabile(db, 'documenti', r.pk), titolo: d.messaggio || d.file, file: d.file, cartella: d.cartella, data: d.data,
      docente: d.docente?.docente ?? null, materia: etichetta(d.docente?.docente),
      scaricato: !!nome && fs.existsSync(path.join(DOWNLOAD_DIR, nome)), nome_salvato: nome,
    };
  }).filter((a) => a.id).sort((a, b) => String(b.data).localeCompare(String(a.data)));
}

/** Tutto cio' che serve alla pagina (home, voti, diario, orari) con una sola apertura dell'archivio. */
function dati() {
  const db = openDb();
  try {
    const T = oggi();
    const q = (sql, ...a) => db.prepare(sql).all(...a);
    const meta = (k) => db.prepare('SELECT value FROM meta WHERE key=?').get(k)?.value;
    const mm = JSON.parse(meta('mediaMaterie') ?? '{}');
    const nomi = Object.fromEntries(q("SELECT pk, raw FROM items WHERE entity='materie' AND deleted_at IS NULL").map((r) => [r.pk, JSON.parse(r.raw).materia]));
    const diario = buildDiario(db, { oggi: T, indietro: 7, avanti: 60 });
    return {
      home: {
        oggi: T,
        studente: leggiStudente(db),
        sessione: leggiSessione(db),
        aggiornato_al: db.prepare("SELECT finished_at FROM syncs WHERE status='ok' ORDER BY id DESC LIMIT 1").get()?.finished_at ?? null,
        media_generale: Number(meta('mediaGenerale')) || null,
        medie: Object.entries(mm).map(([pk, v]) => ({ materia: nomeBreve(nomi[pk]), media: v.mediaMateria, n: v.numVoti })).sort((a, b) => a.media - b.media),
        voti: q('SELECT data, materia, valore, voto_testo, prova, commento, docente FROM v_voti ORDER BY data DESC').map((v) => ({ ...v, materia: nomeBreve(v.materia) })),
        novita: q('SELECT at, kind, summary, entity, pk FROM changes ORDER BY id DESC LIMIT 6').map(({ entity, pk, ...n }) => ({ ...n, ent: entity, scarica: n.kind === 'removed' ? null : idScaricabile(db, entity, pk) })),
      },
      diario,
      orario: buildOrario({ oggi: T, diario, orario: leggiOrario(db), classe: leggiStudente(db)?.classe }),
      orario_modifica: (() => { const ammesse = materieDisponibili(db); return { materie: ammesse, giorni: giorniModificabili(leggiOrario(db), ammesse), docenti: docentiPerMateria(db), proposta: orarioDaRegistro(db, { ammesse }) }; })(),
      allegati: allegatiDocenti(db),
      appunti: db.prepare("SELECT value FROM meta WHERE key='appunti'").get()?.value ?? '',
      funzioni: { trascrizione: trascrizioneDisponibile() },
    };
  } finally {
    db.close();
  }
}

/** PDF della circolare originale (per riferimento nel diario). Solo file registrati nell'archivio;
 *  se la copia sul Mac non c'e' piu' la riscarica da DidUP. */
async function allegato(bachecaPk, res) {
  const db = openDb();
  let r;
  try { r = db.prepare('SELECT pk, path FROM allegati WHERE bacheca_pk=? ORDER BY pk LIMIT 1').get(bachecaPk); } finally { db.close(); }
  if (!r) return json(res, 404, { error: 'allegato non disponibile' });
  if (!fs.existsSync(r.path)) {
    try {
      const [buffer] = await scaricaDaDidup([{ kind: 'allegato', pk: r.pk }]);
      fs.mkdirSync(path.dirname(r.path), { recursive: true, mode: 0o700 });
      fs.writeFileSync(r.path, buffer, { mode: 0o600 });
    } catch (e) {
      return json(res, 502, { error: e.name === 'NeedLoginError' ? 'Accesso scaduto: premi “Rifai il login” in ClassMate.' : `Non riesco a scaricare l’allegato da DidUP: ${e.message}` });
    }
  }
  res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="circolare.pdf"`, 'cache-control': 'no-store' });
  fs.createReadStream(r.path).pipe(res);
}

const TIPI = { '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

/** File scaricati da Claude in Download/ClassMate: solo il nome (mai percorsi), solo quella cartella. */
function fileScaricato(nome, res) {
  const base = path.basename(nome);
  const p = path.join(DOWNLOAD_DIR, base);
  if (base !== nome || !p.startsWith(DOWNLOAD_DIR + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) return json(res, 404, { error: 'file non trovato' });
  const tipo = TIPI[path.extname(base).toLowerCase()];
  res.writeHead(200, {
    'content-type': tipo ?? 'application/octet-stream',
    'content-disposition': `${tipo ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(base)}`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  fs.createReadStream(p).pipe(res);
}

// Il server lavora sempre da una cartella che esiste: quella da cui parte puo' sparire se l'app viene reinstallata mentre e' aperta
ensureDataDir(); process.chdir(DATA_DIR);

// ---------- chat con Claude Code ----------
let chatBusy = false;
// Messaggi comprensibili al posto degli errori grezzi di Claude Code
const ERR_LOGIN = 'Il collegamento a Claude è scaduto: apri “Configurazione” in ClassMate e ricollega l’account Claude.';
const spiega = (t) => /time limit|authenticate|not logged in|\/login|auth login|setup-token|invalid api key|oauth/i.test(String(t)) ? ERR_LOGIN : String(t).slice(0, 300);

function chat(message, sessionId, res, sostituisce = null) {
  const args = [
    '-p', message,
    '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--mcp-config', '.mcp.json', '--strict-mcp-config',
    '--allowedTools', 'mcp__classmate-ai__*',
    '--model', 'sonnet', '--effort', 'low',
  ];
  if (sessionId && /^[0-9a-f-]{36}$/.test(sessionId)) args.push('--resume', sessionId);
  const claude = findClaude();
  if (!claude) { chatBusy = false; res.write(`data: ${JSON.stringify({ t: 'error', v: 'Claude Code non è installato: apri la configurazione di ClassMate.' })}\n\n`); return res.end(); }
  const child = spawn(claude, args, { cwd: ASSISTENTE_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
  const send = (o) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(o)}\n\n`); };
  // senza questo, un errore di avvio (file spostato, permessi) farebbe cadere tutto il server
  child.on('error', (e) => { chatBusy = false; send({ t: 'error', v: `Impossibile avviare Claude Code: ${e.message}` }); res.end(); });
  let buf = '', gotText = false, stderr = '', risposta = '', fallita = false;
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let j; try { j = JSON.parse(line); } catch { continue; }
      if (j.type === 'stream_event') {
        const e = j.event;
        if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') { gotText = true; risposta += e.delta.text; send({ t: 'text', v: e.delta.text }); }
        if (e.type === 'content_block_start' && e.content_block?.type === 'tool_use') send({ t: 'tool', v: String(e.content_block.name).replace('mcp__classmate-ai__', '') });
      } else if (j.type === 'result') {
        if (j.is_error) { fallita = true; send({ t: 'error', v: spiega(j.result ?? 'errore') }); }
        else if (!gotText && j.result) { risposta = String(j.result); send({ t: 'text', v: risposta }); }
        if (!fallita) {
          const db = openDb();
          try {
            if (sostituisce) togliUltimoScambio(db, sostituisce);   // messaggio modificato: il vecchio scambio non resta in cronologia
            salvaScambio(db, { session: j.session_id, precedente: sostituisce || sessionId, domanda: message, risposta });
          }
          catch (e) { console.log(`cronologia non salvata: ${e.message}`); }
          finally { db.close(); }
        }
        send({ t: 'done', session: j.session_id });
      }
    }
  });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (code) => {
    chatBusy = false;
    if (code !== 0 && !res.writableEnded && !fallita) {   // se Claude ha gia' spiegato l'errore non lo si copre
      send({ t: 'error', v: /not logged in|login|authenticate|time limit/i.test(stderr) ? ERR_LOGIN : `Claude Code si e' fermato (codice ${code}).${stderr.trim() ? ' ' + stderr.trim().slice(-200) : ''}` });
    }
    res.end();
  });
  res.on('close', () => { if (!child.killed && child.exitCode === null) child.kill('SIGTERM'); });
}

// ---------- server ----------
const readBody = (req) => new Promise((ok, ko) => {
  let b = '';
  req.on('data', (d) => { b += d; if (b.length > 20_000) { ko(new Error('troppo grande')); req.destroy(); } });
  req.on('end', () => ok(b));
});
const readBinary = (req, max) => new Promise((ok, ko) => {
  const parti = []; let n = 0;
  req.on('data', (d) => { n += d.length; if (n > max) { ko(new Error('audio troppo lungo')); req.destroy(); } else parti.push(d); });
  req.on('end', () => ok(Buffer.concat(parti)));
  req.on('error', ko);
});
const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };

let loginRunning = false;
let ultimoLogin = null;   // 'ok' | 'errore' dell'ultimo login avviato dalla pagina
let syncInCorso = null;

const server = http.createServer(async (req, res) => {
  try {
    // registro solo degli esiti anomali (metodo, percorso, codice): mai query, token o contenuti
    res.on('finish', () => { if (res.statusCode >= 400) console.log(`${new Date().toISOString()} ${req.method} ${(req.url ?? '').split('?')[0]} ${res.statusCode}`); });
    if (!HOSTS.has(req.headers.host ?? '')) return json(res, 403, { error: 'host non consentito' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET' && url.pathname === '/') {
      const html = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8').replace('__TOKEN__', TOKEN);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'" });
      return res.end(html);
    }
    if (url.pathname.startsWith('/api/')) {
      const okToken = req.headers['x-token'] === TOKEN || ((url.pathname.startsWith('/api/allegato/') || url.pathname.startsWith('/api/download/')) && url.searchParams.get('t') === TOKEN);
      if (!okToken) return json(res, 401, { error: 'token mancante' });
      if (req.method === 'GET' && url.pathname === '/api/dati') return json(res, 200, dati());
      if (req.method === 'POST' && url.pathname === '/api/trascrivi') {
        if (!trascrizioneDisponibile()) return json(res, 501, { error: 'Trascrizione non installata.' });
        if (Number(req.headers['content-length']) > MAX_AUDIO) return json(res, 413, { error: 'Registrazione troppo lunga (massimo circa 4 minuti).' });
        let wav; try { wav = await readBinary(req, MAX_AUDIO); } catch (e) { return json(res, 413, { error: e.message }); }
        const db = openDb();
        let vocabolario = '';
        try { vocabolario = db.prepare('SELECT DISTINCT docente FROM v_lezioni').all().map((r) => r.docente).join(', '); } finally { db.close(); }
        try { return json(res, 200, { testo: await trascrivi(wav, `Docenti: ${vocabolario}.`) }); } catch (e) { return json(res, 500, { error: e.message }); }
      }
      if (req.method === 'POST' && url.pathname === '/api/orario') {
        let b; try { b = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'richiesta non valida' }); }
        const db = openDb();
        try { salvaOrario(db, b.giorni); } catch (e) { return json(res, 400, { error: e.message }); } finally { db.close(); }
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/setup') return json(res, 200, await statoSetup());
      if (req.method === 'POST' && url.pathname.startsWith('/api/setup/')) return json(res, 200, avviaSetup(url.pathname.slice(11)));
      if (req.method === 'POST' && url.pathname === '/api/appunti') {
        let b; try { b = JSON.parse((await readBinary(req, 400_000)).toString('utf8')); } catch { return json(res, 400, { error: 'appunti troppo lunghi o non validi' }); }
        if (typeof b.testo !== 'string') return json(res, 400, { error: 'richiesta non valida' });
        const db = openDb();
        try { db.prepare("INSERT INTO meta(key, value) VALUES('appunti', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(b.testo); } finally { db.close(); }
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/comando') {
        const db = openDb();
        try { return json(res, 200, prendiApertura(db) ?? {}); } finally { db.close(); }
      }
      if (req.method === 'POST' && url.pathname === '/api/mio') {
        let b; try { b = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'richiesta non valida' }); }
        const db = openDb();
        try { return json(res, 200, { ok: true, voce: aggiungiVoce(db, { data: b.data, tipo: b.tipo, materia: b.materia, titolo: b.testo }) }); }
        catch (e) { return json(res, 400, { error: e.message }); } finally { db.close(); }
      }
      if (req.method === 'POST' && /^\/api\/mio\/\d+\/sistema$/.test(url.pathname)) {
        // Claude riordina il testo; se non riesce la voce resta com'e' stata scritta
        const id = Number(url.pathname.split('/')[3]), db = openDb();
        try {
          const rep = await normalizzaTesti(db, { oggi: oggi(), chiavi: [chiavePersonale(id)] });
          return json(res, 200, { ok: rep.normalizzati > 0, errore: rep.errori[0] ?? null });
        } catch (e) { return json(res, 200, { ok: false, errore: e.message }); } finally { db.close(); }
      }
      if (req.method === 'DELETE' && url.pathname.startsWith('/api/mio/')) {
        const db = openDb();
        try { return json(res, 200, { ok: rimuoviVoce(db, url.pathname.slice(9)) }); } finally { db.close(); }
      }
      if (req.method === 'POST' && url.pathname === '/api/spunta') {
        let b; try { b = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'richiesta non valida' }); }
        const chiave = String(b.chiave ?? '');
        if (!chiave || chiave.length > 200) return json(res, 400, { error: 'chiave non valida' });
        const db = openDb();
        try {
          if (b.fatto) db.prepare('INSERT OR REPLACE INTO spunte(chiave, at) VALUES(?, ?)').run(chiave, new Date().toISOString());
          else db.prepare('DELETE FROM spunte WHERE chiave=?').run(chiave);
        } finally { db.close(); }
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/download/')) return fileScaricato(decodeURIComponent(url.pathname.slice(14)), res);
      if (req.method === 'GET' && url.pathname.startsWith('/api/allegato/')) return await allegato(decodeURIComponent(url.pathname.slice(14)), res);
      if (req.method === 'POST' && url.pathname === '/api/sync') {
        try {
          const { runSync } = await import('./cli.mjs');   // caricato solo quando serve (browser di automazione pesante)
          syncInCorso ??= runSync().finally(() => { syncInCorso = null; });   // una sola sincronizzazione alla volta
          const rep = await syncInCorso;
          const c = rep.circolari, n = rep.normalizzati;
          return json(res, 200, {
            ok: true, novita: rep.changes.length, baseline: rep.baseline,
            circolari: c ? { analizzate: c.analizzate, errori: c.errori } : null,
            testi: n ? { riscritti: n.normalizzati, errori: n.errori } : null,
          });
        } catch (e) {
          return json(res, 200, { ok: false, needLogin: e.name === 'NeedLoginError', error: e.message });
        }
      }
      if (req.method === 'POST' && url.pathname === '/api/scarica') {
        let b; try { b = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'richiesta non valida' }); }
        const db = openDb();
        try { return json(res, 200, await scaricaDocumento(db, { id: String(b.id ?? '') }, { scarica: scaricaDaDidup })); }
        catch (e) { return json(res, 500, { error: e.name === 'NeedLoginError' ? 'accesso scaduto, premi “Rifai il login”.' : e.message }); }
        finally { db.close(); }
      }
      if (req.method === 'GET' && url.pathname === '/api/login') {
        const db = openDb();
        try { return json(res, 200, { inCorso: loginRunning, esito: ultimoLogin, sessione: leggiSessione(db) }); } finally { db.close(); }
      }
      if (req.method === 'POST' && url.pathname === '/api/login') {
        if (loginRunning) return json(res, 200, { ok: true, already: true });
        loginRunning = true; ultimoLogin = null;
        const p = spawn(process.execPath, [path.join(ROOT, 'src/cli.mjs'), 'login'], { stdio: 'ignore' });
        p.on('error', () => { loginRunning = false; ultimoLogin = 'errore'; });
        p.on('close', (code) => { loginRunning = false; ultimoLogin = code === 0 ? 'ok' : 'errore'; });
        return json(res, 200, { ok: true });
      }
      if (url.pathname === '/api/chats' && req.method === 'GET') {
        const db = openDb(); try { return json(res, 200, elencoChat(db)); } finally { db.close(); }
      }
      if (url.pathname.startsWith('/api/chats/') && (req.method === 'GET' || req.method === 'DELETE')) {
        const id = url.pathname.slice(11), db = openDb();
        try {
          if (req.method === 'DELETE') return json(res, 200, { eliminate: eliminaChat(db, id) });
          const c = leggiChat(db, id);
          return c ? json(res, 200, c) : json(res, 404, { error: 'conversazione non trovata' });
        } finally { db.close(); }
      }
      if (req.method === 'POST' && url.pathname === '/api/chat') {
        if (chatBusy) return json(res, 429, { error: 'Claude sta ancora rispondendo.' });
        let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'richiesta non valida' }); }
        const msg = String(body.message ?? '').trim();
        if (!msg || msg.length > 2000) return json(res, 400, { error: 'messaggio vuoto o troppo lungo' });
        chatBusy = true;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        return chat(msg, body.session, res, typeof body.sostituisce === 'string' ? body.sostituisce : null);
      }
      return json(res, 404, { error: 'non trovato' });
    }
    json(res, 404, { error: 'non trovato' });
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: e.message }); else res.end();
  }
});

// Pulizia frequente: all'avvio e ogni 6 ore (la cache del browser dedicato si pulisce solo dopo un aggiornamento).
function pulisci() {
  const db = openDb();
  try { const r = pulizia(db, { oggi: oggi(), sessioniDirs: CARTELLE_SESSIONI(ASSISTENTE_DIR) }); console.log(`pulizia: ${JSON.stringify(r)}`); }
  catch (e) { console.log(`pulizia non riuscita: ${e.message}`); }
  finally { db.close(); }
}
preparaAssistente();
try { aggiornaRinnovoInBackground(); } catch (e) { console.log(`attivita' di rinnovo non aggiornata: ${e.message}`); }
pulisci();

// Tiene vivo l'accesso a DidUP mentre l'app e' aperta: un accesso silenzioso (nessun dato scaricato) se l'ultimo rinnovo ha piu' di 4 ore.
async function mantieniAccesso() {
  if (loginRunning || syncInCorso) return;
  const db = openDb();
  let s; try { s = leggiSessione(db); } finally { db.close(); }
  if (s?.esito === 'scaduta') return;   // serve il login a mano: si avvisa dalla pagina, inutile riprovare
  if (s?.ultimo_rinnovo && Date.now() - Date.parse(s.ultimo_rinnovo) < 4 * 3600e3) return;
  const r = await rinnova(); console.log(`rinnovo accesso: ${r.esito}`);
}
setTimeout(() => mantieniAccesso().catch(() => {}), 20_000).unref();
setInterval(() => mantieniAccesso().catch(() => {}), 2 * 3600e3).unref();
setInterval(pulisci, 6 * 3600 * 1000).unref();

server.listen(PORT, '127.0.0.1', () => console.log(`ClassMate AI: http://localhost:${PORT}`));
