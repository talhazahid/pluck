#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f "out/renderer/index.html" ]; then
  echo "Building Pluck for macOS..."
  npm run build
fi

nohup ./node_modules/.bin/electron . >/dev/null 2>&1 &
