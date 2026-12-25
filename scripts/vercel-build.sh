#!/usr/bin/env bash
# Builds the website on Vercel, which has Node.js but not Rust.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v cargo >/dev/null; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none
  . "$HOME/.cargo/env"
fi
rustup toolchain install
scripts/build-wasm.sh
cd web
VITE_API_URL=https://race-ahead-api.onrender.com npm run build
