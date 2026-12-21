# ClassMate — appunti condivisi

Questo file tiene allineate le chat (e le persone) che lavorano al progetto. **Leggilo all'inizio** e, a fine lavoro,
aggiorna "Stato" e aggiungi una riga al "Diario di lavoro". Rispondi e scrivi in italiano.

Il repository è **pubblico**: niente nomi, scuola, dati scolastici, token o chiavi (nemmeno nei test).

## Cos'è
Diario scolastico personale che legge DidUP Famiglia e tiene tutto sul dispositivo dell'utente.

- `src/` — logica comune: archivio SQLite, sincronizzazione, diario, orario, strumenti della chat (`tools.mjs`).
- `web/index.html` — interfaccia (un solo file), usata sia dal Mac sia dal web.
- `mac/` — app Mac (SwiftUI + WKWebView) che avvia `src/web.mjs`. AI: Claude Code con l'account dell'utente.
- `webapp/` — versione solo browser (solo ramo `dev`): esbuild + sql.js + IndexedDB, nessun server.

## Comandi
- `npm ci` poi `npm test` (deve passare tutto).
- `npm run webapp` (in `webapp/dist`) e `npm run webapp:prova` (http://localhost:8080).
- Mac: `mac/scripts/make-dmg.sh` crea app e DMG.

## Rami e pubblicazione
- `main`: versione Mac di partenza. `dev`: web app. Non unire `dev` in `main` senza l'ok del proprietario del repo.
- Ogni push su `dev` pubblica da solo il sito: https://edival09.github.io/ClassMateAI/
- Prima di lavorare fai `git pull`; due chat non modificano insieme lo stesso ramo.

## Regole
- SPID/CIE e password li inserisce **sempre l'utente, a mano**. Mai in file, log o test.
- Il token di DidUP non va stampato né salvato nel repository.
- Solo funzioni vere e provate: se una cosa non è verificata, scrivilo.

## Stato (21/12/2026)
- Sito online: verificato il caricamento in un browser che simula un iPhone. Accesso vero a DidUP **non ancora riuscito**.
- **Aperto: su iPhone non funziona** (segnalato il 21/12, causa non accertata). Ipotesi: l'app aggiunta alla schermata Home
  ha memoria separata da Safari, quindi il segnalibro consegna l'accesso alla copia sbagliata. Possibile rimedio: il
  segnalibro mostra un codice e in ClassMate c'è "Incolla accesso". Prima chiedere se la si apre da Safari o dall'icona.
- Da decidere: l'AI predefinita del web è Gemini gratuito, che può usare i dati per migliorare i prodotti Google.
- Sul web mancano: PDF delle circolari, dettatura Whisper, rinnovo automatico dell'accesso.

## Diario di lavoro
- 17/12: caricata la versione Mac su `main`.
- 20/12: web app e segnalibro su `dev`.
- 21/12: repository pubblico, Pages attivo, primo sito online. Creato questo file.
