// Accesso a DidUP dalla web app, senza server.
//
// Il login SPID/CIE (o con le credenziali Argo) si fa sempre sul sito ufficiale www.portaleargo.it/famiglia.
// Li' un segnalibro di ClassMate legge il token di accesso che il portale tiene nella scheda (sessionStorage)
// e lo passa a questa pagina: con postMessage se ClassMate ha aperto lui la scheda, altrimenti nell'indirizzo
// (#accesso=..., la parte dopo # non arriva mai a nessun server). Il token resta solo su questo dispositivo.
// Le API di DidUP accettano richieste da qualunque sito, quindi poi la pagina scarica i dati da sola.

const K = 'cm-accesso';
export const PORTALE = 'https://www.portaleargo.it/famiglia/';

export class NeedLoginError extends Error {
  constructor(msg = 'Accesso a DidUP scaduto: entra in DidUP e premi il segnalibro ClassMate.') { super(msg); this.name = 'NeedLoginError'; }
}

/** Esito dell'ultimo accesso: come in src/auth.mjs (sessione.mjs lo legge). */
export const sessione = { fonte: null, cookieScade: null };

export function leggiAccesso() {
  try { return JSON.parse(localStorage.getItem(K) || 'null'); } catch { return null; }
}
export const accessoValido = (a = leggiAccesso()) => !!(a?.t && a.e * 1000 > Date.now() + 60_000);
export const dimenticaAccesso = () => localStorage.removeItem(K);

const ascoltatori = new Set();
export const quandoArrivaAccesso = (f) => { ascoltatori.add(f); return () => ascoltatori.delete(f); };

function salva(codice) {
  const d = JSON.parse(atob(codice));
  if (typeof d?.t !== 'string' || !/^[\w.~+/=-]+$/.test(d.t) || typeof d.e !== 'number') throw new Error('codice di accesso non valido');
  localStorage.setItem(K, JSON.stringify({ t: d.t, e: d.e, at: Date.now() }));
  for (const f of ascoltatori) try { f(); } catch { /* ignora */ }
}

/** Da chiamare all'avvio: accetta il token passato dal segnalibro (messaggio o indirizzo). */
export function ascoltaSegnalibro() {
  addEventListener('message', (e) => {
    if (e.origin !== new URL(PORTALE).origin || typeof e.data?.classmate !== 'string') return;
    try { salva(e.data.classmate); } catch (err) { console.warn('[accesso]', err.message); }
  });
  const m = /[#&]accesso=([^&]+)/.exec(location.hash);
  if (m) {
    try { salva(decodeURIComponent(m[1])); } catch (err) { console.warn('[accesso]', err.message); }
    history.replaceState(null, '', location.pathname + location.search);   // il token non resta nell'indirizzo
  }
}

/** Apre DidUP in una nuova scheda: dopo il login, il segnalibro rimanda qui il token. */
export function apriPortale() {
  return window.open(PORTALE, 'classmate-didup');
}

/** Il codice del segnalibro, legato all'indirizzo di questa web app. */
export function segnalibro(indirizzo = location.origin + location.pathname) {
  const js = `(function(){try{var k=Object.keys(sessionStorage).filter(function(x){return x.indexOf('FAM.user')===0})[0];` +
    `if(location.hostname!=='www.portaleargo.it'||!k){alert('ClassMate: apri DidUP (www.portaleargo.it/famiglia), entra e poi premi di nuovo questo segnalibro.');return}` +
    `var u=JSON.parse(sessionStorage.getItem(k));if(!u||!u.access_token){alert('ClassMate: accesso a DidUP non ancora completato.');return}` +
    `var d=btoa(JSON.stringify({t:u.access_token,e:u.expires_at})),U=${JSON.stringify(indirizzo)};` +
    `if(window.opener&&!window.opener.closed){try{window.opener.postMessage({classmate:d},new URL(U).origin);window.close();return}catch(e){}}` +
    `location.href=U+'#accesso='+encodeURIComponent(d)}catch(e){alert('ClassMate: '+e.message)}})()`;
  return 'javascript:' + js;
}

/** Stessa forma di withToken in src/auth.mjs: qui non si apre nessun browser, o il token c'e' o serve il login. */
export async function withToken(fn) {
  sessione.fonte = null;
  const a = leggiAccesso();
  if (!accessoValido(a)) throw new NeedLoginError();
  sessione.fonte = 'segnalibro';
  sessione.cookieScade = a.e * 1000;
  return fn(a.t);
}
export const tokenSilenzioso = async () => (accessoValido() ? leggiAccesso().t : null);
export const haTokenRinnovo = () => false;
export const otteniTokenApp = async () => { throw new Error('non disponibile nel browser'); };
