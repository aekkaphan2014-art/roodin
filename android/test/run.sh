#!/usr/bin/env bash
cd "$(dirname "$0")/.." || exit 1
mkdir -p out
adb install /tmp/none.apk 2>/dev/null
python3 test/upgrade.py /tmp/old.apk /tmp/new.apk
