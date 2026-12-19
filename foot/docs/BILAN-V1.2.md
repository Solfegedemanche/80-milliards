# Bilan V1.2 — Couloir gauche

V1.2 couvre six chantiers : refonte graphique en paysage, habilités avec jauges d'expérience, entraînement programmable, exercices plus lisibles et plus variés, notation recalibrée et situations de match enrichies.

La V1.1 est archivée telle quelle dans `foot/v11/`. Aucun fichier hors de `foot/` n'a été modifié.

> **Important — ce qui a été vérifié et comment.** Tous les tests ci-dessous ont été faits :
> - en **Node** (tests automatiques et simulations de centaines de matchs) ;
> - en **émulation navigateur** (Chromium piloté par Playwright, avec les tailles d'écran de plusieurs appareils).
>
> **Aucun test n'a été fait sur un vrai iPhone sous Safari** : l'environnement de développement n'a pas d'appareil physique. Les points qui restent à vérifier sur un iPhone sont listés à la fin.

---

## 1. Sécurisation et sauvegardes

- **Archive.** La V1.1 complète est copiée dans `foot/v11/` et reste jouable à `/foot/v11/`.
- **Espace de sauvegarde.** Les sauvegardes V1.2 utilisent un nouvel espace de stockage (`v12`, format 3).
- **Import V1.1.** Au premier lancement, les carrières V1.1 sont importées une seule fois par `upgradeCareer` (`src/career/migrate.js`). La sauvegarde V1.1 d'origine n'est jamais modifiée : on peut toujours rejouer la V1.1 avec elle.
- **Conversion à l'import :**
  - les attributs V1.1 deviennent les habilités V1.2, avec des jauges à 0 % ;
  - l'âge existant est conservé ;
  - une saison en cours reprend à la même semaine.
- **Testé** (`tests/v12.test.js`) :
  1. création d'une carrière avec les modules V1.1 eux-mêmes ;
  2. import ;
  3. vérification que l'original est intact ;
  4. saison menée jusqu'au bout.
- **Isolation.** `git diff --name-only origin/main` ne liste que des fichiers sous `foot/`. L'empreinte de la page d'accueil du site est inchangée.

## 2. Refonte graphique

- **Paysage d'abord.**
  - En portrait, un écran « Tournez votre téléphone » s'affiche, avec un bouton « Continuer en portrait ».
  - La mise en page utilise toute la largeur : grandes tuiles colorées, illustrations vectorielles (terrain, stade, vestiaire), couleurs et écusson du club, portrait et maillot du joueur.
- **Menu carrière en 5 rubriques** (barre en bas) : Accueil, Mon joueur, Entraînement, Mon club, Compétitions.
  - Les transitions sont animées.
  - La position de défilement est conservée quand on change de rubrique.
- **Accueil.**
  - Une tuile « Continuer » mène à la prochaine étape.
  - Autres tuiles : prochain match, état du joueur (forme, fatigue, confiance), semaine express, progression, classement et bande de calendrier.
- **Écran d'après-match.** Panneau de note, puis cartes d'habilités dont les jauges se remplissent. Une animation signale chaque +1.
- **Style unique** pour l'accueil, la création, les exercices, la saison, Match rapide et Histoires.
- **Identité propre** : ni interface, ni nom, ni élément visuel repris d'un jeu existant.

## 3. Création

- **Âge.** Toute nouvelle carrière commence à **16 ans**. Les carrières importées gardent leur âge.
- **Durée.** La création reste en 4 étapes courtes.
- **Habilités.** Elles sont rangées en 6 groupes, sans doublon :

  | Groupe | Habilités |
  |---|---|
  | Physique | Vitesse, Accélération, Endurance, Force, Agilité, Détente |
  | Technique | Contrôle, Dribble, Passes courtes, Passes longues, Centres, Pied faible |
  | Offensive | Finition, Tirs lointains, Volées, Jeu de tête |
  | Défensive | Tacles, Marquage, Interceptions, Placement |
  | Mentale | Anticipation, Vision du jeu, Concentration, Sang-froid, Créativité |
  | Gardien | Réflexes, Plongeon, Sorties, Prise de balle, Placement, Relance |

- **Effet sur le moteur.** Un joueur de champ voit Physique, Technique, Offensive, Défensive et Mentale ; un gardien voit Physique, Technique (réduite), Gardien et Mentale : aucune habilité n'apparaît deux fois. Chaque habilité agit sur le moteur (`src/engine/attrs.js`). Un test vérifie que modifier une habilité change bien le comportement simulé.
- **Traits.** Engagement et Volume de jeu sont des traits de caractère : ils ne s'entraînent pas.

## 4. Exercices

- **Lisibilité.**
  - Partenaires, adversaires, joueur (« VOUS ») et ballon ont des couleurs et des marques distinctes.
  - Les lignes de passe sont tracées.
  - Une légende est affichée sous le terrain, sans le recouvrir.
- **Avant de choisir.**
  - Toucher une option la montre sur le terrain (trajectoire, zone d'arrivée).
  - Il faut ensuite valider.
  - « Revoir » rejoue l'action avant la décision.
- **Bouton Revoir.** Il était parfois grisé, parce que la décision tombait dès le premier pas de simulation.
  - Correction : toute décision attend au moins 1 seconde d'action (`MIN_LEAD`).
  - La recherche d'une graine valide essaie 16 graines au lieu de 8.
  - Contrôle exhaustif : **584 configurations sur 584** (famille × exercice × variante) atteignent une décision avec une phase « Revoir » non vide.
- **Après le choix.** Le moteur physique résout le geste. On voit ensuite :
  - le résultat ;
  - l'évaluation de chaque option, recalculée en rejouant la même situation avec chaque choix ;
  - l'explication.
- **Variété.**
  - Au moins 5 exercices par famille de poste.
  - 4 variantes de configuration chacun (base, espace réduit, pressing, côté opposé).
  - L'exercice tiré dépend du poste et de l'habilité travaillée.
- **Orientation.** Le sens d'attaque est fixe pendant tout l'exercice et rappelé en haut à droite (« Votre attaque → » sur téléphone en paysage, « ↑ » sur tablette), avec un cadrage sans déformation.

## 5. Situations en match

- **Audit par poste** (528 matchs) :
  - 7,5 situations par match en moyenne pour un titulaire (de 1 à 16 selon le match) ;
  - 38 types différents ;
  - 5,1 situations pour un remplaçant entré à la pause.
- **Nouveaux packs avec et sans ballon** (`src/game/situations-v12.js`) :
  - pressing haut, course tardive dans la surface, écran devant la défense ;
  - sortie sur le porteur, centre au second poteau, débordement ;
  - repli défensif, sorties du gardien, etc.
  - Leur déclenchement dépend du contexte : score, zone du ballon, consigne, fatigue.
- **Conservé :** ralentis et revoir.

## 6. Notation

- **Le milieu offensif noté 3,8.**
  - Cause principale : en carrière, la consigne du coach n'était appliquée qu'au joueur, pas à l'équipe.
  - Effet 1 : suivre la consigne était compté comme une désobéissance (critère « Consignes » autour de 4).
  - Effet 2 : le placement était jugé par rapport au mauvais bloc d'équipe.
  - Correction : `applyCoachMentality` applique la mentalité au coach et au joueur, puis les normes ont été recalibrées.
  - Effet mesuré : arrière gauche de 5,7 à 6,8, milieu défensif de 5,6 à 6,6.
- **« Éliminé par Marchal » compté deux fois.**
  - Une même pénalité était enregistrée plusieurs fois à quelques instants d'intervalle.
  - Correction : une pénalité de même texte n'est plus comptée deux fois dans une fenêtre de 3 s. Les petits gains identiques sont dédoublonnés de la même façon.
- **Normes refaites** par poste et par critère : environ 36 matchs par poste, plus Match rapide contre chaque style d'adversaire.
  - Le jeu sans ballon (placement, mouvement) a sa propre norme.
  - Le placement des latéraux contre une équipe qui joue sur les ailes a une norme dédiée.
- **Faible participation.** Elle n'est pas pénalisée : un remplaçant entré tard obtient 6,41 en moyenne.
- **Gardiens et défenseurs centraux sans but ni passe :** gardien titulaire 6,67 (max 7,8), défenseur central 6,58 (max 7,6).
- **Distribution mesurée** sur 528 matchs simulés :

  | Contexte | Note moyenne | < 5 | > 8 | Min – max |
  |---|---|---|---|---|
  | Titulaire en carrière (240) | 6,52 ± 0,67 | 0 % | 2 % | 5,1 – 9,3 |
  | Remplaçant (240) | 6,41 ± 0,54 | 0 % | 0 % | 5,1 – 8,4 |
  | Match rapide, arrière gauche (48) | 6,05 ± 0,51 | 2 % | 0 % | 4,8 – 7,3 |

  - Par poste, chez les titulaires : de 6,13 (ailier gauche) à 6,77 (arrière droit).
  - Pénalités comptées en double (même pénalité à moins de 15 s d'écart) : **0** sur 528 matchs (audit final).
- **Recruteurs.** Leurs seuils ont été adaptés à la nouvelle échelle de notes.

## 7. Progression

- **Jauges.** Chaque habilité a une jauge de 0 à 100 % : à 100 %, elle gagne +1.
- **Ce qui détermine le gain :**
  - la note fixe un multiplicateur (0,4 à une très mauvaise note, 0,85 à 6,5, 1,25 à 9) ;
  - les actions du match désignent les habilités qui progressent ;
  - un mauvais match fait quand même progresser, mais moins.
- **Rendements.**
  - Plus rapides chez les jeunes (facteur 1,3 à 16 ans, 0,92 à 20 ans, 0,43 à 25 ans).
  - Décroissants quand l'habilité est déjà haute.
  - Légèrement différents d'un joueur à l'autre.
- **Pas de double gain.** Chaque source d'XP a une clé unique par semaine (séance, match, alternative, événement). Un test le vérifie.
- **Matchs simulés :** même gain qu'un match joué de même note, sans pénalité.
- **Mesure sur des carrières de 8 semaines** (3 par poste) :
  - +0,83 niveau en moyenne ;
  - habilités du programme : +1,6 à +2,3 ;
  - autres habilités : environ +0,2 ;
  - les matchs fournissent 25 à 45 % de l'XP.
- **Calibrage.** Il vise une carrière de 15 à 20 saisons. La carrière jouable reste limitée à 8 semaines, comme demandé.

## 8. Entraînement

- **Trois modes :**
  - **Coach** : programme recommandé selon le poste et l'archétype ;
  - **Personnalisé** : choix précis des habilités ;
  - **Express** : simule la semaine avec le programme par défaut.
- **Programme par défaut.**
  - Il enregistre les habilités et l'intensité (auto, récupération, normale, intense).
  - Il se modifie à tout moment depuis l'onglet Entraînement.
- **Mode Express.** Il respecte la fatigue : séance de récupération si le joueur est fatigué, jamais d'intensité forte avec un risque de blessure élevé.
- **XP partagé.** Séances et matchs alimentent les mêmes jauges.
- **Séances.**
  - Chacune peut être jouée (exercice interactif) ou simulée.
  - Les variantes par famille d'habilité évitent la répétition.

## 9. Tests

### Tests automatiques (Node) — 96/96 réussis

Couverture de `tests/v12.test.js` :
- création à 16 ans, habilités complètes et effet sur le moteur ;
- import de sauvegarde V1.1 ;
- les 10 postes jouables ;
- pas de double XP ;
- match simulé équivalent à un match joué ;
- ordre du multiplicateur de note ;
- programme personnalisé enregistré, utilisé par l'Express avec gestion de la fatigue ;
- variété des exercices ;
- pas de double pénalité ;
- bonne note possible pour un gardien ou un défenseur central sans but ;
- saison bornée à 8 semaines.

Les suites V0 à V1.1 passent toujours.

### Simulations (Node)

- Audit de notation sur 528 matchs (`tools/audit-ratings-v12.mjs`).
- Calibrage des normes (`tools/calibrate-v12.mjs`).
- Progression sur des carrières complètes (`tools/progress-v12.mjs`).
- Matrice des exercices : 584 configurations sur 584.

### Émulation navigateur (Chromium + Playwright)

- **Carrières complètes de 8 semaines** jouées de bout en bout dans le navigateur (milieu offensif, défenseur central) : création, séances jouées et simulées, sélection, matchs, après-match, fin de saison. Aucune erreur JavaScript.
- **Tailles d'écran émulées :**
  - iPhone 13 en paysage et en portrait ;
  - iPhone SE en paysage ;
  - Pixel 7 en paysage ;
  - iPad en paysage ;
  - ordinateur 1366×768.
- **Écrans capturés sur chaque taille :**
  - accueil vide, création (4 étapes) ;
  - les 5 rubriques ;
  - exercice, aperçu d'une option, résultat ;
  - sélection, après-match ;
  - Match rapide, Histoires.
  
  Aucune erreur JavaScript.
- **Captures choisies :** `foot/docs/captures-v1.2/`.

### Non testé

- **Safari sur un vrai iPhone :** comportement tactile réel, barre d'adresse, encoche, verrouillage de rotation, performance du canvas sur l'appareil.
- **Ajout à l'écran d'accueil** (mode application).

## 10. Corrections annexes

- **Calendrier** (bug hérité de V1.1). Certaines équipes jouaient toujours à l'extérieur, jusqu'à 8 matchs de suite.
  - Correction : l'alternance domicile/extérieur est corrigée, avec au plus 2 matchs de suite du même côté.
  - La tuile « Prochain match » affiche maintenant l'équipe qui reçoit à gauche.
- **Séances de la semaine.** Les tuiles des séances suivantes semblaient vides : leur texte était poussé en bas, hors de la zone visible. Il s'affiche maintenant en haut de chaque tuile.
- **Fin de saison.** Fermer la semaine une fois la saison terminée ne provoque plus d'erreur.

## 11. Limites connues

- **Portrait.** L'affichage reste utilisable mais tassé : le jeu est pensé pour le paysage.
- **Écrans 4:3 (iPad).** L'exercice laisse une bande vide sous le terrain.
- **Notes de l'ailier gauche titulaire.** Elles restent un peu plus basses (6,13) que celles des autres postes.
- **Match rapide.** Les notes y sont un peu plus sévères (6,05) qu'en carrière, parce que l'adversaire est souvent plus fort.
