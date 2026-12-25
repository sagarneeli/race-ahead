#!/usr/bin/env bash
# Sends real laps and reads boards while the containers run.
# First: cargo run --release -p bench -- laps target/laps
set -euo pipefail
cd "$(dirname "$0")/.."
# Asks the API itself: through the website, every request would be the same visitor.
docker run --rm --network race-ahead_internal --volume "$PWD:/repo:ro" --workdir /repo \
  --env SHORT="${SHORT:-}" --env API_URL=http://api:8080 \
  grafana/k6:2.4.0@sha256:3d8e5c7f1d53ec59408c2ffbd9943602a0985ffcbd4a2430ec00f3ffca89796e run bench/laps.js
