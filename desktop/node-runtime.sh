#!/bin/bash
set -euo pipefail
cd "$1"
v=v24.24.0
url="https://nodejs.org/dist/$v"
curl -fsSL --retry 3 --max-time 45 "$url/SHASUMS256.txt" -o SHASUMS256.txt
for arch in arm64 x64; do
  name=node-$v-darwin-$arch
  expected=b44dda7ea8b483f634fc68905757ce3f75f20a52467d748a12dfc364eb605960
  if [[ "$arch" == x64 ]]; then expected=9f749d88dc6e897408052afabe47634f9543b3f79a1e019324cbc8adba4c4862; fi
  grep -Fx "$expected  $name.tar.xz" SHASUMS256.txt
  curl -fsSL --retry 3 --max-time 240 "$url/$name.tar.xz" -o "$name.tar.xz"
  echo "$expected  $name.tar.xz" | shasum -a 256 -c -
  tar -xf "$name.tar.xz" "$name/bin/node" "$name/LICENSE"
done
cmp node-$v-darwin-{arm64,x64}/LICENSE
cp "node-$v-darwin-arm64/LICENSE" NODE-LICENSE
lipo -create node-$v-darwin-{arm64,x64}/bin/node -output node
codesign --force --sign - node
lipo -info node
./node --version
