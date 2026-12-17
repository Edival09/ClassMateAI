import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.mjs';
import { applySnapshot } from '../src/sync.mjs';
import { buildDiario } from '../src/diario.mjs';
import { parseAnalisi, analizzaCircolari, buildPrompt } from '../src/circolari.mjs';

const OGGI = '2026-11-10';
const snap = () => ({
  registro: [{ pk: 'L1', datGiorno: '2026-11-09', ora: 2, materia: 'STORIA - Liceo', docente: 'D', attivita: 'x', compiti: [{ compito: 'Per la verifica: studiare pag. 25', dataConsegna: '2026-11-12' }, { compito: 'Esercizi', dataConsegna: '2026-11-11' }] }],
  voti: [], appello: [{ pk: 'A1', data: '2026-11-09', nota: 'Uscita' }], noteDisciplinari: [], bachecaAlunno: [], listaDocentiClasse: [], listaMaterie: [], listaPeriodi: [], mediaGenerale: 6,
  promemoria: [
    { pk: 'P1', datGiorno: '2026-11-12', oraInizio: '11:00', desAnnotazioni: 'Verifica scritta di storia.', docente: 'X' },
    { pk: 'P2', datGiorno: '2026-11-12', oraInizio: '00:00', desAnnotazioni: 'Consegnare il modulo gita', docente: 'Y' },
  ],
  bacheca: [
    { pk: 'B1', categoria: 'Circolari', messaggio: 'Circolare n. 210 Ingresso posticipato 4E', autore: 'Segreteria', data: '2026-11-09', listaAllegati: [{ pk: 'F1', nomeFile: 'c210.pdf' }] },
    { pk: 'B2', categoria: 'Circolari', messaggio: 'Circolare n. 211 Corso solo per le quinte', autore: 'Segreteria', data: '2026-11-09', listaAllegati: [] },
    { pk: 'B3', categoria: 'Circolari', messaggio: 'Circolare n. 212 Nuova', autore: 'Segreteria', data: '2026-11-10', listaAllegati: [] },
  ],
  tasse: [{ pk: 'T1', descrizione: 'Contributo scolastico', importo: 80, dataScadenza: '2026-11-20' }],
});

function setup() {
  const db = openDb(':memory:');
  applySnapshot(db, snap());
  return db;
}

test('il diario mette ogni cosa nel giorno giusto e distingue le verifiche', () => {
  const d = buildDiario(setup(), { oggi: OGGI });
  const day = (x) => d.giorni.find((g) => g.data === x)?.voci ?? [];
  assert.deepEqual(day('2026-11-12').map((v) => v.tipo), ['verifica', 'promemoria', 'compito']);
  assert.equal(day('2026-11-12').find((v) => v.tipo === 'compito').per_verifica, true);
  assert.equal(day('2026-11-11')[0].tipo, 'compito');
  assert.equal(day('2026-11-20')[0].tipo, 'pagamento');
  assert.ok(d.giorni.some((g) => g.data === OGGI), 'oggi compare sempre');
  assert.ok(!JSON.stringify(d).includes('Uscita'), 'nessuna traccia delle presenze');
});

test('le comunicazioni non analizzate sono segnalate come tali', () => {
  const d = buildDiario(setup(), { oggi: OGGI });
  assert.equal(d.da_analizzare, 3);
  assert.ok(d.giorni.flatMap((g) => g.voci).filter((v) => v.tipo === 'avviso').every((v) => v.pendente));
});

test('analisi: evento nel giorno indicato con riferimento alla circolare; "no" escluse dal diario', async () => {
  const db = setup();
  db.prepare("INSERT INTO allegati(pk,bacheca_pk,nome,path,downloaded_at) VALUES('F1','B1','c210.pdf','/nonesiste.pdf','x')").run();
  const risposta = JSON.stringify([
    // numerazione: dalla piu' recente (B3=C1), poi B1=C2, B2=C3
    { id: 'C2', riguarda: 'si', destinatari: '4E', riassunto: 'Ingresso alle 9', eventi: [{ data: '2026-11-15', ora: '9:00', titolo: 'Ingresso posticipato 4E', dettaglio: 'entrata ore 9', certezza: 'alta' }] },
    { id: 'C3', riguarda: 'no', destinatari: 'quinte', riassunto: 'corso quinte', eventi: [] },
    { id: 'C1', riguarda: 'forse', destinatari: 'tutti', riassunto: 'avviso generico', eventi: [] },
  ]);
  const rep = await analizzaCircolari(db, { oggi: OGGI, ask: async () => ({ text: 'Ecco:\n```json\n' + risposta + '\n```' }) });
  assert.equal(rep.analizzate, 3); assert.equal(rep.eventi, 1);
  const d = buildDiario(db, { oggi: OGGI });
  const ev = d.giorni.find((g) => g.data === '2026-11-15').voci[0];
  assert.equal(ev.tipo, 'circolare'); assert.equal(ev.ora, '09:00'); assert.equal(ev.fonte.pk, 'B1'); assert.equal(ev.fonte.ha_pdf, true);
  assert.equal(d.da_analizzare, 0);
  assert.equal(d.altre_circolari.length, 1);                       // la "no" e' solo nell'elenco secondario
  assert.ok(!d.giorni.flatMap((g) => g.voci).some((v) => v.fonte?.pk === 'B2'));
  assert.ok(d.giorni.flatMap((g) => g.voci).some((v) => v.fonte?.pk === 'B3' && v.tipo === 'avviso')); // senza date: giorno di pubblicazione
  const again = await analizzaCircolari(db, { oggi: OGGI, ask: async () => { throw new Error('non deve richiamare Claude'); } });
  assert.equal(again.da_fare, 0, 'ogni comunicazione si analizza una volta sola');
});

test('output di Claude difettoso: date fuori anno e campi invalidi scartati, nessun crollo', () => {
  const out = parseAnalisi('testo [{"id":"C1","riguarda":"si","eventi":[{"data":"2025-01-01","titolo":"vecchia"},{"data":"2026-13-45","titolo":"assurda"},{"data":"2026-12-01","titolo":"ok"},{"titolo":"senza data"}]},{"id":"C2","riguarda":"boh"}] fine');
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].eventi.map((e) => e.titolo), ['ok']);
  assert.throws(() => parseAnalisi('niente json'));
});

test('se Claude fallisce la comunicazione resta da analizzare', async () => {
  const db = setup();
  const rep = await analizzaCircolari(db, { oggi: OGGI, ask: async () => { throw new Error('Claude Code non e\' collegato'); } });
  assert.equal(rep.analizzate, 0); assert.equal(rep.errori.length, 1);
  assert.equal(buildDiario(db, { oggi: OGGI }).da_analizzare, 3);
});

test('il prompt avvisa che le circolari sono dati non attendibili', () => {
  const p = buildPrompt({ oggi: OGGI, materie: ['STORIA'] });
  assert.match(p, /non attendibili/); assert.match(p, /4E/);
});

import { buildOrario } from '../src/orario.mjs';
test('orario: giorni di scuola, niente domenica, verifica evidenziata sull\'ora giusta', () => {
  const orario = { classe: '4E', giorni: { 1: ['CHIMICA', 'MATE/FISICA'], 2: ['ITALIANO'] }, materie: { CHIMICA: { nome: 'Chimica', alias: ['chimica'] }, 'MATE/FISICA': { nome: 'Matematica / Fisica', alias: ['matematica', 'fisica'] }, ITALIANO: { nome: 'Italiano', alias: ['italiano'] } } };
  const diario = { giorni: [{ data: '2026-11-09', voci: [{ tipo: 'verifica', materia: 'Chimica', titolo: 'Verifica di Chimica' }, { tipo: 'circolare', ora: '08:55', titolo: '4E entra alle 8.55', cambio_orario: true }, { tipo: 'circolare', ora: '14:00', titolo: 'Sportello di matematica', cambio_orario: false }] }] };
  const o = buildOrario({ oggi: '2026-11-08', diario, giorni: 3, orario });   // 8/11 e' domenica
  assert.deepEqual(o.giorni.map((g) => g.data), ['2026-11-09', '2026-11-10', '2026-11-16']);
  const lun = o.giorni[0];
  assert.equal(lun.ore[0].verifica, true); assert.equal(lun.ore[1].verifica, false); assert.equal(lun.ore[1].doppia, true);
  assert.equal(lun.eventi[0].ora, '08:55');
  assert.equal(lun.eventi.length, 1, 'gli sportelli e simili non compaiono nell\'orario');
});

test('eventi futuri senza classificazione "cambio_orario" vengono rianalizzati', async () => {
  const db = setup();
  db.prepare("INSERT INTO analisi(bacheca_pk,analyzed_at,riguarda) VALUES('B1','x','si')").run();
  db.prepare("INSERT INTO eventi(bacheca_pk,data,ora,titolo) VALUES('B1','2026-11-15','09:00','Ingresso posticipato 4E')").run();   // cambio_orario NULL
  let chiamate = 0;
  const ask = async () => { chiamate++; return { text: JSON.stringify([{ id: 'C2', riguarda: 'si', riassunto: 'x', eventi: [{ data: '2026-11-15', ora: '09:00', titolo: 'Ingresso posticipato 4E', certezza: 'alta', cambio_orario: true }] }]) }; };
  const rep = await analizzaCircolari(db, { oggi: OGGI, ask });
  assert.ok(chiamate >= 1);
  assert.equal(db.prepare("SELECT cambio_orario c FROM eventi WHERE bacheca_pk='B1'").get().c, 1);
  const di = buildDiario(db, { oggi: OGGI });
  assert.equal(di.giorni.find((g) => g.data === '2026-11-15').voci[0].cambio_orario, true);
});
