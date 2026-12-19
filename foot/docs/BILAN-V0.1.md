# Bilan des corrections — V0.1 (expérience de match)

La V0.1 porte uniquement sur l’expérience de match. Le mode carrière n'est pas commencé. Aucun rééquilibrage du moteur et aucun changement de direction artistique.

## 1. Situations interactives

| | V0 | V0.1 |
|---|---|---|
| Types de situations | 6 | 11, en 4 familles (Défense, Transition, Attaque, Ballon) |
| Interruptions par match (mode Clés, 2×45′) | ≈ 97 | ≈ 16 |
| Types différents par match | 4 à 6 | 9 en moyenne |
| Répétition d’un même type | possible toutes les quelques secondes | au plus une fois toutes les 9 minutes de match (4 en mode Fréquentes) |

**Nouveaux types**
- 2 contre 1.
- Pressing sur un adversaire dos au jeu ou après un contrôle raté.
- Dernier défenseur, avec faute tactique (carton probable).
- Appel dans la surface sur un centre de l'autre côté.
- Contre-attaque après une récupération.
- Balle au pied : renversement du jeu et une-deux.

**Des options tirées du contexte réel**
- L'espace libre dans le couloir et dans le demi-espace.
- Un partenaire capable d'aider en duel.
- La différence de vitesse avec l'adversaire.
- Les attaquants présents au second poteau.
- L'alignement de la ligne défensive.
- Les options de passe calculées par le moteur.
- Le score, la minute, la fatigue, un carton déjà reçu et la posture. Ils modifient les options, les risques et la consigne du coach : mener à la 80e n'appelle pas la même réponse qu'être mené.

**Des réponses moins évidentes**
- Les risques affichés sont une lecture du joueur, bruitée selon son attribut Placement.
- Balle au pied, une décision n'est proposée que si plusieurs options se valent. Sinon, le joueur agit à l'instinct sans interrompre le match.

**Aides facultatives** : le risque, la consigne et le choix instinctif (★) se masquent avant le match ou en cours de partie (bouton « Aides »).

**Impact** : une situation ne suspend le match que si son enjeu dépasse un seuil (danger, menace, score, fin de match). Les autres sont jouées à l'instinct, sans interruption.

## 2. Immobilisation du joueur

**Cause, dans le moteur** : quand le ballon était pris directement au porteur (tacle, interception au pied), `gainPossession` ne retirait pas l'indicateur « porteur » à l'ancien porteur.
- Ce joueur était ensuite sauté par la boucle de décision, qui ne réévalue pas le porteur.
- Il restait donc figé pendant que le match continuait.
- Cela représentait environ 40 épisodes par match, tous joueurs confondus, le latéral incarné compris.

**Correction, avec trois garde-fous**
1. L'indicateur est remis à zéro au changement de porteur.
2. Les indicateurs périmés sont nettoyés à chaque pas.
3. La boucle ne saute que le porteur réel.

**Vérifications** : destinations, états temporaires (sonné, décision en attente), ordres manuels (intentions, conduite, placement) et reprise du contrôle par l'IA quand une intention se termine.

**Diagnostic permanent** (`src/diagnostics/stillness.js`)
- Signale : un joueur arrêté loin de sa cible, un joueur non réévalué depuis 1,5 s, un faux porteur, une décision en attente hors pause, une intention qui le fige loin du jeu.
- Ignore les arrêts justifiés : ligne tenue, coup de pied arrêté, cible atteinte, joueur sonné.
- Résultat : 0 épisode sur 8 matchs complets, contre environ 40 par match avant la correction. Un test automatique le vérifie.

## 3. Demande de ballon

**Ce qui provoquait les pertes en V0**
- Un bonus artificiel poussait les partenaires à faire la passe, même risquée.
- Le joueur courait jusqu'à la ligne du hors-jeu ou contre la ligne de touche.

**Ce qui change en V0.1**
- **Le joueur ne force plus rien.** Il appelle vers l'espace libre le plus proche, jamais hors-jeu, ni à moins de 5 m de la touche.
- **Le porteur évalue la demande.** À chacune de ses décisions pendant l’appel, il accepte si la passe est sûre (au moins 80 % de réussite estimée) et presque aussi bonne que son meilleur choix. Sinon il refuse et dit pourquoi : hors-jeu, hors de portée, ligne fermée, marqué de trop près, il préfère servir untel ou frapper.
- **Un affichage clair** : appel en cours, acceptée, refusée (avec la raison), reçue, interceptée, perdue ou sans suite.

**Avant** (moteur V0, 12 graines, un appel toutes les 8 s) : la réussite des
passes vers le latéral tombait de 83 % à 24 %, celle de l’équipe de 80 % à
65 %, la possession de 46 % à 31 %, et les xG concédés doublaient (0,47 →
0,92).

**Après** (V0.1, 24 graines identiques avec et sans appels, matchs de 2×15′) :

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

## 4. Rythme du match

Il y a trois rythmes, modifiables avant ou pendant le match. Le moteur simule toujours intégralement, au même pas de temps : seule la vitesse d'affichage change.

| Rythme | Fonctionnement | Durée réelle d’un 2×45′ |
|---|---|---|
| **Temps forts** (par défaut) | ×90 loin du jeu, ×12 quand vous participez, ×6 sur une occasion, ×2,5 en duel ou sous pression ; badge indiquant vitesse et raison | 4,2 à 5,9 min (simulation, ≈ 4 s par décision) ; 4,5 min mesurées dans le navigateur (iPhone émulé) |
| **Immersif** | ½× à 4× (1,5× par défaut) | 20 à 45 min |
| **Complet** | 1× à 16× au choix | 6 à 45 min |

## 5. Contrôle tactique (prototype)

Toucher un partenaire, un adversaire ou une zone du terrain ouvre un menu d'ordres. Le match est suspendu pendant le choix.

**Avec le ballon**
- Passe à un partenaire, avec la réussite estimée par le moteur.
- Passe dans l'espace.
- Conduite de balle.

**Quand l'équipe a le ballon**
- Appel à un endroit précis (le porteur décide).
- Se placer à un endroit.

**Sans le ballon**
- Marquer un adversaire.
- Couvrir une zone.

**Pendant une décision balle au pied** : toucher un partenaire permet une autre passe que celles proposées.

**Garde-fous contre un jeu d'arcade**
- 2,5 s minimum entre deux ordres.
- Portée limitée à 30 m.
- Aucun ordre impossible : hors-jeu, ou ligne fermée sous 12 %.
- Chaque ordre est une intention exécutée par le moteur avec les attributs du joueur.

## 6. Notation

**Équité**
- Les choix « à l'instinct » (temps écoulé ou situation jouée sans interruption) ne comptent plus dans le respect des consignes.
- Leurs conséquences négatives sont divisées par deux et signalées « (instinct) ».

**Une échelle plus lisible**
- La défense saturait à 10/10 sur un match complet. La défense et le ballon sont maintenant comparés à un latéral moyen.
- Un latéral piloté par l'IA obtient 6,2 ± 1,0.

**Des conséquences explicites, en direct** (pastilles sur le terrain et dans le commentaire)
- Repli défensif efficace : +0,15.
- Repli trop lent : −0,20.
- Vis-à-vis contenu : +0,10.
- Vis-à-vis qui a pu filer : −0,12.
- Second poteau fermé : +0,10.
- Hors-jeu provoqué : +0,12.
- Adversaire servi seul : −0,08.
- Faute tactique : −0,05, plus le carton.

## 7. Tests de non-régression

- `npm test` : 29 tests passent. Les 22 tests de la V0 sont tous conservés ; celui qui compare dédoubler et rester en soutien a été adapté aux nouvelles situations. 7 tests V0.1 ont été ajoutés : immobilisation, demande de ballon, durée du mode Temps forts, répétitions, choix instinctifs, ordres tactiles, sauvegarde V0.
- Test de fumée navigateur, sur ordinateur et smartphone.
- Un match complet de 2×45′ joué en mode Temps forts dans Chromium, en émulation iPhone 13, jusqu'au rapport final, avec décisions, ordres tactiles et demandes de ballon.

## 8. Sauvegarde et retour arrière

- **V0 jouable** : `foot/v0/`, en ligne sur https://80milliards.com/foot/v0/.
- **Branche de développement** : commit V0 `92f5a3c` ; fusion V0 `713f852`.
- **Retour arrière complet de la V0.1** : `git revert -m 1 33fd987` (commit de fusion V0.1 sur `main`, à pousser aussi sur `gh-pages`).

## 9. Limites connues

- Le calibrage a légèrement bougé depuis que les joueurs ne se figent plus : 3,6 buts par match et un rapport buts/xG de 1,29. Ce n'est pas rééquilibré, comme demandé.
- Le moteur produit encore trop de tirs, trop peu de corners et de hors-jeu.
- Aucun test sur un vrai Safari iOS : WebKit n'est pas disponible ici, seule l'émulation Chromium l'a été.
- Les ordres tactiles sont un prototype : ils n'ont pas encore de tutoriel, et la zone de toucher est petite sur téléphone.
