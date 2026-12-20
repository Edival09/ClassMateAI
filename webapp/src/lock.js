// Nel browser c'e' un solo "processo": basta mettere in fila le operazioni.
let fila = Promise.resolve();
const inFila = (fn) => { const p = fila.then(fn, fn); fila = p.catch(() => {}); return p; };
export const withFileLock = (_nome, fn) => inFila(fn);
export const withSyncLock = (fn) => inFila(fn);
let filaRinnovo = Promise.resolve();
export const withRinnovoLock = (fn) => { const p = filaRinnovo.then(fn, fn); filaRinnovo = p.catch(() => {}); return p; };
