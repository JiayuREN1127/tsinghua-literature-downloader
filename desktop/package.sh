#!/bin/bash
set -euo pipefail
stage=$1
app="$stage/清华文献下载器.app"
test -d "$app"
target=dist/TLD-0.3.0-macOS-universal.dmg
mkdir -p dist
if [[ -e "$target" ]];then echo "Image already exists: $target" >&2;exit 1;fi
cp 使用说明.txt 文献清单示例.csv "$stage/"
if [[ ! -e "$stage/Applications" ]]; then ln -s /Applications "$stage/Applications"; fi
hdiutil create -quiet -volname "清华文献下载器 0.3.0" -srcfolder "$stage" -fs HFS+ -format UDZO -imagekey zlib-level=9 "$target"
hdiutil verify -quiet "$target"
(cd dist && shasum -a 256 "$(basename "$target")" > "$(basename "$target").sha256")
du -h "$target"
