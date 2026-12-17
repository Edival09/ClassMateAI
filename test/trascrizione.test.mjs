import test from 'node:test';
import assert from 'node:assert/strict';
import { picco, soloVocabolario, nonItaliano, trascrivi } from '../src/trascrizione.mjs';

const wav = (campioni, extra = Buffer.alloc(0)) => {   // WAV 16 kHz mono 16 bit; `extra` simula blocchi LIST come quelli di ffmpeg
  const dati = Buffer.alloc(campioni.length * 2); campioni.forEach((v, i) => dati.writeInt16LE(v, i * 2));
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + extra.length + dati.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(dati.length, 40);
  return Buffer.concat([h.subarray(0, 36), extra, h.subarray(36), dati]);
};

test('livello del segnale: silenzio = 0, parlato alto, anche con blocchi di metadati prima dei dati', () => {
  assert.equal(picco(wav(new Array(2000).fill(0))), 0);
  assert.equal(picco(wav(new Array(2000).fill(0).map((_, i) => (i % 2 ? 12000 : -9000)))), 12000);
  const lista = Buffer.concat([Buffer.from('LIST'), Buffer.from([8, 0, 0, 0]), Buffer.from('INFOabcd')]);
  assert.equal(picco(wav(new Array(2000).fill(0), lista)), 0, 'i metadati non vanno letti come audio');
});

test('i falsi positivi di Whisper (rumore che "recita" l\'aiuto dato) vengono scartati', () => {
  const aiuto = 'Docenti: D. FONTANA, C. VIO, I. FURFORI.';
  assert.equal(soloVocabolario('D. FONTANA, C. VIO, M.', aiuto), true);
  assert.equal(soloVocabolario('Che compiti ha dato Furfori?', aiuto), false);
  assert.equal(soloVocabolario('', aiuto), false);
});

test('audio non valido o silenzioso: errore chiaro o testo vuoto, senza avviare Whisper', async () => {
  await assert.rejects(trascrivi(Buffer.from('non e audio '.repeat(400))), /Audio non valido|non installata/);
  const r = await trascrivi(wav(new Array(16000).fill(0)));
  assert.equal(r, '');
});

test('testo in un\'altra lingua (audio disturbato) viene riconosciuto; l\'italiano no', () => {
  assert.equal(nonItaliano('Guten Tag, ich möchte wissen, welche Hausaufgaben ich habe.'), true);
  assert.equal(nonItaliano('Ich habe das nicht und ist gut'), true);
  assert.equal(nonItaliano('what is the answer and how are you'), true);
  assert.equal(nonItaliano('Che compiti ho per domani in chimica? E quando c\'è la verifica di storia?'), false);
  assert.equal(nonItaliano('Il compito di fisica sulla termodinamica è per la prossima settimana'), false);
  assert.equal(nonItaliano('ok'), false);
});
