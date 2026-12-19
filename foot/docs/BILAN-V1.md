# Bilan V1 — carrière, tous les postes, journée de détection

## Ce que permet la V1

- **Créer son joueur** (Carrière libre) : identité, nationalité (16), âge 15/16,
  apparence (portrait vectoriel), taille, pied fort, poste parmi 10, profil de
  jeu (3 archétypes par famille), aptitudes réparties à somme nulle (−2…+2,
  3 points d’attributs par cran). Attributs, niveau, forces et faiblesses sont
  dérivés du profil de façon déterministe (`career/player.js`).
- **Passer la détection** : 4 répétitions techniques, 4 lectures de jeu, un match
  2×10′ à son poste ; chaque épreuve jouée ou simulée (instinct = attributs).
- **Recevoir des propositions** de 6 centres fictifs aux identités distinctes,
  avec raisons, réserves, temps de jeu, contrat, citation du recruteur ; voir
  aussi les centres qui n’ont pas donné suite et pourquoi.
- **Choisir librement** et **sauvegarder** (localStorage, une sauvegarde
  versionnée, reprise à chaque étape).
- **Histoires** : registre et chapitres (`stories/index.js`) ; prologue de
  Noé Varenne jouable (match V0.2 du latéral gauche), chapitre « huit semaines »
  annoncé.

## Tous les postes dans le moteur

Le moteur ne connaissait qu’un latéral gauche. Il raisonne maintenant par
**famille de poste** (`roles/roles.js`) :

| Famille | Situations propres | Axes d’évaluation |
|---|---|---|
| Gardien | face-à-face (sortir, fermer l’angle, rester), centre (capter, boxer, rester), profondeur (sortir de la surface, couvrir, rester), relance | arrêts, surface, placement, relance |
| Défenseur central | duel, sortir ou rester sur l’attaquant qui décroche, couverture du latéral, marquage dans la surface, ligne (monter / reculer), relance | duels, lecture, placement, relance |
| Latéral | situations V0.2 (gauche ou droite, repère miroir) | consignes, placement, défense, ballon |
| Milieu défensif | écran, pressing, décrochage entre les centraux, soutien | récupération, distribution, placement, consignes |
| Relayeur | écran, pressing, soutien, course tardive dans la surface | récupération, distribution, projection, placement |
| Milieu offensif | entre les lignes (décrocher, s’infiltrer, rester dans la poche), pressing | création, finition, mouvement, pressing |
| Ailier | appel en profondeur / rester large / décrocher, repli sur le latéral adverse, second poteau | percussion, création, finition, repli |
| Avant-centre | appels, premier / second poteau / point de penalty, pressing de la relance | finition, appels, appui, pressing |

Les options sont des **intentions du moteur** (`roles/intents.js`) : leurs
effets sortent de la physique et des duels, pas d’un tirage écrit d’avance.
Ajouts au moteur, limités et sans effet sur l’équilibrage IA contre IA :

- gardien : **sortie aux poings** (ballon repoussé, `punchUntil`) et **duel au
  pied** (`smother`) ;
- ligne défensive : **ordre de ligne** temporaire (`tac.lineOrder`) quand un
  central décide de monter ou de reculer ;
- passes en profondeur : les appels de tous les postes (et plus seulement ceux
  du latéral) sont reconnus comme receveurs.

Les notes par poste sont calibrées sur des matchs IA contre IA (`rating/norms.js`,
`tools/calibrate-roles.mjs`) : moyenne et dispersion par 90′ pour chaque axe.

**Correction de la note du latéral** : les points étaient rapportés à la durée
configurée et non au temps joué ; une même prestation en 2×15′ était notée plus
bas qu’en 2×45′. Les deux évaluateurs rapportent désormais au temps réellement
joué.

Mesures (2×15′, situations « clés », 3 graines) : gardien 5–9 décisions par
match, central 4–8, latéral 6–8, milieux 12–15, ailiers 12–16, avant-centre
14–18. La variabilité entre matchs est conservée.

## Journée de détection

- **Ateliers** (`career/drills.js`) : un match réel est mis en scène (joueurs
  absents retirés du terrain, positions jitterées selon la graine), l’action se
  construit, ralentit progressivement, puis s’arrête sur la décision. Le résultat
  est jugé par un juge de famille (défense, gardien, attaque, possession,
  pressing, déplacement) d’après les événements du moteur.
- **Lecture du jeu** : évaluation **contrefactuelle**. La même situation est
  rejouée jusqu’à la décision, puis chaque option est appliquée sur 4 suites
  aléatoires indépendantes ; la note de lecture compare votre option à la
  meilleure et à la pire. Quand toutes les options se valent (écart < 0,08),
  la situation n’est pas décisive et tout choix raisonnable reçoit 0,8.
- **Match** : la session standard (`game/session.js`) avec le joueur créé, sur
  son créneau, évalué par l’évaluateur de son poste.
- **Simulation sans pénalité** : ateliers et match simulés appliquent l’instinct ;
  en lecture, un joueur lucide (décisions + placement) trouve plus souvent la
  meilleure option.

## Recrutement

Rapport d’observation : 45 % attributs, 55 % observé (ateliers, lecture, axes
du match). Le score du match compte pour ±1 point. Chaque centre applique ses
poids, son exigence, ses besoins au poste (qui abaissent ou relèvent la barre)
et sa préférence de profil de jeu ; marge ≥ 0 : proposition ; −4 à 0 : stage
d’essai ; sinon, refus motivé. Au moins une porte reste toujours ouverte.

Exemples mesurés : un gardien noté 8,2 dans une défaite 0–2 reçoit l’offre du
Racing Corvelune (prestige 5) ; le même profil après une journée faible et une
victoire 4–0 ne l’obtient pas.

## Tests

`npm test` : 57 tests (35 hérités, 22 nouveaux dans `tests/v1.test.js`).
Nouveaux : gardien, défenseur central, milieu défensif, relayeur et attaquant
(situations propres au poste, aucune situation de latéral, axes dédiés), côté
droit en miroir, milieu offensif en 4-2-3-1, création (validation, somme nulle,
taille, déterminisme), ateliers de chaque programme, discrimination
contrefactuelle, détection **entièrement simulée** et **entièrement jouée**,
recrutement (gardien brillant dans une défaite, besoins des centres), parcours
complet avec sauvegarde, reprise et déterminisme de la reprise, sauvegardes
corrompues, histoires, sauvegarde V0.2.

Navigateur (Chromium, iPhone 13 et 1366×820) : création complète, atelier joué,
lecture jouée avec comparaison des options, rechargement en pleine détection,
simulation du reste, propositions, signature, reprise après rechargement ;
match de détection joué jusqu’au rapport pour gardien, central, relayeur et
avant-centre (1,4 à 1,7 min à vitesse ×16) ; match rapide V0.2 toujours
accessible. Aucune erreur console.

## Limites connues

- **Passe en profondeur** : le porteur IA joue rarement la passe en profondeur
  depuis l’arrêt ; l’atelier « bon appel » des attaquants discriminait mal et a
  été retiré du programme de l’avant-centre (gardé pour ailier et meneur).
- Certaines lectures restent **peu discriminantes** (options proches en moyenne :
  pressing de l’avant-centre, repli de l’ailier, sortie de balle de la
  sentinelle, course tardive du relayeur). Elles valent alors 0,8 quel que soit
  le choix : pas de pénalité, mais moins d’information pour les recruteurs.
- Le **un contre un** de l’ailier est sévère : le moteur résout le dribble par
  duel d’attributs et l’instinct temporise souvent.
- **Pied faible** non modélisé (le pied fort fixe seulement le côté des
  centraux et relayeurs).
- Une seule sauvegarde par appareil ; pas de synchronisation.
- Après signature, la saison n’est pas encore jouable (écran d’accueil du centre).
- Les écrans de match gardent la présentation V0.2 (onglets, statistiques) ; les
  compteurs spécifiques au latéral (marquage serré) restent affichés « — »
  pour les autres postes.
- Le calcul contrefactuel d’une lecture prend 0,3 à 1,5 s sur smartphone
  (indicateur d’attente affiché).
