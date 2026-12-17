import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, ensureDataDir } from './config.mjs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS syncs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,            -- running | ok | error
  baseline INTEGER NOT NULL DEFAULT 0,
  counts TEXT,                     -- JSON: {entita: {new,changed,removed,total}}
  error TEXT
);
CREATE TABLE IF NOT EXISTS items (
  entity TEXT NOT NULL,
  pk TEXT NOT NULL,
  hash TEXT NOT NULL,
  raw TEXT NOT NULL,               -- JSON originale restituito da Argo
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (entity, pk)
);
CREATE TABLE IF NOT EXISTS changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sync_id INTEGER NOT NULL REFERENCES syncs(id),
  at TEXT NOT NULL,
  entity TEXT NOT NULL,
  pk TEXT NOT NULL,
  kind TEXT NOT NULL,              -- new | changed | removed
  summary TEXT NOT NULL,
  before TEXT,
  after TEXT
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

-- Allegati PDF delle comunicazioni scaricati da DidUP (file in ~/.classmate-ai/circolari).
CREATE TABLE IF NOT EXISTS allegati (
  pk TEXT PRIMARY KEY, bacheca_pk TEXT NOT NULL, nome TEXT, path TEXT NOT NULL, downloaded_at TEXT NOT NULL
);
-- Esito dell'analisi di Claude su ogni comunicazione (una sola volta per comunicazione).
CREATE TABLE IF NOT EXISTS analisi (
  bacheca_pk TEXT PRIMARY KEY, analyzed_at TEXT NOT NULL, model TEXT,
  riguarda TEXT NOT NULL,          -- si | no | forse
  destinatari TEXT, riassunto TEXT, con_allegato INTEGER NOT NULL DEFAULT 0
);
-- Date e scadenze estratte da Claude: ogni evento rimanda alla comunicazione originale.
CREATE TABLE IF NOT EXISTS eventi (
  id INTEGER PRIMARY KEY AUTOINCREMENT, bacheca_pk TEXT NOT NULL,
  data TEXT NOT NULL, ora TEXT, titolo TEXT NOT NULL, dettaglio TEXT, certezza TEXT
);
CREATE INDEX IF NOT EXISTS idx_eventi_data ON eventi(data);
-- Testo estratto dai PDF delle circolari: serve per cercarle per contenuto ("la circolare sulla gita").
CREATE TABLE IF NOT EXISTS testi (bacheca_pk TEXT PRIMARY KEY, testo TEXT NOT NULL, at TEXT NOT NULL);

-- Compiti e promemoria riscritti da Claude in forma uniforme. hash e' quello del testo originale:
-- se il docente modifica il testo, la versione normalizzata decade e viene rifatta.
CREATE TABLE IF NOT EXISTS normalizzati (
  chiave TEXT PRIMARY KEY, hash TEXT NOT NULL, tipo TEXT NOT NULL,  -- verifica | interrogazione | compito | promemoria
  materia TEXT, titolo TEXT NOT NULL, argomento TEXT, dettagli TEXT, modalita TEXT, per_verifica INTEGER NOT NULL DEFAULT 0,
  analyzed_at TEXT NOT NULL
);
-- Voci aggiunte a mano dall'utente (non vengono da DidUP).
CREATE TABLE IF NOT EXISTS personali (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL, tipo TEXT NOT NULL, materia TEXT, titolo TEXT NOT NULL, dettagli TEXT, at TEXT NOT NULL);

-- Spunte "fatto" dell'utente: solo un promemoria personale, non influisce su nient'altro.
CREATE TABLE IF NOT EXISTS spunte (chiave TEXT PRIMARY KEY, at TEXT NOT NULL);

-- Voci di DidUP tolte dal diario dall'utente (o da Claude su sua richiesta): su DidUP restano, qui non si vedono.
CREATE TABLE IF NOT EXISTS nascoste (chiave TEXT PRIMARY KEY, data TEXT, titolo TEXT, at TEXT NOT NULL);

-- Ritocchi locali a voci di DidUP (tipo, materia, titolo, dettagli, giorno): l'originale su DidUP non cambia.
CREATE TABLE IF NOT EXISTS ritocchi (chiave TEXT PRIMARY KEY, data TEXT, tipo TEXT, materia TEXT, titolo TEXT, dettagli TEXT, at TEXT NOT NULL);

-- Cronologia delle chat con Claude (id = id sessione di Claude Code, cosi' si puo' riprendere).
CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chat_msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_chat_msgs ON chat_msgs(chat_id);

DROP VIEW IF EXISTS v_documenti;
CREATE VIEW v_documenti AS SELECT pk,
  json_extract(raw,'$.data') AS data, json_extract(raw,'$.cartella') AS cartella, json_extract(raw,'$.file') AS file,
  json_extract(raw,'$.messaggio') AS titolo, json_extract(raw,'$.docente.docente') AS docente, first_seen
  FROM items WHERE entity='documenti' AND deleted_at IS NULL;

DROP VIEW IF EXISTS v_voti;
CREATE VIEW v_voti AS SELECT pk,
  json_extract(raw,'$.datGiorno') AS data, json_extract(raw,'$.desMateria') AS materia,
  json_extract(raw,'$.valore') AS valore, json_extract(raw,'$.descrizioneVoto') AS voto_testo,
  json_extract(raw,'$.descrizioneProva') AS prova, json_extract(raw,'$.desCommento') AS commento,
  json_extract(raw,'$.docente') AS docente, json_extract(raw,'$.codTipo') AS tipo,
  json_extract(raw,'$.faMenoMedia') AS escluso_media, first_seen
  FROM items WHERE entity='voti' AND deleted_at IS NULL;

DROP VIEW IF EXISTS v_lezioni;
CREATE VIEW v_lezioni AS SELECT pk,
  json_extract(raw,'$.datGiorno') AS data, json_extract(raw,'$.ora') AS ora,
  json_extract(raw,'$.materia') AS materia, json_extract(raw,'$.docente') AS docente,
  json_extract(raw,'$.attivita') AS argomento, json_extract(raw,'$.compiti') AS compiti_json, first_seen
  FROM items WHERE entity='registro' AND deleted_at IS NULL;

DROP VIEW IF EXISTS v_compiti;
CREATE VIEW v_compiti AS SELECT l.pk AS lezione_pk, l.data AS assegnato_il, l.materia, l.docente,
  json_extract(c.value,'$.compito') AS compito, json_extract(c.value,'$.dataConsegna') AS consegna_il
  FROM v_lezioni l, json_each(l.compiti_json) c;

DROP VIEW IF EXISTS v_bacheca;
CREATE VIEW v_bacheca AS SELECT pk,
  json_extract(raw,'$.data') AS data, json_extract(raw,'$.categoria') AS categoria,
  json_extract(raw,'$.autore') AS autore, json_extract(raw,'$.messaggio') AS messaggio,
  json_extract(raw,'$.dataScadenza') AS scadenza, json_extract(raw,'$.isPresaVisione') AS presa_visione,
  json_array_length(json_extract(raw,'$.listaAllegati')) AS n_allegati, first_seen
  FROM items WHERE entity='bacheca' AND deleted_at IS NULL;

DROP VIEW IF EXISTS v_promemoria;
CREATE VIEW v_promemoria AS SELECT pk,
  json_extract(raw,'$.datGiorno') AS data, json_extract(raw,'$.oraInizio') AS ora_inizio,
  json_extract(raw,'$.desAnnotazioni') AS testo, json_extract(raw,'$.docente') AS docente, first_seen
  FROM items WHERE entity='promemoria' AND deleted_at IS NULL;
`;

// Versione dello schema: lo schema si applica una volta sola (poi basta leggere user_version).
// Passo 1 = viste e tabelle correnti; rimozioni definitive di dati non piu' usati (presenze, docenti, periodi).
const SCHEMA_VERSION = 7;
const MIGRAZIONE = `
DROP VIEW IF EXISTS v_assenze;
DROP VIEW IF EXISTS v_note;
DELETE FROM items WHERE entity IN ('appello','docenti','periodi');
DELETE FROM changes WHERE entity IN ('appello','docenti','periodi');
`;

export function openDb(path = DB_PATH) {
  if (path !== ':memory:') ensureDataDir();
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  if (db.prepare('PRAGMA user_version').get().user_version < SCHEMA_VERSION) {
    db.exec(SCHEMA);
    // eventi.cambio_orario (NULL = non ancora classificato): colonna aggiunta dopo la prima versione
    if (!db.prepare('PRAGMA table_info(eventi)').all().some((c) => c.name === 'cambio_orario')) db.exec('ALTER TABLE eventi ADD COLUMN cambio_orario INTEGER');
    db.exec(MIGRAZIONE);
    db.exec(`PRAGMA user_version=${SCHEMA_VERSION}`);
  }
  return db;
}
