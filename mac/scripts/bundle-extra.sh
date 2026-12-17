#!/bin/zsh
# Aggiunge al pacchetto dell'app tutto cio' che serve per funzionare su un altro Mac Apple silicon senza Homebrew:
# codice di ClassMate, Node (solo arm64), pdftesto (PDFKit) e whisper-cli con le sue librerie.
# Uso: bundle-extra.sh <ClassMate.app>
set -e
APP="$1"; R="$APP/Contents/Resources"; MAC="$(cd "$(dirname "$0")/.." && pwd)"; ROOT="$(cd "$MAC/.." && pwd)"
mkdir -p "$R/app" "$R/bin" "$R/whisper"

echo "→ Codice di ClassMate"
rsync -a --delete --exclude '*.md' --exclude '.cache' "$ROOT/src" "$ROOT/web" "$ROOT/package.json" "$ROOT/package-lock.json" "$ROOT/node_modules" "$R/app/"

echo "→ Node (arm64)"
NODE="${NODE_BIN:-$(command -v node)}"
lipo -thin arm64 "$NODE" -output "$R/bin/node" 2>/dev/null || cp "$NODE" "$R/bin/node"
codesign --remove-signature "$R/bin/node" 2>/dev/null || true

echo "→ pdftesto"
swiftc -O "$MAC/tools/pdftesto.swift" -o "$R/bin/pdftesto"

echo "→ whisper-cli e librerie"
WBIN="$(readlink -f "$(command -v whisper-cli)")"; WLIB="$(dirname "$WBIN")/../lib"
GG="$(brew --prefix ggml)"; OMP="$(brew --prefix libomp)/lib/libomp.dylib"
cp -L "$WBIN" "$R/whisper/whisper-cli"
cp -L "$WLIB/libwhisper.1.dylib" "$GG/lib/libggml.0.dylib" "$GG/lib/libggml-base.0.dylib" "$OMP" "$R/whisper/"
cp -L "$GG"/libexec/*.so "$R/whisper/"
chmod -R u+w "$R/whisper"
# tutti i riferimenti a Homebrew diventano relativi alla cartella stessa
for f in "$R"/whisper/*; do
  [[ "$(file -b "$f")" == *Mach-O* ]] || continue
  for dep in $(otool -L "$f" | awk 'NR>1{print $1}' | grep -E '^(/opt/homebrew|@rpath/lib(whisper|ggml|omp))' || true); do
    install_name_tool -change "$dep" "@loader_path/$(basename "$dep")" "$f"
  done
  install_name_tool -id "@loader_path/$(basename "$f")" "$f" 2>/dev/null || true
  install_name_tool -add_rpath @loader_path "$f" 2>/dev/null || true
done
if otool -L "$R"/whisper/* 2>/dev/null | grep -q /opt/homebrew; then echo "ERRORE: restano riferimenti a Homebrew"; otool -L "$R"/whisper/* | grep /opt/homebrew; exit 1; fi

echo "→ Firma dei programmi inclusi"
find "$R" -type f | while read -r f; do
  [[ "$(file -b "$f")" == *Mach-O* ]] && codesign --force --sign - "$f" >/dev/null 2>&1
done
echo "Dimensione risorse: $(du -sh "$R" | cut -f1)"
