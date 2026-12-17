// Nomi delle materie come li vuole l'utente: "Scienze naturali, chimiche e biologiche" e "Chimica" sono la
// stessa materia (stessa docente) e si chiamano ovunque "Chimica / Biologia".
export function nomeBreve(m) {
  const s = String(m ?? '').replace(/ - Liceo$/i, '').trim();
  if (/^(e\.?\s?c\.?|ed\.? civica|educ\.? civica)$/i.test(s)) return 'Educazione civica';
  return /scienze naturali|chimic|biolog/i.test(s) ? 'Chimica / Biologia' : s;
}

/** Sigle scritte dai docenti, per esteso ("Verifica di EC" -> "Verifica di Educazione civica"). */
export function espandiSigle(t) {
  return t == null ? t : String(t).replace(/\bE\.?C\.?(?![\w.])/g, 'Educazione civica');
}
