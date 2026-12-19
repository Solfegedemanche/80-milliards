# Bilan — V0.2 : lisibilité des décisions

Seule la lecture des situations change. Le moteur physique, l’équilibrage et la fréquence des décisions sont inchangés : un test le vérifie à l’identique.

## Le problème

En V0.1, en mode Temps forts, le match passait d’un coup d’une lecture accélérée (jusqu’à ×90) à une image figée. Sur 6 matchs de 2×45′, la vitesse au moment où une décision apparaissait :

| | V0.1 | V0.2 |
|---|---|---|
| Vitesse médiane au moment de la décision | ×16 à ×82 selon les matchs | ×1,3 |
| Vitesse maximale au moment de la décision | ×110 | ×1,33 |
| Vitesse maximale dans la seconde et demie (réelle) qui précède | ×90 et plus | ×3,4 |

## La solution : une lecture légèrement différée

Le moteur calcule un peu en avance sur l’affichage, au plus environ 0,3 s réelle. L’affichage sait donc exactement quand une décision arrive. Il ralentit progressivement pour l’atteindre au ralenti, après avoir montré la construction de l’action.

Une anticipation géométrique (porteur qui approche du couloir, partenaire qui s’installe à gauche, centre qui se prépare) a d’abord été essayée. Elle ne prévient que 2 à 3 secondes de jeu avant, soit quelques centièmes de seconde à ×90 : trop tard pour ralentir sans à-coup. Elle provoquait aussi des ralentissements inutiles. Elle ne sert plus qu’à un halo discret.

### 1. Ralentissement progressif avant chaque décision
La vitesse diminue de façon continue :
- environ ×4,5 trois secondes de jeu avant la décision ;
- environ ×2,5 une seconde avant ;
- ×1,3 à l’arrivée.

La feuille de décision s’ouvre quand l’affichage rejoint ce moment. Un badge indique « décision » pendant l’approche. Les autres temps forts (duel, ballon sous pression, occasion) sont eux aussi abordés en ralentissant avant, et non plus brusquement.

### 2. Observer la construction de l’action
Les 3 dernières secondes de jeu avant une décision occupent environ 1,2 seconde réelle, contre quelques centièmes de seconde auparavant.

### 3. Mise en évidence discrète
- Un halo léger entoure les joueurs concernés : vous, le porteur, l’adversaire ciblé et les partenaires des options.
- Le ballon est souligné et les autres joueurs sont légèrement atténués.
- L’effet s’intensifie à l’approche de la décision et s’efface pendant l’exécution.

### 4. Revoir (facultatif)
- Le bouton **⟲ Revoir** (touche R) de la feuille de décision rejoue les 5 secondes précédant la décision, à vitesse réelle.
- Le temps de décision est suspendu pendant le revoir, et « Retour au choix » permet de l’interrompre.
- Le revoir utilise les images enregistrées, pas le moteur. Un test vérifie que l’état de la simulation est identique avant et après (positions, ballon, temps).

### 5. Exécution et conséquences au ralenti
- Après le choix, le jeu reprend à ×1,6 pendant 1,7 seconde de jeu, avec la flèche du choix et les joueurs concernés en évidence.
- Il ré-accélère ensuite progressivement, sur 2 secondes de jeu.
- Le commentaire, les notes et les retours d’appel s’affichent en même temps que l’image correspondante.

### 6. Fluidité et durée
| Durée réelle d’un 2×45′ en Temps forts | V0.1 | V0.2 |
|---|---|---|
| Simulation sur 6 matchs, 4 s de réflexion par décision | 4,0 à 5,6 min (moy. 4,8) | 5,2 à 6,9 min (moy. 6,1) |
| Match complet dans le navigateur (iPhone émulé), réponses rapides, 2 revoirs | 4,0 min | 4,9 min |

**Pourquoi environ une minute de plus** : c'est le prix des approches ralenties et des exécutions montrées au ralenti.

**Ce qui compense en partie**
- Les phases sans le joueur passent de ×90 à ×110, et celles où il participe de ×12 à ×14 (vitesse d'affichage seulement).
- Une intention en cours ne bloque plus le jeu à ×2,5 : l’exécution est déjà montrée au ralenti.

**Modes Immersif et Complet** : la vitesse choisie est conservée, sauf autour des décisions, qui bénéficient du même ralenti d’approche et d’exécution.

## Ce qui n’a pas changé
- **Moteur et équilibrage** : mêmes pas de simulation. Un match joué à travers la mise en scène, revoirs compris, est strictement identique au même match simulé directement (test automatique).
- **Fréquence des décisions** : 10 à 19 par match selon les graines, comme en V0.1. Les mêmes décisions surviennent aux mêmes instants, et leur nombre varie toujours d’un match à l’autre.

## Tests de non-régression
- `npm test` : 35 tests passent (29 de la V0.1 et 6 nouveaux).
- Les nouveaux tests couvrent :
  - la simulation inchangée par la mise en scène ;
  - l’approche ralentie de chaque décision ;
  - le revoir sans effet sur l’état ;
  - la durée du mode Temps forts ;
  - le plafonnement en modes manuels ;
  - la sauvegarde V0.1.
- Test de fumée navigateur sur ordinateur et smartphone.
- Un match complet de 2×45′ joué en Temps forts en émulation iPhone 13, jusqu’au rapport final : 13 décisions, 2 revoirs, ordres et appels, aucune erreur.

## Sauvegardes
- V0 : `foot/v0/` (https://80milliards.com/foot/v0/).
- V0.1 : `foot/v01/` (https://80milliards.com/foot/v01/).

## Limites
- Le retard d’affichage (au plus environ 0,3 s réelle) est imperceptible en temps normal. Une sélection tactile fait rejoindre le moteur avant d’agir, d’où un saut d’image possible à ×110.
- Les transitions brutales (perte de balle immédiate) sont aussi abordées au ralenti. Mais l’action qui les précède est courte : le revoir est alors le meilleur moyen d’en comprendre le contexte.
- Les tests n'ont pas été faits sur un vrai Safari iOS, seulement en émulation Chromium.
