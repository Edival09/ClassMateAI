// Funzioni IA della web app: si accendono e spengono dalle impostazioni.
// Usa qualsiasi servizio con l'interfaccia "chat completions" di OpenAI (molti hanno un piano gratuito).
// La chiave resta su questo dispositivo e va direttamente al servizio scelto: nessun server di ClassMate in mezzo.

const K = 'cm-ia';
export const FORNITORI = {
  gemini: { nome: 'Google Gemini (piano gratuito)', base: 'https://generativelanguage.googleapis.com/v1beta/openai', modello: 'gemini-flash-lite-latest', chiave: 'https://aistudio.google.com/apikey' },
  openrouter: { nome: 'OpenRouter (modelli :free)', base: 'https://openrouter.ai/api/v1', modello: '', chiave: 'https://openrouter.ai/keys' },
  groq: { nome: 'Groq (piano gratuito)', base: 'https://api.groq.com/openai/v1', modello: 'llama-3.3-70b-versatile', chiave: 'https://console.groq.com/keys' },
  opencode: { nome: 'OpenCode Zen', base: 'https://opencode.ai/zen/v1', modello: '', chiave: 'https://opencode.ai/zen' },
  altro: { nome: 'Altro (compatibile OpenAI)', base: '', modello: '', chiave: null },
};

// Google ritira i modelli: quelli non piu' dati ai nuovi utenti si ignorano anche se salvati, e se un modello
// sparisce (404) o e' sovraccarico (503) si prova con un altro.
const RITIRATI = ['gemini-2.5-flash'];
const RISERVE_GEMINI = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];

export function leggiIa() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(K) || '{}'); } catch { /* valori di default */ }
  const f = FORNITORI[s.fornitore] ? s.fornitore : 'gemini';
  return { attiva: !!s.attiva, fornitore: f, base: s.base || FORNITORI[f].base, modello: (RITIRATI.includes(s.modello) ? '' : s.modello) || FORNITORI[f].modello, chiave: s.chiave || '' };
}
export function salvaIa(cambi) {
  const prima = leggiIa();
  const s = { ...prima, ...cambi };
  // la chiave di un servizio non va mai mandata a un altro
  if (cambi.fornitore && cambi.fornitore !== prima.fornitore && !('chiave' in cambi)) s.chiave = '';
  if (cambi.fornitore && !('base' in cambi)) s.base = FORNITORI[cambi.fornitore]?.base ?? '';
  if (cambi.fornitore && !('modello' in cambi)) s.modello = FORNITORI[cambi.fornitore]?.modello ?? '';
  localStorage.setItem(K, JSON.stringify(s));
  return s;
}
export const iaPronta = (s = leggiIa()) => s.attiva && !!s.chiave && !!s.base && !!s.modello;

async function chiama(percorso, corpo, s = leggiIa(), timeoutMs = 120_000) {
  if (!iaPronta(s) && corpo) throw new Error('Funzioni IA spente o non configurate (Configurazione › Funzioni IA).');
  const r = await fetch(s.base.replace(/\/+$/, '') + percorso, {
    method: corpo ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${s.chiave}`, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((e) => { throw new Error(`Servizio IA non raggiungibile (${e.message}). Alcuni servizi non accettano richieste dal browser.`); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = j.error?.message ?? j.message ?? (Array.isArray(j) ? j[0]?.error?.message : null) ?? '';
    const errore = (msg) => Object.assign(new Error(msg), { status: r.status });
    if (r.status === 429) throw errore('Limite gratuito del servizio IA raggiunto per ora: riprova più tardi o cambia modello.');
    if (r.status === 401 || r.status === 403 || (r.status === 400 && /api.?key/i.test(m))) throw errore('Chiave del servizio IA non valida: controlla di averla copiata tutta.');
    if (r.status === 404) throw errore('Il modello scelto non è disponibile: scegline un altro in Configurazione › Funzioni IA › Avanzate.');
    if (r.status === 503) throw errore('Il servizio IA è sovraccarico in questo momento: riprova tra poco.');
    throw errore(`Servizio IA: HTTP ${r.status} ${String(m).slice(0, 200)}`.trim());
  }
  return j;
}

/** Elenco dei modelli del servizio (per sceglierne uno nelle impostazioni). */
export async function elencoModelli(s = leggiIa()) {
  const j = await chiama('/models', null, s, 20_000);
  return (j.data ?? []).map((m) => String(m.id).replace(/^models\//, '')).sort();
}

/** Una richiesta di chat completa (eventualmente con strumenti). */
export async function completa(messages, { tools, s = leggiIa(), temperatura = 0.2 } = {}) {
  const modelli = s.fornitore === 'gemini' ? [...new Set([s.modello, ...RISERVE_GEMINI])] : [s.modello];
  let primoErrore;
  for (const model of modelli) {
    try {
      const j = await chiama('/chat/completions', { model, messages, temperature: temperatura, ...(tools?.length ? { tools } : {}) }, s);
      const m = j.choices?.[0]?.message;
      if (!m) throw new Error('Risposta del servizio IA vuota.');
      if (primoErrore?.status === 404) salvaIa({ modello: model });
      return m;
    } catch (e) {
      if (e.status !== 404 && e.status !== 503) throw e;
      primoErrore ??= e;
    }
  }
  throw primoErrore;
}

/** Al posto di runClaude (src/claude.mjs): stesse istruzioni, stesso testo, risposta { text }. */
export async function runClaude(prompt, stdinText) {
  const m = await completa([{ role: 'system', content: prompt }, { role: 'user', content: String(stdinText ?? '') }]);
  return { text: String(m.content ?? ''), costUsd: null };
}
export const findClaude = () => null;
