// Profils de comportement par rôle. Les valeurs sont des tendances (0..1)
// consommées par l'IA hors ballon et par l'IA porteur de balle.

export const ROLES = {
  GK: { label: 'Gardien', runs: 0, press: 0, support: 0, shootBias: -1, crossBias: 0, freedom: 0 },
  CB: { label: 'Défenseur central', runs: 0, press: 0.35, support: 0.3, shootBias: -0.4, crossBias: -0.5, freedom: 0.1 },
  FB: { label: 'Latéral', runs: 0.45, press: 0.55, support: 0.7, shootBias: -0.3, crossBias: 0.3, freedom: 0.35 },
  DM: { label: 'Milieu défensif', runs: 0.1, press: 0.7, support: 0.9, shootBias: -0.15, crossBias: -0.3, freedom: 0.3 },
  CM: { label: 'Milieu relayeur', runs: 0.35, press: 0.75, support: 1, shootBias: 0, crossBias: -0.1, freedom: 0.5 },
  AM: { label: 'Meneur', runs: 0.5, press: 0.6, support: 1, shootBias: 0.1, crossBias: 0, freedom: 0.7 },
  W: { label: 'Ailier', runs: 0.75, press: 0.6, support: 0.8, shootBias: 0.05, crossBias: 0.4, freedom: 0.6 },
  ST: { label: 'Avant-centre', runs: 1, press: 0.65, support: 0.6, shootBias: 0.25, crossBias: -0.2, freedom: 0.6 },
};

export const role = (id) => ROLES[id] || ROLES.CM;
