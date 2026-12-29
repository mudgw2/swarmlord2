#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_ROOT"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    echo "ERROR: Node.js and npm are required to install SwarmLord II dependencies." >&2
    echo "Install Node.js 20 LTS or newer and npm 10 or newer, then rerun this script." >&2
    exit 1
fi

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
NPM_MAJOR="$(npm --version | cut -d. -f1)"
if (( NODE_MAJOR < 20 )); then
    echo "ERROR: Node.js 20 or newer is required (found $(node --version))." >&2
    exit 1
fi
if (( NPM_MAJOR < 10 )); then
    echo "ERROR: npm 10 or newer is required (found $(npm --version))." >&2
    exit 1
fi

if [[ -f package-lock.json ]]; then
    npm ci --omit=dev --no-audit --no-fund
else
    echo "No package-lock.json exists yet; generating the initial lockfile with npm install."
    npm install --omit=dev --no-audit --no-fund
    echo
    echo "IMPORTANT: package-lock.json was generated. Commit it to Git so future installs use npm ci."
fi

test -s node_modules/three/build/three.module.js
test -s node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs
test -s node_modules/yuka/build/yuka.module.js

echo "SwarmLord II dependencies installed and verified."
