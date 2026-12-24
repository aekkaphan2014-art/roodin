#!/usr/bin/env bash
# รันบนเครื่องจำลองที่เปิดอยู่แล้ว
cd "$(dirname "$0")/.." || exit 1
mkdir -p out
adb shell settings put global window_animation_scale 0
adb shell settings put secure location_mode 3
adb shell dumpsys webviewupdate | grep -i "current webview" | tee out/webview.txt
(while :; do adb emu geo fix 103.2981 16.6512 >/dev/null; sleep 1; done) & GEO=$!
python3 test/peripheral.py android-netsim > out/peripheral.log 2>&1 & BLE=$!
CODE=0; for n in 1 2 3 4 5 6; do adb shell pm clear com.android.camera2; ./gradlew connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=io.github.aekkaphan2014art.roodin.AppTest#c_measureOverBluetoothTakePhotoAnalyse || { CODE=1; adb logcat -d -t 6000 | grep -iE "camera|roodin|ActivityTaskManager" | grep -v TestRunner | tail -60; }; done
for f in $(adb shell ls /sdcard/Download/ | tr -d '\r' | grep '^roodin-.*png'); do adb pull "/sdcard/Download/$f" out/ >/dev/null; done
adb logcat -d > out/logcat.txt
cp -r app/build/outputs/androidTest-results out/ 2>/dev/null
kill $GEO $BLE 2>/dev/null
cat out/peripheral.log
exit $CODE
