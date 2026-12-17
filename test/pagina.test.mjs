import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const html = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/index.html'), 'utf8');

test('pagina: i contenitori sono bilanciati e casella, microfono e Invia sono figli diretti del modulo', () => {
  const corpo = html.slice(html.indexOf('<body>'), html.indexOf('<script>'));
  const tag = (re) => (corpo.match(re) ?? []).length;
  assert.equal(tag(/<div[\s>]/g), tag(/<\/div>/g), 'ogni <div> deve avere la sua chiusura');
  const form = corpo.slice(corpo.indexOf('<form class="composer"'), corpo.indexOf('</form>'));
  let livello = 0;
  const figli = [];
  for (const m of form.matchAll(/<(\/?)(div|textarea|button)\b([^>]*)>/g)) {
    if (m[2] === 'div') { livello += m[1] ? -1 : 1; continue; }
    const id = /id="([^"]+)"/.exec(m[3])?.[1];
    if (!m[1] && livello === 0 && id) figli.push(id);
  }
  assert.deepEqual(figli, ['input', 'mic', 'send'], 'questi tre devono stare fuori dalla barra di registrazione');
});

test('pagina: la sintassi del codice nella pagina e\' valida', () => {
  const js = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
  assert.doesNotThrow(() => new Function(js));
});

test('pagina: l\'altezza della casella ignora la misura 0 (casella nascosta) e si ricalcola al ritorno a riposo', () => {
  assert.match(html, /const h=t\.scrollHeight;t\.style\.height=h>0\?/, 'se la casella e\' nascosta non si deve fissare altezza 0');
  assert.match(html, /requestAnimationFrame\(adattaAltezza\)/);
  assert.ok(html.indexOf("statoMic('idle');   // prima la casella") < html.indexOf("inp.value=(inp.value?inp.value.trimEnd()"), 'prima si torna a riposo, poi si inserisce il testo');
});
