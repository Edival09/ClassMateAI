// Pulizia automatica: non conserviamo tutto per sempre. Eseguita al termine di ogni aggiornamento.
// Tocca SOLO: archivio ClassMate, PDF scaricati da ClassMate, cache del profilo browser dedicato e le
// conversazioni salvate da Claude Code nelle due cartelle di lavoro di ClassMate (mai altre).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from './config.mjs';
import { CIRC_DIR } from './circolari.mjs';
import { eliminaChatVecchie } from './cronologia.mjs';

const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export const REGOLE = {
  pdf_giorni: 21,          // PDF delle circolari: tenuti se pubblicate da meno di 21 giorni o con date future
  eventi_passati_giorni: 7,
  storico_giorni: 30,      // elenco delle novita' e spunte
  analisi_giorni: 60,
  normalizzati_giorni: 21,
  sessioni_claude_giorni: 15,  // i file di Claude Code servono per riprendere una chat dalla cronologia
  chat_giorni: 15,             // cronologia delle chat mostrata nell'app
};

const sessionDir = (cwd) => path.join(os.homedir(), '.claude/projects', cwd.replace(/[/.]/g, '-'));
export const CARTELLE_SESSIONI = (assistenteDir) => [assistenteDir, path.join(DATA_DIR, 'analisi')].map(sessionDir);

function rimuoviFile(f) {
  try { const n = fs.statSync(f).size; fs.rmSync(f, { force: true }); return n; } catch { return 0; }
}

export function pulizia(db, { oggi, circDir = CIRC_DIR, sessioniDirs = [], profileDir = null, now = Date.now() } = {}) {
  const rep = { pdf: 0, eventi: 0, analisi: 0, normalizzati: 0, storico: 0, sessioni: 0, chat: 0, cache_mb: 0, liberati_mb: 0 };
  let byte = 0;
  const q = (sql, ...p) => db.prepare(sql).all(...p);

  // 1) PDF: via quelli vecchi e senza date future
  const limitePdf = add(oggi, -REGOLE.pdf_giorni);
  const bach = new Map(q("SELECT pk, json_extract(raw,'$.data') d FROM items WHERE entity='bacheca'").map((r) => [r.pk, r.d]));
  const futuri = new Set(q('SELECT DISTINCT bacheca_pk FROM eventi WHERE data >= ?', oggi).map((r) => r.bacheca_pk));
  for (const a of q('SELECT pk, bacheca_pk, path FROM allegati')) {
    const pubblicata = bach.get(a.bacheca_pk);
    const tenere = futuri.has(a.bacheca_pk) || (pubblicata && pubblicata >= limitePdf);
    if (!tenere) { byte += rimuoviFile(a.path); db.prepare('DELETE FROM allegati WHERE pk=?').run(a.pk); rep.pdf++; }
  }
  // file orfani (non registrati) nella cartella dei PDF
  try {
    const noti = new Set(q('SELECT path FROM allegati').map((r) => r.path));
    for (const f of fs.readdirSync(circDir)) {
      const full = path.join(circDir, f);
      if (!noti.has(full)) { byte += rimuoviFile(full); rep.pdf++; }
    }
  } catch { /* cartella assente */ }

  // 2) dati vecchi nell'archivio
  rep.eventi = Number(db.prepare('DELETE FROM eventi WHERE data < ?').run(add(oggi, -REGOLE.eventi_passati_giorni)).changes);
  rep.analisi = Number(db.prepare(`DELETE FROM analisi WHERE bacheca_pk IN (
      SELECT a.bacheca_pk FROM analisi a LEFT JOIN items i ON i.entity='bacheca' AND i.pk=a.bacheca_pk
      WHERE i.pk IS NULL OR (i.deleted_at IS NOT NULL AND substr(i.deleted_at,1,10) < ?))`).run(add(oggi, -REGOLE.analisi_giorni)).changes);
  db.prepare('DELETE FROM testi WHERE bacheca_pk NOT IN (SELECT bacheca_pk FROM analisi)').run();
  rep.normalizzati = Number(db.prepare('DELETE FROM normalizzati WHERE substr(analyzed_at,1,10) < ?').run(add(oggi, -REGOLE.normalizzati_giorni)).changes);
  const lim = add(oggi, -REGOLE.storico_giorni);
  rep.storico = Number(db.prepare('DELETE FROM changes WHERE substr(at,1,10) < ?').run(lim).changes)
    + Number(db.prepare('DELETE FROM spunte WHERE substr(at,1,10) < ?').run(lim).changes)
    + Number(db.prepare("DELETE FROM syncs WHERE id NOT IN (SELECT id FROM syncs ORDER BY id DESC LIMIT 200)").run().changes);
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* non critico */ }

  // 3) cronologia chat e conversazioni di Claude Code create da ClassMate
  rep.chat = eliminaChatVecchie(db, new Date(now - REGOLE.chat_giorni * 864e5).toISOString());
  const scad = now - REGOLE.sessioni_claude_giorni * 864e5;
  for (const dir of sessioniDirs) {
    try {
      for (const f of fs.readdirSync(dir)) {
        const full = path.join(dir, f);
        if (/\.jsonl$/.test(f) && fs.statSync(full).mtimeMs < scad) { byte += rimuoviFile(full); rep.sessioni++; }
      }
    } catch { /* cartella assente */ }
  }

  // 4) cache del profilo browser dedicato (i cookie di accesso restano)
  if (profileDir) {
    for (const rel of ['Default/Cache', 'Default/Code Cache', 'Default/GPUCache', 'Default/Service Worker/CacheStorage', 'GrShaderCache', 'ShaderCache']) {
      const d = path.join(profileDir, rel);
      try { if (fs.existsSync(d)) { const s = dirSize(d); fs.rmSync(d, { recursive: true, force: true }); byte += s; rep.cache_mb += s / 1048576; } } catch { /* in uso */ }
    }
  }
  rep.cache_mb = Math.round(rep.cache_mb * 10) / 10;
  rep.liberati_mb = Math.round((byte / 1048576) * 10) / 10;
  return rep;
}

function dirSize(d) {
  let t = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    try { t += e.isDirectory() ? dirSize(p) : fs.statSync(p).size; } catch { /* sparito */ }
  }
  return t;
}
