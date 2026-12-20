# Bilan V1.3 — saisons complètes, parcours de formation, monde vivant

Jeu : https://80milliards.com/foot/ · archive jouable de la V1.2.1 : `foot/v121/`.

## 1. Ce qui change pour le joueur

- **Les huit semaines deviennent une période d’intégration.** La première saison
  continue ensuite jusqu’en avril : championnat aller-retour (18 journées),
  coupe nationale des jeunes (5 tours, élimination directe, tirs au but),
  trêves, semaines de récupération, bilan de mi-saison et bilan de fin de saison.
  Les saisons suivantes commencent en juillet par la reprise, la préparation et
  les matchs amicaux (35 semaines, de juillet à mai).
- **Une date et un âge.** L’en-tête affiche la saison, la semaine, la date
  sportive, l’âge du joueur (date de naissance fixe), sa catégorie et la phase
  de la saison.
- **Un parcours de formation : U17 → U19 → réserve → pro.** À chaque intersaison,
  le club prend une décision motivée : surclassement, passage, montée, maintien,
  retour en réserve ou non-conservation. Cette décision tient compte du niveau,
  des performances, de la régularité, de la progression, du potentiel, de la
  concurrence au poste, des avis du staff et de la philosophie du club. Un
  surclassement peut aussi arriver en cours de saison.
  - L’âge ne décide jamais seul.
  - Atteindre la limite d’âge d’une catégorie ne bloque jamais une carrière : il
    reste toujours un choix (réserve, autre club ou club amateur).
- **Le joueur répond à la décision.** Il peut l’accepter, demander à jouer plus
  haut (sans garantie), étudier d’autres propositions ou rejoindre un autre club.
  - Un joueur non conservé a toujours une porte de sortie dans un club amateur.
  - Un joueur qui domine dans un club sans équipe pro attire les recruteurs.
- **Moments clés** (enregistrés dans l’historique) :
  - première titularisation, premier but ;
  - première convocation, premier entraînement avec la réserve puis avec les pros,
    premier match en réserve et en pro ;
  - surclassement, entretien de fin de formation ;
  - premier contrat professionnel : jamais garanti, il n’arrive qu’avec une
    décision de montée en pro ;
  - changement de club, blessure grave, finale de coupe.
- **Un monde qui ne tourne pas autour du joueur.** Environ 100 joueurs
  persistants, chacun avec identité, âge, poste, niveau, potentiel révisé, forme,
  statistiques et situation. Ils progressent ou déclinent avec l’âge et le temps
  de jeu, montent de catégorie, sont libérés ou prennent leur retraite. Les clubs
  recrutent pour leurs besoins. Les concurrents au poste et les meilleurs jeunes
  adverses reviennent d’une saison à l’autre.
  - Les championnats que le joueur ne dispute pas (catégorie supérieure, ancienne
    catégorie après un surclassement) et la coupe sont simulés de façon simplifiée.
- **Réputation sans jauge de popularité.** Quatre avis : le coach, le directeur
  du centre, le coach de la catégorie supérieure et les recruteurs. Ils dépendent
  des performances, rapportées au poste (un gardien ou un défenseur est jugé sur
  ses arrêts, ses duels et ses matchs sans encaisser) et au niveau de la
  compétition.
- **Rythme.**
  - Choix par semaine : jouer le match, le simuler, faire une semaine express.
  - Avance rapide : 1 semaine, 4 semaines ou « prochain temps fort ».
  - L’avance s’arrête automatiquement avant une offre, une décision d’intersaison,
    une convocation, un changement de catégorie, une blessure grave, un entretien
    ou un événement majeur.
  - Le programme personnalisé et les préférences sont conservés.
  - La simulation n’est pas pénalisée (mesures en section 3).
- **Événements nouveaux, liés à la situation** : un rival prend la place, un
  surclassement envisagé, un changement de rôle tactique, une série de mauvais
  matchs, une place qui se libère, la visite d’un recruteur, une séance avec le
  groupe supérieur, une discussion sur l’avenir. Ils ont des conséquences réelles
  (rôle, forme, avis du staff, demande de départ) et chacun ne revient qu’une
  fois par saison.
- **Historique permanent et bilans.** Une fiche par saison, relisible des années
  plus tard dans la rubrique **Carrière** :
  - club, catégories, classement, parcours en coupe ;
  - matchs, titularisations, buts, passes décisives, notes (meilleure et moyenne),
    statistiques adaptées au poste ;
  - habilités gagnées, blessures, distinctions, temps forts et décision du club.
  - La rubrique montre aussi les totaux de carrière, l’évolution du niveau saison
    après saison, les moments marquants, la réputation, les perspectives et le
    contrat.

## 2. Interface

Identité V1.2 conservée (paysage d’abord, tuiles), une sixième rubrique
**Carrière** ajoutée.

- **Accueil** : tuile « Avancer » (express, 1 semaine, 4 semaines, prochain temps
  fort) avec un récapitulatif après chaque avance, objectifs de la saison,
  hiérarchie au poste (dans sa catégorie et dans la catégorie supérieure), bande
  calendrier de 12 semaines colorée par type de semaine.
- **Mon club** : effectif de la catégorie (âge, niveau, forme, blessés), groupe
  supérieur, « le monde » (joueurs à suivre dans les autres clubs, mouvements du
  club), avis du staff.
- **Compétitions** :
  - classements du championnat, de la catégorie supérieure et, après un
    surclassement, de l’ancienne catégorie ;
  - tableau de coupe ;
  - calendrier daté de la saison avec résultats et notes.
- **Fin de saison** : bilan chiffré, fiche de saison, décision motivée du club,
  nouvelles du club et choix (accepter, demander plus, offres d’autres clubs).
- **iPhone en paysage** (844 × 390, Chromium émulé) :
  - toutes les rubriques et sous-onglets ont été parcourus automatiquement
    (`tools/smoke-v13.mjs`) ;
  - aucune erreur JavaScript ;
  - aucun bouton ni titre ne sort de l’écran.
  - Captures : `docs/captures-v1.3/`.

## 3. Mesures

`node --test tests/*.test.js` : **119 tests, 119 réussis**. Ils comprennent les
104 tests antérieurs, adaptés au passage des huit semaines à la période
d’intégration, et 15 tests V1.3.

| Vérification | Résultat mesuré |
|---|---|
| Carrières simulées de 3 saisons (GK, CB, LB, DM, CM, AM, RW, ST, 6 centres) | 8/8 complètes ; invariants vérifiés à chaque fin de saison |
| Transitions de saison | année +1, âge +1, date de naissance stable, calendrier de 28 puis 35 semaines joué en entier, aucune semaine en trop |
| Classements | 10 équipes × 18 journées dans chaque championnat (y compris catégorie supérieure et ancienne catégorie) ; points = 3V+N ; buts marqués = buts encaissés ; la coupe a toujours un vainqueur |
| Catégorie toujours autorisée pour l’âge | oui, à chaque saison des 8 carrières |
| Monde | plus de 60 % des joueurs restés évoluent ; des joueurs changent de catégorie, partent et arrivent à chaque intersaison |
| Décisions (24 carrières × 4 saisons) | maintien réserve 30, passage U19 17, montée pro 15, maintien pro 11, maintien U19 11, surclassement réserve 7, passage réserve 4, non conservé 1 |
| Voie pro forcée ? | non : sur 12 carrières de 8 saisons, 3 jouent encore leur 8e saison en réserve (23–24 ans), dont une promue en pro à la fin ; 2 n’accèdent au groupe pro qu’à 22–23 ans |
| Trajectoire rapide | montée en pro possible dès 19 ans (jamais avant 18) |
| Trajectoire difficile | joueur faible : non conservé, maintenu ou renvoyé en réserve ; offres réelles dont un club amateur ; la saison suivante se joue au nouveau club |
| Progression | +3 à +6 de niveau par saison entre 16 et 18 ans, +1 à +3 à 20 ans, palier vers 23–24 ans |
| Match simulé rapide comparé au moteur complet, mêmes semaines (8 postes, 44 matchs) | note moyenne 6,55 contre 6,42 ; XP par match 67,6 contre 66,0 : **aucune pénalité** |
| Avance rapide | aucune habilité ne recule ; statistiques = journal des semaines ; sauvegarde puis rechargement identiques ; avancer 6 semaines d’un coup donne le même résultat qu’en deux fois |
| Migration V1.2 | carrière terminée (8 semaines) reprise à la semaine 9 avec statistiques et habilités intactes ; carrière en cours reprise à la même semaine et à la même étape ; originaux V1.2 non modifiés ; import unique |
| Performance (Node, conteneur) | 20 à 35 ms par saison simulée en avance rapide |
| Taille de sauvegarde | 127–165 Ko après 4 saisons ; 131–182 Ko après 8 saisons (stable : seules les fiches de saison s’accumulent) |
| Navigateur (Chromium, paysage iPhone et ordinateur) | 3 carrières injectées : début, saison 2, intersaison. Toutes les rubriques, l’avance rapide et le passage à la saison suivante fonctionnent sans erreur |
| Compilation iOS (GitHub Actions, mode « verification », run 50655983161) | réussie : tests du jeu ✓, compilation Xcode non signée et simulateur ✓ |

Outils :

- `node tools/careers-v13.mjs [saisons] [carrières]` : carrières complètes en
  ligne de commande.
- `node tools/calibrate-v13.mjs [semaines]` : comparaison entre le match rapide
  et le moteur.
- `node tools/smoke-v13.mjs` : test navigateur de la V1.3.

## 4. Sauvegardes

- Nouvel espace de sauvegarde : `couloir-gauche.v13.*`.
- Au premier lancement, les carrières V1.2 (et, à travers elles, V1.1 et V1)
  sont copiées puis converties. Les originaux restent intacts pour l’archive
  `foot/v121/`.
- L’export et l’import JSON acceptent les fichiers V1.2.1 et les convertissent.

## 5. iOS

- Le code est commun au site et à l’application. L’application fonctionne hors
  connexion : aucune ressource réseau n’a été ajoutée.
- `ui13.css` est inclus dans la compilation web de l’application, et l’application
  passe en version 1.3.0.
- La compilation iOS en mode « verification » a réussi (GitHub Actions, run 50655983161).
- **Aucun essai sur un véritable iPhone** : seuls des tests navigateur (Chromium
  en émulation paysage iPhone) et les tests de la CI ont été faits.
- TestFlight n’a pas été lancé, comme demandé, en attendant l’activation et la
  configuration du compte Apple Developer.

## 6. Limites connues

- **Calibrage des groupes pro.** Une fois promu, le joueur est souvent titulaire
  presque chaque semaine. La concurrence en pro gagnerait à être plus rude ; ce
  sera revu avec les contrats et les prêts.
- **Préparation pour la V1.4.**
  - Contrats : `contractFor`, `CONTRACT_LABEL`.
  - Marché : `emptyMarket`, `makeOffers`.
  - Prêts et transferts : pas encore jouables.
  - Les offres d’autres clubs n’arrivent qu’à l’intersaison.
- **Monde simplifié.** Les clubs ont des niveaux par catégorie qui dérivent
  lentement. Les championnats lointains sont résumés par un score Poisson ; aucun
  match de ces championnats n’est joué dans le moteur.
- **Événements.** Huit événements situationnels s’ajoutent à ceux de la V1.2. La
  variété est réelle sur une saison, mais finit par se répéter au bout de
  plusieurs saisons.
- **Mode Histoires.** Le prologue de Noé Varenne est inchangé ; les chapitres
  pluriannuels restent à écrire.
