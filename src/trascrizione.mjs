// Trascrizione vocale locale con Whisper (whisper.cpp): l'audio non lascia mai il Mac e non costa nulla.
// Richiede `brew install whisper-cpp` e il modello in ~/.classmate-ai/modelli/ (vedi README). Il programma parte
// solo quando serve e poi esce: nessun processo ne' memoria occupati a riposo.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { DATA_DIR, ensureDataDir, resPath } from './config.mjs';

export const MODELLO = path.join(DATA_DIR, 'modelli', 'ggml-large-v3-turbo-q5_0.bin');
export const MAX_AUDIO = 8 * 1024 * 1024;   // ~4 minuti di parlato (16 kHz, mono, 16 bit)
const TIMEOUT_MS = 60_000;
// Su audio quasi silenzioso Whisper a volte "inventa" queste frasi dei sottotitoli: le scartiamo.
const ALLUCINAZIONI = /sottotitoli|amara\.org|grazie (a tutti )?per la visione|alla prossima|iscriviti al canale|subtitles by/i;

/** Livello massimo del WAV (0-32767): sotto ~1% non c'e' parlato, e Whisper inventerebbe frasi. */
export function picco(wav) {
  let i = 12;                                            // dopo "RIFF....WAVE": si scorrono i blocchi fino a "data"
  while (i + 8 <= wav.length && wav.toString('latin1', i, i + 4) !== 'data') i += 8 + wav.readUInt32LE(i + 4) + (wav.readUInt32LE(i + 4) & 1);
  let m = 0;
  for (let k = i + 8; k + 1 < wav.length; k += 2) { const v = Math.abs(wav.readInt16LE(k)); if (v > m) m = v; }
  return i + 8 <= wav.length ? m : 32767;                // senza blocco dati: lo lasciamo decidere a Whisper
}

/** Su rumori o fischi Whisper puo' "recitare" le parole dell'aiuto che gli abbiamo dato: se il risultato e' fatto solo di quelle, e' un falso. */
export function soloVocabolario(testo, aiuto) {
  const norm = (x) => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter(Boolean);
  const noti = new Set(norm(aiuto));
  const parole = norm(testo);
  return parole.length > 0 && parole.every((w) => w.length <= 1 || noti.has(w));
}

const TEDESCO = new Set('ich und nicht das ist der die ein eine zu von mit fur auf wir sie haben werden auch aber wie was'.split(' '));
const INGLESE = new Set('the and you is are what how this that with for have they there would'.split(' '));
/** Whisper trascrive nella lingua che "sente": se l'audio e' disturbato puo' uscire tedesco o inglese invece dell'italiano. */
export function nonItaliano(testo) {
  if (/[äöüßÄÖÜ]/.test(testo)) return true;
  const p = String(testo).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter(Boolean);
  if (p.length < 3) return false;
  const conta = (set) => new Set(p.filter((w) => set.has(w))).size;
  return conta(TEDESCO) >= 2 || conta(INGLESE) >= 3;
}

const trova = () => [resPath('whisper/whisper-cli'), '/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'].find((p) => p && fs.existsSync(p)) ?? null;
export const disponibile = () => !!trova() && fs.existsSync(MODELLO);

let coda = Promise.resolve();   // una trascrizione alla volta

/** wav: Buffer WAV (16 kHz, mono, 16 bit). `vocabolario`: parole da riconoscere bene (nomi dei docenti, materie). */
export function trascrivi(wav, vocabolario = '') {
  const esegui = () => new Promise((resolve, reject) => {
    const bin = trova();
    if (!bin || !fs.existsSync(MODELLO)) return reject(new Error('Trascrizione non installata (serve whisper-cpp e il modello).'));
    if (wav.length < 2000 || wav.length > MAX_AUDIO || wav.subarray(0, 4).toString() !== 'RIFF' || wav.subarray(8, 12).toString() !== 'WAVE') return reject(new Error('Audio non valido.'));
    if (picco(wav) < 300) return resolve('');   // silenzio: niente da trascrivere
    ensureDataDir();
    const tmp = path.join(DATA_DIR, 'tmp');
    fs.mkdirSync(tmp, { recursive: true, mode: 0o700 });
    const file = path.join(tmp, `audio-${process.pid}-${Date.now()}.wav`);
    fs.writeFileSync(file, wav, { mode: 0o600 });
    const prompt = `Domanda di uno studente di liceo sulla scuola: compiti, verifiche, voti, circolari, DidUP. ${vocabolario}`.slice(0, 600);
    execFile(bin, ['-m', MODELLO, '-f', file, '-l', 'it', '-nt', '-np', '-sns', '-t', '4', '--prompt', prompt], { timeout: TIMEOUT_MS, maxBuffer: 4_000_000 }, (err, out) => {
      fs.rm(file, { force: true }, () => {});   // l'audio non resta su disco
      if (err) return reject(new Error(err.killed ? 'La trascrizione ha impiegato troppo tempo.' : `Trascrizione non riuscita: ${String(err.message).slice(0, 120)}`));
      const testo = String(out).replace(/\s+/g, ' ').trim();
      if (nonItaliano(testo)) return reject(new Error('Non ho riconosciuto l\'italiano: parla più vicino al microfono e riprova.'));
      resolve((ALLUCINAZIONI.test(testo) && testo.length < 90) || soloVocabolario(testo, prompt) ? '' : testo);
    });
  });
  const p = coda.then(esegui, esegui);
  coda = p.catch(() => {});
  return p;
}
