// Nel browser non si avviano programmi: chi lo chiede riceve un errore (il codice di ClassMate lo gestisce gia').
const no = () => { throw new Error('non disponibile nel browser'); };
export const execFileSync = no, execFile = no, spawn = no, spawnSync = no;
export default { execFileSync, execFile, spawn, spawnSync };
