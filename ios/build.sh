#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
node ios/prepare.mjs
version=$(awk -F '"' '/^version = /{print $2; exit}' Cargo.toml)
app=build/ios/Payload/PIMChat.app
mkdir -p "$app"
cp -R build/ios/ui "$app/"
cp ios/Info.plist "$app/"
plutil -replace CFBundleShortVersionString -string "$version" "$app/Info.plist"
plutil -replace CFBundleVersion -string "${GITHUB_RUN_NUMBER:-1}" "$app/Info.plist"
plutil -lint "$app/Info.plist"
sips -z 120 120 icons/icon.png --out "$app/Icon60@2x.png"
sips -z 180 180 icons/icon.png --out "$app/Icon60@3x.png"
xcrun --sdk iphoneos swiftc -swift-version 5 -parse-as-library -O -target arm64-apple-ios16.0 \
  -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" -module-name PIMChat \
  -Xlinker -no_adhoc_codesign -Xlinker -rpath -Xlinker /usr/lib/swift \
  ios/App.swift ios/Server.swift -o "$app/PIMChat"
xcrun lipo "$app/PIMChat" -verify_arch arm64
xcrun vtool -show-build "$app/PIMChat" | grep -E 'platform +IOS *$'
cd build/ios
ipa="PIM-Chat-$version-unsigned.ipa"
zip -q -X -r -FS "$ipa" Payload
unzip -tq "$ipa"
if unzip -Z1 "$ipa" | grep -Ei 'telegram|wireguard|mobileprovision|_CodeSignature|\.apk$'; then exit 1; fi
shasum -a 256 "$ipa" > "$ipa.sha256"
cat "$ipa.sha256"
