#!/usr/bin/env bash
# Runs the flows on the newest iPhone simulator.
set -euo pipefail
cd "$(dirname "$0")/../.."
phone=$(xcrun simctl list devices available --json | python3 -c '
import json, sys
all = json.load(sys.stdin)["devices"]
print([d["udid"] for system in sorted(all) if "iOS" in system for d in all[system] if d["name"].startswith("iPhone") and "Pro" in d["name"]][-1])')
xcrun simctl boot "$phone"
xcrun simctl bootstatus "$phone" -b
xcrun simctl install "$phone" build/Build/Products/Debug-iphonesimulator/App.app
# A busy test computer can need several minutes to start the test tool.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=600000
maestro --device "$phone" test --exclude-tags android --format junit --output flow-results/report.xml --test-output-dir flow-results web/flows
