#!/usr/bin/env node
// Costruisce la web app in webapp/dist: la stessa pagina web/index.html dell'app Mac, con il codice di src/
// che gira nel browser al posto del server Node. Uso: node webapp/build.mjs  (poi pubblica webapp/dist).
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(QUI, '..');
const DIST = path.join(QUI, 'dist');
const require = createRequire(import.meta.url);
const shim = (n) => path.join(QUI, 'src/shims', n);

// moduli di Node e moduli di src/ che nel browser hanno un sostituto
const NODE = { sqlite: shim('sqlite.js'), crypto: shim('crypto.js'), fs: shim('fs.js'), path: shim('path.js'), os: shim('os.js'), child_process: shim('child_process.js') };
const SOSTITUTI = {
  'auth.mjs': 'src/accesso.js', 'lock.mjs': 'src/lock.js', 'claude.mjs': 'src/ia.js', 'cli.mjs': 'src/sincronizza.js',
};
const browser = {
  name: 'classmate-browser',
  setup(b) {
    b.onResolve({ filter: /^(node:)?(sqlite|crypto|fs|path|os|child_process)$/ }, (a) => ({ path: NODE[a.path.replace(/^node:/, '')] }));
    b.onResolve({ filter: /^\.\/(auth|lock|claude|cli)\.mjs$/ }, (a) => {
      if (path.resolve(a.resolveDir) !== path.join(ROOT, 'src')) return undefined;
      return { path: path.join(QUI, SOSTITUTI[a.path.slice(2)]) };
    });
    b.onResolve({ filter: /^(playwright-core|@modelcontextprotocol\/)/ }, (a) => ({ errors: [{ text: `${a.path} non deve finire nella web app (importato da ${a.importer})` }] }));
  },
};

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(QUI, 'src/main.js')],
  bundle: true, format: 'iife', platform: 'browser', target: ['safari15', 'chrome100', 'firefox100'],
  outfile: path.join(DIST, 'app.js'), minify: true, sourcemap: true, legalComments: 'none',
  plugins: [browser],
  define: { 'process.env.CLASSMATE_HOME': 'undefined', 'process.env.CLASSMATE_RES': 'undefined', 'process.env.CLASSMATE_PORT': 'undefined' },
  logLevel: 'warning',
});

fs.copyFileSync(path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm'), path.join(DIST, 'sql-wasm.wasm'));
for (const f of fs.readdirSync(path.join(QUI, 'static'))) fs.copyFileSync(path.join(QUI, 'static', f), path.join(DIST, f));
// lettore di testo per l'orario da foto: si scarica solo quando serve (non va nella cache dell'app)
fs.mkdirSync(path.join(DIST, 'ocr'), { recursive: true });
const tjs = path.dirname(require.resolve('tesseract.js/package.json')), core = path.dirname(require.resolve('tesseract.js-core/package.json'));
for (const f of ['tesseract.min.js', 'worker.min.js']) fs.copyFileSync(path.join(tjs, 'dist', f), path.join(DIST, 'ocr', f));
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) fs.copyFileSync(path.join(core, f), path.join(DIST, 'ocr', f));
fs.copyFileSync(path.join(path.dirname(require.resolve('@tesseract.js-data/ita/package.json')), '4.0.0_best_int/ita.traineddata.gz'), path.join(DIST, 'ocr', 'ita.traineddata.gz'));

// la pagina: identica a quella del Mac, piu' il codice della web app e i dati per "aggiungi alla schermata Home"
let html = fs.readFileSync(path.join(ROOT, 'web/index.html'), 'utf8');
const testa = `<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="ClassMate">
<meta name="theme-color" content="#23817a"><meta name="referrer" content="no-referrer">
<script src="app.js"></script>
`;
if (!html.includes("const TOKEN='__TOKEN__';") || !html.includes('</head>')) throw new Error('web/index.html cambiato: aggiorna build.mjs');
html = html.replace("const TOKEN='__TOKEN__';", "const TOKEN='web';").replace('</head>', testa + '</head>');
fs.writeFileSync(path.join(DIST, 'index.html'), html);

// service worker: versione legata al contenuto, cosi' ogni pubblicazione aggiorna la cache
const file = fs.readdirSync(DIST).filter((f) => !f.endsWith('.map') && fs.statSync(path.join(DIST, f)).isFile());
const versione = (await import('node:crypto')).createHash('sha1').update(file.map((f) => fs.readFileSync(path.join(DIST, f))).join('')).digest('hex').slice(0, 12);
fs.writeFileSync(path.join(DIST, 'sw.js'), fs.readFileSync(path.join(QUI, 'src/sw.js'), 'utf8').replace('__VERSIONE__', versione).replace('__FILE__', JSON.stringify(['./', ...file])));
console.log(`web app pronta in ${path.relative(process.cwd(), DIST)} (versione ${versione})`);
