#!/usr/bin/env bash
# Builds the browser engine into web/src/engine/pkg.
set -euo pipefail
cd "$(dirname "$0")/.."

# rustup's cargo reads rust-toolchain.toml and has the wasm32 target; a
# system-wide cargo may not.
if [ -x "$HOME/.cargo/bin/cargo" ]; then export PATH="$HOME/.cargo/bin:$PATH"; fi

cargo build --release -p race-wasm --target wasm32-unknown-unknown

# The command must match the library version exactly.
version=$(awk '/^name = "wasm-bindgen"$/ { getline; gsub(/version = |"/, ""); print }' Cargo.lock)
bindgen=.tools/bin/wasm-bindgen
if ! "$bindgen" --version 2>/dev/null | grep -qF "$version"; then
  cargo install wasm-bindgen-cli --version "$version" --locked --root .tools
fi

"$bindgen" --target web --out-dir web/src/engine/pkg \
  target/wasm32-unknown-unknown/release/race_wasm.wasm
ls -l web/src/engine/pkg/race_wasm_bg.wasm
