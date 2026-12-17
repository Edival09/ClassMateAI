// Configurazione al primo avvio: controlla cosa serve e, su richiesta dell'utente, installa i pezzi mancanti.
// Nulla parte da solo: ogni scaricamento e' un'azione scelta dall'utente nella schermata di configurazione.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, BROWSERS_DIR, ensureDataDir } from './config.mjs';
import { findClaude } from './claude.mjs';
import { trovaBrowser } from './browser.mjs';
import { MODELLO, disponibile as dettaturaPronta } from './trascrizione.mjs';
import { openDb } from './db.mjs';
import { leggiOrario } from './orario.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MODELLO_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin';
export const MODELLO_BYTE = 574041195;
export const MODELLO_SHA256 = '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2';
// ---------- rinnovo dell'accesso in background (attivita' di macOS, solo se l'utente la attiva) ----------
const AGENT_ID = 'app.classmate.rinnova';
export const AGENT_PLIST = path.join(os.homedir(), 'Library/LaunchAgents', `${AGENT_ID}.plist`);
export function plistRinnovo() {
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${AGENT_ID}</string>
  <key>ProgramArguments</key><array><string>${esc(process.execPath)}</string><string>${esc(path.join(ROOT, 'src/cli.mjs'))}</string><string>rinnova</string></array>
  <key>StartInterval</key><integer>21600</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${esc(path.join(DATA_DIR, 'rinnovo.log'))}</string>
  <key>StandardErrorPath</key><string>${esc(path.join(DATA_DIR, 'rinnovo.log'))}</string>
</dict></plist>
`;
}
const uid = () => String(process.getuid());
const launchctl = (...a) => { try { execFileSync('/bin/launchctl', a, { stdio: 'ignore' }); return true; } catch { return false; } };
export const rinnovoAttivo = () => fs.existsSync(AGENT_PLIST);
export function attivaRinnovo() {
  fs.mkdirSync(path.dirname(AGENT_PLIST), { recursive: true });
  fs.writeFileSync(AGENT_PLIST, plistRinnovo());
  launchctl('bootout', `gui/${uid()}/${AGENT_ID}`);
  if (!launchctl('bootstrap', `gui/${uid()}`, AGENT_PLIST)) throw new Error('macOS non ha attivato l\'attivita\' in background');
}
export function disattivaRinnovo() {
  launchctl('bootout', `gui/${uid()}/${AGENT_ID}`);
  fs.rmSync(AGENT_PLIST, { force: true });
}
/** All'avvio: se l'attivita' e' attiva ma l'app e' stata spostata o aggiornata, ne aggiorna i percorsi. */
export function aggiornaRinnovoInBackground() {
  if (rinnovoAttivo() && fs.readFileSync(AGENT_PLIST, 'utf8') !== plistRinnovo()) attivaRinnovo();
}

const INSTALLER_CLAUDE = 'https://claude.ai/install.sh';

// ---------- stato ----------
let cacheClaude = { at: 0, v: null };
function statoClaude() {
  const bin = findClaude();
  if (!bin) return Promise.resolve({ installato: false, collegato: false });
  if (Date.now() - cacheClaude.at < 4000 && cacheClaude.v) return Promise.resolve(cacheClaude.v);
  return new Promise((resolve) => {
    execFile(bin, ['auth', 'status'], { timeout: 15_000 }, (err, out) => {
      let j = null; try { j = JSON.parse(out); } catch { /* non loggato o formato diverso */ }
      const v = { installato: true, collegato: !!j?.loggedIn, email: j?.email ?? null };
      cacheClaude = { at: Date.now(), v };
      resolve(v);
    });
  });
}

function orarioImpostato() {
  try { const db = openDb(); try { return !!leggiOrario(db); } finally { db.close(); } } catch { return false; }
}

function didupCollegato() {
  try {
    const db = openDb();
    try { return !!db.prepare("SELECT 1 FROM syncs WHERE status='ok' LIMIT 1").get(); } finally { db.close(); }
  } catch { return false; }
}

export async function stato() {
  const b = trovaBrowser();
  return {
    claude: await statoClaude(),
    browser: { trovato: !!b, nome: b?.nome ?? null },
    didup: { collegato: didupCollegato() },
    orario: { impostato: orarioImpostato() },
    rinnovo: { attivo: rinnovoAttivo() },
    dettatura: { pronta: dettaturaPronta(), modello: fs.existsSync(MODELLO) },
    lavori: Object.fromEntries(Object.entries(lavori).map(([k, v]) => [k, { stato: v.stato, msg: v.msg, percento: v.percento ?? null }])),
  };
}

// ---------- lavori (uno per tipo alla volta) ----------
const lavori = {};
const nuovo = (nome, msg) => (lavori[nome] = { stato: 'in corso', msg, percento: null });
const fine = (nome, ok, msg) => { Object.assign(lavori[nome], { stato: ok ? 'ok' : 'errore', msg, percento: ok ? 100 : lavori[nome].percento }); cacheClaude.at = 0; };

/** Esegue un processo e lo collega a un lavoro; termina con timeout. */
function esegui(nome, cmd, args, { env = {}, timeoutMs, okMsg, erroreMsg, dopo } = {}) {
  // cartella di lavoro fissa: quella del server puo' sparire (ad esempio se l'app viene reinstallata mentre e' aperta)
  const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...env }, cwd: DATA_DIR });
  let err = '';
  p.stderr.on('data', (d) => { err = (err + d).slice(-400); });
  const t = setTimeout(() => p.kill('SIGTERM'), timeoutMs);
  p.on('error', (e) => { clearTimeout(t); fine(nome, false, `${erroreMsg}: ${e.message}`); });
  p.on('close', async (code) => {
    clearTimeout(t);
    const ok = code === 0 && (!dopo || (await dopo()));
    fine(nome, ok, ok ? okMsg : `${erroreMsg}${err.trim() ? ` (${err.trim().split('\n').pop().slice(0, 140)})` : ''}`);
  });
}

export function avvia(nome) {
  if (lavori[nome]?.stato === 'in corso') return { ok: true, gia: true };
  ensureDataDir();
  switch (nome) {
    case 'claude-installa':
      nuovo(nome, 'Installo Claude Code…');
      esegui(nome, '/bin/bash', ['-c', `curl -fsSL ${INSTALLER_CLAUDE} | bash`], { timeoutMs: 5 * 60_000, okMsg: 'Claude Code installato.', erroreMsg: 'Installazione non riuscita', dopo: () => !!findClaude() });
      return { ok: true };
    case 'claude-accedi': {
      const bin = findClaude();
      if (!bin) return { ok: false, error: 'Claude Code non è installato.' };
      nuovo(nome, 'Completa l\'accesso nel browser che si è aperto…');
      esegui(nome, bin, ['auth', 'login', '--claudeai'], { timeoutMs: 5 * 60_000, okMsg: 'Account Claude collegato.', erroreMsg: 'Accesso non completato', dopo: async () => (await statoClaude()).collegato });
      return { ok: true };
    }
    case 'browser-scarica': {
      const cli = path.join(ROOT, 'node_modules/playwright-core/cli.js');
      if (!fs.existsSync(cli)) return { ok: false, error: 'Strumento di scaricamento non trovato.' };
      nuovo(nome, 'Scarico Chromium (circa 150 MB)…');
      esegui(nome, process.execPath, [cli, 'install', '--no-shell', 'chromium'], { env: { PLAYWRIGHT_BROWSERS_PATH: BROWSERS_DIR, PLAYWRIGHT_SKIP_BROWSER_GC: '1' }, timeoutMs: 15 * 60_000, okMsg: 'Chromium scaricato.', erroreMsg: 'Scaricamento non riuscito', dopo: () => !!trovaBrowser() });
      return { ok: true };
    }
    case 'rinnovo-attiva':
      try { attivaRinnovo(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
    case 'rinnovo-disattiva':
      disattivaRinnovo(); return { ok: true };
    case 'modello-scarica':
      scaricaModello().catch((e) => fine(nome, false, `Scaricamento non riuscito: ${e.message}`));
      return { ok: true };
    default:
      return { ok: false, error: 'azione sconosciuta' };
  }
}

async function scaricaModello(url = MODELLO_URL, dest = MODELLO, { byte = MODELLO_BYTE, sha = MODELLO_SHA256 } = {}) {
  const nome = 'modello-scarica';
  nuovo(nome, 'Scarico il modello vocale (574 MB)…');
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
  const part = dest + '.part';
  const res = await fetch(url, { signal: AbortSignal.timeout(30 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(part, { mode: 0o600 });
  let n = 0;
  try {
    for await (const chunk of res.body) {
      hash.update(chunk); n += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      lavori[nome].percento = Math.min(99, Math.round((n / byte) * 100));
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
  if (n !== byte || hash.digest('hex') !== sha) { fs.rmSync(part, { force: true }); throw new Error('file incompleto o diverso dall\'atteso'); }
  fs.renameSync(part, dest);
  fine(nome, true, 'Modello vocale pronto.');
}
export const _test = { scaricaModello };
