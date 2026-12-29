#!/usr/bin/env bash
set -euo pipefail

# Backwards-compatible entry point. All runtime dependencies are installed
# together from the root package manifest so Three.js is not duplicated.
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec bash "$PROJECT_ROOT/tools/install-dependencies.sh" "$@"
