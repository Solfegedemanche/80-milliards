# Bilan V1.1 — ateliers lisibles, huit semaines au centre de formation

## Lisibilité des exercices

- **Cadrage** : la caméra zoome en deux dimensions sur la zone utile de chaque
  atelier ; le sens de l’attaque est rappelé sous le terrain.
- **Ballon et joueurs concernés** : anneau pulsé et traînée du ballon,
  trajectoire prévue, étiquettes nommées (vous, le porteur, l’adversaire
  direct, le partenaire visé), zones tactiques et flèches numérotées pour
  chaque choix, zone de danger.
- **Revoir** l’action avant la décision ou jusqu’à la fin, au ralenti.
- **Notes expliquées** : chronologie des conséquences du choix, détail du
  calcul par juge, comparaison des options rejouées (lecture du jeu).
- **Rythme** : les phases sans intérêt sont accélérées, la décision est
  ralentie, bouton Accélérer ; la simulation n’est pas modifiée.

## Huit semaines jouables

- Calendrier : 8 journées d’un championnat de 10 équipes, entraînements du
  mardi au jeudi, sélection le vendredi, match le week-end.
- Axe de progression choisi chaque semaine, conseillé par le coach selon les
  faiblesses du profil ; rendements décroissants.
- Séances techniques et tactiques jouables (ateliers du moteur) ou simulées ;
  intensité réglable ; semaine express en un geste.
- Fatigue, récupération du week-end, forme (dernières notes), pépins physiques
  si l’on force fatigué, progression des aptitudes.
- Effectif persistant de ~23 joueurs, concurrents nommés au poste dont le
  niveau, la forme et la fatigue évoluent ; relations avec le coach (confiance),
  le capitaine et le concurrent direct.
- Consignes du coach adaptées au poste, à l’archétype et à la confiance
  (appliquées à la posture en match).
- Sélection dynamique expliquée : titulaire, remplaçant (parfois entrée à la
  mi-temps), non retenu, forfait.
- Matchs dans le moteur, joués ou simulés ; résultats des autres équipes par un
  modèle de niveau ; classement, calendrier, statistiques individuelles (matchs,
  titularisations, minutes, note moyenne, buts, passes décisives, arrêts, matchs
  sans encaisser).
- Dix événements sportifs contextuels avec des choix.
- Semaines sans titularisation : réserve, séance individuelle, analyse vidéo ;
  on y progresse et on y gagne la confiance du coach.
- Gardiens : axes, ateliers, consignes, événements (penalties) et statistiques
  propres.
- Plusieurs carrières indépendantes ; la sauvegarde V1 est importée sans être
  modifiée ; V1 archivée et jouable sous `foot/v1/`.

## Tests

- `tests/v11.test.js` (20 tests) : huit semaines simulées dans le moteur pour
  les huit familles de postes (gardien compris), sélection (les trois statuts
  apparaissent selon les centres), entrée à la mi-temps, alternatives sans
  match, progression dépendante des choix et à rendements décroissants,
  fatigue et pépins, intégrité du classement et du calendrier, événements,
  déterminisme, sauvegardes multiples et reprise en cours de semaine,
  compatibilité et import de la sauvegarde V1, archive V1.
- Non-régression : les 57 tests des versions précédentes passent.
- Navigateur (Playwright, mobile et ordinateur) : atelier joué (revoir,
  explications), semaine détaillée, match joué (titulaire et remplaçant entrant
  à la mi-temps), semaines express et matchs simulés jusqu’au bilan, onglets,
  reprise après rechargement, seconde carrière, parcours V1 complet.

## Limites connues

- Les matchs auxquels le joueur ne participe pas, et ceux des autres équipes,
  sont résolus par un modèle de niveau (pas par le moteur), pour rester rapides.
- Le remplaçant n’entre qu’à la mi-temps ; pas de changement en cours de
  période, pas de sortie du joueur avant la fin.
- Les coéquipiers ne sont décrits que par leur niveau, leur forme et leur
  fatigue ; pas de blessures longues ni de rotation volontaire des cadres.
- La relation avec le concurrent et le capitaine n’influence pas encore la
  sélection ; elle prépare des événements futurs.
- La saison s’arrête après huit semaines (bilan) ; la suite (deuxième partie de
  saison, contrats, montée de catégorie) viendra dans une version suivante.
