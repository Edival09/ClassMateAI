// Confronto tra lo stato salvato e quello appena scaricato da Argo.
// Ogni sync scarica TUTTO l'anno (poche centinaia di record) e confronta per
// pk + hash: cosi' rileva nuovi, modificati e rimossi senza fidarsi del campo
// `operazione` del server, la cui semantica non e' documentata.
import crypto from 'node:crypto';

const cut = (s, n = 110) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

export const ENTITIES = {
  registro: {
    list: 'registro',
    summary: (r) =>
      `${r.datGiorno} ${r.materia} (ora ${r.ora}): ${cut(r.attivita) || '(nessun argomento)'}` +
      (r.compiti?.length ? ` | compiti: ${r.compiti.map((c) => `${cut(c.compito, 80)} [per ${c.dataConsegna}]`).join('; ')}` : ''),
  },
  voti: {
    list: 'voti',
    summary: (r) =>
      `${r.desMateria}: ${r.valore} (${r.descrizioneVoto || '-'}) del ${r.datGiorno} – ${cut(r.descrizioneProva || r.desCommento, 80)}`,
  },
  bacheca: {
    list: 'bacheca',
    summary: (r) => `[${r.categoria}] ${cut(r.messaggio)} (${r.data}, ${r.autore})`,
  },
  promemoria: {
    list: 'promemoria',
    summary: (r) => `${r.datGiorno} ${r.oraInizio || ''} ${cut(r.desAnnotazioni)} (${r.docente})`,
  },
  tasse: {
    // Pagamenti/tasse: la lista e' vuota per questo account, quindi i nomi dei campi sono presi dal codice
    // del portale (importo, scadenza, causale) e NON ancora verificati su dati reali.
    list: 'tasse',
    summary: (r) => `${cut(r.descrizione ?? r.causale ?? r.desTassa ?? 'Pagamento', 70)} ${r.importo ?? ''}€ scad. ${r.dataScadenza ?? r.scadenza ?? '?'}`,
  },
  documenti: {
    list: 'documenti',
    summary: (r) => `Nuovo documento di ${r.docente?.docente ?? 'un docente'}: ${r.file}${r.cartella ? ` (cartella ${r.cartella})` : ''}`,
  },
  noteDisciplinari: { list: 'noteDisciplinari', summary: (r) => cut(JSON.stringify(r), 160) },
  bachecaAlunno: { list: 'bachecaAlunno', summary: (r) => cut(JSON.stringify(r), 160) },
  materie: { list: 'listaMaterie', summary: (r) => r.materia },
};

const stable = (v) =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]]))
      : x,
  );
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex');

/** Chiavi uniche all'interno della lista (se Argo ripetesse un pk, aggiunge #n). */
function keyed(list, pkField) {
  const seen = new Map();
  return list.map((r) => {
    const base = String(r[pkField] ?? hash(stable(r)));
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return [n === 1 ? base : `${base}#${n}`, r];
  });
}

/**
 * Applica uno snapshot di `dati` (dashboard di Argo) al database.
 * Restituisce { syncId, baseline, counts, changes, warnings }.
 */
export function applySnapshot(db, dati, { now = new Date().toISOString() } = {}) {
  const baseline = db.prepare('SELECT COUNT(*) n FROM syncs WHERE status=\'ok\'').get().n === 0;
  const syncId = Number(
    db.prepare('INSERT INTO syncs(started_at,status,baseline) VALUES(?,?,?)').run(now, 'running', baseline ? 1 : 0)
      .lastInsertRowid,
  );
  const counts = {};
  const changes = [];
  const warnings = [];

  const getItem = db.prepare('SELECT hash, raw, deleted_at FROM items WHERE entity=? AND pk=?');
  const insItem = db.prepare('INSERT INTO items(entity,pk,hash,raw,first_seen,last_seen) VALUES(?,?,?,?,?,?)');
  const updItem = db.prepare('UPDATE items SET hash=?, raw=?, last_seen=?, deleted_at=NULL WHERE entity=? AND pk=?');
  const touch = db.prepare('UPDATE items SET last_seen=? WHERE entity=? AND pk=?');
  const active = db.prepare('SELECT pk, raw FROM items WHERE entity=? AND deleted_at IS NULL');
  const delItem = db.prepare('UPDATE items SET deleted_at=? WHERE entity=? AND pk=?');
  const insChange = db.prepare(
    'INSERT INTO changes(sync_id,at,entity,pk,kind,summary,before,after) VALUES(?,?,?,?,?,?,?,?)',
  );
  const record = (entity, pk, kind, summary, before, after) => {
    if (baseline) return; // la prima sync e' solo la fotografia iniziale
    insChange.run(syncId, now, entity, pk, kind, summary, before ?? null, after ?? null);
    changes.push({ entity, pk, kind, summary });
  };

  db.exec('BEGIN');
  try {
    for (const [entity, cfg] of Object.entries(ENTITIES)) {
      const list = dati[cfg.list];
      if (!Array.isArray(list)) {
        warnings.push(`${entity}: lista assente nella risposta, salto`);
        continue;
      }
      const c = { new: 0, changed: 0, removed: 0, total: list.length };
      const items = keyed(list, cfg.pk ?? 'pk');
      const fetched = new Set();
      for (const [pk, r] of items) {
        fetched.add(pk);
        const raw = stable(r);
        const h = hash(raw);
        const prev = getItem.get(entity, pk);
        if (!prev) {
          insItem.run(entity, pk, h, raw, now, now);
          c.new++;
          record(entity, pk, 'new', cfg.summary(r), null, raw);
        } else if (prev.hash !== h || prev.deleted_at) {
          updItem.run(h, raw, now, entity, pk);
          c.changed++;
          record(entity, pk, 'changed', cfg.summary(r), prev.raw, raw);
        } else {
          touch.run(now, entity, pk);
        }
      }
      const prevActive = active.all(entity);
      if (list.length === 0 && prevActive.length > 5) {
        warnings.push(`${entity}: lista vuota ma ${prevActive.length} elementi salvati: non segno rimozioni`);
      } else {
        for (const p of prevActive) {
          if (fetched.has(p.pk)) continue;
          delItem.run(now, entity, p.pk);
          c.removed++;
          record(entity, p.pk, 'removed', cfg.summary(JSON.parse(p.raw)), p.raw, null);
        }
      }
      counts[entity] = c;
    }

    // medie: valori scalari, tracciati in meta
    const media = dati.mediaGenerale;
    if (typeof media === 'number') {
      const prev = db.prepare("SELECT value FROM meta WHERE key='mediaGenerale'").get();
      if (prev && Number(prev.value) !== media) {
        record('media', 'generale', 'changed', `Media generale ${prev.value} → ${media}`, prev.value, String(media));
      }
      db.prepare("INSERT INTO meta(key,value) VALUES('mediaGenerale',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(
        String(media),
      );
    }

    // medie per materia calcolate da Argo (pesi inclusi): le salviamo, non le ricalcoliamo noi
    if (dati.mediaMaterie && typeof dati.mediaMaterie === 'object') {
      db.prepare("INSERT INTO meta(key,value) VALUES('mediaMaterie',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(
        JSON.stringify(dati.mediaMaterie),
      );
    }

    db.prepare('UPDATE syncs SET finished_at=?, status=?, counts=? WHERE id=?').run(
      new Date().toISOString(),
      'ok',
      JSON.stringify({ counts, warnings }),
      syncId,
    );
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    db.prepare('UPDATE syncs SET finished_at=?, status=?, error=? WHERE id=?').run(
      new Date().toISOString(),
      'error',
      String(e.message),
      syncId,
    );
    throw e;
  }
  return { syncId, baseline, counts, changes, warnings };
}
