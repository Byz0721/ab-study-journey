#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY="$(command -v python3 || command -v python || true)"
if [ -z "$PY" ]; then
  echo "Error: Python 3.10+ is required." >&2
  exit 1
fi
exec "$PY" "$ROOT/install.py" "$@"
