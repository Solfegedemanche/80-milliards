#!/usr/bin/env bash
# Numérotation automatique (compilation GitHub Actions).
#  - Version affichée (CFBundleShortVersionString) : champ "version" de foot/package.json.
#  - Numéro de build (CFBundleVersion) : numéro d'exécution du workflow, ou BUILD_OVERRIDE,
#    ou le plus grand numéro déjà envoyé sur App Store Connect + 1 (MIN_BUILD, fourni par asc-check).
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"          # foot/app-ios
version="$(node -p "require('$here/../package.json').version")"
build="${BUILD_OVERRIDE:-}"
if [ -z "$build" ]; then build="${GITHUB_RUN_NUMBER:-1}"; fi
if [ -n "${MIN_BUILD:-}" ] && [ "$build" -lt "$MIN_BUILD" ]; then build="$MIN_BUILD"; fi
case "$build" in (*[!0-9]*|'') echo "Numéro de build invalide : $build" >&2; exit 1;; esac
bundle="${IOS_BUNDLE_ID:-fr.couloirgauche.jeu}"
echo "Version $version, build $build, identifiant $bundle"
if [ -n "${GITHUB_ENV:-}" ]; then
  { echo "MARKETING_VERSION=$version"; echo "BUILD_NUMBER=$build"; echo "BUNDLE_ID=$bundle"; } >> "$GITHUB_ENV"
fi
