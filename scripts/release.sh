#!/usr/bin/env bash
# Cut a new Converter release and publish it so installed apps auto-update.
#
#   scripts/release.sh <version>        e.g.  scripts/release.sh 0.1.1
#
# Requires: the updater signing key at ~/.tauri/converter-updater.key, `gh`
# authed as okbrk, and the vendored binaries present in src-tauri/resources/.
set -euo pipefail

VERSION="${1:?usage: scripts/release.sh <version>   e.g. 0.1.1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

KEY="$HOME/.tauri/converter-updater.key"
[ -f "$KEY" ] || { echo "✗ Missing signing key at $KEY (needed to sign updates)"; exit 1; }
[ -f src-tauri/resources/ffmpeg ] || { echo "✗ Missing src-tauri/resources/ (see README)"; exit 1; }

echo "→ Bumping version to $VERSION"
bun -e "
  const fs = require('fs');
  for (const f of ['package.json', 'src-tauri/tauri.conf.json']) {
    const o = JSON.parse(fs.readFileSync(f));
    o.version = '$VERSION';
    fs.writeFileSync(f, JSON.stringify(o, null, 2) + '\n');
  }
"
sed -i '' -E "0,/^version = \".*\"/s//version = \"$VERSION\"/" src-tauri/Cargo.toml

echo "→ Signed build"
export TAURI_SIGNING_PRIVATE_KEY="$(cat "$KEY")"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
chmod -R u+w src-tauri/resources 2>/dev/null || true
rm -rf src-tauri/target/release/resources 2>/dev/null || true
bun run tauri build

MAC="src-tauri/target/release/bundle/macos"
SIG="$(cat "$MAC/Converter.app.tar.gz.sig")"
DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

echo "→ Writing latest.json"
cat > "$MAC/latest.json" <<JSON
{
  "version": "$VERSION",
  "notes": "Converter v$VERSION",
  "pub_date": "$DATE",
  "platforms": {
    "darwin-aarch64": {
      "signature": "$SIG",
      "url": "https://github.com/okbrk/converter/releases/download/v$VERSION/Converter.app.tar.gz"
    }
  }
}
JSON

echo "→ Committing version bump"
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml
git commit -m "Release v$VERSION" >/dev/null 2>&1 || true
git push >/dev/null 2>&1 || true

echo "→ Publishing GitHub release v$VERSION"
gh release create "v$VERSION" --repo okbrk/converter --title "Converter v$VERSION" \
  --generate-notes \
  "$MAC/Converter.app.tar.gz" \
  "$MAC/latest.json" \
  "src-tauri/target/release/bundle/dmg/Converter_${VERSION}_aarch64.dmg"

echo "✓ Released v$VERSION — installed apps will offer the update on next launch."
