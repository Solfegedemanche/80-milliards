#!/usr/bin/env bash
# Lancement réel de l'application dans le simulateur iOS (WebKit d'iOS, pas une émulation) :
# installation, deux démarrages (le second après effacement du stockage WebKit), captures d'écran.
# Réussite = le jeu écrit son repère de démarrage dans le stockage natif (Preferences),
# le retrouve après effacement du stockage WebKit, et aucune erreur JavaScript.
set -euo pipefail
OUT="${OUT:?}"
BUNDLE_ID="${BUNDLE_ID:?}"
app="$(find "$OUT/dd-sim/Build/Products" -maxdepth 2 -name 'App.app' -type d | head -1)"
test -n "$app" || { echo "App.app (simulateur) introuvable" >&2; exit 1; }

# iPhone le plus récent disponible sur la machine.
read -r udid name runtime < <(xcrun simctl list devices available -j | python3 -c '
import json, sys
d = json.load(sys.stdin)["devices"]
best = None
for rt, devs in d.items():
    if "iOS" not in rt: continue
    ver = tuple(int(x) for x in rt.split("iOS-")[-1].split("-") if x.isdigit())
    for x in devs:
        if x["name"].startswith("iPhone") and (best is None or ver > best[0]):
            best = (ver, x["udid"], x["name"].replace(" ", "_"), rt.split(".")[-1])
print(best[1], best[2], best[3])')
echo "Simulateur : $name ($runtime) $udid"
echo "SIM_NAME=$name ($runtime)" >> "${GITHUB_ENV:-/dev/null}"
xcrun simctl boot "$udid" || true
xcrun simctl bootstatus "$udid" -b
xcrun simctl install "$udid" "$app"

shoot() { xcrun simctl io "$udid" screenshot --type=png "$OUT/$1.png" >/dev/null 2>&1 || true; }
boot_rec() { xcrun simctl spawn "$udid" defaults read "$BUNDLE_ID" "CapacitorStorage.couloir-gauche.app.boot" 2>/dev/null || true; }
field() { python3 -c 'import json,sys
try: print(json.loads(sys.stdin.read() or "{}").get(sys.argv[1]))
except Exception: print("")' "$1"; }
run() { # $1 = nom de l'étape, $2 = nombre de lancements attendu
  xcrun simctl launch --terminate-running-process --stdout="$OUT/$1-stdout.txt" --stderr="$OUT/$1-stderr.txt" "$udid" "$BUNDLE_ID"
  local rec=""
  for _ in $(seq 1 60); do rec="$(boot_rec)"; [ "$(printf '%s' "$rec" | field launches)" = "$2" ] && break; sleep 1; done
  sleep 3; shoot "$1"
  printf '%s' "$(boot_rec)" > "$OUT/$1-repere.txt"
  echo "$1 : $(cat "$OUT/$1-repere.txt")"
}

ok=1
# 1er lancement : le jeu démarre, détecte l'application et écrit dans le stockage natif d'iOS.
run "lancement-1" 1
[ "$(field launches < "$OUT/lancement-1-repere.txt")" = 1 ] || { echo "::error::Lancement 1 : le jeu n'a pas écrit son repère dans le stockage natif (Preferences)."; ok=0; }

# 2e lancement après effacement du stockage de la vue web (WebKit) : les données doivent
# revenir depuis la copie native — c'est la protection des sauvegardes.
xcrun simctl terminate "$udid" "$BUNDLE_ID" || true
data="$(xcrun simctl get_app_container "$udid" "$BUNDLE_ID" data)"
rm -rf "$data/Library/WebKit" "$data/Library/Caches/WebKit" 2>/dev/null || true
echo "Stockage WebKit effacé : $data/Library/WebKit"
run "lancement-2" 2
[ "$(field launches < "$OUT/lancement-2-repere.txt")" = 2 ] || { echo "::error::Lancement 2 : données non restaurées depuis le stockage natif après effacement de WebKit."; ok=0; }

for f in "$OUT"/lancement-*-repere.txt; do
  err="$(field lastError < "$f")"
  if [ -n "$err" ] && [ "$err" != "None" ]; then echo "::error::Erreur JavaScript dans le simulateur : $err"; ok=0; fi
done
tiles="$(field tiles < "$OUT/lancement-2-repere.txt")"
[ "${tiles:-0}" != "None" ] && [ "${tiles:-0}" -ge 4 ] 2>/dev/null || { echo "::error::Accueil incomplet ($tiles tuiles)."; ok=0; }
cat "$OUT"/lancement-*-stdout.txt "$OUT"/lancement-*-stderr.txt > "$OUT/journal-app.txt" 2>/dev/null || true

# Image réduite écrite dans le journal (lisible sans télécharger les artefacts).
for s in lancement-1 lancement-2; do
  if [ -f "$OUT/$s.png" ]; then
    sips -Z 900 -s format jpeg -s formatOptions 60 "$OUT/$s.png" --out "$OUT/$s.jpg" >/dev/null
    echo "----- DEBUT-CAPTURE $s ($(stat -f%z "$OUT/$s.jpg") octets)"; base64 -i "$OUT/$s.jpg" | tr -d '\n'; echo; echo "----- FIN-CAPTURE $s"
  fi
done
xcrun simctl shutdown "$udid" || true
[ "$ok" = 1 ]
