#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/engine/third_party/versions.env"
OCCT="$ROOT/engine/third_party/occt"

[[ -d "$OCCT/source" ]] || git clone --depth 1 --branch "$OCCT_REF" \
  https://github.com/Open-Cascade-SAS/OCCT.git "$OCCT/source"

emcmake cmake -S "$OCCT/source" -B "$OCCT/build-wasm" -G Ninja \
  -DCMAKE_INSTALL_PREFIX="$OCCT/install-wasm" \
  -DCMAKE_BUILD_TYPE=Release -DBUILD_LIBRARY_TYPE=Static -DBUILD_USE_VCPKG=OFF \
  -DUSE_TBB=OFF -DUSE_OPENGL=OFF -DUSE_GLES2=OFF -DUSE_FREETYPE=OFF -DUSE_VTK=OFF \
  -DBUILD_MODULE_Draw=OFF -DBUILD_MODULE_Visualization=OFF \
  -DBUILD_MODULE_ApplicationFramework=ON -DBUILD_MODULE_DataExchange=ON \
  -DCMAKE_C_FLAGS="-O3 -pthread" -DCMAKE_CXX_FLAGS="-O3 -pthread"

cmake --build "$OCCT/build-wasm" --parallel
cmake --install "$OCCT/build-wasm"