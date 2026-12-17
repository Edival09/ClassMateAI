// Chiamate a Claude Code (abbonamento, nessun costo API). Nessuno strumento abilitato: solo testo in, testo fuori.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DATA_DIR, ensureDataDir } from './config.mjs';

export function findClaude() {
  // 1) Claude Code incluso nell'app Claude per Mac, 2) installazione ufficiale (~/.local/bin), 3) Homebrew/npm
  const base = path.join(os.homedir(), 'Library/Application Support/Claude/claude-code');
  try {
    const found = fs
      .readdirSync(base)
      .flatMap((v) => fs.readdirSync(path.join(base, v)).map((h) => ({ v, p: path.join(base, v, h, 'claude.app/Contents/MacOS/claude') })))
      .filter((x) => fs.existsSync(x.p));
    found.sort((a, b) => a.v.localeCompare(b.v, undefined, { numeric: true }));
    if (found.length) return found.at(-1).p;
  } catch { /* app non installata */ }
  const altri = [path.join(os.homedir(), '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
  return altri.find((p) => fs.existsSync(p)) ?? null;
}

/** Esegue `claude -p` con il prompt e il testo su stdin; restituisce { text, costUsd }. */
export function runClaude(prompt, stdinText, { model = 'sonnet', timeoutMs = 240_000 } = {}) {
  ensureDataDir();
  const cwd = path.join(DATA_DIR, 'analisi'); // cartella neutra, senza CLAUDE.md ne' server MCP
  fs.mkdirSync(cwd, { recursive: true, mode: 0o700 });
  return new Promise((resolve, reject) => {
    const bin = findClaude();
    if (!bin) return reject(new Error('Claude Code non è installato (apri la configurazione di ClassMate).'));
    const child = spawn(bin, ['-p', prompt, '--output-format', 'json', '--model', model, '--effort', 'low', '--strict-mcp-config', '--no-session-persistence'], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Claude non ha risposto in tempo.')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      if (/not logged in|\/login/i.test(out + err)) return reject(new Error('Claude Code non e\' collegato al tuo account (usa /login da `classmate`).'));
      try {
        const j = JSON.parse(out);
        if (j.is_error) return reject(new Error(String(j.result ?? 'errore di Claude').slice(0, 200)));
        resolve({ text: String(j.result ?? ''), costUsd: j.total_cost_usd ?? null });
      } catch {
        reject(new Error(`Risposta di Claude non leggibile. ${err.slice(0, 120)}`));
      }
    });
    child.stdin.end(stdinText);
  });
}
