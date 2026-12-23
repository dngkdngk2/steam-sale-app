#!/bin/bash
# 사용법: ANDROID_JAR=/경로/android.jar KEYSTORE=/경로/key.jks KEY_PASS=... ./build.sh
# EXTRA_RES=/경로 를 주면 그 안의 리소스(개인용 아이콘 등)를 res 보다 먼저 씁니다.
# 필요한 도구: aapt, zipalign, apksigner, dalvik-exchange(dx), JDK 17 이상
set -euo pipefail
cd "$(dirname "$0")"
RES=(${EXTRA_RES:+--auto-add-overlay -S "$EXTRA_RES"} -S res)
rm -rf build && mkdir -p build/gen build/classes
aapt package -f -m -J build/gen -M AndroidManifest.xml "${RES[@]}" -I "$ANDROID_JAR"
javac -nowarn -encoding UTF-8 -source 8 -target 8 -cp "$ANDROID_JAR" -d build/classes \
  build/gen/kr/steamsale/app/R.java src/kr/steamsale/app/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=build/classes.dex build/classes
aapt package -f -M AndroidManifest.xml "${RES[@]}" -A ../www -I "$ANDROID_JAR" -F build/raw.apk
(cd build && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 build/raw.apk build/steam-sale.apk
apksigner sign --ks "$KEYSTORE" --ks-pass "pass:$KEY_PASS" --min-sdk-version 26 build/steam-sale.apk
apksigner verify --min-sdk-version 26 --print-certs build/steam-sale.apk
