#!/usr/bin/env bash
# Builds the public demo into site/: the demo page at the root and the editor build in site/editor/.
# Any static host can serve site/; nothing publishes it automatically.
# Usage: scripts/build-site.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

SSC_CHANNEL=production npm run build

rm -rf site
mkdir -p site
cp -R demo/. site/
cp -R dist site/editor
# Pages would otherwise run the files through Jekyll and drop folders that start with "_".
touch site/.nojekyll

echo "site: $(find site -type f | wc -l | tr -d ' ') files in site/"
