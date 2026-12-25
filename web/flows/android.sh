#!/usr/bin/env bash
# Runs the flows on the Android device or emulator that is connected.
set -euo pipefail
cd "$(dirname "$0")/../.."
app=io.github.sagarneeli.raceahead
adb install -r web/android/app/build/outputs/apk/debug/app-debug.apk
# The store build proves that it owns the website's links. A test build is told that it does.
adb shell pm set-app-links --package "$app" 1 all
status=0
maestro test --format junit --output flow-results/report.xml --test-output-dir flow-results web/flows || status=$?
adb logcat -d -t 2000 > flow-results/log.txt
exit "$status"
