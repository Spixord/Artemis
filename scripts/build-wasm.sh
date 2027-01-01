#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BRIDGE="$ROOT/engine/modules/occt-bridge"
OUT="$ROOT/client/src/assets/wasm"

emcmake cmake -S "$BRIDGE" -B "$BRIDGE/build-wasm" -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build "$BRIDGE/build-wasm"

(cd "$ROOT/engine/crates" && cargo run -p xtask -- build-wasm --release)

mkdir -p "$OUT"
find "$BRIDGE/build-wasm" -maxdepth 1 \( -name '*.js' -o -name '*.wasm' -o -name '*.data' \) \
  -exec cp {} "$OUT/" \;