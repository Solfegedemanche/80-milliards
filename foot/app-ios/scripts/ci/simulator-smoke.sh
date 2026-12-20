#!/usr/bin/env bash
# Lancement réel de l'application dans le simulateur iOS (WebKit d'iOS, pas une émulation) :
# installation, démarrage, lecture du journal de l'application, capture d'écran.
# Réussite = le jeu écrit « [couloir-gauche] pret » et aucune erreur JavaScript.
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
run() { # $1 = nom de l'étape
  xcrun simctl launch --terminate-running-process --stdout="$OUT/$1-stdout.txt" --stderr="$OUT/$1-stderr.txt" "$udid" "$BUNDLE_ID"
  for _ in $(seq 1 60); do grep -q "\[couloir-gauche\] pret" "$OUT/$1-stdout.txt" "$OUT/$1-stderr.txt" 2>/dev/null && break; sleep 1; done
  sleep 3; shoot "$1"
}

run "lancement-1"
# Deuxième lancement : vérifie que l'application redémarre proprement (sauvegardes relues).
xcrun simctl terminate "$udid" "$BUNDLE_ID" || true
run "lancement-2"

cat "$OUT"/lancement-*-stdout.txt "$OUT"/lancement-*-stderr.txt > "$OUT/journal-app.txt" 2>/dev/null || true
echo "::group::Journal de l'application"; grep -E "⚡️|couloir-gauche|error|Error" "$OUT/journal-app.txt" | head -80 || true; echo "::endgroup::"

ok=1
grep -q "\[couloir-gauche\] pret" "$OUT/journal-app.txt" || { echo "::error::Le jeu n'a pas signalé son démarrage dans le simulateur."; ok=0; }
if grep -E "\[error\]|Unhandled Promise|TypeError|ReferenceError|SyntaxError" "$OUT/journal-app.txt"; then echo "::error::Erreur JavaScript dans le simulateur."; ok=0; fi

# Image réduite écrite dans le journal (lisible sans télécharger les artefacts).
for s in lancement-1 lancement-2; do
  if [ -f "$OUT/$s.png" ]; then
    sips -Z 900 -s format jpeg -s formatOptions 60 "$OUT/$s.png" --out "$OUT/$s.jpg" >/dev/null
    echo "----- DEBUT-CAPTURE $s ($(stat -f%z "$OUT/$s.jpg") octets)"; base64 -i "$OUT/$s.jpg" | tr -d '\n'; echo; echo "----- FIN-CAPTURE $s"
  fi
done
xcrun simctl shutdown "$udid" || true
[ "$ok" = 1 ]
