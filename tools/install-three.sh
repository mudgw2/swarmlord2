#!/usr/bin/env bash
set -euo pipefail

# Installs the pinned Three.js release into this project only.
# Run from any directory; the destination is resolved relative to this script.
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="0.170.0"
DEST="$PROJECT_ROOT/assets/vendor/three/$VERSION"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$DEST/build"

if command -v npm >/dev/null 2>&1; then
    (
        cd "$TMP"
        npm pack "three@$VERSION" --silent
        tar -xzf "three-$VERSION.tgz"
        cp "package/build/three.module.js" "$DEST/build/three.module.js"
    )
elif command -v curl >/dev/null 2>&1; then
    curl -fL "https://raw.githubusercontent.com/mrdoob/three.js/r170/build/three.module.js" \
        -o "$DEST/build/three.module.js"
else
    echo "ERROR: npm or curl is required for the one-time vendor download." >&2
    exit 1
fi

test -s "$DEST/build/three.module.js"
echo "Installed Three.js r170 into: $DEST/build/three.module.js"
