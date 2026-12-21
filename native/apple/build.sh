#!/bin/sh
set -eu
stage=$1
mkdir -p "$stage"/cache
for kind in macosx iphonesimulator iphoneos; do
 app="$stage/$kind/Ocera.app"
 content=$app
 bin="$app/Ocera"
 res=$app
 extra='<key>MinimumOSVersion</key><string>16.0</string><key>CFBundleSupportedPlatforms</key><array><string>iPhoneOS</string></array><key>UILaunchScreen</key><dict/><key>UIDeviceFamily</key><array><integer>1</integer><integer>2</integer></array><key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/><key>UISceneConfigurations</key><dict><key>UIWindowSceneSessionRoleApplication</key><array><dict><key>UISceneDelegateClassName</key><string>Ocera.Scene</string></dict></array></dict></dict>'
 case "$kind" in
 macosx)
 content="$app/Contents"
 res="$content/Resources"
 bin="$content/MacOS/Ocera"
 target=arm64-apple-macosx13.0
 extra='<key>LSMinimumSystemVersion</key><string>13.0</string><key>CFBundleIconFile</key><string>Ocera.icns</string><key>NSHighResolutionCapable</key><true/>'
 ;;
 iphonesimulator)
 target=arm64-apple-ios16.0-simulator
 extra=$(echo "$extra" | sed 's/iPhoneOS/iPhoneSimulator/g')
 ;;
 iphoneos)target=arm64-apple-ios16.0;;
 esac
 mkdir -p "$(dirname "$bin")" "$res"
 cat > "$content/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundlePackageType</key><string>APPL</string><key>CFBundleName</key><string>Ocera</string>
<key>CFBundleIdentifier</key><string>studio.ocera.writer</string><key>CFBundleExecutable</key><string>Ocera</string>
<key>CFBundleShortVersionString</key><string>0.9.0</string><key>CFBundleVersion</key><string>10</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
$extra</dict></plist>
PLIST
 xcrun --sdk "$kind" swiftc -parse-as-library -module-name Ocera -target "$target" -sdk "$(xcrun --sdk "$kind" --show-sdk-path)" -module-cache-path "$stage/cache" -O native/apple/Ocera.swift -o "$bin"
 if [ "$kind" = macosx ]; then
   mkdir -p "$stage/Ocera.iconset"
   for n in 16 32 128 256 512; do
     sips -z "$n" "$n" public/icon-512.png --out "$stage/Ocera.iconset/icon_""$n""x""$n"".png" >/dev/null
     d=$((2*n))
     sips -z "$d" "$d" public/icon-512.png --out "$stage/Ocera.iconset/icon_""$n""x""$n""@2x.png" >/dev/null
   done
   iconutil -c icns "$stage/Ocera.iconset" -o "$res/Ocera.icns"
 else
   sips -z 120 120 public/icon-512.png --out "$res/Icon120.png" >/dev/null
   sips -z 180 180 public/icon-512.png --out "$res/Icon180.png" >/dev/null
   plutil -insert CFBundleIconFiles -json '["Icon120","Icon180"]' "$content/Info.plist"
 fi
 ditto dist "$res/dist"
 if [ "$kind" != iphoneos ]; then
   codesign -f -s - --timestamp=none "$app"
   codesign --verify --strict "$app"
 fi
 echo "$kind complete"
done
