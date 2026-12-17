#!/bin/zsh
# Compila ClassMate e crea build.noindex/ClassMate.app autonoma (codice, Node, whisper inclusi; firma ad-hoc, solo Apple silicon).
# Come OmniConverter: bastano i Command Line Tools, niente Xcode. «.noindex» = Spotlight ignora le copie di prova.
#   scripts/build-app.sh                 # build release
#   scripts/build-app.sh release --install   # copia anche in /Applications
set -e
SCRIPT_DIR="${0:A:h}"
cd "$SCRIPT_DIR/.."
CONFIG="${1:-release}"; APP="build.noindex/ClassMate.app"; VERSION="0.1"

echo "→ Compilazione ($CONFIG)…"
swift build -c "$CONFIG" 2>&1 | tr '\r' '\n' | grep -vE "search path|^\[[0-9]+ / [0-9]+\]|^$" || true
BIN="$(swift build -c "$CONFIG" --show-bin-path)/ClassMate"
[[ -x "$BIN" ]] || { echo "Eseguibile non trovato: $BIN"; exit 1; }

if [[ ! -f Resources/AppIcon.icns ]]; then
  echo "→ Icona"
  T="$(mktemp -d)"; mkdir "$T/AppIcon.iconset"
  swift scripts/make-icon.swift "$T/icon.png"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$T/icon.png" --out "$T/AppIcon.iconset/icon_${s}x${s}.png" >/dev/null
    sips -z $((s*2)) $((s*2)) "$T/icon.png" --out "$T/AppIcon.iconset/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$T/AppIcon.iconset" -o Resources/AppIcon.icns; rm -rf "$T"
fi

echo "→ Pacchetto $APP"
rm -rf "$APP"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/ClassMate"; cp Resources/AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>app.classmate.ClassMate</string>
  <key>CFBundleName</key><string>ClassMate</string>
  <key>CFBundleDisplayName</key><string>ClassMate</string>
  <key>CFBundleExecutable</key><string>ClassMate</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundleDevelopmentRegion</key><string>it</string>
  <key>CFBundleLocalizations</key><array><string>it</string></array>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
  <key>LSRequiresNativeExecution</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.education</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSMicrophoneUsageDescription</key><string>Serve per dettare le domande a Claude.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Serve per dettare le domande a Claude.</string>
  <key>NSHumanReadableCopyright</key><string>Dati scolastici elaborati solo su questo Mac.</string>
</dict></plist>
PLIST
"$SCRIPT_DIR/bundle-extra.sh" "$APP"
echo "→ Firma ad-hoc"; codesign --force --deep --sign - "$APP"
if [[ "$2" == "--install" ]]; then
  rm -rf /Applications/ClassMate.app; cp -R "$APP" /Applications/ClassMate.app; echo "Installata in /Applications/ClassMate.app"
fi
echo "Fatto: $APP"
