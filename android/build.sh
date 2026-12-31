#!/bin/bash
# Builds Highline-Ladakh.apk from the game in the parent folder.
# Ubuntu: apt install default-jdk aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
# Signing key (never commit it): KEYSTORE=/path/key.jks KEYPASS=... android/build.sh
set -euo pipefail
cd "$(dirname "$0")"; ROOT=$(cd .. && pwd); OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
mkdir -p "$OUT/assets/www" "$OUT/classes"
cp -r "$ROOT"/{index.html,fonts.css,manifest.json,icon.png,assets,fonts} "$ROOT"/*.js "$OUT/assets/www/"
javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -d "$OUT/classes" src/in/highline/ladakh/*.java
(cd "$OUT" && dalvik-exchange --dex --min-sdk-version=26 --output=classes.dex classes)
aapt package -f -M AndroidManifest.xml -S res -A "$OUT/assets" -I "$JAR" -F "$OUT/raw.apk" -0 arsc -0 webp -0 woff2 \
  --min-sdk-version 26 --target-sdk-version 35 --version-code "${VERSION_CODE:-2}" --version-name "${VERSION_NAME:-1.1}"
(cd "$OUT" && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/raw.apk" "$OUT/aligned.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --min-sdk-version 26 --out "$ROOT/Highline-Ladakh.apk" "$OUT/aligned.apk"
rm -f "$ROOT/Highline-Ladakh.apk.idsig"; ls -la "$ROOT/Highline-Ladakh.apk"
