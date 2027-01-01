#!/bin/bash
set -euo pipefail
device=$(xcrun simctl list devices available -j | node -e '
const all=Object.values(JSON.parse(require("fs").readFileSync(0)).devices).flat()
console.log(all.find(d=>d.name.startsWith("iPhone")).udid)')

app=build/ios/Simulator.app
mkdir -p "$app"
cp -R build/ios/Payload/PIMChat.app/. "$app/"
plutil -replace CFBundleSupportedPlatforms.0 -string iPhoneSimulator "$app/Info.plist"
cp ios/smoke.js "$app/ui/"
echo '<script src="smoke.js"></script>' >> "$app/ui/index.html"
xcrun --sdk iphonesimulator swiftc -swift-version 5 -parse-as-library -D CI_SMOKE \
  -target "$(uname -m)-apple-ios16.0-simulator" -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __entitlements -Xlinker ios/Simulator.entitlements \
  ios/App.swift ios/Server.swift ios/Mock.swift -o "$app/PIMChat"
codesign --force --sign - "$app"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
for attempt in 1 2 3; do
  sleep 5
  if xcrun simctl launch "$device" ru.pim.chat; then break; fi
  if test "$attempt" = 3; then exit 1; fi
done
result="$(xcrun simctl get_app_container "$device" ru.pim.chat data)/Documents/result"
for i in {1..60}; do
  if test -f "$result"; then
    cat "$result"
    grep -qx PASS "$result"
    exit 0
  fi
  sleep 1
done
echo 'WKWebView did not return a result'
exit 1
