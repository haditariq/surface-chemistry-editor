#!/usr/bin/env bash
# Builds the editor and packs it as release/surface-chemistry-editor-standalone-<version>.zip
# containing a standalone/ folder that a host serves as-is and loads in an <iframe>.
# Usage: scripts/release.sh            (version from package.json)
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

version="$(node -p "require('./package.json').version")"
name="surface-chemistry-editor-standalone-${version}"
out="release"

SSC_CHANNEL=production npm run build

rm -rf "$out/standalone"
mkdir -p "$out"
cp -R dist "$out/standalone"
# The shapes are AGPL-licensed (see NOTICE), so the licence texts travel with the files.
for notice in LICENSE NOTICE LICENSE-AGPL-3.0.txt; do
  if [ ! -f "$notice" ]; then
    echo "release: missing $notice" >&2
    exit 1
  fi
  cp "$notice" "$out/standalone/"
done

# The editor needs its index page, the bundled assets, the catalog and every shape image.
for required in index.html catalog/surfaceChemistryShapes.json polymerShapes/basic polymerShapes/semantic LICENSE NOTICE LICENSE-AGPL-3.0.txt; do
  if [ ! -e "$out/standalone/$required" ]; then
    echo "release: missing standalone/$required" >&2
    exit 1
  fi
done

rm -f "$out/$name.zip"
# Python's zipfile is used because a zip binary is not installed everywhere.
(cd "$out" && python3 -m zipfile -c "$name.zip" standalone/)
rm -rf "$out/standalone"

size="$(du -h "$out/$name.zip" | cut -f1)"
if command -v sha256sum >/dev/null; then
  sum="$(sha256sum "$out/$name.zip" | cut -d' ' -f1)"
else
  sum="$(shasum -a 256 "$out/$name.zip" | cut -d' ' -f1)"
fi
echo "release: $out/$name.zip ($size)"
echo "sha256:  $sum"
