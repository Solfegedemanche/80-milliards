// Consignes collectives et consignes individuelles.
// Pour la V0, seul le latéral gauche reçoit des consignes individuelles,
// mais la structure est générique (clé = id du poste).

export const DEFAULT_TEAM_INSTRUCTIONS = Object.freeze({
  pressing: 0.5,     // hauteur et intensité du pressing (0 = bloc bas, 1 = pressing haut)
  lineHeight: 0.5,   // hauteur de la ligne défensive
  width: 0.6,        // largeur en possession
  tempo: 0.5,        // prise de risque / verticalité des passes
});

/** Mentalités disponibles pour un joueur. */
export const MENTALITIES = {
  prudent: { id: 'prudent', label: 'Prudent', attU: -13, attV: 3, overlap: 0.1, help: 'Reste en couverture, ne franchit le milieu qu’en sécurité.' },
  equilibre: { id: 'equilibre', label: 'Équilibré', attU: 0, attV: 0, overlap: 0.45, help: 'Soutient les attaques sans délaisser son couloir.' },
  offensif: { id: 'offensif', label: 'Offensif', attU: 11, attV: -1, overlap: 0.85, help: 'Apporte le surnombre, dédouble l’ailier.' },
};

/**
 * Consignes du coach pour le latéral gauche, adaptées à l'adversaire.
 * focus : 'cover' (priorité défensive), 'support' (priorité offensive), 'balance'
 */
export function coachBriefing(opponent, directOpponentName) {
  const style = opponent.style || 'balanced';
  if (style === 'wingplay') {
    return {
      mentality: 'prudent', tightMarking: true, focus: 'cover',
      title: 'Verrouiller le couloir',
      lines: [
        `Leur jeu passe par les côtés : ${directOpponentName} est leur arme principale.`,
        'Mentalité prudente, marquage serré sur ton ailier.',
        'Monte seulement si le ballon est sécurisé ; garde l’alignement de la ligne.',
      ],
    };
  }
  if (style === 'lowblock') {
    return {
      mentality: 'offensif', tightMarking: false, focus: 'support',
      title: 'Apporter le surnombre',
      lines: [
        'Ils défendent bas et compact : il faut de la largeur.',
        'Mentalité offensive, dédouble notre ailier dès que possible.',
        `Attention aux transitions : ${directOpponentName} reste haut pour contrer.`,
      ],
    };
  }
  return {
    mentality: 'equilibre', tightMarking: false, focus: 'balance',
    title: 'Équilibre du couloir gauche',
    lines: [
      'Match ouvert : sois juste dans tes choix.',
      'Mentalité équilibrée : soutiens quand l’équipe est installée.',
      `Ton vis-à-vis : ${directOpponentName}. Reste du bon côté de lui.`,
    ],
  };
}
