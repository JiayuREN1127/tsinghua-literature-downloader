#!/bin/bash
set -euo pipefail
app=$1
for bin in "$app"/Contents/Helpers/{node,ReadPDF} "$app"/Contents/MacOS/TLD; do
  lipo "$bin" -verify_arch arm64 x86_64
  codesign --force --sign - "$bin"
done
codesign --force --sign - "$app"
codesign --verify --deep --strict --verbose=2 "$app"
plutil -lint "$app/Contents/Info.plist"
