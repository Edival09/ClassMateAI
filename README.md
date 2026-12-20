# ClassMate

Diario scolastico personale: legge DidUP Famiglia (accesso SPID/CIE fatto dall'utente), tiene un archivio locale
e usa Claude Code (abbonamento, nessun costo API) per leggere le circolari e riscrivere i testi dei docenti.

- **App Mac**: `/Applications/ClassMate.app` (ricompilare: `mac/scripts/build-app.sh release --install`).
- **Interfaccia web**: `node src/web.mjs` oppure `bin/classmate-app` (http://localhost:4747, solo da questo Mac).
- **Chat da terminale**: `bin/classmate` (collegare a `~/.local/bin`). **Claude Desktop**: server MCP `src/mcp.mjs`.
- **Login SPID/CIE**: dall'app ("Rifai il login") o `npm run login`. Poi l'accesso si rinnova da solo con il token di rinnovo (nel Portachiavi). **Sincronizzazione**: `npm run sync`. **Test**: `npm test`.
- Dati personali: `~/.classmate-ai/` (archivio SQLite, PDF scaricati, profilo browser). Mai dentro il progetto.
- Orario: si imposta dall'app (pagina **Orari** › Modifica orario), salvato nell'archivio.

## Dettatura (opzionale, migliore)
Trascrizione locale con Whisper: `brew install whisper-cpp` e il modello `ggml-large-v3-turbo-q5_0.bin`
(da huggingface.co/ggerganov/whisper.cpp, ~574 MB) in `~/.classmate-ai/modelli/`. Senza, il microfono usa la
dettatura di macOS (app) o del browser. L'audio non lascia mai il Mac e non resta su disco.

## Installare su un altro Mac (DMG)

```bash
mac/scripts/make-dmg.sh      # crea mac/dist.noindex/ClassMate.dmg (circa 72 MB, solo Apple silicon)
```

L'app contiene codice, Node (arm64), `pdftesto` (PDFKit) e `whisper-cli`: non serve Homebrew. Al primo avvio la
schermata **Configurazione** guida: Claude Code (installer ufficiale), account Claude, browser per DidUP (usa Chrome, Edge,
Brave, Arc… se presenti, altrimenti scarica Chromium), accesso a DidUP (lo fai tu) e, facoltativo, il modello vocale
(574 MB, verificato con SHA-256). L'app non è notarizzata: se macOS la blocca, `xattr -dr com.apple.quarantine /Applications/ClassMate.app`.

## Web app (ramo `dev`, sperimentale)

La stessa interfaccia, senza Mac: gira tutta nel browser (iPhone, Android, computer) e si può pubblicare su GitHub Pages.
Si costruisce con `npm run webapp` (risultato in `webapp/dist`); `npm run webapp:prova` la apre su http://localhost:8080.
Il workflow `.github/workflows/webapp.yml` la pubblica a ogni push su `dev` (serve Pages attivo nelle impostazioni del repo).

- **Nessun server**: i moduli di `src/` (archivio, sync, diario, orario, strumenti della chat) vengono impacchettati per il
  browser con esbuild; `node:sqlite` diventa sql.js (SQLite in WebAssembly) salvato in IndexedDB. Le API di DidUP accettano
  richieste da qualunque sito, quindi la pagina le chiama direttamente. Vedi `webapp/build.mjs` e `webapp/src/`.
- **Accesso**: un sito web non può ricevere il rimando del login SPID/CIE né rinnovare i token (il server dei token risponde
  solo a portaleargo.it). Quindi il login si fa sul sito ufficiale e un **segnalibro "ClassMate"** passa alla web app il token
  di quella scheda (`webapp/src/accesso.js`). Il token dura poco: quando scade si rientra in DidUP ("Ricordami") e si ripreme il
  segnalibro. Tutto resta sul dispositivo.
- **Funzioni IA** (facoltative, interruttore in Configurazione): qualunque servizio compatibile OpenAI con una chiave
  personale, di default Google Gemini (piano gratuito). Riscrivono i compiti e fanno funzionare la chat con gli stessi
  strumenti di `src/tools.mjs`. Spente, l'app funziona lo stesso.
- Non ancora sul web: lettura dei PDF delle circolari, dettatura con Whisper, rinnovo automatico dell'accesso.
