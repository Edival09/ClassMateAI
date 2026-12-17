// Ricerca del browser per l'accesso a DidUP: serve un browser basato su Chromium (lo guida Playwright).
// Si usa quello gia' installato (Chrome, Edge, Brave, Arc...), con un profilo SEPARATO da quello personale;
// se non ce n'e' nessuno, l'app puo' scaricare Chromium in ~/.classmate-ai/browsers (su richiesta dell'utente).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BROWSERS_DIR } from './config.mjs';

const APPS = [
  ['Google Chrome', 'Google Chrome.app/Contents/MacOS/Google Chrome'],
  ['Microsoft Edge', 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
  ['Brave', 'Brave Browser.app/Contents/MacOS/Brave Browser'],
  ['Arc', 'Arc.app/Contents/MacOS/Arc'],
  ['Vivaldi', 'Vivaldi.app/Contents/MacOS/Vivaldi'],
  ['Chromium', 'Chromium.app/Contents/MacOS/Chromium'],
  ['Opera', 'Opera.app/Contents/MacOS/Opera'],
];

// Chromium scaricato dall'app: dentro BROWSERS_DIR, cartella chromium-<revisione>, poi chrome-mac-*, poi l'app.<Google Chrome for Testing|Chromium>.app/... dentro BROWSERS_DIR. */
function scaricato(dir) {
  try {
    for (const d of fs.readdirSync(dir).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
      for (const sub of fs.readdirSync(path.join(dir, d)).filter((n) => n.startsWith('chrome-mac'))) {
        for (const app of ['Google Chrome for Testing', 'Chromium']) {
          const p = path.join(dir, d, sub, `${app}.app/Contents/MacOS/${app}`);
          if (fs.existsSync(p)) return p;
        }
      }
    }
  } catch { /* cartella assente */ }
  return null;
}

/** { nome, path, scaricato } oppure null. `radici` e `scaricatoDir` servono ai test. */
export function trovaBrowser({ radici = ['/Applications', path.join(os.homedir(), 'Applications')], scaricatoDir = BROWSERS_DIR } = {}) {
  for (const [nome, rel] of APPS) {
    for (const r of radici) {
      const p = path.join(r, rel);
      if (fs.existsSync(p)) return { nome, path: p, scaricato: false };
    }
  }
  const p = scaricato(scaricatoDir);
  return p ? { nome: 'Chromium (scaricato da ClassMate)', path: p, scaricato: true } : null;
}
