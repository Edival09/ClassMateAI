// Accesso a DidUP Famiglia tramite un profilo Chrome dedicato e persistente.
//
// L'identita' (SPID/CIE) la inserisce SEMPRE l'utente, a mano, nella finestra
// aperta da `login` (spuntando "Ricordami"). Questo modulo non vede ne' salva
// password o codici: riusa solo il cookie di sessione SSO che Argo mette nel
// profilo.
//
// Ordine senza login: token in cache o token di rinnovo (auth-app.mjs, niente browser), poi il cookie SSO
// del profilo (24h con "Ricordami"). Quando si entra col browser e manca il token di rinnovo, se ne ricava
// subito uno nuovo dallo stesso browser: cosi' l'accesso torna a rinnovarsi da solo.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { PROFILE_DIR, FAMIGLIA_URL, ensureDataDir } from './config.mjs';
import { trovaBrowser } from './browser.mjs';
import { tokenSilenzioso, otteniTokenApp, haTokenRinnovo } from './auth-app.mjs';

/** macOS: porta davanti la finestra del profilo dedicato (lanciata da shell resta spesso dietro) e notifica. */
function bringToFront() {
  try {
    const pids = execFileSync('pgrep', ['-f', '--', `user-data-dir=${PROFILE_DIR}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean);
    if (pids.length) {
      execFileSync('osascript', ['-e', `tell application "System Events" to set frontmost of (first process whose unix id is ${pids[0]}) to true`], { stdio: 'ignore' });
    }
  } catch { /* non bloccante: l'utente puo' trovare la finestra dal Dock */ }
  try {
    execFileSync('osascript', ['-e', 'display notification "Completa il login SPID/CIE nella finestra del browser (spunta Ricordami)" with title "ClassMate AI"'], { stdio: 'ignore' });
  } catch { /* ignore */ }
}

/** Esito dell'ultimo accesso di questo processo: da dove viene il token e quando scade il cookie "Ricordami" (ms). */
export const sessione = { fonte: null, cookieScade: null };

export class NeedLoginError extends Error {
  constructor(msg = 'Sessione Argo scaduta: serve rifare il login SPID/CIE con `npm run login`.') {
    super(msg);
    this.name = 'NeedLoginError';
  }
}

const readToken = (page) =>
  page.evaluate(() => {
    const k = Object.keys(sessionStorage).find((x) => x.startsWith('FAM.user'));
    if (!k) return null;
    try {
      const u = JSON.parse(sessionStorage.getItem(k));
      return u && u.access_token && u.expires_at * 1000 > Date.now() + 60_000 ? u.access_token : null;
    } catch {
      return null;
    }
  });

/**
 * Apre il profilo, ottiene un access token valido e chiama fn(token).
 * headed=true: finestra visibile, attende il login manuale (max waitMs).
 *
 * In headless usa i token salvati, senza aprire il browser quando possibile.
 */
export async function withToken(fn, { headed = false, waitMs = headed ? 5 * 60_000 : 45_000 } = {}) {
  sessione.fonte = null; sessione.cookieScade = null;
  // un errore di rete qui si propaga: non deve risultare "sessione scaduta"
  if (!headed) {
    const token = await tokenSilenzioso();
    if (token) { sessione.fonte = 'token_app'; return await fn(token); }
  }

  ensureDataDir();
  const browser = trovaBrowser();
  if (!browser) throw new Error('Nessun browser trovato: apri la configurazione di ClassMate e scarica Chromium.');
  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    executablePath: browser.path,
    headless: !headed,
    viewport: { width: 480, height: 900 },
    // in background il browser deve pesare il meno possibile
    args: headed ? [] : ['--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-default-apps', '--no-first-run', '--mute-audio', '--disable-gpu'],
  });
  try {
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    await page.goto(FAMIGLIA_URL, { waitUntil: 'domcontentloaded' });
    if (headed) { await page.bringToFront().catch(() => {}); bringToFront(); }
    const deadline = Date.now() + waitMs;
    let sawLoginForm = false;
    let result;
    while (Date.now() < deadline) {
      const token = await readToken(page).catch(() => null);
      if (token) {
        try {   // il cookie di Argo e' quello che tiene aperto l'accesso: ne annotiamo la scadenza
          const c = (await ctx.cookies('https://auth.portaleargo.it')).find((x) => x.name.startsWith('oauth2_authentication_session'));
          sessione.cookieScade = c && c.expires > 0 ? c.expires * 1000 : null;
        } catch { /* non essenziale */ }
        sessione.fonte = 'browser';
        result = await fn(token);

        // Dopo un login, o se il token di rinnovo e' andato perso: se ne ricava uno nuovo con il cookie SSO
        // appena usato (una scheda in piu', di solito meno di 15 s). Non critico: i dati sono gia' scaricati.
        if (headed || !haTokenRinnovo()) {
          try {
            console.log('[auth] token di rinnovo:', await otteniTokenApp(ctx, 45_000));
          } catch (e) {
            console.warn('[auth] token di rinnovo non ottenuto (non critico):', e.message);
          }
        }
        return result;
      }
      // dialog "Bentornato ... Continua" dopo il rientro con SSO
      const cont = page.getByRole('button', { name: /^continua$/i });
      if (await cont.isVisible().catch(() => false)) await cont.click().catch(() => {});
      if (/\/auth\/sso\/login|auth\.portaleargo\.it/.test(page.url())) {
        sawLoginForm = true;
        if (!headed) throw new NeedLoginError();
      }
      await page.waitForTimeout(700);
    }
    throw sawLoginForm || headed
      ? new NeedLoginError('Login non completato entro il tempo limite.')
      : new Error('Timeout: il portale non ha restituito un token (pagina cambiata?).');
  } catch (e) {
    if (/has been closed/.test(String(e.message))) throw new NeedLoginError('Finestra chiusa prima di completare il login.');
    throw e;
  } finally {
    await ctx.close().catch(() => {});
  }
}
