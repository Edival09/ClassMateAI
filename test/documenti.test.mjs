import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.mjs';
import { applySnapshot } from '../src/sync.mjs';
import { nomeBreve } from '../src/materie.mjs';
import { cercaDocumenti, scaricaDocumento, nomeSicuro, estraiTesto } from '../src/documenti.mjs';
import { buildDiario } from '../src/diario.mjs';

const snap = () => ({
  registro: [{ pk: 'L1', datGiorno: '2026-11-09', ora: 3, materia: 'SCIENZE NATURALI, CHIMICHE E BIOLOGICHE - Liceo', docente: 'F', attivita: '', compiti: [{ compito: 'Studiare', dataConsegna: '2026-11-11' }] }],
  voti: [], noteDisciplinari: [], bachecaAlunno: [], listaMaterie: [], promemoria: [], tasse: [],
  documenti: [
    { pk: 'DOC1', cartella: '4E', file: 'Osmosi.pdf', messaggio: 'Osmosi', data: '2026-10-13', docente: { docente: 'I. FURFORI', desCognome: 'FURFORI' } },
    { pk: 'DOC2', cartella: 'quarte', file: 'es_1.docx', messaggio: 'Esercizio per lunedì 28', data: '2026-09-22', docente: { docente: 'R. SODINI', desCognome: 'SODINI' } },
  ],
  bacheca: [
    { pk: 'B1', categoria: 'Circolari', messaggio: 'Circolare n. 120 Viaggio di istruzione', autore: 'Segreteria', data: '2026-11-02', listaAllegati: [{ pk: 'A1', nomeFile: 'circ120.pdf' }] },
    { pk: 'B2', categoria: 'Circolari', messaggio: 'Circolare n. 121 Sciopero', autore: 'Segreteria', data: '2026-11-03', listaAllegati: [{ pk: 'A2', nomeFile: 'circ121.pdf' }] },
    { pk: 'B3', categoria: 'Comunicazioni', messaggio: 'Solo testo', autore: 'Segreteria', data: '2026-11-03', listaAllegati: [] },
  ],
});
function setup() {
  const db = openDb(':memory:'); applySnapshot(db, snap());
  db.prepare("INSERT INTO testi(bacheca_pk,testo,at) VALUES('B1','Per iscriversi alla GITA a Roma compilare il modulo e versare la quota entro il 20 novembre.','x')").run();
  return db;
}

test('"Scienze naturali, chimiche e biologiche" e "Chimica" sono un\'unica materia: Chimica / Biologia', () => {
  assert.equal(nomeBreve('SCIENZE NATURALI, CHIMICHE E BIOLOGICHE - Liceo'), 'Chimica / Biologia');
  assert.equal(nomeBreve('Chimica'), 'Chimica / Biologia');
  assert.equal(nomeBreve('Biologia'), 'Chimica / Biologia');
  assert.equal(nomeBreve('STORIA - Liceo'), 'STORIA');
  const d = buildDiario(setup(), { oggi: '2026-11-10' });
  assert.equal(d.giorni.find((g) => g.data === '2026-11-11').voci[0].materia, 'Chimica / Biologia');
});

test('ricerca: per contenuto della circolare, per nome file e per docente, senza badare ad accenti', () => {
  const db = setup();
  const gita = cercaDocumenti(db, { testo: 'come mi iscrivo alla gita?' });
  assert.equal(gita[0].id.startsWith('c:'), true); assert.equal(gita[0].titolo.includes('120'), true);
  assert.match(gita[0].anteprima, /gita/);
  assert.equal(cercaDocumenti(db, { testo: 'osmosi', tipo: 'documenti' })[0].file, 'Osmosi.pdf');
  assert.equal(cercaDocumenti(db, { testo: 'furfori' })[0].tipo, 'documento');
  assert.equal(cercaDocumenti(db, { testo: 'lunedi' })[0].file, 'es_1.docx');                       // "lunedì" con accento nei dati
  assert.equal(cercaDocumenti(db, { testo: 'parola inesistente xyz' }).length, 0);
  assert.equal(cercaDocumenti(db, { tipo: 'circolari' }).length, 2, 'senza testo: elenco, solo circolari con allegato');
});

test('download: salva in cartella, mai sovrascrive, ripulisce i nomi, riusa il PDF gia\' sul Mac', async () => {
  const db = setup(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-dl-'));
  let chiamate = 0;
  const scarica = async (rich) => { chiamate++; return rich.map(() => Buffer.from('contenuto del file')); };
  const id = cercaDocumenti(db, { testo: 'osmosi' })[0].id;
  const a = await scaricaDocumento(db, { id }, { scarica, dir });
  assert.equal(a.file[0].nome, 'Osmosi.pdf'); assert.equal(fs.readFileSync(a.file[0].percorso, 'utf8'), 'contenuto del file'); assert.equal(chiamate, 1);
  const b = await scaricaDocumento(db, { id }, { scarica, dir });
  assert.equal(b.file[0].nome, 'Osmosi (2).pdf');                                                   // nessuna sovrascrittura
  assert.equal(nomeSicuro('../../etc/passwd', dir), 'passwd');
  assert.equal(path.dirname(path.join(dir, nomeSicuro('..\\x/..//y<>.pdf', dir))), dir);
  // circolare con PDF gia' salvato: nessun accesso a DidUP
  const locale = path.join(dir, 'locale.pdf'); fs.writeFileSync(locale, 'PDF locale');
  db.prepare("INSERT INTO allegati(pk,bacheca_pk,nome,path,downloaded_at) VALUES('A1','B1','circ120.pdf',?,'x')").run(locale);
  const c = await scaricaDocumento(db, { id: cercaDocumenti(db, { testo: 'gita' })[0].id }, { scarica: async () => { throw new Error('non deve usare la rete'); }, dir });
  assert.equal(c.file[0].nome, 'circ120.pdf'); assert.equal(chiamate, 2);
  await assert.rejects(scaricaDocumento(db, { id: 'x:123' }, { scarica, dir }), /Identificativo non valido/);
  await assert.rejects(scaricaDocumento(db, { id: 'd:0000000000' }, { scarica, dir }), /non trovato/);
});

test('leggi=true restituisce il testo (troncato se enorme); formati non leggibili lo dicono', async () => {
  const db = setup(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-dl-'));
  const testo = 'riga di prova\n'.repeat(2000);
  db.prepare("UPDATE items SET raw=json_set(raw,'$.file','appunti.txt') WHERE entity='documenti' AND pk='DOC1'").run();
  const id = cercaDocumenti(db, { testo: 'osmosi' })[0].id;
  const r = await scaricaDocumento(db, { id, leggi: true }, { scarica: async () => [Buffer.from(testo)], dir });
  assert.match(r.testo, /riga di prova/); assert.equal(r.testo_troncato, true); assert.ok(r.testo.length <= 12000);
  assert.equal(estraiTesto(path.join(dir, 'x.bin')), null);
});
