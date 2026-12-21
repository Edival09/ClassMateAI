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
- Da computer il giro completo funziona con un accesso vero (CIE): segnalibro, scaricamento dei dati, link di un allegato.
- Corretti il 21/12: pagine vuote dopo lo scaricamento; modello Gemini ritirato (ora `gemini-flash-lite-latest`, con
  riserve); scheda del segnalibro e scheda IA rifatte in passi. Provate con risposte finte su computer e telefono Android
  simulato; le istruzioni per iPhone non sono provate su un iPhone.
- Su iPhone (21/12, riferito da chi prova): il segnalibro si crea, ma "Apri DidUP" non apriva nessuna scheda. Ora sul
  telefono DidUP si apre nella stessa scheda (provato con un telefono Android simulato, **non ancora su iPhone**).
- **Aperto: su iPhone non funziona** (segnalato il 21/12, causa non accertata). Ipotesi: l'app aggiunta alla schermata Home
  ha memoria separata da Safari, quindi il segnalibro consegna l'accesso alla copia sbagliata. Possibile rimedio: il
  segnalibro mostra un codice e in ClassMate c'è "Incolla accesso". Prima chiedere se la si apre da Safari o dall'icona.
- Da decidere: l'AI predefinita del web è Gemini gratuito. Dai termini di Google (letti il 21/12): servono 18 anni; nel
  SEE i dati non sono usati per migliorare i prodotti anche sul piano gratuito, ma per le app offerte a utenti del SEE
  chiedono i servizi a pagamento.
- Sul web mancano: PDF delle circolari, dettatura Whisper, rinnovo automatico dell'accesso.

## Diario di lavoro
- 17/12: caricata la versione Mac su `main`.
- 20/12: web app e segnalibro su `dev`.
- 21/12: repository pubblico, Pages attivo, primo sito online. Creato questo file.
- 21/12: primo accesso vero da computer; corrette pagine vuote, IA (404) e passi del segnalibro.
- 21/12: su telefono "Apri DidUP" usa la stessa scheda; avviso per l'app dalla schermata Home.
