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

## Stato (24/12/2026)
- Da computer il giro completo funziona con un accesso vero (CIE): segnalibro, scaricamento dei dati, link di un allegato.
- Corretti il 21/12: pagine vuote dopo lo scaricamento; modello Gemini ritirato (ora `gemini-flash-lite-latest`, con
  riserve); scheda del segnalibro e scheda IA rifatte in passi. Provate con risposte finte su computer e telefono Android
  simulato; le istruzioni per iPhone non sono provate su un iPhone.
- Su iPhone (21/12, riferito da chi prova): il segnalibro si crea, ma "Apri DidUP" non apriva nessuna scheda. Ora sul
  telefono DidUP si apre nella stessa scheda (provato con un telefono Android simulato, **non ancora su iPhone**).
- **Su iPhone il collegamento funziona in Safari** (riferito da chi prova il 21/12). A schermo intero dalla schermata Home
  no: non ci sono i segnalibri e i dati sono separati. Indicazione in app: aggiungere l'icona spegnendo "Apri come app
  web" (iOS 26), così apre Safari. **Non ancora provata su iPhone.**
- Accesso permanente: dalla sola pagina web non si può. `auth.portaleargo.it/oauth2/token` non dà intestazioni CORS al
  nostro indirizzo nella risposta vera (provato con un token inventato), quindi il rinnovo non è leggibile. Servirebbe
  un programma esterno (app nativa o Comandi Rapidi), con un token permanente sul telefono: non fatto.
- Dal 21/12: colori e docente per materia (salvati sul dispositivo), Configurazione raggiungibile anche dal telefono.
- Dal 23/12, orario: senza un orario salvato l'editor parte da quello **ricavato dalle lezioni firmate** (ultime 8
  settimane, per ogni giorno e ora vince la materia piu' frequente; `orarioDaRegistro` in `src/orario.mjs`). Sul web
  c'e' anche "Da una foto": lettura del testo nel browser (Tesseract, file serviti dal sito in `ocr/`, nessuna immagine
  esce dal telefono) e riconoscimento delle materie di DidUP (`src/orario-foto.mjs`). Nel dubbio lascia la casella vuota.
  Provato con 4 orari di prova generati al computer (30/30; foto storta e sfocata 26/30, nessuna ora sbagliata):
  **non ancora con la foto di un orario vero**; orari scritti a mano quasi certamente non funzionano.
- Dal 23/12 le istruzioni del segnalibro cambiano col browser: Chrome/Edge/Brave/Opera su Android, Samsung Internet
  (**non provato**), Firefox per Android (avviso: spesso non esegue i segnalibri, limite noto di Firefox), iPhone con un
  browser diverso da Safari (rimanda a Safari). Provate solo simulando i browser.
- 24/12, telefono (provato solo su telefoni simulati da 320 e 360 punti, tema chiaro e scuro, con uno script che cerca
  testi fuori schermo, tagliati, troppo piccoli e tocchi piccoli): filtri del Diario su una riga propria (prima il "+"
  li copriva), nomi lunghi delle materie su una riga con i puntini, nomi di file lunghi che vanno a capo (prima la
  pagina Allegati scorreva di lato), tema "Scuro" e colori di nuovo visibili in Configurazione, grafici leggibili,
  collegamenti "Tutte →" piu' facili da toccare, finestre (aggiungi al diario, colori e docenti) con i pulsanti in
  fondo puliti, riquadri vuoti della Home piu' bassi. "Sistema con l'AI" non compare piu' con l'IA spenta (falliva).
- Da fare: su telefono le pagine sono ancora lunghe da scorrere (segnalato il 21/12; la Home e' un po' piu' corta).
- Da fare: più/meno dei voti mostrati al contrario, note disciplinari e giustificazioni non mostrate (segnalato il 22/12;
  le assenze sono tolte di proposito dall'archivio in `src/db.mjs`).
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
- 21/12: corretto il pulsante dell'orario coperto dalla barra; colori e docenti; icona sulla Home che apre Safari.
- 23/12: orario ricavato dal registro e da una foto; istruzioni del segnalibro per ogni browser.
- 23/12: easter egg (neve, petali, bolle) corretti sul telefono e rimpiccioliti; provati su iPhone simulato.
- 24/12: Valutazioni: vista per data (dalle più recenti o dalle più vecchie) accanto a quella per materia; la scelta si ricorda.
- 24/12: interfaccia del telefono rivista su schermi piccoli (vedi Stato).
