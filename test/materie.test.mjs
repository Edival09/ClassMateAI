import test from 'node:test';
import assert from 'node:assert/strict';
import { docentiPerMateria } from '../src/orario.mjs';

test('docenti per materia: nomi brevi, dal piu presente, righe vuote ignorate', () => {
  const righe = [
    { materia: 'STORIA - Liceo', docente: 'B', n: 1 }, { materia: 'STORIA', docente: 'A', n: 5 },
    { materia: 'CHIMICA', docente: 'C', n: 2 }, { materia: 'Scienze naturali', docente: 'C', n: 3 },
    { materia: null, docente: 'D', n: 1 }, { materia: 'ARTE', docente: null, n: 1 },
  ];
  const db = { prepare: () => ({ all: () => righe }) };
  assert.deepEqual(docentiPerMateria(db), { STORIA: ['A', 'B'], 'Chimica / Biologia': ['C'] });
});
