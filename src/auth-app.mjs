// Token di Argo con il client-id dell'app ufficiale DidUP.
//
// Con lo scope `offline` il login restituisce anche un token di rinnovo: con quello si ottiene un nuovo token
// di accesso senza aprire il browser e senza SPID/CIE. Il token di rinnovo CAMBIA A OGNI USO: va salvato subito
// e non va mai usato da due processi insieme (rinnovo.lock), altrimenti il server annulla l'accesso.
// Quando manca, auth.mjs entra con il cookie SSO del profilo dedicato e qui se ne ricava uno nuovo (otteniTokenApp).
import crypto from 'node:crypto';
import { openDb } from './db.mjs';
import { portachiavi } from './portachiavi.mjs';
import { withRinnovoLock } from './lock.mjs';

const APP_CLIENT_ID = '72fd6dea-d0ab-4bb9-8eaa-3ac24c84886c';
const APP_SCHEME = 'it.argosoft.didup.famiglia.new://';
const APP_REDIRECT_URI = `${APP_SCHEME}login-callback`;
const APP_SCOPES = 'openid offline profile user.roles argo';
const TOKEN_ENDPOINT = 'https://auth.portaleargo.it/oauth2/token';
const AUTH_ENDPOINT = 'https://auth.portaleargo.it/oauth2/auth';
const META_KEY = 'app_token';

function pkce() {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

// ---------- token di accesso in cache (condiviso tra i processi tramite l'archivio) ----------

function caricaTokenApp(db) {
  try {
    const v = db.prepare('SELECT value FROM meta WHERE key=?').get(META_KEY)?.value;
    return v ? JSON.parse(v) : null;
  } catch { return null; }
}

function salvaTokenApp(db, { accessToken, expiresAt }) {
  db.prepare('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run(META_KEY, JSON.stringify({ accessToken, expiresAt }));
}

const tokenInCache = (db) => {
  const t = caricaTokenApp(db);
  return t?.accessToken && t.expiresAt > Date.now() + 60_000 ? t.accessToken : null;
};

function salvaRisposta(db, data, archivio) {
  if (data.refresh_token) archivio.salva(data.refresh_token);   // per primo: quello vecchio non vale piu'
  salvaTokenApp(db, { accessToken: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 - 120_000 });
  return data.access_token;
}

// ---------- PKCE dentro un contesto Playwright gia' aperto (serve il cookie SSO valido) ----------

async function pkceInCtx(ctx, timeoutMs) {
  const { verifier, challenge } = pkce();
  const state = crypto.randomBytes(16).toString('hex');
  const authUrl = new URL(AUTH_ENDPOINT);
  for (const [k, v] of Object.entries({
    client_id: APP_CLIENT_ID, redirect_uri: APP_REDIRECT_URI, response_type: 'code', scope: APP_SCOPES,
    state, code_challenge: challenge, code_challenge_method: 'S256',
  })) authUrl.searchParams.set(k, v);

  const page = await ctx.newPage();
  let timer;
  try {
    let resolveCode, rejectCode;
    const codePromise = new Promise((res, rej) => { resolveCode = res; rejectCode = rej; });
    codePromise.catch(() => {});   // l'errore viene letto piu' sotto: evita il crash per "rejection non gestita"
    timer = setTimeout(() => rejectCode(new Error('timeout PKCE app')), timeoutMs);

    // il server rimanda a un indirizzo dell'app (schema personalizzato): lo si legge dall'intestazione o dalla navigazione
    page.on('response', (resp) => {
      try { const loc = resp.headers()?.location ?? ''; if (loc.startsWith(APP_SCHEME)) resolveCode(loc); } catch { /* ignora */ }
    });
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && frame.url().startsWith(APP_SCHEME)) resolveCode(frame.url());
    });
    page.goto(authUrl.toString(), { waitUntil: 'commit', timeout: timeoutMs }).catch((e) => {
      if (!/ERR_ABORTED|ERR_UNKNOWN_URL_SCHEME|net::ERR/.test(String(e?.message ?? ''))) rejectCode(e);
    });

    // "Continua come ..." quando c'e' gia' una sessione SSO attiva
    let finito = false;
    codePromise.then(() => { finito = true; }, () => { finito = true; });
    for (let i = 0; i < 10 && !finito; i++) {
      const cont = page.getByRole('button', { name: /^continua$/i });
      if (await cont.isVisible().catch(() => false)) { await cont.click().catch(() => {}); break; }
      await page.waitForTimeout(800).catch(() => {});
    }

    const redirectUrl = await codePromise;
    const params = new URL(redirectUrl.replace(APP_SCHEME, 'https://app/')).searchParams;
    if (params.get('error')) throw new Error(`OIDC error: ${params.get('error')} – ${params.get('error_description') ?? ''}`);
    const code = params.get('code');
    if (!code) throw new Error('Nessun codice nel rimando del server');
    if (params.get('state') !== state) throw new Error('state mismatch');

    const resp = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: APP_REDIRECT_URI, client_id: APP_CLIENT_ID, code_verifier: verifier }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!resp.ok) throw new Error(`Token exchange HTTP ${resp.status}`);
    const data = await resp.json();
    if (!data.access_token) throw new Error('Risposta token senza access_token');
    return data;
  } finally {
    clearTimeout(timer);
    await page.close().catch(() => {});
  }
}

// ---------- rinnovo con il token di rinnovo ----------

/**
 * null se non c'e' un token di rinnovo o il server lo rifiuta (serve il login).
 * Errori di rete o del server vengono lanciati: l'accesso non e' perso.
 * Da chiamare tenendo rinnovo.lock (lo fa tokenSilenzioso).
 */
export async function usaTokenRinnovo(db, { archivio = portachiavi, richiesta = fetch } = {}) {
  const refresh = archivio.leggi();
  if (!refresh) return null;
  const resp = await richiesta(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: APP_CLIENT_ID }),
    signal: AbortSignal.timeout(60_000),
  });
  const data = await resp.json().catch(() => ({}));
  if (resp.ok && data.access_token) return salvaRisposta(db, data, archivio);
  if (data.error === 'invalid_grant') {
    if (archivio.leggi() === refresh) archivio.cancella();
    console.error('[auth-app] token di rinnovo rifiutato: serve un nuovo accesso');
    return null;
  }
  throw new Error(`Rinnovo accesso non riuscito (HTTP ${resp.status}${data.error ? `, ${data.error}` : ''}).`);
}

// ---------- API pubblica ----------

/**
 * Token di accesso senza browser: quello in cache se ancora valido, altrimenti uno nuovo dal token di rinnovo.
 * null = serve il browser (cookie SSO) o il login. Il controllo della cache avviene DENTRO il blocco:
 * se un altro processo ha appena rinnovato, si usa il suo token invece di consumare di nuovo quello di rinnovo.
 */
export async function tokenSilenzioso({ archivio = portachiavi, richiesta = fetch, db: dbEsterno } = {}) {
  return withRinnovoLock(async () => {
    const db = dbEsterno ?? openDb();
    try {
      return tokenInCache(db) ?? (await usaTokenRinnovo(db, { archivio, richiesta }));
    } finally {
      if (!dbEsterno) db.close();
    }
  });
}

/** C'e' un token di rinnovo salvato? (false anche se il Portachiavi non e' leggibile) */
export function haTokenRinnovo(archivio = portachiavi) {
  try { return !!archivio.leggi(); } catch { return false; }
}

/** Con il cookie SSO valido (ctx aperto dopo l'accesso): ottiene e salva un nuovo token di rinnovo. */
export async function otteniTokenApp(ctx, timeoutMs = 45_000) {
  return withRinnovoLock(async () => {
    const data = await pkceInCtx(ctx, timeoutMs);
    const db = openDb();
    try { salvaRisposta(db, data, portachiavi); } finally { db.close(); }
    return data.refresh_token ? 'ok, con token di rinnovo' : 'ok, ma SENZA token di rinnovo';
  });
}
