// Cartella di lavoro di Claude per la chat (~/.classmate-ai/assistente): configurazione dello strumento MCP e istruzioni.
// Si rigenera a ogni avvio, cosi' i percorsi (Node, codice) valgono anche quando l'app viene spostata o aggiornata.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSISTENTE_DIR } from './config.mjs';
import { istruzioni } from './tools.mjs';
import { openDb } from './db.mjs';
import { leggiStudente, descrizione } from './studente.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function preparaAssistente(dir = ASSISTENTE_DIR) {
  let studente = null;
  try { const db = openDb(); try { studente = leggiStudente(db); } finally { db.close(); } } catch { /* archivio ancora vuoto */ }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const scrivi = (nome, testo) => {
    const f = path.join(dir, nome);
    if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== testo) fs.writeFileSync(f, testo, { mode: 0o600 });
  };
  scrivi('.mcp.json', JSON.stringify({ mcpServers: { 'classmate-ai': { command: process.execPath, args: [path.join(ROOT, 'src/mcp.mjs')] } } }, null, 2) + '\n');
  scrivi('CLAUDE.md', `# Assistente scolastico

Sei l'assistente scolastico personale di ${studente ? descrizione(studente) : 'uno studente'}. Rispondi in italiano, breve e diretto.
Usa SOLO gli strumenti del server \`classmate-ai\` per i dati scolastici; non usare altri strumenti e non modificare file.

${istruzioni(studente)}
`);
  return dir;
}
