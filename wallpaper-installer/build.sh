#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
tools=${BUILD_TOOLS:-${ANDROID_HOME:-}/build-tools/35.0.0}
platform=${ANDROID_JAR:-${ANDROID_HOME:-}/platforms/android-35/android.jar}
: "${SQ_KEYSTORE:?Set SQ_KEYSTORE to the path of your private APK signing keystore}"
: "${SQ_STORE_PASS:?Set SQ_STORE_PASS for the signing keystore}"
alias_name=${SQ_KEY_ALIAS:-sq-wallpaper}
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p "$out/classes" "$out/dex" release
"$tools/aapt2" compile --dir res -o "$out/resources.zip"
"$tools/aapt2" link -o "$out/base.apk" -I "$platform" --manifest AndroidManifest.xml -A assets "$out/resources.zip"
if command -v javac >/dev/null; then javac_cmd=(javac); else javac_cmd=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
mapfile -t sources < <(find src -name '*.java' | sort)
"${javac_cmd[@]}" -Xlint:-options -source 8 -target 8 -bootclasspath "$platform:$tools/core-lambda-stubs.jar" -d "$out/classes" "${sources[@]}"
(cd "$out/classes" && zip -q -r "$out/classes.jar" .)
"$tools/d8" --release --min-api 29 --lib "$platform" --output "$out/dex" "$out/classes.jar"
(cd "$out/dex" && zip -q "$out/base.apk" classes.dex)
"$tools/zipalign" -f 4 "$out/base.apk" "$out/aligned.apk"
"$tools/apksigner" sign --ks "$SQ_KEYSTORE" --ks-key-alias "$alias_name" --ks-pass env:SQ_STORE_PASS --key-pass env:SQ_STORE_PASS --v4-signing-enabled false --out "$out/signed.apk" "$out/aligned.apk"
"$tools/apksigner" verify --verbose "$out/signed.apk"
cp "$out/signed.apk" release/SQ-Wallpaper-Installer.apk
