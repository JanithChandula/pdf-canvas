#!/usr/bin/env bash
# Build the Chrome Web Store upload.
#
# There is no compile step — the extension is plain ES modules with vendored
# libraries — so "building" means: validate, copy only the files that ship
# into a folder OUTSIDE the repo, and zip it.
#
#   ./tools/package.sh
#
# Output: ../pdf-note-taker-build/pdf-note-taker-<version>.zip

set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
VERSION=$(node -p "require('./manifest.json').version")
OUT="$ROOT/../pdf-note-taker-build"
DIR="$OUT/pdf-note-taker-$VERSION"
ZIP="$OUT/pdf-note-taker-$VERSION.zip"

echo "── validating ─────────────────────────────────────────"
node tools/make-locales.mjs --check >/dev/null || {
  echo "✗ locales out of sync — run: node tools/make-locales.mjs"; exit 1; }
echo "✓ locales"
node tools/check-font-coverage.mjs >/dev/null || {
  echo "✗ export fonts do not cover the declared ranges"; exit 1; }
echo "✓ font coverage"
for f in background.js viewer/*.js; do
  node --check "$f" >/dev/null || { echo "✗ syntax: $f"; exit 1; }
done
echo "✓ javascript parses"

echo
echo "── packaging v$VERSION ────────────────────────────────"
rm -rf "$DIR" "$ZIP"
mkdir -p "$DIR"
# Named exclusions, not a wildcard: a new stray top-level folder (Images/ was
# 20 MB of store screenshots) must never silently end up in the upload.
rsync -a \
  --exclude='.git/' --exclude='.gitignore' --exclude='.claude/' \
  --exclude='tools/' --exclude='store/' --exclude='Images/' \
  --exclude='README.md' --exclude='node_modules/' \
  --exclude='.DS_Store' --exclude='*.log' \
  ./ "$DIR/"
find "$DIR" -name '.DS_Store' -delete
( cd "$DIR" && zip -qr "$ZIP" . -x '.*' )

echo
echo "── verifying the zip ──────────────────────────────────"
# Listed once into a variable: `unzip | grep -q` exits early, SIGPIPEs unzip,
# and `set -o pipefail` then reports the whole pipeline as failed.
LISTING=$(unzip -l "$ZIP")

grep -Eq ' manifest.json$' <<<"$LISTING" \
  || { echo "✗ manifest.json not at the zip root"; exit 1; }
echo "✓ manifest.json at the zip root"

LOCALES=$(grep -c '_locales/.*/messages.json' <<<"$LISTING" || true)
[ "$LOCALES" -ge 1 ] \
  || { echo "✗ _locales missing: upload fails to resolve __MSG_appDesc__"; exit 1; }
echo "✓ _locales present ($LOCALES files) — required by default_locale"

if grep -Eqi 'tools/|store/|Images/|\.git|README|DS_Store' <<<"$LISTING"; then
  echo "✗ development files leaked into the zip"; exit 1
fi
echo "✓ no development files"

echo
echo "$ZIP"
du -h "$ZIP" | cut -f1 | xargs echo "size:"
unzip -l "$ZIP" | tail -1 | awk '{print "files: " $2}'
