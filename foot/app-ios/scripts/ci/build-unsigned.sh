#!/usr/bin/env bash
# Compilation SANS signature (aucun compte Apple nécessaire) :
#  1. application pour le simulateur iOS (Debug) ;
#  2. archive pour iPhone réel (Release, arm64), non signée.
# Variables : MARKETING_VERSION, BUILD_NUMBER, BUNDLE_ID, OUT (dossier de sortie).
set -euo pipefail
cd "$(dirname "$0")/../../ios/App"
OUT="${OUT:-$PWD/../../build-ci}"
mkdir -p "$OUT"
common=(-project App.xcodeproj -scheme App
  MARKETING_VERSION="$MARKETING_VERSION" CURRENT_PROJECT_VERSION="$BUILD_NUMBER"
  PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID"
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="")

echo "::group::Simulateur iOS (Debug)"
xcodebuild "${common[@]}" -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$OUT/dd-sim" build | tee "$OUT/xcodebuild-sim.log" | grep -E "error:|warning: .*App/|BUILD (SUCCEEDED|FAILED)|\*\* " || true
test "${PIPESTATUS[0]}" -eq 0
echo "::endgroup::"

echo "::group::iPhone (Release, archive non signée)"
xcodebuild "${common[@]}" -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -derivedDataPath "$OUT/dd-dev" \
  -archivePath "$OUT/App-non-signee.xcarchive" archive | tee "$OUT/xcodebuild-device.log" | grep -E "error:|warning: .*App/|ARCHIVE (SUCCEEDED|FAILED)|\*\* " || true
test "${PIPESTATUS[0]}" -eq 0
echo "::endgroup::"

app="$OUT/App-non-signee.xcarchive/Products/Applications/App.app"
echo "Contenu de l'application iPhone :"
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' -c 'Print :CFBundleVersion' -c 'Print :CFBundleIdentifier' -c 'Print :MinimumOSVersion' "$app/Info.plist"
lipo -info "$app/App"
test -f "$app/public/index.html" || { echo "public/index.html absent : le jeu n'est pas embarqué" >&2; exit 1; }
test -f "$app/PrivacyInfo.xcprivacy" || { echo "PrivacyInfo.xcprivacy absent" >&2; exit 1; }
du -sh "$app"
echo "Fichiers du jeu embarqués : $(find "$app/public" -type f | wc -l | tr -d ' ')"
