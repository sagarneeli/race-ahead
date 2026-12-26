#!/usr/bin/env bash
# Runs the flows on the Android device or emulator that is connected.
set -euo pipefail
cd "$(dirname "$0")/../.."
app=io.github.sagarneeli.raceahead
adb install -r web/android/app/build/outputs/apk/debug/app-debug.apk
# The store build proves that it owns the website's links. For a test build, the user chooses it.
adb shell pm set-app-links-user-selection --user 0 --package "$app" true race-ahead.vercel.app
# Android explains full screen once, on top of the first app that uses it.
adb shell settings put secure immersive_mode_confirmations confirmed
# No graphics chip here, so draw fewer pixels. The layout stays the same.
adb shell wm size 720x1600
adb shell wm density 280
mkdir -p flow-results
# From the start, because an emulator that stops answering cannot be asked later.
adb logcat > flow-results/log.txt &
log=$!
status=0
timeout 35m maestro test --format junit --output flow-results/report.xml --test-output-dir flow-results web/flows || status=$?
kill "$log" || true
if [ "$status" != 0 ]; then
  # Whether the emulator itself stopped, and why.
  adb devices; free -m; pgrep -a qemu || echo "the emulator is gone"
  sudo dmesg | tail -20 || true
fi
exit "$status"
