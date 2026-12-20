// node:path (solo percorsi posix) per il disco in memoria.
const norm = (p) => { const out = []; for (const s of p.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return (p.startsWith('/') ? '/' : '') + out.join('/'); };
export const sep = '/';
export const join = (...p) => norm(p.filter(Boolean).join('/')) || '.';
export const resolve = (...p) => { let r = ''; for (const x of p) r = String(x).startsWith('/') ? x : r + '/' + x; return norm('/' + r) || '/'; };
export const dirname = (p) => { const i = String(p).replace(/\/$/, '').lastIndexOf('/'); return i <= 0 ? (i === 0 ? '/' : '.') : p.slice(0, i); };
export const basename = (p, ext) => { let b = String(p).replace(/\/$/, '').split('/').pop(); if (ext && b.endsWith(ext)) b = b.slice(0, -ext.length); return b; };
export const extname = (p) => { const b = basename(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; };
export default { sep, join, resolve, dirname, basename, extname };
