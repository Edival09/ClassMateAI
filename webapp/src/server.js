// Le stesse risposte /api/... del server del Mac (src/web.mjs), calcolate qui nel browser.
// web/index.html non sa di essere sul web: chiama /api/... e risponde questo file.
import { openDb } from '../../src/db.mjs';
import { oggi } from '../../src/config.mjs';
import { buildDiario } from '../../src/diario.mjs';
import { buildOrario, leggiOrario, salvaOrario, materieDisponibili, giorniModificabili, docentiPerMateria, orarioDaRegistro } from '../../src/orario.mjs';
import { leggiStudente, descrizione } from '../../src/studente.mjs';
import { leggiSessione } from '../../src/sessione.mjs';
import { nomeBreve } from '../../src/materie.mjs';
import { idScaricabile } from '../../src/documenti.mjs';
import { rimuoviVoce, aggiungiVoce } from '../../src/personali.mjs';
import { prendiApertura } from '../../src/azioni.mjs';
import { normalizzaTesti, chiavePersonale } from '../../src/normalizza.mjs';
import { salvaScambio, elencoChat, leggiChat, eliminaChat, togliUltimoScambio } from '../../src/cronologia.mjs';
import { openSession } from '../../src/api.mjs';
import { TOOLS, istruzioni, ToolError } from '../../src/tools.mjs';
import { z } from 'zod';
import { runSync } from './sincronizza.js';
import { withToken, NeedLoginError, accessoValido, leggiAccesso } from './accesso.js';
import { iaPronta, leggiIa, completa } from './ia.js';
import { salvaArchivio } from './archivio.js';

const json = (codice, o) => new Response(JSON.stringify(o), { status: codice, headers: { 'content-type': 'application/json; charset=utf-8' } });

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
    const nome = String(d.file ?? '').split('/').pop();
    return {
      id: idScaricabile(db, 'documenti', r.pk), titolo: d.messaggio || d.file, file: d.file, cartella: d.cartella, data: d.data,
      docente: d.docente?.docente ?? null, materia: etichetta(d.docente?.docente),
      scaricato: false, nome_salvato: nome,
    };
  }).filter((a) => a.id).sort((a, b) => String(b.data).localeCompare(String(a.data)));
}

function dati() {
  const db = openDb();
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
    appunti: meta('appunti') ?? '',
    funzioni: { trascrizione: false, ia: iaPronta() },
  };
}

function stato() {
  const db = openDb();
  const sincronizzato = !!db.prepare("SELECT 1 FROM syncs WHERE status='ok' LIMIT 1").get();
  const ia = leggiIa();
  return {
    web: true,
    didup: { collegato: sincronizzato, accesso: accessoValido(), scade: leggiAccesso()?.e ? new Date(leggiAccesso().e * 1000).toISOString() : null },
    orario: { impostato: !!leggiOrario(db) },
    ia: { attiva: ia.attiva, pronta: iaPronta(ia), fornitore: ia.fornitore, base: ia.base, modello: ia.modello, chiave: !!ia.chiave },
  };
}

// ---------- file di DidUP: si aprono con il link temporaneo che DidUP restituisce ----------

/** Link temporanei per i file di una circolare o di un documento condiviso. */
async function linkFile(id) {
  const db = openDb();
  let richieste = [];
  const doc = db.prepare("SELECT raw FROM items WHERE entity='documenti'").all().map((x) => JSON.parse(x.raw)).find((d) => idScaricabile(db, 'documenti', d.pk) === id);
  if (doc) richieste = [{ kind: 'documento', pk: doc.pk, nome: doc.file }];
  else {
    const riga = db.prepare("SELECT pk, raw FROM items WHERE entity='bacheca'").all().find((x) => idScaricabile(db, 'bacheca', x.pk) === id) ??
      db.prepare("SELECT pk, raw FROM items WHERE entity='bacheca' AND pk=?").get(id);
    if (!riga) throw new Error('File non trovato: aggiorna i dati e riprova.');
    richieste = (JSON.parse(riga.raw).listaAllegati ?? []).slice(0, 4).map((a) => ({ kind: 'allegato', pk: a.pk, nome: a.nomeFile }));
  }
  if (!richieste.length) throw new Error('Questa comunicazione non ha allegati.');
  return withToken(async (token) => {
    const s = await openSession(token);
    const out = [];
    for (const r of richieste) {
      const j = r.kind === 'documento'
        ? await s.post('/famiglia/downloaddocumentocondiviso', { pk: r.pk, pkAllegato: null, pkFileAlunno: null, codDestinatario: 'DO' })
        : await s.post('/famiglia/downloadallegatobacheca', { uid: r.pk, pkScheda: s.profilo.scheda.pk });
      const url = j.data?.url ?? j.url;
      if (url) out.push({ nome: r.nome, url });
    }
    if (!out.length) throw new Error('DidUP non ha dato il link del file.');
    return out;
  });
}

// ---------- chat con le funzioni IA (strumenti di src/tools.mjs) ----------

const STRUMENTI = TOOLS.filter((t) => !['documento_scarica'].includes(t.name));
const DEFINIZIONI = STRUMENTI.map((t) => {
  const schema = z.toJSONSchema(z.object(t.shape), { target: 'openapi-3.0' });
  delete schema.$schema;
  return { type: 'function', function: { name: t.name, description: t.description, parameters: schema } };
});
const conversazioni = new Map();   // id -> messaggi (anche con le chiamate agli strumenti)
const NOTA_WEB = `\nSEI DENTRO LA WEB APP DI CLASSMATE (browser o telefono), non nel Mac. Il login si rinnova entrando in DidUP e premendo il segnalibro "ClassMate" (o il pulsante "Accedi" dell'app). I file non vengono salvati in una cartella: di' all'utente di aprirli dalla pagina Allegati. Rispondi in italiano, in modo breve.`;

function storia(db, id) {
  if (conversazioni.has(id)) return conversazioni.get(id);
  const c = id ? leggiChat(db, id) : null;
  return (c?.messaggi ?? c?.msgs ?? []).map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
}

function chat({ message, session, sostituisce }) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctl) {
      const send = (o) => ctl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      try {
        if (!iaPronta()) throw new Error('Le funzioni IA sono spente: attivale in Configurazione › Funzioni IA.');
        const db = openDb();
        const precedente = sostituisce || session;
        let msgs = storia(db, precedente);
        if (sostituisce) msgs = msgs.slice(0, Math.max(0, msgs.map((m) => m.role).lastIndexOf('user')));
        const lavoro = [{ role: 'system', content: istruzioni(leggiStudente(db)) + NOTA_WEB }, ...msgs, { role: 'user', content: message }];
        let risposta = '';
        for (let giro = 0; giro < 8; giro++) {
          const m = await completa(lavoro, { tools: DEFINIZIONI });
          lavoro.push({ role: 'assistant', content: m.content ?? '', ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) });
          if (!m.tool_calls?.length) { risposta = String(m.content ?? ''); break; }
          for (const c of m.tool_calls) {
            const t = STRUMENTI.find((x) => x.name === c.function?.name);
            send({ t: 'tool', v: c.function?.name });
            let esito;
            try {
              if (!t) throw new ToolError('strumento sconosciuto');
              esito = JSON.stringify(await t.run(JSON.parse(c.function.arguments || '{}')));
            } catch (e) { esito = 'Errore: ' + (e.name === 'NeedLoginError' ? 'serve il login a DidUP (segnalibro ClassMate).' : e.message); }
            lavoro.push({ role: 'tool', tool_call_id: c.id, content: esito.slice(0, 30_000) });
          }
        }
        if (!risposta) risposta = 'Non sono riuscito a completare la risposta: riprova con una domanda più semplice.';
        send({ t: 'text', v: risposta });
        const id = crypto.randomUUID();
        conversazioni.set(id, lavoro.slice(1));
        if (sostituisce) togliUltimoScambio(db, sostituisce);
        salvaScambio(db, { session: id, precedente, domanda: message, risposta });
        await salvaArchivio();
        send({ t: 'done', session: id });
      } catch (e) {
        send({ t: 'error', v: e.message });
      }
      ctl.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
}

// ---------- instradamento ----------

let syncInCorso = null;

/** Risponde a una richiesta /api/... della pagina. */
export async function rispondi(metodo, percorso, corpo) {
  const url = new URL(percorso, location.origin);
  const p = url.pathname.replace(/^.*?(\/api\/)/, '/api/');
  const b = () => { try { return JSON.parse(corpo || '{}'); } catch { throw Object.assign(new Error('richiesta non valida'), { codice: 400 }); } };
  const db = openDb();
  try {
    if (metodo === 'GET' && p === '/api/dati') return json(200, dati());
    if (metodo === 'GET' && p === '/api/setup') return json(200, stato());
    if (metodo === 'POST' && p === '/api/orario') { salvaOrario(db, b().giorni); await salvaArchivio(); return json(200, { ok: true }); }
    if (metodo === 'POST' && p === '/api/appunti') {
      const { testo } = b();
      if (typeof testo !== 'string' || testo.length > 400_000) return json(400, { error: 'appunti troppo lunghi o non validi' });
      db.prepare("INSERT INTO meta(key, value) VALUES('appunti', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(testo);
      await salvaArchivio(); return json(200, { ok: true });
    }
    if (metodo === 'GET' && p === '/api/comando') return json(200, prendiApertura(db) ?? {});
    if (metodo === 'POST' && p === '/api/mio') {
      const x = b();
      const voce = aggiungiVoce(db, { data: x.data, tipo: x.tipo, materia: x.materia, titolo: x.testo });
      await salvaArchivio(); return json(200, { ok: true, voce });
    }
    if (metodo === 'POST' && /^\/api\/mio\/\d+\/sistema$/.test(p)) {
      if (!iaPronta()) return json(200, { ok: false, errore: 'funzioni IA spente' });
      try {
        const rep = await normalizzaTesti(db, { oggi: oggi(), chiavi: [chiavePersonale(Number(p.split('/')[3]))] });
        await salvaArchivio();
        return json(200, { ok: rep.normalizzati > 0, errore: rep.errori[0] ?? null });
      } catch (e) { return json(200, { ok: false, errore: e.message }); }
    }
    if (metodo === 'DELETE' && p.startsWith('/api/mio/')) { const ok = rimuoviVoce(db, p.slice(9)); await salvaArchivio(); return json(200, { ok }); }
    if (metodo === 'POST' && p === '/api/spunta') {
      const x = b(), chiave = String(x.chiave ?? '');
      if (!chiave || chiave.length > 200) return json(400, { error: 'chiave non valida' });
      if (x.fatto) db.prepare('INSERT OR REPLACE INTO spunte(chiave, at) VALUES(?, ?)').run(chiave, new Date().toISOString());
      else db.prepare('DELETE FROM spunte WHERE chiave=?').run(chiave);
      await salvaArchivio(); return json(200, { ok: true });
    }
    if (metodo === 'POST' && p === '/api/sync') {
      try {
        syncInCorso ??= runSync().finally(() => { syncInCorso = null; });
        const rep = await syncInCorso;
        const n = rep.normalizzati;
        return json(200, { ok: true, novita: rep.changes.length, baseline: rep.baseline, circolari: null, testi: n ? { riscritti: n.normalizzati, errori: n.errori } : null });
      } catch (e) {
        return json(200, { ok: false, needLogin: e.name === 'NeedLoginError', error: e.message });
      }
    }
    if (metodo === 'POST' && p === '/api/link') {
      try { return json(200, { file: await linkFile(String(b().id ?? '')) }); }
      catch (e) { return json(e instanceof NeedLoginError ? 401 : 502, { error: e instanceof NeedLoginError ? 'Accesso a DidUP scaduto: premi “Accedi” e riprova.' : e.message }); }
    }
    if (metodo === 'GET' && p === '/api/login') return json(200, { inCorso: false, esito: accessoValido() ? 'ok' : null, sessione: leggiSessione(db) });
    if (metodo === 'GET' && p === '/api/chats') return json(200, elencoChat(db));
    if (p.startsWith('/api/chats/') && (metodo === 'GET' || metodo === 'DELETE')) {
      const id = p.slice(11);
      if (metodo === 'DELETE') { conversazioni.delete(id); const n = eliminaChat(db, id); await salvaArchivio(); return json(200, { eliminate: n }); }
      const c = leggiChat(db, id);
      return c ? json(200, c) : json(404, { error: 'conversazione non trovata' });
    }
    if (metodo === 'POST' && p === '/api/chat') {
      const x = b(), message = String(x.message ?? '').trim();
      if (!message || message.length > 2000) return json(400, { error: 'messaggio vuoto o troppo lungo' });
      return chat({ message, session: x.session, sostituisce: typeof x.sostituisce === 'string' ? x.sostituisce : null });
    }
    return json(404, { error: 'non disponibile nella versione web' });
  } catch (e) {
    return json(e.codice ?? 500, { error: e.message });
  }
}
