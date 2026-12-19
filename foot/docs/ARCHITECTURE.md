# Architecture technique — moteur de match V0

Ce document décrit l’organisation du code, le modèle de simulation et les
points d’extension prévus pour la suite (autres postes, systèmes tactiques,
mode carrière).

## 1. Principes

- **Simulation d’abord, affichage ensuite.** Le moteur (`src/engine`) ne
  dépend ni du DOM ni du Canvas : il tourne à l’identique dans le navigateur,
  dans Node (tests, calibrage) ou dans un worker.
- **Pas fixe et déterminisme.** Le match avance par pas de `DT = 0,05 s`
  (20 Hz). Tout l’aléatoire passe par un générateur à graine (`mulberry32`,
  `src/core/rng.js`). Une même graine rejoue le même match **sur un même moteur
  JavaScript** (les fonctions `Math.exp/log/atan2…` peuvent différer d’un ulp
  entre moteurs : Node et Chromium peuvent donc diverger après quelques
  minutes de jeu ; c’est pourquoi l’outil de débogage recherche les situations
  directement dans le navigateur).
- **Aucun résultat écrit d’avance.** Les buts, les duels et les passes ne sont
  jamais tirés au sort globalement : ils découlent de la physique du ballon, des
  déplacements et de résolutions locales (contact, tacle, arrêt) pondérées par
  les attributs.
- **Événements comme unique source de vérité.** Toute action notable émet un
  événement sur le bus (`src/engine/events.js`). Statistiques, notation,
  commentaire, interface et tests s’y abonnent sans se connaître.
- **Contrôleurs interchangeables.** Le moteur interroge, pour chaque joueur, un
  contrôleur (`think` hors ballon, `onBall` balle au pied). L’IA et le joueur
  humain implémentent la même interface.

## 2. Carte des modules

```
core/        constants.js   dimensions FIFA (105×68), constantes physiques
             rng.js         générateur déterministe (next, gauss, chance…)
             vec.js         géométrie 2D (distance à un segment, angles…)
             frame.js       repère d’équipe (u = vers le but adverse, v = depuis la touche gauche)
data/        teams.js       4 clubs fictifs, profils par rôle, effectifs déterministes
tactics/     formations.js  4-3-3, 4-4-2, 4-2-3-1 : postes avec positions défensive/offensive
             roles.js       comportements par rôle (appels, pressing, soutien, frappe, centre)
             instructions.js consignes collectives, mentalités, briefing du coach
engine/      physics.js     ballon (roulement analytique, vol balistique, rebonds) ; cinématique des joueurs
             analysis.js    menace positionnelle, xG, temps d’accès, probabilité de passe, interception
             actions.js     frappe/passe (modèle d’erreur), contacts ballon, contrôle, arrêts, têtes, tacles, dribbles
             rules.js       hors-jeu (Loi 11), sorties (touche, corner, sortie de but, but)
             tactics.js     ligne défensive, ligne de hors-jeu, affectations défensives, position de référence
             setpieces.js   placements sur coups de pied arrêtés
             ai/onball.js   options balle au pied et choix (valeur espérée)
             ai/offball.js  plans sans ballon (gardien, attaque, défense, tacles)
             match.js       orchestrateur : phases, boucle, fautes, cartons, buts, mi-temps
             stats.js       statistiques dérivées des événements
             events.js      bus d’événements (+ journal)
control/     ai-controller.js     contrôleur IA (délègue à engine/ai)
             human-controller.js  contrôleur du joueur incarné + intentions
             situations.js        directeur de situations interactives
rating/      evaluator.js   notation individuelle
commentary/  fr.js          commentaire textuel
game/        session.js     assemblage d’une partie (utilisé par l’interface et les tests)
ui/          renderer.js    rendu Canvas (paysage/portrait), aperçus de décisions
             app.js         écrans, boucle d’animation, commandes, rapport
```

Dépendances : `core ← tactics/data ← engine ← control ← rating/commentary ← game ← ui`.
Le moteur n’importe rien de `control/` hormis le contrôleur IA par défaut.

## 3. Boucle de simulation (`Match.step`)

1. Mémorisation des positions précédentes (interpolation de rendu).
2. Selon la phase :
   - `kickoff` / `restart` / `goal` : placement des joueurs (`setpieces.js`),
     puis exécution du coup de pied arrêté quand le tireur est en place ;
   - `play` : `playTick`.
3. `playTick` :
   - prédiction de la trajectoire du ballon libre sur 3,5 s ;
   - `thinkAll` : tactique d’équipe toutes les 0,2 s, puis décision de chaque
     joueur à sa cadence (0,12 s pour les presseurs et gardiens, ~0,3 s sinon) ;
   - `carrierTick` : décision du porteur (toutes les 0,28–0,4 s, après le temps
     de contrôle), duel forcé si un défenseur barre la conduite ;
   - déplacement de tous les joueurs (accélération bornée, séparation
     asymétrique) ;
   - ballon : intégration, résolution des contacts (balayage segmenté pour les
     ballons rapides), détection des sorties.
4. Statistiques, crochets (`hooks` : situations, notation), fin de période.

`Match.paused` suspend la boucle (décision humaine en attente) ;
`runToEnd()` joue un match complet sans interface (`autoResolve` répond aux
décisions en mode automatique).

## 4. Modèles

### Ballon
- Roulement : `dv/dt = −(A + C·v)` (A = 1,0 ; C = 0,25), résolu
  **analytiquement** (`rollDistance`, `rollTimeTo`, `rollSpeedFor`…). La même
  formule sert à l’IA pour doser ses passes : elle sait exactement où et quand
  le ballon arrivera.
- Vol : balistique, rebond (restitution 0,45, frottement 0,62).

### Joueurs
- Vitesse max `6,1 + 0,032·vitesse` m/s, modulée par la fatigue ; accélération
  `3,2 + 0,035·accélération` m/s² ; allures marche/trot/course/sprint.
- Endurance : consommation selon l’effort et l’attribut endurance.
- Porteur du ballon ralenti (dribble), davantage s’il est harcelé au contact.

### Décisions balle au pied (`ai/onball.js`)
Chaque option (frappe, passe au sol, passe aérienne, passe en profondeur,
centre, centre en retrait, conduite, élimination, temporisation, dégagement)
reçoit une probabilité de réussite calculée à partir de la situation réelle
(temps d’accès des adversaires à chaque point de la trajectoire, pression,
angle) et une valeur :

```
valeur = p(réussite) × menace(point d’arrivée) − (1 − p) × coût de la perte
```

La menace est une fonction de position (angle de tir et distance). Le choix
ajoute un bruit gaussien d’autant plus fort que l’attribut **décisions** est
faible.

### Exécution
- Frappe : direction visée vers un poteau, erreur angulaire dépendant de la
  finition, de la pression, du sang-froid et de la distance.
- Gardien : lecture de la trajectoire, plongeon avec temps de réaction,
  probabilité d’arrêt selon vitesse, distance au corps et hauteur ; capture ou
  parade latérale.
- Contrôle, interception, tête (duel aérien), contre : résolus au point de
  passage le plus proche du ballon.
- Tacle : probabilité selon tacle/dribble/force, angle (face, côté, dos), état
  du porteur (contrôle en cours) ; risque de faute, d’avertissement,
  d’expulsion, de penalty.

### Tactique collective (`engine/tactics.js`)
- **Ligne défensive** : hauteur selon la position du ballon, la consigne et la
  pression sur le porteur (elle recule face à un porteur libre).
- **Affectations** : un presseur (ou un « contenant » au-delà de la zone de
  pressing), une couverture côté but, des marquages par menace, un doublement
  près du but, le reste en zone.
- **Position de référence** (`shapeTarget`) : en attaque (position offensive du
  poste, translatée avec le ballon, bornée par le hors-jeu), en défense (ligne +
  profondeur du poste, bloc qui se resserre près du but). La **mentalité**
  individuelle décale cette référence (prudent : −13 m, offensif : +11 m).

### Règles
Hors-jeu au moment de la passe, touches, corners, sorties de but, coups francs
(mur, centres), penalties, cartons (second jaune = rouge), arrêt du match sous
7 joueurs, temps additionnel, changement de côté à la mi-temps.

## 5. Le joueur incarné

### Contrôleur humain (`control/human-controller.js`)
Base : le plan de l’IA (donc placement et marquage cohérents). Modulations :
- `p.mentality` (posture) et `p.tightMarking` (marquage serré) : lus par la
  tactique d’équipe ;
- `p.intent` : intention temporaire issue d’une décision (`lunge`, `jockey`,
  `shepherd`, `overlap`, `underlap`, `support`, `recover`, `counterpress`,
  `cutlane`, `track`, `holdline`, `farpost`, `stayWinger`, `counterReady`,
  `call`). `intentPlan` traduit chaque intention en cible/allure et, le cas
  échéant, en action (tacle au contact). Le moteur tient aussi compte de
  certaines intentions (un défenseur qui temporise réduit les chances de
  dribble de l’attaquant, l’IA alliée privilégie la passe vers un joueur qui
  dédouble ou appelle le ballon).

### Directeur de situations (`control/situations.js`)
Crochet appelé à chaque pas : il détecte, **dans l’état courant**, les
situations du tableau du README, construit les options (avec aperçu calculé
par le vrai plan moteur), suspend le match et attend `resolve(id)`. Fréquence
réglable (`off`, `key`, `all`) avec un intervalle minimal entre deux pauses ;
en dehors des pauses, la même situation est résolue « à l’instinct » sans
interrompre le jeu, pour que le comportement reste cohérent.

Après chaque choix, une fenêtre de 6–9 s observe les événements pour
déterminer et raconter la conséquence (`situation_outcome`) : tacle gagné,
élimination, hors-jeu, interception, frappe adverse, but…

### Évaluation (`rating/evaluator.js`)
Échantillonnage toutes les 0,5 s de jeu + événements.

| Composante | Poids | Mesures |
|---|---|---|
| Consignes | 25 % | posture = consigne (temps), marquage serré si demandé (distance au vis-à-vis), conformité des choix au plan du coach |
| Placement | 28 % | sans tâche particulière : écart à la position de référence (calculée avec la mentalité du coach) ; alignement sur la ligne ; côté but par rapport au vis-à-vis |
| Défense | 27 % | tacles, interceptions, contres, dégagements, duels, fois éliminé, fautes, frappes/buts du vis-à-vis |
| Ballon | 20 % | passes réussies/interceptées, passes clés, centres, dribbles, pertes |

Faits décisifs ajoutés directement : but (+1,2), passe décisive (+0,8), erreur
dans les 10 s précédant un but encaissé (−0,9), penalty concédé (−0,8),
expulsion (−2). La note reste proche de 6 en début de match (pondération par
le temps joué). Étalonnage : un latéral piloté par l’IA, respectant les
consignes, obtient en moyenne 6,0 à 7,1.

## 6. Calibrage (IA contre IA, 16 matchs de 2×45′)

| Mesure (par match) | Moteur | Ordre de grandeur réel |
|---|---|---|
| Buts | 2,7 – 3,2 | 2,7 |
| Tirs | 36 – 39 | 24–26 |
| Tirs cadrés | 42 % | 33–35 % |
| xG | 3,1 | 2,6–2,9 |
| Passes (réussite) | ~1 220 (81 %) | 900–1 000 (80–85 %) |
| Fautes / jaunes / rouges | 19 / 3,3 / 0,3 | 22 / 3,8 / 0,15 |
| Corners | 2,5 | 9–10 |
| Hors-jeu | 1,5 | 3–4 |
| Buts / xG | ~1,0 | ~1 |

Écarts connus à travailler : trop de tirs, trop peu de corners et de
hors-jeu, centres un peu nombreux. Coût : ~10 s de calcul (Node) pour 90
minutes simulées, soit ~2 ms par seconde de jeu : un facteur 16× en direct
reste très léger, y compris sur smartphone.

## 7. Tests

`npm test` (node:test) couvre :
- RNG (déterminisme, distribution), géométrie, repère d’équipe ;
- physique du ballon (intégration pas à pas = solution analytique, fonctions
  inverses, point de chute d’un ballon aérien) ;
- hors-jeu et sorties de balle ;
- xG (distance, angle, défenseur sur la trajectoire), probabilité de passe ;
- match complet sans NaN ni joueur hors limites, statistiques plausibles,
  déterminisme par graine, variété des déroulés ;
- joueur incarné : contrôleur et consignes, situations générées et résolues
  avec leurs conséquences, effet réel d’un choix (dédoubler vs soutien),
  appel de balle, note dans [1, 10] et sensible aux consignes et aux faits.

`npm run smoke` lance le prototype dans Chromium (ordinateur + smartphone),
répond aux décisions et vérifie l’absence d’erreurs.

## 8. Étendre

- **Autre poste jouable** : `createSession` choisit `HUMAN_SLOT` ; il suffit de
  brancher `HumanController` sur un autre poste et d’ajouter au directeur les
  détecteurs de situations propres à ce poste (le reste est générique).
- **Systèmes tactiques** : une formation = une liste de postes (`formations.js`)
  avec positions défensive/offensive et rôle ; les consignes collectives
  (pressing, hauteur de ligne, largeur, tempo) sont déjà des paramètres continus.
- **Mode carrière** : le moteur consomme des définitions de clubs et de joueurs
  (attributs 1–100) et produit un journal d’événements + rapport de note ; la
  progression, la fatigue entre matchs, la confiance ou la relation au coach
  pourront s’y brancher sans toucher au moteur.
- **Multijoueur / replays** : la simulation étant déterministe par moteur et
  pilotée par contrôleurs, un replay = graine + liste horodatée des décisions.
