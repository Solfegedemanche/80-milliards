# Bilan V1.2.1 — Couloir gauche

V1.2.1 ne change ni le moteur, ni les règles de carrière. Elle porte sur trois points :

- la lisibilité des exercices ;
- l'ergonomie sur smartphone ;
- l'identité visuelle.

> **Ce qui a été vérifié, et comment.**
> - **Node** : tests automatiques (`npm test`).
> - **Émulation navigateur** : Chromium piloté par Playwright, aux tailles réelles disponibles dans Safari en paysage (barres comprises), avec bridage du processeur pour simuler des téléphones plus lents.
>
> **Aucun test n'a été fait sur un vrai iPhone.** L'environnement de développement n'a pas d'appareil physique. Les tailles « iPhone » ci-dessous sont des émulations ; la section 9 liste ce qui reste à confirmer sur un appareil réel.

---

## 1. Sécurisation

- **Archive.** La V1.2 complète est copiée dans `foot/v12/` et reste jouable à `/foot/v12/`.
- **Sauvegardes.** Elles ne changent pas de format (espace `v12`, format 3) :
  - une carrière V1.2 s'ouvre telle quelle en V1.2.1 ;
  - les champs d'apparence ajoutés (forme du visage, barbe) sont **facultatifs** : pour une carrière existante, ils sont déduits du nom sans rien écrire dans la sauvegarde ;
  - test : `tests/v121.test.js`.
- **Isolation.** Aucun fichier hors de `foot/` n'est modifié.
- **Modules examinés avant d'intervenir :**
  - rendu (`ui/renderer.js`) ;
  - écran d'exercice (`ui/drill-screen.js`) ;
  - exercices (`career/drills.js`) ;
  - écrans de carrière (`ui/career-ui.js`, `ui/season-ui.js`) ;
  - illustrations (`ui/art.js`) ;
  - styles (`styles.css`, `ui12.css`).

## 2. Exercices : vue 2,5D

**Principe.** Le même exercice peut être regardé en vue tactique 2D (celle de la V1.2) ou en 2,5D, avec trois caméras. Un sélecteur sous le terrain permet de changer de vue à tout moment, y compris pendant l'aperçu et le « Revoir ». La caméra conseillée pour l'exercice est marquée d'un point.

| Caméra | Usage | Exercices concernés |
|---|---|---|
| **Haute** | Lecture tactique : lignes, espaces, distances | Placement, lecture de passe, couverture, pressing, relance… (caméra par défaut) |
| **Oblique** | Duels et déplacements : on voit les corps et les courses | Attaquer un centre, second poteau, duel défensif, dribble, sortir ou rester, gardien sur centre… |
| **Joueur** | Derrière votre joueur, à hauteur d'homme | Finition, frappe de loin, gardien en face-à-face |

La caméra « joueur » n'est pas imposée. Quand elle gêne la compréhension collective, la caméra haute ou la vue 2D restent à un geste.

**Ce que montre la 2,5D :**
- **Silhouettes humaines** : jambes, short, maillot du club, bras, tête et coiffure. Le corps est orienté selon la direction du joueur dans le moteur, et la foulée suit sa vitesse.
- **Votre joueur** : anneau blanc pulsant et étiquette « VOUS » ; sa silhouette porte votre apparence (teint, coupe, couleur).
- **Repères au sol** : anneau plein menthe pour les partenaires, pointillé corail pour les adversaires, petit triangle indiquant l'orientation du corps.
- **Ballon** : ombre au sol, trait vertical et hauteur affichée au-dessus d'un mètre. Pour un ballon aérien, la trajectoire prévue est dessinée avec son point de chute. Un indicateur au bord de l'écran signale un ballon hors cadre.
- **Aperçu de chaque option avant validation** : flèche et zone d'arrivée, plus un « fantôme » qui rejoue l'action en boucle (votre course en silhouette translucide, ou le ballon, en cloche pour un centre ou un ballon piqué). Rien n'est simulé : c'est l'aperçu des flèches du moteur.
- **« Revoir » et conséquences** : inchangés, ils fonctionnent dans toutes les vues.

**Cadrage.** La caméra est calculée une fois pour toute la durée de l'exercice, sur les points utiles :
- vous, les acteurs de la situation et le porteur ;
- les deux adversaires les plus proches du ballon ;
- les extrémités des flèches d'options ;
- les poteaux, si le ballon est près du but.

La caméra « joueur » suit votre déplacement par simple translation, sans rotation, pour ne pas désorienter.

**Extension.** Les 3 exercices demandés (finition, attaque d'un centre, placement et intervention défensive) ont servi de prototype. La 2,5D a apporté un gain réel sur ces trois-là, et le rendu ne dépend d'aucun exercice en particulier : elle est donc disponible sur **tous** les exercices, chacun avec sa caméra conseillée. La vue 2D reste accessible partout.

**Technique.**
- Projection perspective dessinée en Canvas 2D (pas de WebGL, aucune texture ni modèle à télécharger).
- Le module `ui/view3d.js` (environ 35 Ko) remplace le dessin 2D sur le même canevas, avec la même surcouche.

## 3. Moteur préservé

- **Lecture seule.** Le rendu lit les positions, orientations, vitesses, la hauteur du ballon, la trajectoire prévue et les événements du moteur. Il n'a pas de physique propre et ne modifie jamais le match.
- **Hors périmètre, respecté** : pas de joystick, de contrôle arcade ni de mini-jeu de réflexes. Les choix, la notation et l'expérience sont identiques.
- **Équivalence vérifiée de deux façons :**
  1. **Node** (`tests/v121.test.js`). 6 exercices × 3 choix sont joués deux fois : une fois sans affichage, une fois en dessinant chaque pas dans la vue 2D et les trois caméras 2,5D, aperçu des options compris. L'état complet du moteur (positions, orientations, vitesses, ballon, événements) est comparé **à chaque pas** : identique. Le résultat final (score, texte, choix) est identique.
  2. **Navigateur, dans l'interface réelle.** Même graine, même choix, joué en vue 2D, puis oblique, puis joueur : **12 parties sur 12 identiques** (6 exercices × 2 choix ; même score, même texte, même choix enregistré).
- **Matchs.** Ils restent en 2D. Seule la mise en page de la feuille de décision a changé (section 4).

## 4. Ergonomie mobile

Surfaces émulées, avec la taille réellement disponible :

| Appareil (émulation) | Surface CSS | Remarque |
|---|---|---|
| iPhone SE, Safari paysage | 667 × 325 | Barres de Safari déduites |
| iPhone 13, Safari paysage | 750 × 338 | Barres de Safari déduites |
| iPhone 13, écran d'accueil (PWA) | 844 × 390 | Plein écran |
| Pixel 7, Chrome paysage | 915 × 356 | |
| iPad, Safari | 1080 × 740 | |
| Ordinateur | 1366 × 768 | |
| iPhone 13, portrait | 390 × 664 | Avec « Continuer en portrait » |

**Changements :**
- **Exercices.**
  - Écran en deux colonnes : terrain à gauche, panneau de choix à droite ; en portrait, l'un au-dessus de l'autre.
  - Les options sont compactes, sur une colonne.
  - **« Valider » et « Continuer » restent collés au bas du panneau** : ils sont toujours visibles, sans défilement.
  - Les commandes de vue et « Revoir » sont dans une barre sous le terrain : elles ne recouvrent plus le jeu.
  - La légende disparaît sur les écrans très bas.
- **Navigation en paysage court.**
  - Le menu de carrière passe en **barre latérale** avec libellés courts (Accueil, Joueur, Entraîn., Club, Compét.). Elle libère toute la hauteur.
  - Les tuiles se rangent en grille, sans défilement horizontal ni tuile tronquée.
- **Zones sûres.** `viewport-fit=cover`, marges `env(safe-area-inset-*)` (encoche, barre d'accueil) et hauteur `100dvh`, qui suit l'apparition et la disparition des barres de Safari.
- **Match.** En paysage court, la feuille de décision affiche les options côte à côte. Avant, sur iPhone SE, la troisième option était hors de l'écran ; maintenant les trois sont visibles et le terrain reste visible au-dessus.
- **Orientation.**
  - Le verrouillage automatique en paysage de la V1.2 est **retiré**, car il est incompatible avec certains appareils.
  - L'invitation à tourner le téléphone reste, mais on peut la refuser.
- **Installation sur l'écran d'accueil (PWA).**
  - Fichiers : manifeste (`display: standalone`, sans orientation imposée), icônes 180, 192 et 512 px, balises Apple (`apple-mobile-web-app-capable`, barre d'état translucide).
  - Sur iPhone dans Safari, une bannière discrète, sur l'accueil uniquement et refusable une fois pour toutes, indique : Partager → Sur l'écran d'accueil.
  - Safari classique continue de fonctionner normalement.
  - **Pas de service worker**, volontairement : pas de cache hors ligne à invalider, chaque mise à jour du site est vue immédiatement.

**Mesures d'accessibilité des commandes.** Le script de captures vérifie, sur chaque appareil et pour 6 exercices, que toutes les options et le bouton « Valider » sont dans l'écran, et que « Continuer » est visible après le résultat. Il vérifie aussi l'absence de débordement horizontal.

| | V1.2 (avant)* | V1.2.1 (après) |
|---|---|---|
| « Valider » visible sans défiler — iPhone 13 Safari | 0 / 5 | 6 / 6 |
| « Valider » visible sans défiler — iPhone SE Safari | 0 / 5 | 6 / 6 |
| « Valider » visible sans défiler — iPhone 13 écran d'accueil, Pixel 7 | 0 / 5 | 6 / 6 |
| Toutes les options visibles — iPhone SE Safari | 1 / 5 (option C cachée) | 6 / 6 |
| « Continuer » visible après le résultat — iPhone 13 / SE Safari | 0 / 5 (à faire défiler) | 6 / 6 |
| Débordement horizontal (tous écrans, tous appareils) | aucun | aucun |
| Feuille de décision du match, iPhone SE : options visibles | 2 / 3 | 3 / 3 |

\* Sur la V1.2, le 6e exercice mesuré (dribble d'ailier) n'a pas pu être ouvert par le script de capture : les valeurs portent sur 5 exercices.

En portrait (390 × 664), les options et « Valider » sont visibles dans les 6 exercices ; en V1.2, « Valider » ne l'était dans aucun.

## 5. Identité visuelle

- **Portraits** (`ui/portrait.js`).
  - **Direction** : sportive et semi-réaliste, avec des proportions adultes. Le volume vient d'un éclairage latéral (dégradé de peau, ombre de joue, ombre sous la mâchoire) ; les yeux ont des paupières, les sourcils sont dessinés, le nez a une arête et des narines.
  - **Le joueur porte le maillot de son club**, avec son motif (uni, rayé, écharpe ou cerceaux), un col aux couleurs du club, un écusson et son numéro.
  - **Personnalisation** à la création : teint (6), coiffure (6), couleur de cheveux (6), **forme du visage** (5, nouveau) et **barbe** (4, nouveau).
  - **Cohérence** : une seule description d'apparence (`ui/look.js`) sert au portrait et à la silhouette sur le terrain en 2,5D.
  - **Vieillissement prévu.** `ageStage` (16–19, 20–27, 28–32, 33 ans et plus) agit sur la mâchoire, les marques du visage et le grisonnement. Les étapes avancées sont prêtes pour une carrière plus longue.
- **Illustrations** (`ui/scenes.js`) :
  - **stade de nuit** : tribunes avec foule aux couleurs du club, toit, panneau LED au nom du club, pylônes d'éclairage et faisceaux, pelouse rayée en perspective ;
  - **centre d'entraînement** : bâtiment vitré avec bandeau au nom du club, drapeaux, terrain avec plots, mannequins et mini-but ;
  - **vestiaire** : casiers en bois avec maillots numérotés, le vôtre sous un projecteur, chaussures, écusson au sol.
- **Ambiance.** Couleurs de soirée de match, projecteurs, pelouse tondue en bandes, inspirées des jeux de football des années 2015–2017, sans en reprendre aucun visuel, nom ni interface.

## 6. Performances

**Dispositif.** Chromium sans tête. Le bridage du processeur (`Emulation.setCPUThrottlingRate`) simule des téléphones plus lents ; ce n'est pas une mesure sur un téléphone réel. Le cache est vidé pour la mesure du chargement.

Moyennes sur 3 exercices (finition, attaque d'un centre, duel) ; 1,5 s de mesure par vue, au moment du choix.

| Configuration (émulation) | Chargement à froid | Dessin 2D | Dessin 2,5D (3 caméras) | Images/s 2,5D |
|---|---|---|---|---|
| Ordinateur, sans bridage | 0,2 s | 0,4 ms | 0,5 – 0,75 ms | 60 |
| « Smartphone récent » : CPU ×4, 750 × 338 @3x | 0,4 s | 1,9 ms | 2,2 – 3,2 ms | 48 – 60 |
| « Smartphone ancien » : CPU ×6, 667 × 325 @2x, 4G lente (1,6 Mb/s, 150 ms) | 5,8 s | 3,0 – 3,5 ms | 3,5 – 5,1 ms | 35 – 40 |

Lecture des résultats :
- **Dessin.** La 2,5D coûte de 1,3 à 1,5 fois le dessin 2D. Elle reste **très en dessous du seuil de repli** (24 ms), et le repli ne s'est déclenché dans aucune configuration.
- **Images par seconde.** Quand elles sont inférieures à 60, la limite vient de l'ensemble de la page bridée (simulation, interface, composition), pas du dessin du terrain : en 2D, la cadence est la même, voire plus basse. La première vue mesurée inclut la mise en route du moteur JavaScript.
- **Chargement.**
  - Environ 1 Mo de modules JavaScript et CSS non compressés, mesurés sur un serveur local sans compression.
  - GitHub Pages sert ces fichiers compressés (gzip), ce qui les divise environ par 4 en transfert.
  - Le chiffre « 4G lente » est donc un majorant.
  - Ensuite, le navigateur garde les fichiers en cache.

**Repli automatique.** Si le dessin 2,5D prend plus de 24 ms en moyenne (fenêtre glissante après 60 images), ou s'il échoue, l'exercice repasse en 2D pour la session et l'indique. On peut toujours revenir manuellement en 2D ou en 2,5D, et le choix est mémorisé.

**Poids.** Aucune image téléchargée pour le jeu, hors icônes d'installation (4 PNG, 54 Ko au total, utilisées pour l'installation et l'onglet). Tout est vectoriel ou dessiné. Hébergement statique compatible GitHub Pages, sans compilation.

## 7. Tests

- `npm test` : **99 tests, 99 réussis** (96 de la V1.2 + 3 nouveaux). Le test de fumée navigateur (`npm run smoke`, match rapide sur ordinateur et mobile) passe ; il a été adapté pour refuser l'invitation « Tournez votre téléphone » en portrait.
- `tests/v121.test.js` :
  - équivalence moteur avec ou sans affichage (2D et 2,5D) ;
  - apparence déterministe, qui ne modifie pas le profil ;
  - carrière sauvegardée puis rechargée sans perte.
- Les tests V1.2 sont inchangés et passent tous : migrations V1.1 → V1.2, saison complète, notation, entraînement.
- **Parcours en émulation** sur les 7 configurations : accueil, création (4 étapes), arrivée au centre, 5 rubriques de carrière, 6 exercices (4 vues + aperçu + résultat), match rapide, Histoires. **Aucune erreur JavaScript.**

## 8. Captures

Dossier `docs/captures-v1.2.1/` :
- `avant-apres-*.jpg` : comparaisons V1.2 / V1.2.1 (iPhone 13 et iPhone SE, Safari paysage, émulation) ;
- `cameras-*.jpg` : un même exercice dans les quatre vues ;
- `apercu-option-*.jpg` : l'aperçu d'une option avant validation, avec le fantôme ;
- `portraits-*.jpg` et `illustrations-*.jpg` : nouvelle direction, et l'ancienne pour comparer ;
- `*-04-accueil.jpg`, `*-06-stCross-decision.jpg` : autres appareils ;
- `match-feuille-*.jpg` : feuille de décision du match avant et après.

## 9. Limites et points à vérifier sur un vrai iPhone

Tout ce qui précède vient de l'émulation. Sur un appareil réel, il reste à vérifier :

1. **Barres de Safari.**
   - Leur hauteur réelle varie selon le modèle et la version d'iOS, et selon qu'elles sont réduites ou non.
   - La mise en page suit `100dvh`, mais le comportement au défilement (barres qui se replient) n'est pas émulé.
2. **Mode écran d'accueil.**
   - L'ouverture en plein écran, l'icône et la barre d'état translucide ne se vérifient que sur l'appareil.
   - Les sauvegardes (stockage local) d'une web-app installée peuvent être **séparées** de celles de Safari, selon la version d'iOS : une carrière commencée dans Safari peut ne pas apparaître dans l'app installée, et inversement.
3. **Fluidité réelle de la 2,5D.**
   - Le bridage CPU de Chromium n'est qu'une approximation des processeurs Apple et du moteur WebKit.
   - Le repli automatique en 2D couvre les appareils trop lents.
4. **Zones sûres** : encoche, Dynamic Island, barre d'accueil en paysage.
5. **Lisibilité des silhouettes.** Elles restent stylisées. Sur un écran de 4,7 pouces, la caméra « joueur » montre peu de contexte : la caméra haute est souvent préférable pour les choix collectifs.
6. **Limites connues :**
   - la 2,5D ne gère pas les occlusions fines (un bras devant un autre joueur), seulement l'ordre par profondeur ;
   - les gardiens n'ont pas d'animation de plongeon : le moteur ne fournit que la position.

## 10. Publication

- Publiée sur https://80milliards.com/foot/ (branche `gh-pages`, comme les versions précédentes), après la validation technique ci-dessus.
- La V1.2 reste jouable sur https://80milliards.com/foot/v12/.
- Les versions antérieures restent jouables sous `/foot/v0/`, `/foot/v01/`, `/foot/v02/`, `/foot/v1/` et `/foot/v11/`.
