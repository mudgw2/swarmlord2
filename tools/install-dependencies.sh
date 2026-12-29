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

# Refresh the lockfile when package.json has changed; otherwise use the
# reproducible clean-install path.
if [[ ! -f package-lock.json ]] || ! node -e '
const p = require("./package.json");
const l = require("./package-lock.json");
const wanted = p.dependencies || {};
const locked = l.packages?.[""]?.dependencies || {};
process.exit(Object.keys(wanted).length === Object.keys(locked).length &&
  Object.entries(wanted).every(([k, v]) => locked[k] === v) ? 0 : 1);
'; then
    echo "Dependency manifest changed; refreshing package-lock.json."
    npm install --omit=dev --no-audit --no-fund
else
    npm ci --omit=dev --no-audit --no-fund
fi

test -s node_modules/three/build/three.module.js
test -s node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs
test -s node_modules/yuka/build/yuka.module.js
test -s node_modules/idb/build/index.js
test -s node_modules/lru-cache/dist/commonjs/index.js

echo "SwarmLord II dependencies installed and verified."
