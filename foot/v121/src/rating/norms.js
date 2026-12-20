// Normes des points par poste : moyenne et écart-type attendus sur 90 minutes
// simulées, pour un joueur qui joue « à l'instinct » (IA). V1.2 : mesurées par
// tools/calibrate-v12.mjs dans les conditions réelles de la carrière (joueurs
// de 16 ans créés, 36 matchs par poste répartis entre détection, championnat
// du centre et Match rapide pour les latéraux, adversaires de niveaux variés).
// Une note de 6 correspond à cette performance attendue.
export const ROLE_NORMS = {
  GK: { arrets: { mean: -0.78, sd: 1.83 }, surface: { mean: 0.47, sd: 0.4 }, relance: { mean: 0.9, sd: 0.23 } },
  CB: { duels: { mean: 0.71, sd: 0.63 }, lecture: { mean: 1.25, sd: 0.66 }, relance: { mean: 1.15, sd: 0.37 } },
  DM: { recup: { mean: 3.15, sd: 1.47 }, distribution: { mean: 0.92, sd: 0.27 } },
  CM: { recup: { mean: 4.69, sd: 2 }, distribution: { mean: -0.19, sd: 0.37 }, projection: { mean: 0.05, sd: 0.15 } },
  AM: { creation: { mean: 0.57, sd: 0.55 }, finition: { mean: 0.67, sd: 0.33 }, pressing: { mean: 1.76, sd: 1.14 } },
  W: { percussion: { mean: 1.16, sd: 0.79 }, creation: { mean: 0.82, sd: 0.61 }, finition: { mean: 0.75, sd: 0.42 }, repli: { mean: 1.83, sd: 1.11 } },
  ST: { finition: { mean: 2.07, sd: 0.71 }, appels: { mean: 0.3, sd: 0.2 }, appui: { mean: -0.25, sd: 0.31 }, pressing: { mean: 1.96, sd: 1.09 } },
};

/** V1.2 : normes des ratios échantillonnés (placement, mouvement), mesurées par tools/calibrate-v12.mjs. */
export const RATIO_NORMS = {
  GK: { placement: { mean: 0.759, sd: 0.05 } },
  CB: { placement: { mean: 0.914, sd: 0.05 } },
  FB: { placement: { mean: 0.891, sd: 0.053 } },
  DM: { placement: { mean: 0.89, sd: 0.05 } },
  CM: { placement: { mean: 0.861, sd: 0.065 } },
  AM: { placement: { mean: 0.39, sd: 0.104 }, mouvement: { mean: 0.373, sd: 0.05 } },
  W: { placement: { mean: 0.781, sd: 0.095 }, mouvement: { mean: 0.709, sd: 0.087 } },
  ST: { placement: { mean: 0.839, sd: 0.064 }, mouvement: { mean: 0.517, sd: 0.05 } },
};
/**
 * V1.2 : placement du latéral attendu selon le style de l'adversaire. Face à
 * un jeu par les ailes, le milieu excentré adverse attaque sans cesse le dos
 * du latéral : un latéral moyen y est moins souvent « côté but » (0,79 contre
 * 0,89). Mesuré sur 16 matchs contre Sablecourt (tools/audit-ratings-v12.mjs).
 */
export const FB_PLACEMENT_BY_STYLE = { wingplay: { mean: 0.792, sd: 0.05 } };
/** V1.2 : normes Défense / Ballon du latéral dans les conditions réelles (remplacent NORM si présentes). */
export const FB_NORM = { defense: { mean: 8.14, sd: 2.03 }, ballon: { mean: 0.67, sd: 0.46 } };
