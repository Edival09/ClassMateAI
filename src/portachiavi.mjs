// Il token di rinnovo permette di entrare nel registro senza SPID/CIE: sta nel Portachiavi di macOS, non in file.
import { execFileSync } from 'node:child_process';

const SERVIZIO = process.env.CLASSMATE_HOME ? `ClassMate AI ${process.env.CLASSMATE_HOME}` : 'ClassMate AI';
const ACCOUNT = 'didup-refresh-token';
const security = (args, input) => execFileSync('/usr/bin/security', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });

export const portachiavi = {
  leggi() {
    try { return security(['find-generic-password', '-s', SERVIZIO, '-a', ACCOUNT, '-w']).trim() || null; }
    catch (e) { if (e.status === 44) return null; throw new Error('Portachiavi non leggibile.'); }   // 44 = voce assente
  },
  salva(token) {
    if (!/^[A-Za-z0-9._~+/=-]+$/.test(token)) throw new Error('Token di rinnovo in un formato inatteso.');
    // via stdin, cosi' il token non compare nell'elenco dei processi
    security(['-i'], `add-generic-password -U -s "${SERVIZIO}" -a "${ACCOUNT}" -w "${token}"\n`);
    if (this.leggi() !== token) throw new Error('Salvataggio nel Portachiavi non riuscito.');
  },
  cancella() {
    try { security(['delete-generic-password', '-s', SERVIZIO, '-a', ACCOUNT]); } catch { /* gia' assente */ }
  },
};
