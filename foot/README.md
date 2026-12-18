# Couloir gauche — prototype V0 du moteur de match

Premier jalon d’un RPG de carrière footballistique **original** : un moteur de
match 2D simulé en continu, dans lequel le joueur incarne **uniquement le
latéral gauche** de l’Étoile de Mirevent (club fictif).

Ce n’est ni un jeu de gestion ni un jeu d’action au joystick : le joueur vit le
match à hauteur de footballeur. Il règle sa posture, son marquage, demande le
ballon, et prend des décisions lorsque le moteur fait naître une situation de
jeu dans son couloir. Ses choix ont des conséquences réelles dans la simulation.

> Hors périmètre de la V0 : mode carrière, transferts, menus complexes,
> fonctionnalités annexes.

## Lancer le prototype

Aucune dépendance, aucune compilation : HTML + modules JavaScript natifs.

```bash
cd foot
npm run serve          # ou : node tools/serve.mjs 8080
# puis ouvrir http://localhost:8080/
```

Sur smartphone : même adresse via l’IP locale de l’ordinateur (même réseau
Wi‑Fi), ou n’importe quel hébergement statique. Une fois la branche fusionnée
sur le site, la page sera servie sous `/foot/` (elle est marquée `noindex`).

Navigateurs : Chrome, Edge, Firefox, Safari récents (ES2020, Canvas 2D).

## Jouer

1. **Avant-match** : choisir l’adversaire (trois styles de jeu différents), lire
   les consignes du coach (posture et marquage recommandés, vis-à-vis direct),
   régler la durée (2×5′, 2×15′, 2×45′ simulées), la fréquence des situations
   interactives, le temps de décision et la graine du match.
2. **Pendant le match** :
   - **Vitesse** : pause, ½×, 1×, 2×, 4×, 8×, 16×.
   - **Posture** : Prudent / Équilibré / Offensif (mentalité individuelle qui
     déplace réellement la position de référence du joueur).
   - **Marquage serré** : colle le vis-à-vis direct au lieu de défendre en zone.
   - **Demander le ballon** : appel dans le couloir ; les coéquipiers en tiennent
     compte dans leur choix de passe.
   - **Situations interactives** : le match se suspend et propose 2 à 5 choix,
     avec aperçu des trajectoires sur le terrain, risque estimé et conformité aux
     consignes. Sans réponse dans le temps imparti, le joueur agit « à
     l’instinct » (choix calculé à partir de ses attributs et de sa posture).
   - Onglets : **Direct** (commentaire), **Vous** (note détaillée en direct),
     **Stats**, **Consignes**.
   - Clavier : `Espace` pause, `1`–`5` choix, `+`/`−` vitesse.
3. **Mi-temps** : bilan, mot du coach (réagit à votre respect des consignes).
4. **Fin de match** : note finale 1–10, composantes, évolution de la note,
   faits marquants, historique de vos décisions et de leurs conséquences.

### Situations générées par le moteur

| Situation | Déclencheur (détecté dans l’état de la simulation) | Choix |
|---|---|---|
| Duel 1 contre 1 | porteur adverse face à vous dans votre couloir | Tacler · Temporiser · Orienter vers l’extérieur |
| Dédoublement | coéquipier en possession dans le couloir gauche devant vous | Dédoubler · Appel intérieur · Rester en soutien |
| Transition | perte de balle alors que vous êtes haut | Repli · Contre-pressing · Couper la ligne de passe |
| Profondeur | appel adverse dans votre dos | Suivre l’appel · Tenir la ligne (hors-jeu) |
| Centre côté opposé | débordement adverse sur l’autre aile | Fermer le second poteau · Rester sur l’ailier · Rester haut |
| Ballon dans les pieds | vous recevez le ballon (pressé, haut, ou avec une option de centre/tir) | les meilleures options réelles du moteur (passe sûre, passe progressive, centre, frappe, dribble, dégagement) |

Rien n’est scripté : l’issue (tacle gagné, faute, élimination, hors-jeu,
interception, but…) est entièrement produite par la simulation.

### Note individuelle

Note de 1 à 10, calculée en continu (voir `docs/ARCHITECTURE.md`) :
**Consignes** (posture, marquage, choix conformes au plan du coach),
**Placement** (écart à la position de référence, côté but par rapport au
vis-à-vis, alignement sur la ligne), **Défense** (duels, tacles, interceptions,
contres, production du vis-à-vis), **Ballon** (passes, centres, pertes), plus
les faits décisifs (but, passe décisive, erreur menant à un but, penalty
concédé, expulsion).

## Tests et outils

```bash
npm test                         # tests node:test (≈ 20 s)
npm run smoke                    # test de fumée navigateur (Playwright, si installé)
npm run calibrate -- 16 45       # 16 matchs IA contre IA de 2×45′ : moyennes statistiques
```

`tools/debug.html` (servi par `npm run serve`) rejoue un match à une graine
donnée et s’arrête sur une situation précise (utile pour le réglage).

## Structure

```
foot/
  index.html, styles.css      interface (mobile et ordinateur)
  src/core/                   constantes, RNG déterministe, vecteurs, repères
  src/data/                   clubs et effectifs fictifs
  src/tactics/                formations, rôles, consignes, mentalités
  src/engine/                 moteur : physique, actions, règles, tactique, IA, match
  src/control/                contrôleurs (IA, humain) et directeur de situations
  src/rating/                 évaluation individuelle
  src/commentary/             commentaire en français
  src/game/                   assemblage d’une partie (session)
  src/ui/                     rendu Canvas et application
  tests/                      tests automatisés
  tools/                      serveur statique, calibrage, débogage, fumée
  docs/ARCHITECTURE.md        documentation technique détaillée
```
