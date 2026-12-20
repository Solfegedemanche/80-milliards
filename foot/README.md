# Couloir gauche — V1.3 : saisons complètes, parcours de formation, monde vivant

RPG de carrière footballistique **original**. Chaque joueur construit sa propre
histoire, quel que soit son poste : création du personnage à 16 ans,
journée de détection (ateliers, lecture du jeu, match), propositions de centres
de formation fictifs, choix libre et sauvegarde.

Le moteur de match 2D des V0 à V0.2 est conservé : il fait désormais vivre
**les huit familles de postes** (gardien, défenseur central, latéral, milieu
défensif, relayeur, milieu offensif, ailier, avant-centre), chacune avec ses
propres situations, décisions, statistiques et critères d’évaluation.

> **V1.3** : les huit semaines deviennent une **période d’intégration** dans de
> vraies saisons (préparation, amicaux, championnat aller-retour, coupe, trêves,
> bilans, intersaison). Parcours **U17 → U19 → réserve → pro** décidé par le
> mérite et jamais par l’âge seul, décisions motivées du club, offres d’autres
> clubs, **monde persistant** (joueurs qui vieillissent, progressent, changent de
> catégorie et de club), avis du staff et des recruteurs, moments clés,
> **historique permanent** (rubrique Carrière) et **avance rapide** sans pénalité
> (arrêt automatique avant chaque décision importante). Sauvegardes V1.2 migrées,
> originaux conservés. Voir `docs/BILAN-V1.3.md`. La V1.2.1 est archivée et
> jouable sous `foot/v121/`.
>
> V1.2.1 : les exercices s'affichent au choix en **vue tactique 2D** ou en
> **2,5D** (caméras haute, oblique et « joueur » : silhouettes orientées,
> ballon avec ombre et hauteur, aperçu de chaque option avant validation).
> Le moteur, les choix et la notation sont inchangés : même graine et mêmes
> décisions donnent le même résultat quel que soit l'affichage. Mise en page
> repensée pour la surface réelle des smartphones en paysage (barres du
> navigateur, zones sûres), installation sur l'écran d'accueil (PWA), portraits
> semi-réalistes personnalisables et illustrations redessinées. Les matchs
> restent en 2D. Voir `docs/BILAN-V1.2.1.md`. La V1.2 est archivée sous `foot/v12/`.
>
> **Application iOS** (même code, sans nouvelle mécanique) : projet Capacitor dans
> `foot/app-ios/` — installation sur iPhone, TestFlight, prérequis et limites dans
> `foot/app-ios/README.md`. Accueil › **Sauvegardes** : exporter / importer ses
> carrières (fichier JSON) pour passer du navigateur à l'application et inversement.
>
> V1.2 : refonte graphique (paysage d’abord, grandes tuiles, menu de carrière
> en cinq rubriques), **habilités** détaillées et **jauges d’expérience**,
> entraînement au choix (coach, personnalisé, express), ateliers variés et
> lisibles, notation recalibrée par poste. Voir « Nouveautés V1.2 » et
> `docs/BILAN-V1.2.md`. La V1.1 est archivée et jouable sous `foot/v11/`.
>
> V1.1 : les **huit premières semaines** au centre de formation (voir plus bas)
> et des ateliers plus lisibles (cadrage, trajectoires, revoir, explications).
>
> Modes : **Carrière libre** (prioritaire, complète jusqu’à la signature) et
> **Histoires** (architecture prête ; prologue de Noé Varenne jouable, chapitre
> des huit semaines annoncé). Saisons, contrats professionnels, transferts et
> progression pluriannuelle : versions suivantes. Bilan et limites :
> `docs/BILAN-V1.md`. Versions précédentes archivées et jouables :
> `foot/v0/`, `foot/v01/`, `foot/v02/`, `foot/v1/`, `foot/v11/`, `foot/v12/`.

## Lancer le prototype

Aucune dépendance, aucune compilation : HTML + modules JavaScript natifs.

```bash
cd foot
npm run serve          # ou : node tools/serve.mjs 8080
# puis ouvrir http://localhost:8080/
```

Sur smartphone : même adresse via l’IP locale de l’ordinateur (même réseau
Wi‑Fi), ou n’importe quel hébergement statique. Une fois la branche fusionnée
sur le site, la page est servie sous `/foot/` (marquée `noindex`) ; la V0
archivée sous `/foot/v0/`.

Navigateurs : Chrome, Edge, Firefox, Safari récents (ES2020, Canvas 2D).

## Nouveautés V1.2

- **Paysage d’abord** : sur téléphone tenu en portrait, le jeu invite à le
  tourner (on peut continuer en portrait, la mise en page se replie). Écrans en
  grandes tuiles colorées défilant horizontalement, illustrations (stade,
  vestiaire, terrain, centre), couleurs du club, portrait et maillot du joueur.
- **Menu de carrière en cinq rubriques** : *Accueil* (tuile « Continuer » qui
  reprend exactement l’étape en cours, prochain match, état du joueur, semaine
  express, progression, classement, calendrier), *Mon joueur* (carte joueur,
  habilités par groupe avec leur jauge), *Entraînement*, *Mon club* (effectif,
  relations, consigne), *Compétitions* (classement, calendrier, résultats).
- **Création** : 16 ans pour toute nouvelle carrière (les carrières existantes
  gardent leur âge), quatre écrans. **Habilités** en six groupes — Physique,
  Technique, Offensive, Défensive, Mentale, Gardien — chacune reliée à un
  attribut du moteur, sans doublon (`src/career/skills.js`, `src/engine/attrs.js`).
- **Progression par l’expérience** : chaque habilité a une jauge de 0 à 100 % ;
  à 100 % elle gagne +1. En match, les **actions réelles** (passes, duels,
  appels, arrêts, replis…) désignent les habilités qui progressent et la
  **note fixe le multiplicateur** (un mauvais match fait progresser, moins).
  Joué ou simulé : mêmes actions du moteur, même gain. Chaque source a une clé
  unique : jamais de double crédit. Gains plus rapides jeune, rendements
  décroissants près du plafond, talent individuel.
- **Entraînement** : programme du coach (recommandé d’après le poste et la
  marge de progression), personnalisé (1 à 3 habilités) ou express (programme
  par défaut enregistré, intensité adaptée à la fatigue, récupération imposée
  si le joueur est usé ou touché). Plusieurs ateliers et quatre variantes de
  mise en place (base, côté opposé, plus de pression, espace réduit).
- **Ateliers** : terrain à proportions fixes, orientation stable entre le choix
  et l’exécution, partenaires / adversaires / joueur / ballon distincts,
  lignes de passe, options lettrées et colorées avec **aperçu avant
  validation**, *Revoir* avant de choisir, conséquences numérotées après coup.
- **Notation** recalibrée dans les contextes réellement joués (détection,
  championnat, Match rapide) ; pénalités et petits gains répétés dans une même
  séquence comptés une fois ; audit : `node tools/audit-ratings-v12.mjs`.
- **Écran de progression après match** : note, détail des habilités touchées
  (jauge animée, +1 signalés), total de la semaine.

Sauvegardes : les carrières V1.1 sont importées une fois, converties (habilités,
jauges, programme), les originales restent intactes.

## Carrière libre (V1)

1. **Création** (6 écrans courts) : prénom, nom, nationalité, âge (15 : plus de
   marge ; 16 : un peu plus prêt) ; teint, coiffure, taille, pied fort ; poste
   (10 postes sur un terrain tactile) ; profil de jeu (3 archétypes par poste) ;
   aptitudes à **somme nulle** (chaque cran gagné est pris ailleurs) ; fiche
   récapitulative avec points forts et faibles.
2. **Journée de détection**, sur le terrain d’entraînement :
   - *ateliers techniques* (2 exercices × 2 répétitions) joués dans le vrai
     moteur, adaptés au poste (centres et relance du gardien, duel et relance du
     central, finition, jeu dos au but, débordement, dernière passe…) ;
   - *lecture du jeu* (2 situations × 2) : l’action se construit, ralentit, vous
     choisissez ; la situation est ensuite **rejouée avec chaque option** sur
     plusieurs suites aléatoires, et votre lecture est jugée sur les
     conséquences réelles (pas de bonne réponse écrite à l’avance) ;
   - *match de détection* (2×10′, Temps forts) à votre poste, entre deux
     sélections fictives.
   Chaque épreuve peut être **jouée ou simulée** ; la simulation utilise
   l’instinct du joueur (ses attributs), sans pénalité artificielle.
3. **Espace recrutement** : rapport d’observation (technique, lecture, physique,
   mental, maîtrise du poste, potentiel) puis propositions de six centres
   fictifs, chacun avec sa grille, ses besoins, sa philosophie, son niveau de
   formation, sa compétition et le temps de jeu envisagé. Pas de note unique :
   un gardien brillant dans une défaite peut signer au centre le plus coté.
4. **Signature** dans le centre choisi ; la carrière est sauvegardée sur
   l’appareil (reprise à chaque étape, y compris au milieu de la détection).

## Huit semaines au centre de formation (V1.1)

Après la signature, la carrière continue dans le centre choisi (« Commencer la
première semaine »). Chaque semaine :

1. **Lundi** : message du coach (consigne adaptée à votre poste, à votre profil
   de jeu et à sa confiance) et **choix de l’axe de progression** parmi les six
   aptitudes du poste (celles du gardien sont propres au poste). Le coach
   conseille un axe d’après vos faiblesses ; insister toujours sur le même rend
   de moins en moins.
2. **Mardi à jeudi** : trois séances (technique, tactique, opposition). Les
   séances techniques et tactiques sont des **ateliers jouables** dans le moteur
   (comme à la détection) ou simulées ; chaque séance a une intensité
   (récupération, normale, intense). **Semaine express** : le staff règle et
   simule les séances selon votre fatigue.
3. **Un événement sportif** certaines semaines (séance supplémentaire,
   concurrent, capitaine, vidéo, banc, préparateur physique, tableau tactique,
   coups de pied arrêtés…), avec des conséquences sur la confiance, les
   relations, la fatigue ou le travail.
4. **Vendredi** : la liste du coach — **titulaire**, **remplaçant** ou **non
   retenu** — expliquée (niveau, forme, confiance, fatigue, concurrents nommés).
5. **Week-end** : match de championnat **dans le moteur**, joué ou simulé. Un
   remplaçant peut entrer à la mi-temps (seconde période jouée). Sans match :
   réserve, séance individuelle ou analyse vidéo, qui font progresser et
   gagner la confiance.
6. **Bilan** : note, minutes, statistiques, progression, résultats de la
   journée. Onglets **Effectif** (vos concurrents, la forme de chacun),
   **Classement** (10 équipes, calendrier, résultats), **Mes stats**.

Fatigue, forme, confiance et progression des aptitudes évoluent chaque
semaine. La progression n’est ni garantie ni bloquée. Plusieurs **carrières
indépendantes** sont sauvegardées sur l’appareil ; une sauvegarde de la V1 est
importée automatiquement (sans être modifiée). La V1 est archivée sous
`foot/v1/`. Bilan et limites : `docs/BILAN-V1.1.md`.

## Jouer un match

1. **Avant-match** : choisir l’adversaire (trois styles de jeu différents), lire
   les consignes du coach (posture et marquage recommandés, vis-à-vis direct),
   régler la durée (2×5′, 2×15′, 2×45′ simulées), le **rythme**, la fréquence
   des situations interactives, le temps de décision, les **aides à la
   décision** (facultatives) et la graine du match.
2. **Pendant le match** :
   - **Rythme** (modifiable en match) :
     - *Temps forts* (par défaut) : 90′ en 4 à 6 minutes réelles, décisions
       comprises. Le moteur simule tout, au même pas de temps ; seule la
       vitesse d’affichage varie : ×110 quand le jeu est loin de vous, ×14 quand
       vous participez, ×6 sur une occasion, ×2,5 dans un duel ou sous
       pression. Un badge indique la vitesse et la raison du ralenti.
     - *Immersif* : ½× à 4× (1,5× par défaut), tout est montré.
     - *Complet* : 1× à 16×, à votre main.
   - **Posture** : Prudent / Équilibré / Offensif (mentalité individuelle qui
     déplace réellement la position de référence du joueur).
   - **Marquage serré** : colle le vis-à-vis direct au lieu de défendre en zone.
   - **Demander le ballon** : appel vers l’espace libre le plus proche (jamais
     au-delà du hors-jeu ni contre la ligne de touche). Le porteur **évalue** la
     demande : il refuse si la passe est trop risquée (< 80 % estimé) ou s’il a
     mieux, et l’interface affiche *acceptée*, *refusée* (avec la raison),
     *reçue*, *interceptée* ou *sans suite*. La demande n’ajoute aucun bonus
     artificiel à la passe.
   - **Ordres tactiles** : touchez un coéquipier, un adversaire ou une zone.
     Selon le contexte : passe (réussite estimée affichée), passe dans
     l’espace, conduite de balle, appel à un endroit précis, placement,
     marquage d’un adversaire. Les ordres sont espacés (2,5 s), limités à 30 m
     et exécutés par le moteur avec les attributs du joueur : ce n’est pas un
     pilotage au joystick. Pendant un choix balle au pied, toucher un
     coéquipier permet une autre passe que celles proposées.
   - **Mise en scène des décisions** (V0.2, tous rythmes) : l’affichage est
     légèrement différé (≤ 0,3 s réelle) sur la simulation ; il voit donc
     venir chaque décision et ralentit progressivement pour montrer la
     construction de l’action (≈ ×4,5 trois secondes simulées avant, ≈ ×2,5
     une seconde avant, ×1,3 à l’arrivée). Le ballon et les joueurs concernés
     sont discrètement mis en évidence (halo, autres joueurs légèrement
     atténués). Le bouton **⟲ Revoir** (touche `R`) rejoue les secondes
     précédant la décision, sans toucher à la simulation, et le temps de
     décision est suspendu pendant ce revoir. Après le choix, son exécution et
     ses conséquences immédiates sont montrées au ralenti (×1,6), avec la
     flèche du choix, puis le jeu ré-accélère progressivement.
   - **Situations interactives** : le match se suspend et propose 2 à 5 choix,
     avec aperçu des trajectoires sur le terrain et le contexte (score, minute,
     fatigue, carton). Risque estimé, conformité aux consignes et choix
     instinctif (★) sont des **aides facultatives** (bouton « Aides »). Sans
     réponse dans le temps imparti, le joueur agit « à l’instinct » ; ces choix
     automatiques ne pénalisent pas la note de consignes.
   - Onglets : **Direct** (commentaire), **Vous** (note détaillée en direct),
     **Stats**, **Consignes**.
   - Les conséquences sur la note s’affichent en direct (« +0,15 · Repli
     défensif efficace », « −0,20 · Repli trop lent »…), y compris pour le
     travail sans ballon.
   - Clavier : `Espace` pause, `1`–`5` choix, `R` revoir, `+`/`−` vitesse, `Échap` ferme
     le menu d’ordres.
3. **Mi-temps** : bilan, mot du coach (réagit à votre respect des consignes).
4. **Fin de match** : note finale 1–10, composantes, évolution de la note,
   faits marquants, historique de vos décisions et de leurs conséquences.

### Situations générées par le moteur

| Famille | Situation | Déclencheur (état réel de la simulation) | Choix (selon le contexte) |
|---|---|---|---|
| Défense | Duel 1 contre 1 | porteur adverse face à vous dans votre couloir | Tacler · Temporiser · Orienter vers l’extérieur (si la place existe) · Attendre l’aide d’un partenaire proche |
| Défense | 2 contre 1 | deux adversaires sur vous | Attaquer le porteur · Suivre l’appel · Se placer entre les deux |
| Défense | Pressing | adversaire dos au jeu ou contrôle raté près de vous | Presser · Couper la passe · Rester en place |
| Défense | Dernier défenseur | vous êtes le dernier rempart | Tacler · Faute tactique (carton probable) · Harceler sans tacler |
| Défense | Profondeur | appel adverse dans votre dos | Suivre l’appel · Tenir la ligne (selon l’alignement réel) |
| Défense | Centre côté opposé | débordement sur l’autre aile | Fermer le second poteau (selon les attaquants présents) · Rester sur l’ailier · Rester haut |
| Transition | Ballon perdu | perte alors que vous êtes haut | Repli · Contre-pressing (si proche) · Couper la ligne de passe |
| Transition | Contre-attaque | récupération de l’équipe | Se projeter · Appel intérieur · Rester derrière |
| Attaque | Débordement | partenaire en possession dans votre couloir | Dédoubler · Appel intérieur · Rester en soutien (espace réel indiqué) |
| Attaque | Appel dans la surface | centre depuis l’autre côté | Attaquer le second poteau · Se placer en retrait · Rester en couverture |
| Ballon | Ballon dans les pieds | vous recevez le ballon | les options réelles du moteur : passe sûre, progressive, renversement, une-deux, centre, frappe, conduite, dégagement — seulement si plusieurs options se valent |

Le score, la minute, la fatigue, le carton et la posture modifient les
options, leurs risques et la consigne du coach. Une même situation ne revient
pas avant 9 minutes de match (4 en mode « Fréquentes ») et seules les
situations à fort impact suspendent le match (≈ 16 par match en mode
« Clés », 9 types différents) ; les autres sont jouées à l’instinct.

Rien n’est scripté : l’issue (tacle gagné, faute, élimination, hors-jeu,
interception, but…) est entièrement produite par la simulation.

### Note individuelle

Note de 1 à 10, calculée en continu (voir `docs/ARCHITECTURE.md`) :
**Consignes** (posture, marquage, choix conformes au plan du coach),
**Placement** (écart à la position de référence, côté but par rapport au
vis-à-vis, alignement sur la ligne), **Défense** (duels, tacles, interceptions,
contres, repli, second poteau, ligne tenue, vis-à-vis contenu, production du
vis-à-vis), **Ballon** (passes, centres, pertes), plus
les faits décisifs (but, passe décisive, erreur menant à un but, penalty
concédé, expulsion).

## Tests et outils

```bash
npm test                         # tests node:test (≈ 1 min)
npm run smoke                    # test de fumée navigateur (Playwright, si installé)
npm run calibrate -- 16 45       # 16 matchs IA contre IA de 2×45′ : moyennes statistiques
node tools/calibrate-v12.mjs 36  # normes de notation par poste (détection, championnat, Match rapide)
node tools/audit-ratings-v12.mjs 24   # distribution des notes, doublons, diversité des situations
node tools/progress-v12.mjs 3    # progression sur huit semaines simulées, par poste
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
  src/control/                contrôleurs (IA, humain), situations, demande de ballon, ordres tactiles
  src/diagnostics/            détection des immobilisations anormales
  src/roles/                  V1 : familles de postes, repère « côté », intentions et situations par poste, consignes
  src/rating/                 évaluation individuelle (latéral : evaluator.js ; autres postes : role-evaluator.js, norms.js)
  src/commentary/             commentaire en français
  src/game/                   session, rythme du match, présentation différée (presenter.js)
  src/career/                 V1 : création (player), ateliers (drills), détection, centres, recrutement, sauvegarde, carrière ;
                              V1.1 : saison de huit semaines (season), sauvegardes multiples (save)
                              V1.2 : habilités (skills), expérience (progression), programmes (training), migration (migrate)
  src/stories/                V1 : histoires (Noé Varenne)
  src/ui/                     rendu Canvas, match (app.js), carrière (career-ui.js), ateliers (drill-screen.js),
                              saison (season-ui.js), illustrations (art.js)
  tests/                      tests automatisés
  tools/                      serveur statique, calibrage, débogage, fumée
  docs/ARCHITECTURE.md        documentation technique détaillée
  docs/BILAN-V0.1.md          bilan des corrections et mesures de la V0.1
  docs/BILAN-V0.2.md          bilan de la V0.2 (lisibilité des décisions)
  docs/BILAN-V1.md            bilan de la V1 (carrière, postes, détection) et limites
  docs/BILAN-V1.2.md          bilan de la V1.2 (refonte, habilités, progression, notation)
  ui12.css                    direction artistique V1.2
  v0/, v01/, v02/, v1/, v11/  sauvegardes jouables des versions précédentes
```
