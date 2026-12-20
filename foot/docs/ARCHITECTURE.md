# Architecture technique — moteur de match V0.2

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
             call.js              demande de ballon (évaluée par le porteur)
             orders.js            ordres tactiles (sélection d'un partenaire ou d'une zone)
diagnostics/ stillness.js   détection des immobilisations anormales
rating/      evaluator.js   notation individuelle
commentary/  fr.js          commentaire textuel
game/        session.js     assemblage d’une partie (utilisé par l’interface et les tests)
             pacing.js      rythmes (Temps forts / Immersif / Complet), implication, paramètres de mise en scène
             presenter.js   lecture différée : enregistrement des images, ralentis, revoir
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
  `call` ; V0.1 : `boxrun`, `edge`, `split`, `harass`, `tacticalFoul`,
  `giveandgo`, `goto`). `intentPlan` traduit chaque intention en cible/allure et, le cas
  échéant, en action (tacle au contact). Le moteur tient aussi compte de
  certaines intentions (un défenseur qui temporise réduit les chances de
  dribble de l’attaquant ; une passe vers un joueur qui dédouble, appelle ou
  attaque la surface est jouée dans sa course). Depuis la V0.1, l’appel ne
  donne plus aucun bonus à la passe : c’est le porteur qui l’évalue (§ 9).
- `p.carryTo` : conduite de balle ordonnée par sélection tactile.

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

| Mesure (par match) | V0 | V0.1 (après correction du porteur fantôme) | Ordre de grandeur réel |
|---|---|---|---|
| Buts | 2,7 – 3,2 | 3,6 | 2,7 |
| Tirs | 36 – 39 | 34,8 | 24–26 |
| Tirs cadrés | 42 % | 40 % | 33–35 % |
| xG | 3,1 | 2,8 | 2,6–2,9 |
| Passes (réussite) | 81 % | 82,4 % | 80–85 % |
| Fautes | 19 | 22 | 22 |
| Corners | 2,5 | 2,6 | 9–10 |
| Hors-jeu | 1,5 | 0,8 | 3–4 |
| Buts / xG | ~1,0 | 1,29 | ~1 |

La correction de l’immobilisation (§ 9) remet en jeu des joueurs qui restaient
figés : le jeu est plus fluide, un peu plus de buts par rapport aux xG.
Conformément à la demande, **aucun rééquilibrage** n’a été fait en V0.1.
Écarts connus : trop de tirs, trop peu de corners et de hors-jeu. Coût :
~10 s de calcul (Node) pour 90 minutes simulées ; le mode Temps forts (×90)
reste léger, y compris sur smartphone (≤ 180 pas de simulation par image).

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
  appel de balle, note dans [1, 10] et sensible aux consignes et aux faits ;
- V0.1 (`tests/v01.test.js`) : aucune immobilisation incohérente
  (`StillnessMonitor`), demande de ballon toujours évaluée et jamais imposée
  sous 80 %, durée réelle du mode Temps forts, absence de répétition
  rapprochée des situations, choix instinctifs exclus du respect des
  consignes, ordres tactiles, présence de la sauvegarde V0.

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

## 9. V0.1 — expérience de match

### Immobilisation (`engine/actions.js`, `engine/match.js`, `diagnostics/stillness.js`)
Cause : `gainPossession` ne remettait pas à zéro `hasBall` de l’ancien porteur
quand le ballon lui était pris directement (tacle, interception au pied). Le
joueur restait marqué « porteur » ; `thinkAll` saute les porteurs, il n’était
donc plus jamais réévalué et restait figé pendant que le match continuait
(≈ 40 épisodes par match, tous joueurs confondus, latéral incarné compris).
Corrections : remise à zéro dans `gainPossession`, nettoyage des drapeaux
périmés à chaque pas, `thinkAll` ne saute que le porteur réel en phase de jeu.
`StillnessMonitor` signale uniquement les incohérences (`blocked`,
`no_think`, `stale_ball`, `stale_wait`, `frozen_intent`) et ignore les arrêts
justifiés (ligne tenue, coup de pied arrêté, cible atteinte, joueur sonné).
Mesure : 0 épisode sur 8 matchs (contre ≈ 40 par match avant).

### Demande de ballon (`control/call.js`)
`requestBall` cherche l’espace libre le plus proche (4 à 10 m, du côté du but
adverse, jamais hors-jeu ni à moins de 5 m de la touche) et y envoie le
joueur. Le porteur IA appelle `respondToCall` à chacune de ses décisions pendant l’appel : il
accepte si la passe est déjà son meilleur choix, ou si sa réussite estimée
est ≥ 80 % et sa valeur proche de son meilleur choix ; sinon il refuse avec la
raison (hors-jeu, hors de portée, ligne fermée, marqué de trop près, il
préfère une autre option). `trackCallOutcomes` publie ensuite l’issue (reçu,
intercepté, perdu, sans suite).

Audit V0 (moteur V0, 12 graines, un appel toutes les 8 s) : la réussite des
passes vers le latéral tombait de 83 % à 24 %, celle de l’équipe de 80 % à
65 %, la possession de 46 % à 31 %, et les xG concédés doublaient (0,47 →
0,92).

Audit V0.1 (24 graines identiques avec et sans appels, matchs de 2×15′) :

| | sans appel | un appel toutes les 30 s | un appel toutes les 8 s (abus) |
|---|---|---|---|
| Demandes acceptées / refusées ou sans suite | — | 5 / 33 | 17 / 89 |
| Réussite des passes vers le latéral | 82 % | 76 % | 65 % |
| Réussite des passes de l’équipe | 79,8 % | 79,3 % | 78,4 % |
| Possession | 44,5 % | 41,5 % | 42,8 % |
| xG concédés | 0,45 | 0,57 | 0,43 |

Les pertes de balle dues au bouton ont disparu (réussite des passes de
l’équipe quasi inchangée). Il reste un coût tactique : en appelant, le
latéral quitte sa zone et se propose plus haut, dans des espaces plus
disputés. Les écarts d’xG concédés ne sont pas significatifs (ils varient
dans les deux sens selon la fréquence).

### Situations (`control/situations.js`)
Onze types répartis en quatre familles (Défense, Transition, Attaque, Ballon).
Les options sont construites à partir de l’état réel (espace dans le couloir,
partenaire en aide, différence de vitesse, attaquants au second poteau,
alignement de la ligne, options de passe du moteur) et du contexte
(`context()` : minute, score, fatigue, carton, posture). La consigne du coach
s’adapte au score et à la minute. Filtrage : intervalle global, intervalle par
type (9 minutes de match en mode Clés), **impact minimal** (seules les
situations à fort enjeu suspendent le match) et au moins deux options
crédibles (balle au pied : options hors d’une fenêtre de valeur écartées ; si
une seule est raisonnable, le joueur agit à l’instinct sans interruption). La
lecture du jeu (`read`) ajoute un bruit déterministe lié à l’attribut
Placement : les risques affichés sont des estimations, pas la vérité. En
mode Clés : ≈ 16 situations par match de 2×45′, 9 types différents.

### Rythme (`game/pacing.js`)
Le moteur avance toujours au même pas ; seul le nombre de pas par seconde
réelle change. `involvement()` classe l’instant (`key`, `player`, `danger`,
`calm`) et `Pacer` en déduit la vitesse (×2,5 / ×12 / ×6 / ×90) : ralenti
immédiat, maintien 0,35 s, ré-accélération progressive. Durée réelle mesurée
(`estimateRealDuration`, 4 s par décision) : 4,2 à 5,9 minutes pour 90′.

### Ordres tactiles (`control/orders.js`)
`ordersAt(match, p, point)` retourne les ordres pertinents à cet endroit
(passe à un partenaire, passe dans l’espace, conduite, appel ici, se placer,
marquer un adversaire) avec la réussite estimée par le moteur ou la raison
d’indisponibilité. Garde-fous : délai de 2,5 s entre deux ordres, portée de
30 m, aucune action impossible (hors-jeu, ligne fermée < 12 %). Les ordres
sont des intentions exécutées avec les attributs du joueur.

### Notation (`rating/evaluator.js`)
- Normalisation : la défense et le ballon sont ramenés à une note via
  `6 + 3,6·tanh(0,55·z)` (z = écart à la moyenne d’un latéral IA, rapporté au
  temps joué) ; la défense ne sature plus à 10.
- Choix automatiques : les choix « à l’instinct » ne comptent pas dans le
  respect des consignes ; leurs conséquences négatives sont divisées par deux
  et marquées « (instinct) ».
- Travail sans ballon rendu explicite (`rating_note`, affiché en direct) :
  repli défensif efficace / trop lent, vis-à-vis contenu / a pu filer, second
  poteau fermé, hors-jeu provoqué, adversaire servi seul, faute tactique.
- Étalonnage : latéral IA 6,2 ± 1,0 (4,5 à 7,8).

## 10. V0.2 — lisibilité des décisions (`game/presenter.js`)

Problème : en accéléré, le passage direct de ×90 à une image figée rendait le
contexte d’une décision difficile à lire. Les seuls indices géométriques
(`SituationDirector.anticipate`) ne préviennent que 2 à 3 s simulées avant
une décision, soit quelques centièmes de seconde réelle à ×90 : trop tard pour
ralentir sans à-coup.

**Lecture différée.** Le `Presenter` fait avancer le moteur légèrement en
avance sur l’affichage et enregistre une image par pas (positions,
orientation, ballon, lignes, vitesse souhaitée pour cet instant).
L’affichage rejoue ces images. L’avance est juste suffisante pour voir venir
un ralentissement : `τ · v` secondes simulées (τ = 0,3 s réelle), soit au
plus ≈ 0,3 s réelle de retard. Les commandes du joueur restent réactives ;
une sélection tactile rejoint d’abord le moteur (`sync`) pour agir sur l’état
réel.

**Ralentir avant, jamais après.** Pour qu’une image située Δ secondes
simulées plus loin soit atteinte à la vitesse v_f, la vitesse courante est
plafonnée à `v_f + Δ/τ` (décélération exponentielle). Une décision en attente
au bout du tampon impose en plus le profil `1,3 · (1 + Δ/1,0)` : ≈ ×4,5 trois
secondes simulées avant, ≈ ×2,5 une seconde avant, ×1,3 à l’arrivée. La
feuille de décision s’ouvre quand l’affichage rejoint le moteur. Après le
choix, `aftermathCap` montre l’exécution à ×1,6 pendant 1,7 s simulée, puis
ré-accélère sur 2 s simulées. Le même mécanisme plafonne la vitesse choisie
dans les modes Immersif et Complet.

**Mise en évidence.** `actorsOf(sit)` liste les joueurs concernés (joueur,
porteur, adversaire ciblé, partenaires des options). Le rendu ajoute un halo
discret, souligne le ballon et atténue légèrement les autres joueurs.
L’intensité croît à l’approche de la décision, reste pendant le choix et
décroît pendant l’exécution. Hors décision, l’anticipation géométrique ne
sert qu’à un halo léger (elle ne ralentit plus le jeu, pour éviter les
fausses alertes).

**Revoir.** Les 14 dernières secondes simulées restent en mémoire. « Revoir »
rejoue les 5 secondes précédant la décision à ×1 à partir de ces images.
L’état du moteur n’est pas touché : vérifié par test, avec positions, temps,
ballon et nombre d’images identiques avant et après.

**Synchronisation.** Les retours d’interface (commentaire, toasts, appel,
notes) sont mis en file avec leur instant simulé et affichés quand l’image
correspondante est montrée.

**Garanties testées** (`tests/v02.test.js`) :
- un match joué à travers la mise en scène, revoirs compris, est strictement
  identique au même match simulé directement (mêmes décisions aux mêmes
  instants, mêmes positions finales) ;
- la fréquence des décisions est donc inchangée ;
- toute décision est atteinte à ≤ ×1,4, et à ≤ ×4,5 dans la seconde et demie
  réelle qui précède ;
- la durée d’un 2×45′ en Temps forts reste raisonnable.

## 11. V1 — carrière et tous les postes

Principe : le moteur reste inchangé dans sa structure (contrôleurs, situations,
évaluation) ; la V1 ajoute des **couches de données et de règles par poste**
et une **couche carrière** sans état caché.

### Postes (`roles/`)
- `roles.js` : familles, postes de création → (famille, système, créneau),
  repère « côté » (`sv`, `sideWorld`) : une situation de couloir est écrite pour
  la gauche et retournée pour la droite (v' = 68 − v).
- `intents.js` : intentions propres aux postes (gardien, central, milieux,
  attaque) → plan {cible, allure, mode} pour `HumanController`. Actions
  explicites (duel au pied du gardien, poings, ordre de ligne) uniquement hors
  aperçu.
- `packs.js` : par famille, `detect` (situation à proposer), `anticipate`
  (approche pour le ralenti V0.2) et `onBallPicks` (choix balle au pied).
  Le latéral utilise toujours le code V0.2 de `control/situations.js`.
- `briefing.js` : vis-à-vis et consignes par famille et style adverse.

### Évaluation
`rating/role-evaluator.js` (axes par famille, normes dans `rating/norms.js`,
calibrage `tools/calibrate-roles.mjs`) ; `rating/evaluator.js` pour le latéral.
Les deux exposent `report().axes`, utilisé par l’interface.

### Carrière (`career/`) — données pures, sérialisables
- `player.js` : profil → attributs (profil type du poste − 12, âge, archétype,
  taille, aptitudes), niveau, forces/faiblesses, validation.
- `drills.js` : `DrillRun` (mise en scène d’un atelier dans un vrai `Match`,
  états build → decision → after → done), juges, `evaluateOptions`
  (contrefactuel : même graine jusqu’à la décision, RNG réinitialisé par suite),
  `readingScore`.
- `detection.js` : plan de la journée, enregistrement des épreuves, simulation
  à l’instinct, configuration et résumé du match.
- `academies.js`, `recruitment.js` : rapport d’observation et propositions.
- `save.js` : `couloir-gauche.v1.save`, versionnée, stockage injectable.
- `career.js` : transitions création → détection → propositions → signature.
- `stories/index.js` : histoires = chapitres déclaratifs (match configuré,
  scène…) ; seul le prologue est branché.

### Interface
`ui/career-ui.js` (écrans), `ui/art.js` (portrait, écussons, décors SVG),
`ui/app.js` (match ; `startMatch(cfg)` accepte un club, un créneau, un joueur et
un rappel de fin). `PitchRenderer.setWindow(u0, u1)` zoome sur la zone d’un
atelier.

## 12. V1.1 — ateliers lisibles et huit semaines au centre

### Ateliers (`ui/drill-screen.js`, `ui/renderer.js`)
Écran d’atelier unique, partagé par la détection et les entraînements. Le
moteur et la logique des ateliers (`career/drills.js`) sont inchangés ; seul
l’affichage évolue :
- **cadrage 2-D** : `PitchRenderer.setWindow(u0, u1, v0, v1)` zoome sur la zone
  utile (acteurs au départ et au moment de la décision, ballon), puis élargit la
  fenêtre pour remplir l’écran sans sortir du terrain ; barre d’outils sous le
  terrain (sens de l’attaque, Revoir, Accélérer, légende) ;
- **identification** : anneau pulsé du ballon, traînée et trajectoire prévue,
  étiquettes nommées des joueurs concernés, zones et flèches numérotées des
  choix, zone de danger ;
- **revoir** : images enregistrées à chaque pas (positions, ballon), rejouées
  au ralenti avant la décision ou de la décision à la fin ;
- **rythme** : la construction est accélérée tant que la décision est loin,
  ralentit à l’approche, la suite est jouée puis accélérée ; bouton Accélérer.
  Le pas de simulation n’est jamais modifié, seulement la cadence d’affichage ;
- **explications** : chronologie des conséquences du choix (+x,x s), calcul de
  la note par juge, et, pour la lecture du jeu, comparaison contrefactuelle des
  options.

### Saison (`career/season.js`) — données pures, sérialisables
- `createSeason(career)` : effectif persistant (un titulaire et une doublure par
  créneau, plus deux vrais concurrents au poste du joueur, trois au poste à deux
  créneaux ; niveaux dérivés du prestige et du temps de jeu du centre),
  championnat de 10 équipes (centres de prestige voisin + équipes fictives),
  calendrier par la méthode du cercle (8 journées).
- Semaine : `startWeek` (récupération, conseil du coach `coachAdvice`,
  événement `pickEvent`) → `setFocus`/`confirmPlan` → `completeSession` ×3
  (note jouée ou `simulatedScore`) → `resolveEvent` → `computeSelection` →
  `recordWeekMatch` (résumé moteur ou résultat de Poisson si le joueur ne joue
  pas) / `chooseAlternative` → `closeWeek`.
- Progression : expérience par séance = qualité × intensité × marge vers le
  potentiel × fatigue × hasard ; 62 % vers l’axe choisi, le reste vers les
  axes que la séance sollicite. Un cran = +1 sur chaque attribut lié ; coût
  proportionnel au nombre d’attributs et croissant (`xpNeeded`).
- Sélection : score = niveau + forme + confiance − fatigue + bruit, poste par
  poste ; banc de 7 (un par poste d’abord). Les raisons sont rédigées à partir
  des mêmes grandeurs.
- Aléa : chaque tirage dérive de `hashSeed(graine:clé:semaine)`, indépendant de
  l’ordre des appels ; une même carrière avec les mêmes choix donne la même
  saison.

### Match de la semaine
`weekMatchConfig` construit les deux clubs (onze du coach en `overrides`,
attributs des coéquipiers dérivés de leur niveau par `memberAttrs`) et la
consigne. `game/session.js · enterAtHalftime(session, player)` joue la première
période sans interaction (créneau tenu par le titulaire), remplace l’identité et
les attributs, rafraîchit l’endurance et crée une nouvelle évaluation ; le
moteur n’est pas modifié. `app.js` accepte `cfg.prepare(session)`.

### Sauvegardes (`career/save.js`)
Index `couloir-gauche.careers` + une entrée `couloir-gauche.career.<id>` par
carrière. `migrateV1` importe une fois la sauvegarde V1 (`couloir-gauche.v1.save`)
sans la modifier : l’archive `foot/v1/` continue de la lire. Données
corrompues ignorées.

## 13. V1.2 — habilités, expérience, entraînement, refonte

### Habilités (`career/skills.js`, `engine/attrs.js`)
Six groupes (Physique, Technique, Offensive, Défensive, Mentale, Gardien). Chaque
habilité est **un attribut du moteur** (`ENGINE_SKILLS`) : aucune n’est
décorative. `completeAttrs` complète les anciens profils (V1, V1.1) et dérive les
agrégats internes `passing`, `technique`, `decisions` ; `aggression` et
`workRate` sont des **traits** (tempérament), pas des habilités. Le moteur lit
directement les habilités fines : frappe selon le geste (`strikeSkill` : finition,
tir de loin, volée, tête), pied faible (`onWeakFoot`), passes courtes / longues,
centres, contrôle, concentration (`lapse` : erreurs de fin de match), sorties et
jeu au pied du gardien.

### Expérience (`career/progression.js`, `rating/xp-ledger.js`)
- Jauge 0–100 % par habilité ; à 100 % : +1 et la jauge repart du reliquat.
- `XpLedger` écoute les événements du moteur pendant le match et crédite des
  points bruts aux habilités sollicitées (passe → passes courtes / longues,
  dribble → dribble + agilité, duel → marquage, arrêt → réflexes / placement…).
  `matchRawXp` ajoute le travail sans ballon (placement, appels, volume de
  course, concentration) au prorata du temps joué.
- `season.matchXp` ramène le total brut d'un match à une enveloppe par poste
  (`MATCH_RAW_NORM`, mesurée) bornée à 0,75–1,3, puis la répartit au prorata des
  actions : les postes peu sollicités ne sont pas pénalisés, les très gros
  matchs rapportent plus sans exploser.
- `ratingMultiplier(note)` : 0,4 (note ≤ 3,7) → 0,85 (6,5) → 1,25 (9). La note fixe le
  multiplicateur, les actions désignent les habilités.
- `grantXp(store, brut, {key, mult, age, profile})` : `key` unique par source
  (`w3:s1`, `w3:match`, `w3:alt`, `w3:event`) — une source déjà créditée est
  refusée (pas de double XP, même en rechargeant). Facteur d'âge (16 ans : 1,3 ;
  0,92 à 20 ans, 0,43 à 25, 0,08 à 30), talent individuel, rendements décroissants vers le plafond
  (`marginFactor`).
- Joué ou simulé : le même moteur produit les mêmes événements, donc le même
  relevé ; aucune pénalité de simulation.

### Entraînement (`career/training.js`)
- `defaultProgram` / `setProgram(season, {mode, skills, saveDefault, intensity})`
  : programme du coach (`recommendSkills` : poids du poste × marge, pénalité de
  répétition) ou personnalisé (1 à 3 habilités) ; le programme par défaut
  enregistré prépare chaque semaine et la semaine express.
- `buildSessions` : deux ateliers ciblés + une opposition à thème. Pour chaque
  habilité, des ateliers compatibles avec la famille (`FAMILY_DRILLS`,
  vérifiés) et une variante (base, côté opposé, plus de pression, espace
  réduit) ; habilités sans atelier : préparation athlétique ou travail
  spécifique. `sessionRawXp` : 55 % à l'habilité de la séance, 15 % aux autres
  du programme, le reste aux habilités naturelles de l'atelier.
- `expressIntensity` : récupération si blessé ou fatigue ≥ 66, préférence du
  joueur sinon (pas d'« intense » au-delà de 45 de fatigue).

### Ateliers (`career/drills.js`, `ui/drill-screen.js`, `ui/renderer.js`)
Nouveaux ateliers V1.2 : contrôle orienté, conservation à une touche,
renversement, frappe de loin, reprise de volée, lecture de passe, arrêt sur tir.
`VARIANTS` : miroir (sauf latéraux / ailiers, côté fixe), pression
(adversaire supplémentaire, positions resserrées), espace réduit. Le rendu
réserve la place de chaque joueur avant de poser les étiquettes
(`placeLabel`), trace les lignes de passe, distingue partenaires (anneau plein)
et adversaires (anneau pointillé), et garde l'orientation choisie à
l'ouverture (`lockPortrait`). Options lettrées et colorées : un toucher
prévisualise (trajectoire, détail, risque estimé), un second valide.

### Notation
- Normes mesurées par `tools/calibrate-v12.mjs` dans les contextes joués
  (détection, championnat du centre, Match rapide), écart-type plancher 0,05
  sur les ratios (placement, mouvement) pour éviter les notes extrêmes dues au
  contexte.
- `applyCoachMentality(session, m)` : la consigne de mentalité du coach est
  donnée au joueur **et** sert de référence à l'évaluation. Avant la V1.2, la
  carrière ne changeait que la mentalité du joueur : la suivre comptait comme
  un écart (Consignes ≈ 4/10, placement mesuré sur une autre forme d'équipe).
- Latéral : placement attendu selon le style adverse (`FB_PLACEMENT_BY_STYLE`).
- Une même pénalité nommée n'est comptée qu'une fois par séquence (5 s) ; les
  petits gains répétés (récupération, repli) une fois par 3 s.
- Audit : `tools/audit-ratings-v12.mjs` (titulaire, entrée à la mi-temps,
  Match rapide ; moyenne, dispersion, extrêmes, doublons, situations).

### Sauvegardes (`career/save.js`, `career/migrate.js`)
Nouvel espace `couloir-gauche.v12.careers` / `couloir-gauche.v12.career.<id>`
(version 3). Les carrières V1.1 sont importées une fois (`importV11`) et
converties (`upgradeCareer` : habilités dérivées des attributs, jauges amorcées
par l'expérience partielle des anciens axes, programme, séances non faites
reconstruites), les originales restent lisibles par `foot/v11/`.

### Interface (`ui12.css`, `ui/career-ui.js`, `ui/season-ui.js`, `ui/art.js`)
Coque `.g-shell` (barre haute, vue, navigation basse en cinq rubriques), plateau
de tuiles `.g-board` défilant horizontalement en paysage (repli en grille en
portrait), volets `.g-pane`. `#rotate` invite à tourner le téléphone (ignorable).
`art.js` : maillot (`jerseySvg`, motif par club), illustrations de tuiles
(`tileArt`).

## 14. V1.2.1 — exercices en 2,5D, ergonomie mobile, identité visuelle

### Rendu des exercices (`ui/view3d.js`, `ui/drill-screen.js`)

- `PitchView3D` a la même interface que `PitchRenderer` (`draw(match, alpha)`,
  `overlay`, `setWindow`, `resize`, `portrait`) et partage le même canevas et
  la même surcouche (flèches, zones, trajectoires, étiquettes). Il ajoute
  `setFocus` (points d'intérêt de la situation) et `setCamera`.
- Lecture seule : positions, orientations (`facing`), vitesses, ballon
  (`x, y, z`), trajectoire prévue (`match.traj`) et événements du moteur.
  Aucune physique propre, aucun appel qui modifie le match. Test :
  `tests/v121.test.js` rejoue six exercices avec et sans dessin (2D et les
  trois caméras) et compare l'état du moteur à chaque pas.
- Projection perspective sur Canvas 2D (pas de WebGL) : repère 3D X = sens
  de l'attaque, Y = gauche, Z = haut ; découpage au plan proche ; tri par
  profondeur des buts, joueurs et ballon ; silhouettes « billboard »
  orientées (foulée, sens du corps) ; anneaux au sol (vous, partenaires,
  adversaires) ; ombre et repère de hauteur du ballon ; point de chute des
  ballons aériens ; indicateur de ballon hors cadre.
- Caméras (`CAMERAS`) : `haute` (tactique), `oblique` (duels,
  déplacements), `joueur` (derrière le joueur, suit sa translation sans
  rotation). Cadrage automatique par recherche de distance sur les points
  utiles de la situation (acteurs, ballon, flèches des options, poteaux).
  Caméra recommandée par exercice : `recommendedCamera(templateId)`.
- Aperçu des options : « fantômes » (coureur ou ballon translucide qui
  parcourt la flèche) en plus des flèches et zones existantes.
- Bascule : `setView` (2D, haute, oblique, joueur), préférence
  `localStorage['cg.drillView']`. Repli automatique en 2D si le dessin dépasse
  24 ms en moyenne glissante après 60 images (`sessionStorage['cg.drillSlow']`)
  ou en cas d'erreur de dessin.

### Apparence (`ui/look.js`, `ui/portrait.js`, `ui/scenes.js`)

- `resolveLook(profile)` : une seule description (teint, coupe, couleur,
  forme du visage, barbe, `ageStage`) pour le portrait et la silhouette sur le
  terrain. Les champs absents des anciennes sauvegardes sont déduits du nom,
  sans écrire dans la sauvegarde. `ageStage` (0 à 3) prépare le
  vieillissement (mâchoire, rides, cheveux grisonnants).
- `portraitSvg` : portrait vectoriel semi-réaliste au maillot du club (motif
  par club). `avatarSvg` (art.js) délègue à ce module.
- `scenes.js` : stade de nuit, centre d'entraînement, vestiaire.

### Mobile (`ui121.css`, `manifest.webmanifest`, `icons/`)

- Surface réelle : `100dvh`, zones sûres (`env(safe-area-inset-*)`), aucun
  débordement horizontal. Exercices en grille terrain + panneau ; « Valider »
  et « Continuer » toujours visibles. Paysage court : barre de navigation
  latérale, tuiles en grille sans défilement horizontal.
- PWA : manifeste `display: standalone`, sans verrouillage d'orientation ni
  service worker (pas de cache hors ligne : une mise à jour du site est vue
  immédiatement). Invitation discrète à l'installation sur iOS Safari.

## 15. Application iOS (Capacitor) — `foot/app-ios/`

Même code que le web : `app-ios/scripts/build-web.mjs` copie `index.html`, les CSS, `src/` et
`icons/` dans `app-ios/www/` (contrôle des imports, aucune URL distante), puis `cap sync ios`
les place dans le projet Xcode (`app-ios/ios/App`). Aucune modification du moteur ni de la carrière.

- `src/platform/platform.js` (partagé) : `isNative()` / `platformName()` ; `native(plugin, méthode, options)`
  appelle un plugin Capacitor sans bundler (`Capacitor.Plugins` ou `Capacitor.nativePromise`) et rend
  `null` sur le web. `platformStorage()` : sur iOS, enveloppe de `localStorage` qui recopie chaque clé
  `couloir-gauche.*` dans *Preferences* (stockage natif) ; `restoreStorage()` au démarrage recharge ce
  qui manquerait dans la vue web. `exportTextFile()` (iOS : Filesystem › Documents puis Share ; web :
  téléchargement), `pickTextFile()`, `onBackground()` / `onForeground()` (visibilité + plugin App),
  `bootPlatform()` (classes `app-native app-ios` / `app-web`, restauration).
- `src/career/transfer.js` : format `couloir-gauche/carrieres` v1 ; `exportCareers()` met les
  enregistrements V1.2 bruts dans un JSON ; `importCareers()` valide (format, version, taille, id),
  n'écrase jamais (identique : ignorée ; différente au même id : copie sous un nouvel id), puis passe
  par `loadCareer` / `saveCareer` pour la validation et l'index.
- `ui/app.js` : passage en arrière-plan pendant un match → pause (le temps de décision est figé).
  `ui/career-ui.js` : sauvegarde immédiate en arrière-plan, tuile Sauvegardes (Exporter / Importer).
- `ui121.css`, section « iPhone plein écran » : retraits `env(safe-area-inset-*)` des écrans qui ne
  les géraient pas, plateau d'accueil en grille qui tient dans la largeur, tuiles qui grandissent
  avec leur contenu en paysage court. Profite aussi au site.
- Natif : `Info.plist` (paysage seul, plein écran, barre d'état masquée, partage de fichiers,
  `ITSAppUsesNonExemptEncryption = NO`), `App.swift` (barre d'état et indicateur d'accueil discrets),
  icône et écran de lancement générés par `scripts/make-assets.py`.
- Tests : `tests/app-ios.test.js` (aller-retour web ↔ app, non-écrasement, fichiers invalides,
  stockage natif simulé). Audit : `app-ios/scripts/audit-iphone.mjs` (6 tailles d'iPhone, zones sûres
  émulées par le protocole DevTools, pont Capacitor simulé).

## 16. Compilation iOS automatique (GitHub Actions)

`.github/workflows/ios.yml` (seul fichier hors de `foot/`) : job `tests` (Ubuntu, `node --test`) et job
`ios` (macOS 26, Xcode 26). Modes : `verification` (non signé + simulateur, sans secret), `compte`
(clé API App Store Connect, enregistrement de l'identifiant), `testflight` (signature dans le nuage,
envoi TestFlight « test interne uniquement »). Les secrets Apple sont dans l'environnement GitHub
`apple`, invisible du mode `verification`. Scripts : `app-ios/scripts/ci/`. Repère technique
`couloir-gauche.app.boot` (iOS seulement, `recordBoot()` de `platform.js`) : nombre de lancements et
dernière erreur JS, relu par le simulateur pour vérifier démarrage, plugin Preferences réel et
restauration après effacement de WebKit. Guide utilisateur : `app-ios/GUIDE-IPHONE.md`.


## 17. V1.3 — saisons complètes, parcours, monde vivant

Nouveaux modules (`src/career/`) :

| Module | Rôle |
|---|---|
| `calendar.js` | calendriers (`buildCalendar('first'|'full')`), dates sportives, championnat aller-retour (`doubleRoundRobin`, `completeFixtures`), simulation de journées (`simulateRound`, Poisson), coupe à élimination directe (`createCup`, `playCupRound`), classement (`leagueTable`) |
| `world.js` | catégories (`CAT`, `eligible`), clubs (centres, formateurs, pros, amateurs) avec niveaux par catégorie, joueurs persistants (`makePlayer`, `fillSquad`), croissance (`annualGrowth`, `weeklyGrowth`), intersaison du monde (`advanceWorld` : progression, promotions, libérations, retraites, recrutement, dérive des niveaux) |
| `pathway.js` | réputation par interlocuteur (`repAfterMatch`, `repWeekly`), jalons (`milestone`), objectifs, mérite (`meritOf`) et seuils (`thresholdOf`), décision de fin de saison (`seasonDecision`), offres (`makeOffers`), perspectives ; bases V1.4 (`contractFor`, `emptyMarket`) |
| `history.js` | fiche de saison (`seasonRecord`), récompenses, statistiques par poste, totaux de carrière |
| `journey.js` | modèle de carrière 3 : création (`ensureSeason`), migration (`upgradeTo13`), fin de saison (`endSeason`), réponse du joueur (`resolveIntersaison`), nouvelle saison (`startSeason`) |
| `pace.js` | match rapide statistique (`quickMatch`, calibré sur le moteur), avance rapide (`advance`) avec arrêts (`stopBefore`) |

`season.js` reste le cœur de la semaine (programme, séances, événements,
sélection, match, bilan) ; il lit désormais le calendrier (`calWeek`,
`fixtureOf`), gère convocations, séances avec le groupe supérieur, blessures
graduées, surclassement en cours de saison (`switchCategory`) et fait jouer les
autres compétitions (`playOtherRounds`).

Flux d’une saison :
`createSeason → (startWeek → plan → séances → événement → sélection → match → bilan → closeWeek)* → phase 'over' → endSeason → career.pending → resolveIntersaison → startSeason`.

Les effectifs sont « empruntés » au monde pendant la saison (`checkout`) et lui
sont rendus à la fin (`checkin`) avant `advanceWorld`.

Sauvegardes : espace `couloir-gauche.v13.*` (version 4) ; `importV12` convertit
une fois chaque carrière V1.2 sans toucher à l’original. Tests : `tests/v13.test.js`.
