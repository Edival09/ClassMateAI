#!/bin/zsh
# Crea dist.noindex/ClassMate.dmg: app autonoma + collegamento ad Applicazioni + istruzioni.
set -e
cd "$(dirname "$0")/.."
./scripts/build-app.sh release
OUT="dist.noindex"; STAGE="$OUT/stage"; DMG="$OUT/ClassMate.dmg"
rm -rf "$OUT"; mkdir -p "$STAGE"
cp -R build.noindex/ClassMate.app "$STAGE/ClassMate.app"
ln -s /Applications "$STAGE/Applicazioni"
cat > "$STAGE/Leggimi.txt" <<'TXT'
ClassMate: installazione

1. Trascina ClassMate nella cartella Applicazioni.
2. Se macOS dice che l'app non si può aprire (non è firmata da uno sviluppatore Apple), apri Terminale e incolla:

   xattr -dr com.apple.quarantine /Applications/ClassMate.app

   Poi apri ClassMate. In alternativa: clic destro sull'app > Apri > Apri.
3. Al primo avvio ClassMate mostra la configurazione guidata: Claude Code, account Claude,
   browser per DidUP, accesso a DidUP (SPID/CIE, lo fai tu) e, se vuoi, la dettatura vocale.

Requisiti: Mac con chip Apple (M1 o successivi), macOS 15 o più recente.
I dati restano sul Mac, nella cartella ~/.classmate-ai.
TXT
hdiutil create -volname "ClassMate" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null
rm -rf "$STAGE"
echo "Creato: $PWD/$DMG ($(du -h "$DMG" | cut -f1))"
