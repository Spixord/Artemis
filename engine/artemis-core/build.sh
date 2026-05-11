#!/usr/bin/env bash
set -e

# Get the script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "Building WASM module..."

if ! command -v wasm-pack &> /dev/null; then
    echo "wasm-pack is not installed. Install with: cargo install wasm-pack"
    exit 1
fi

rm -rf pkg
rm -rf ../dist

RUSTFLAGS="--cfg=web_sys_unstable_apis --remap-path-prefix=/mnt/d/=D:/" \
wasm-pack build --target web --out-dir pkg --dev

mkdir -p ../dist/pkg

# Copy built files to dist
cp -r pkg/* ../dist/pkg/

# Copy to Angular assets directory
ANGULAR_ASSETS="../../src/assets/wasm"
mkdir -p "$ANGULAR_ASSETS"

echo "Copying WASM files to Angular assets..."
cp -r ../dist/pkg/* "$ANGULAR_ASSETS/"

echo "WASM build complete!"
echo "Files copied to: $ANGULAR_ASSETS"

echo "Generated files:"
ls -la "$ANGULAR_ASSETS"
