#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
root=$PWD
if [[ -z "${TLD_BUILD_DIR:-}" ]]; then
    TLD_BUILD_DIR=$(mktemp -d "${TMPDIR:-/tmp}/tld-build.XXXXXXXX")
    trap 'rm -rf "$TLD_BUILD_DIR"' EXIT
fi
t=$TLD_BUILD_DIR
mkdir -p "$t"/{stage,TLD.iconset}
if [[ ! -f "$t/node" ]]; then bash node-runtime.sh "$t"; fi
[[ "$("$t/node" --version)" == v24.24.0 ]]
app="$t/stage/清华文献下载器.app"
c="$app/Contents"
mkdir -p "$c"/{MacOS,Helpers,Resources}
cp mac/Info.plist "$c/"
cp "$t/node" "$c/Helpers/node"
cp "$t/NODE-LICENSE" "$c/Resources/"
swift mac/Icon.swift "$t/TLD.iconset"
iconutil -c icns "$t/TLD.iconset" -o "$c/Resources/TLD.icns"
python3 -B vendor.py "$c/Resources/Engine"
mkdir -p "$c/Resources/ChromeExtension"
cp chrome/{manifest.json,desk.html,desk.js,service.js,page.js,saving.js} "$c/Resources/ChromeExtension/"
install -m 755 ChromeHost "$c/Resources/ChromeHost"
for arch in arm64 x86_64; do
  echo "Compiling $arch"
  swiftc -swift-version 5 -O -target "$arch-apple-macosx14.0" mac/ReadPDF.swift -o "$t/reader-$arch"
  swiftc -swift-version 5 -O -parse-as-library -target "$arch-apple-macosx14.0" mac/{App,Store,Views,Queue}.swift -o "$t/ui-$arch"
done
lipo -create "$t/reader-"{arm64,x86_64} -output "$c/Helpers/ReadPDF"
lipo -create "$t/ui-"{arm64,x86_64} -output "$c/MacOS/TLD"
bash sign.sh "$app"
if [[ "${TLD_STAGE_ONLY:-0}" != 1 ]]; then
  bash test.sh "$app"
  bash package.sh "$t/stage"
fi
