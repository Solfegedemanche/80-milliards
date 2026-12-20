#!/usr/bin/env bash
# Signature et envoi vers TestFlight, sans Mac ni certificat à fabriquer soi-même :
# Xcode utilise la clé API App Store Connect (rôle Admin) et la « signature dans le
# nuage » d'Apple (certificat de distribution géré par Apple, profil créé automatiquement).
# Variables : ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, APPLE_TEAM_ID, MARKETING_VERSION,
#             BUILD_NUMBER, BUNDLE_ID, OUT.
# N'envoie RIEN sur l'App Store : seulement un build TestFlight (bêta privée).
set -euo pipefail
cd "$(dirname "$0")/../../ios/App"
OUT="${OUT:?}"
auth=(-allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY_PATH"
      -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
vars=(MARKETING_VERSION="$MARKETING_VERSION" CURRENT_PROJECT_VERSION="$BUILD_NUMBER"
      PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID" DEVELOPMENT_TEAM="$APPLE_TEAM_ID")

cat > "$OUT/ExportOptions.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>teamID</key><string>${APPLE_TEAM_ID}</string>
  <key>signingStyle</key><string>automatic</string>
  <key>uploadSymbols</key><true/>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>testFlightInternalTestingOnly</key><true/>
</dict></plist>
EOF

export_upload() { # $1 = archive, $2 = suffixe du journal
  xcodebuild -exportArchive -archivePath "$1" -exportOptionsPlist "$OUT/ExportOptions.plist" \
    -exportPath "$OUT/export-$2" "${auth[@]}" > "$OUT/xcodebuild-export-$2.log" 2>&1
  local rc=$?
  grep -E "error:|rror |Upload|upload|EXPORT (SUCCEEDED|FAILED)|\*\* " "$OUT/xcodebuild-export-$2.log" | tail -40 || true
  return $rc
}

# 1. Archive non signée (déjà compilée) + signature de distribution dans le nuage à l'export :
#    aucun certificat n'est créé sur la machine de compilation.
echo "::group::Envoi depuis l'archive non signée (signature dans le nuage)"
if [ -d "$OUT/App-non-signee.xcarchive" ] && export_upload "$OUT/App-non-signee.xcarchive" nuage; then
  echo "::endgroup::"
else
  echo "::endgroup::"
  echo "::warning::Export depuis l'archive non signée refusé : nouvelle archive signée automatiquement."
  # 2. Repli : archive signée automatiquement par Xcode avec la clé API.
  echo "::group::Archive signée (Release)"
  set +e
  xcodebuild -project App.xcodeproj -scheme App -configuration Release -sdk iphoneos \
    -destination 'generic/platform=iOS' -derivedDataPath "$OUT/dd-signed" \
    -archivePath "$OUT/App.xcarchive" CODE_SIGN_STYLE=Automatic "${vars[@]}" "${auth[@]}" archive > "$OUT/xcodebuild-archive-signee.log" 2>&1
  rc=$?; set -e
  grep -E "error:|Signing|Provisioning|ARCHIVE (SUCCEEDED|FAILED)" "$OUT/xcodebuild-archive-signee.log" | tail -40 || true
  echo "::endgroup::"
  [ $rc -eq 0 ] || { echo "::error::Archive signée impossible (voir xcodebuild-archive-signee.log)."; exit 1; }
  echo "::group::Signature de distribution et envoi"
  export_upload "$OUT/App.xcarchive" signee || { echo "::endgroup::"; echo "::error::Envoi vers App Store Connect refusé (voir xcodebuild-export-signee.log)."; exit 1; }
  echo "::endgroup::"
fi
echo "Build $MARKETING_VERSION ($BUILD_NUMBER) envoyé. Apple le traite (10 à 30 min) puis il apparaît dans TestFlight."
