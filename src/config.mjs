import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Dati personali di uno studente: fuori dal repository, solo per l'utente.
export const DATA_DIR = path.resolve(process.env.CLASSMATE_HOME || path.join(os.homedir(), '.classmate-ai'));
export const PROFILE_DIR = path.join(DATA_DIR, 'browser-profile');
export const DB_PATH = path.join(DATA_DIR, 'classmate.db');

// Cartella Resources dell'app impacchettata (impostata dall'app): contiene Node, strumenti e codice. Assente in sviluppo.
export const RES = process.env.CLASSMATE_RES || null;
export const resPath = (...p) => (RES ? path.join(RES, ...p) : null);
// Cartella di lavoro di Claude per la chat: vive nei dati dell'utente, mai dentro l'app (firmata, sola lettura).
export const ASSISTENTE_DIR = path.join(DATA_DIR, 'assistente');
export const BROWSERS_DIR = path.join(DATA_DIR, 'browsers');

export const FAMIGLIA_URL = 'https://www.portaleargo.it/famiglia/';
export const API_BASE = 'https://didattica.portaleargo.it/famiglia/api';

export function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  fs.chmodSync(DATA_DIR, 0o700);
}

/** Data di oggi (YYYY-MM-DD) nel fuso della scuola. */
export const oggi = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
