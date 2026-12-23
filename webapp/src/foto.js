// Orario da una foto, tutto sul dispositivo: il riconoscimento del testo (Tesseract) gira nel browser con file
// serviti da questo stesso sito (cartella ocr/), nessuna immagine esce dal telefono.
import { orarioDaParole, preparaImmagine } from '../../src/orario-foto.mjs';

const BASE = new URL('ocr/', location.href).href;
let caricamento = null;
const libreria = () => (caricamento ??= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = BASE + 'tesseract.min.js';
  s.onload = () => ok(window.Tesseract);
  s.onerror = () => { caricamento = null; no(new Error('Non riesco a scaricare il lettore di testo: controlla la connessione.')); };
  document.head.append(s);
}));

async function immagine(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('Questo file non è un’immagine che riesco ad aprire.'); });
  // lato lungo a 2400 punti: abbastanza per leggere bene caratteri piccoli, non troppo per la memoria del telefono
  const f = 2400 / Math.max(bmp.width, bmp.height);
  const W = Math.round(bmp.width * f), H = Math.round(bmp.height * f);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, W, H); bmp.close?.();
  const p = preparaImmagine(ctx.getImageData(0, 0, W, H));
  ctx.putImageData(new ImageData(p.data, W, H), 0, 0);
  return c;
}

/** file: foto o screenshot; materie e docenti: come in DidUP. avviso(msg): avanzamento da mostrare. */
export async function orarioDaFoto(file, materie, docenti = {}, avviso = () => {}) {
  avviso('Preparo la foto…');
  const tela = await immagine(file);
  avviso('Scarico il lettore di testo (solo la prima volta, circa 6 MB)…');
  const T = await libreria();
  const w = await T.createWorker('ita', 1, {
    workerPath: BASE + 'worker.min.js', corePath: BASE, langPath: BASE, gzip: true,
    logger: (m) => { if (m.status === 'recognizing text') avviso(`Leggo l’orario… ${Math.round(m.progress * 100)}%`); },
  });
  try {
    await w.setParameters({ tessedit_pageseg_mode: '11' });   // testo sparso: caselle di una tabella
    const { data } = await w.recognize(tela, {}, { blocks: true });
    const words = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).map((x) => ({ text: x.text, ...x.bbox }));
    return orarioDaParole(words, materie, docenti);
  } finally { await w.terminate(); }
}
