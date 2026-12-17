import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { trovaBrowser } from '../src/browser.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cm-br-'));
const crea = (dir, rel) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); return f; };

test('usa il browser Chromium installato, in ordine di preferenza', () => {
  const apps = tmp(), dl = tmp();
  crea(apps, 'Brave Browser.app/Contents/MacOS/Brave Browser');
  assert.equal(trovaBrowser({ radici: [apps], scaricatoDir: dl }).nome, 'Brave');
  crea(apps, 'Google Chrome.app/Contents/MacOS/Google Chrome');
  assert.equal(trovaBrowser({ radici: [apps], scaricatoDir: dl }).nome, 'Google Chrome');
});

test('senza browser installati usa Chromium scaricato, altrimenti niente', () => {
  const apps = tmp(), dl = tmp();
  assert.equal(trovaBrowser({ radici: [apps], scaricatoDir: dl }), null);
  const p = crea(dl, 'chromium-1254/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
  const b = trovaBrowser({ radici: [apps], scaricatoDir: dl });
  assert.equal(b.path, p);
  assert.equal(b.scaricato, true);
});
