#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir "$out/classes" "$out/radio"
if command -v javac >/dev/null; then javac_cmd=(javac); else javac_cmd=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
"${javac_cmd[@]}" -d "$out/classes" src/uk/squaddingquads/wallpaper/RadioInstaller.java test/InstallerTest.java
java -cp "$out/classes" uk.squaddingquads.wallpaper.InstallerTest "$out/radio" assets/discipline.png
