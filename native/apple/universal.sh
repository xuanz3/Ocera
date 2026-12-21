#!/bin/sh
# Expand a freshly built Mac app to include an Intel slice before distribution.
set -eu
stage="$1"
bin="$stage/macosx/Ocera.app/Contents/MacOS/Ocera"
sdk=$(xcrun --sdk macosx --show-sdk-path)
xcrun --sdk macosx swiftc -parse-as-library -module-name Ocera -target x86_64-apple-macosx13.0 -sdk "$sdk" -module-cache-path "$stage/cache" -O native/apple/Ocera.swift -o "$stage/intel"
xcrun lipo -create "$bin" "$stage/intel" -output "$stage/universal"
cp "$stage/universal" "$bin"
codesign -f -s - --timestamp=none "$stage/macosx/Ocera.app"
codesign --verify --strict --all-architectures "$stage/macosx/Ocera.app"
xcrun lipo -archs "$bin"
