// node:fs nel browser: un piccolo disco in memoria (i file scaricati durante la visita). Si svuota ricaricando la pagina.
import { Buffer } from 'buffer';
const file = new Map(), cartelle = new Set(['/']);
const norm = (p) => String(p).replace(/\/+/g, '/').replace(/\/$/, '') || '/';
const errore = (codice, p) => Object.assign(new Error(`${codice}: ${p}`), { code: codice });
export const existsSync = (p) => file.has(norm(p)) || cartelle.has(norm(p));
export const mkdirSync = (p) => { let s = ''; for (const x of norm(p).split('/').filter(Boolean)) cartelle.add((s += '/' + x)); };
export const chmodSync = () => {};
export function writeFileSync(p, dati, o = {}) {
  p = norm(p);
  if ((o.flag === 'wx' || o === 'wx') && file.has(p)) throw errore('EEXIST', p);
  file.set(p, typeof dati === 'string' ? Buffer.from(dati, 'utf8') : Buffer.from(dati));
}
export const appendFileSync = (p, d) => writeFileSync(p, Buffer.concat([file.get(norm(p)) ?? Buffer.alloc(0), Buffer.from(String(d))]));
export function readFileSync(p, enc) {
  const b = file.get(norm(p));
  if (!b) throw errore('ENOENT', p);
  return enc ? b.toString(typeof enc === 'string' ? enc : enc.encoding) : b;
}
export const statSync = (p) => {
  p = norm(p);
  if (file.has(p)) return { isFile: () => true, isDirectory: () => false, size: file.get(p).length, mtimeMs: Date.now() };
  if (cartelle.has(p)) return { isFile: () => false, isDirectory: () => true, size: 0, mtimeMs: Date.now() };
  throw errore('ENOENT', p);
};
export const readdirSync = (p) => { const d = norm(p) + '/'; return [...new Set([...file.keys(), ...cartelle].filter((x) => x.startsWith(d)).map((x) => x.slice(d.length).split('/')[0]))]; };
export const unlinkSync = (p) => { file.delete(norm(p)); };
export const rmSync = (p) => { p = norm(p); for (const k of [...file.keys()]) if (k === p || k.startsWith(p + '/')) file.delete(k); };
export const createReadStream = () => { throw new Error('non disponibile nel browser'); };
export default { existsSync, mkdirSync, chmodSync, writeFileSync, appendFileSync, readFileSync, statSync, readdirSync, unlinkSync, rmSync, createReadStream };
