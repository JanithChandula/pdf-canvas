#!/usr/bin/env bash
# Build the Chrome Web Store upload.
#
# There is no compile step — the extension is plain ES modules with vendored
# libraries — so "building" means: validate, copy only the files that ship
# into a folder OUTSIDE the repo, and zip it.
#
#   ./tools/package.sh            Chrome + Edge
#   ./tools/package.sh --opera    Opera
#
# The --opera build is the SAME code with its pdf.js assets packaged
# differently. Opera's uploader validates by FILE EXTENSION, not content
# ("Invalid type on file: ..."), and rejects all three extensions pdf.js uses
# for its on-demand assets: .bcmap, .pfb and .icc. (.wasm is fine — the
# validator walked past all four WASM decoders to flag the .pfb after them.)
#
# Dropping them is not equally cheap:
#
#   libs/cmaps/*.bcmap         NOT droppable. A CJK PDF using a predefined
#                              CMap with a non-embedded font renders as a
#                              COMPLETELY BLANK page — measured: 0 ink pixels,
#                              no text, and no error.
#   libs/standard_fonts/*.pfb  Times and Courier are unaffected (system faces
#                              substitute); only Symbol and ZapfDingbats change.
#   libs/iccs/*.icc            DeviceCMYK approximation instead of the profile;
#                              measured magenta #ea028c -> #fb3199.
#
# So the Opera package carries the CMaps and standard fonts base64-encoded in
# libs/bundles/*.json and feeds them to pdf.js through a BinaryDataFactory
# (viewer/asset-bundle.js), selected by viewer/build-config.js. Rendering is
# then PIXEL-IDENTICAL to the Chrome build on everything except DeviceCMYK:
# using a factory forces pdf.js to fetch assets off-worker, which hard-disables
# QCMS and therefore ICC colour management. That one loss is unavoidable, and
# Opera was already paying it, so it is confined to the store that forces it.
#
# Still one branch and one codebase: only the packaging differs.
#
# Output: ../pdf-note-taker-build/pdf-note-taker-<version>[-opera].zip

set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
VERSION=$(node -p "require('./manifest.json').version")
OUT="$ROOT/../pdf-note-taker-build"

TARGET="chrome"
SUFFIX=""
ASSET_MODE="files"
# Chrome and Edge take the loose assets; the JSON bundles are dead weight there.
ASSET_EXCLUDE=(--exclude='libs/bundles/')
if [ "${1:-}" = "--opera" ]; then
  TARGET="opera"
  SUFFIX="-opera"
  ASSET_MODE="bundle"
  # By extension, not by directory: libs/cmaps/LICENSE and the two font
  # licences beside the .pfb files must keep shipping as readable files.
  ASSET_EXCLUDE=(--exclude='*.bcmap' --exclude='*.pfb'
                 --exclude='libs/standard_fonts/*.ttf' --exclude='libs/iccs/')
fi
DIR="$OUT/pdf-note-taker-$VERSION$SUFFIX"
ZIP="$OUT/pdf-note-taker-$VERSION$SUFFIX.zip"

echo "── validating ─────────────────────────────────────────"
node tools/make-locales.mjs --check >/dev/null || {
  echo "✗ locales out of sync — run: node tools/make-locales.mjs"; exit 1; }
echo "✓ locales"
node tools/check-font-coverage.mjs >/dev/null || {
  echo "✗ export fonts do not cover the declared ranges"; exit 1; }
echo "✓ font coverage"
# Derived data, gitignored: always rebuilt here so it can never go stale
# against libs/cmaps and libs/standard_fonts.
node tools/make-asset-bundles.mjs >/dev/null || {
  echo "✗ could not build libs/bundles from libs/"; exit 1; }
echo "✓ asset bundles rebuilt from libs/"
for f in background.js viewer/*.js video/*.js; do
  node --check "$f" >/dev/null || { echo "✗ syntax: $f"; exit 1; }
done
echo "✓ javascript parses"
node --test tools/background-startup.test.cjs >/dev/null || {
  echo "✗ background dependency chain failed to start"; exit 1; }
echo "✓ background dependency chain starts"

# Cross-store manifest rules. Chrome allows a 75-char name and Chrome-only
# keys; Edge and Opera cap the name at 45 and Opera rejects the extra keys.
# One package ships to all three, so the strictest store sets the rules.
node -e '
  const m = require("./manifest.json");
  const bad = [];
  if (m.name.length > 45)
    bad.push(`name is ${m.name.length} chars; Edge and Opera cap it at 45`);
  const nonAscii = [...m.name].filter((c) => c.codePointAt(0) > 127);
  if (nonAscii.length)
    bad.push(`name has non-ASCII (${nonAscii.join(" ")}); validators differ on it`);
  for (const k of ["minimum_chrome_version", "update_url", "key"])
    if (k in m) bad.push(`${k} is Chrome-only and trips Opera validation`);
  if (bad.length) { bad.forEach((b) => console.error("  ✗ " + b)); process.exit(1); }
' || { echo "✗ manifest would be rejected by Edge/Opera"; exit 1; }
echo "✓ manifest passes Chrome + Edge + Opera rules"

echo
echo "── packaging v$VERSION for $TARGET ─────────────────────"
rm -rf "$DIR" "$ZIP"
mkdir -p "$DIR"
# Named exclusions, not a wildcard: a new stray top-level folder (Images/ was
# 20 MB of store screenshots) must never silently end up in the upload.
rsync -a \
  --exclude='.git/' --exclude='.gitignore' --exclude='.claude/' \
  --exclude='tools/' --exclude='store/' --exclude='Images/' --exclude='supabase/' --exclude='integrations/' --exclude='.env*' \
  --exclude='README.md' --exclude='node_modules/' \
  --exclude='.DS_Store' --exclude='*.log' --exclude='crash_data.txt' \
  "${ASSET_EXCLUDE[@]+"${ASSET_EXCLUDE[@]}"}" \
  ./ "$DIR/"
find "$DIR" -name '.DS_Store' -delete
# Stamp the asset mode into the copy, never into the working tree.
sed -i '' "s/^export const ASSET_MODE = .*/export const ASSET_MODE = '$ASSET_MODE';/" \
  "$DIR/viewer/build-config.js"
# A local testing entitlement must NEVER be distributed to store users.
sed -i '' 's/SIDEPDF_PRO_TEST_MODE = true/SIDEPDF_PRO_TEST_MODE = false/' "$DIR/video/dev-config.js"
sed -i '' 's/SIDEPDF_PRO_TEST_CONTROLS = true/SIDEPDF_PRO_TEST_CONTROLS = false/' "$DIR/video/dev-config.js"
grep -q 'SIDEPDF_PRO_TEST_CONTROLS = false;' "$DIR/video/dev-config.js" \
  || { echo "✗ Local testing controls were not disabled"; exit 1; }
grep -q 'SIDEPDF_PRO_TEST_MODE = false;' "$DIR/video/dev-config.js" \
  || { echo "✗ Pro testing unlock was not disabled"; exit 1; }
grep -q "ASSET_MODE = '$ASSET_MODE';" "$DIR/viewer/build-config.js" \
  || { echo "✗ could not stamp ASSET_MODE=$ASSET_MODE"; exit 1; }
( cd "$DIR" && zip -qr "$ZIP" . -x '.*' )

echo
echo "── verifying the zip ──────────────────────────────────"
# Listed once into a variable: `unzip | grep -q` exits early, SIGPIPEs unzip,
# and `set -o pipefail` then reports the whole pipeline as failed.
LISTING=$(unzip -l "$ZIP")

grep -Eq ' manifest.json$' <<<"$LISTING" \
  || { echo "✗ manifest.json not at the zip root"; exit 1; }
echo "✓ manifest.json at the zip root"

for SCRIPT in notebooks dev-config pro-access auth-config upgrade-attribution video-links auth purchase-polling pricing-page pricing-checkout slide-scan-background background; do
  grep -q "video/$SCRIPT.js\$" <<<"$LISTING" \
    || { echo "✗ background dependency missing from ZIP: video/$SCRIPT.js"; exit 1; }
done
echo "✓ all background dependencies present in ZIP"

PRO_CONFIG=$(unzip -p "$ZIP" video/dev-config.js)
grep -q 'SIDEPDF_PRO_TEST_CONTROLS = false;' <<<"$PRO_CONFIG" \
  || { echo "✗ release ZIP contains local testing controls"; exit 1; }
grep -q 'SIDEPDF_PRO_TEST_MODE = false;' <<<"$PRO_CONFIG" \
  || { echo "✗ release ZIP contains a Pro testing unlock"; exit 1; }
echo "✓ local Pro testing disabled in release ZIP"

LOCALES=$(grep -c '_locales/.*/messages.json' <<<"$LISTING" || true)
[ "$LOCALES" -ge 1 ] \
  || { echo "✗ _locales missing: upload fails to resolve __MSG_appDesc__"; exit 1; }
echo "✓ _locales present ($LOCALES files) — required by default_locale"

if grep -Eqi 'tools/|store/|Images/|supabase/|integrations/|\.env|\.git|README|DS_Store' <<<"$LISTING"; then
  echo "✗ development files leaked into the zip"; exit 1
fi
echo "✓ no development files"

# Opera rejects .bcmap/.pfb/.icc by extension; Chrome and Edge want the loose
# files, which render better (ICC) and cost 2.5 MB less than the bundles.
BAD=$(grep -Ec '\.(icc|pfb|bcmap)$' <<<"$LISTING" || true)
if [ "$TARGET" = "opera" ]; then
  [ "$BAD" -eq 0 ] \
    || { echo "✗ $BAD file(s) with an extension Opera rejects"; exit 1; }
  echo "✓ no .bcmap / .pfb / .icc — every extension shipped is one Opera accepts"
  for B in cmaps standard-fonts; do
    grep -q "libs/bundles/$B.json$" <<<"$LISTING" \
      || { echo "✗ libs/bundles/$B.json missing — CJK PDFs would render blank"; exit 1; }
  done
  echo "✓ both asset bundles present (CJK + standard fonts intact)"
  for L in libs/cmaps/LICENSE libs/standard_fonts/LICENSE_FOXIT \
           libs/standard_fonts/LICENSE_LIBERATION; do
    grep -q "$L\$" <<<"$LISTING" \
      || { echo "✗ $L dropped with its assets"; exit 1; }
  done
  echo "✓ asset licences still shipped as readable files"
  grep -q "ASSET_MODE = 'bundle'" "$DIR/viewer/build-config.js" \
    || { echo "✗ build-config not stamped for the bundle path"; exit 1; }
  echo "✓ viewer stamped ASSET_MODE=bundle"
else
  grep -q '\.icc$' <<<"$LISTING" \
    || { echo "✗ .icc missing — CMYK colour accuracy would be lost"; exit 1; }
  PFB=$(grep -c '\.pfb$' <<<"$LISTING" || true)
  [ "$PFB" -eq 10 ] \
    || { echo "✗ expected 10 .pfb standard fonts, found $PFB"; exit 1; }
  BCMAP=$(grep -c '\.bcmap$' <<<"$LISTING" || true)
  [ "$BCMAP" -eq 168 ] \
    || { echo "✗ expected 168 .bcmap CJK CMaps, found $BCMAP"; exit 1; }
  echo "✓ .icc profile, 10 .pfb fonts and 168 .bcmap CMaps present"
  grep -q 'libs/bundles/' <<<"$LISTING" \
    && { echo "✗ asset bundles shipped needlessly (2.5 MB)"; exit 1; }
  echo "✓ no redundant asset bundles"
  grep -q "ASSET_MODE = 'files'" "$DIR/viewer/build-config.js" \
    || { echo "✗ build-config not stamped for the loose-file path"; exit 1; }
  echo "✓ viewer stamped ASSET_MODE=files"
fi

echo
echo "$ZIP"
du -h "$ZIP" | cut -f1 | xargs echo "size:"
unzip -l "$ZIP" | tail -1 | awk '{print "files: " $2}'
