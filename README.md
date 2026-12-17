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
