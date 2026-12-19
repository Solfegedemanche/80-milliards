// Consignes du coach et vis-à-vis, selon le poste (V1).
import { coachBriefing } from '../tactics/instructions.js';
import { directOpponent } from '../engine/tactics.js';
import { familyOf } from './roles.js';
import { oppFullBack } from './intents.js';

/** Adversaire direct d'un joueur, selon son poste. */
export function rivalOf(match, p) {
  const fam = familyOf(p);
  const opp = p.team.opponent.active;
  const bySide = (list) => list.find((o) => o.slot.side !== p.slot.side) || list[0] || null;
  switch (fam) {
    case 'FB': return directOpponent(match, p);
    case 'GK': return opp.find((o) => o.slot.role === 'ST') || null;
    case 'CB': return bySide(opp.filter((o) => o.slot.role === 'ST')) || opp.find((o) => o.slot.role === 'AM') || null;
    case 'DM': return opp.find((o) => o.slot.role === 'AM') || bySide(opp.filter((o) => o.slot.role === 'CM')) || null;
    case 'CM': return bySide(opp.filter((o) => o.slot.role === 'CM')) || opp.find((o) => o.slot.role === 'DM') || null;
    case 'AM': return opp.find((o) => o.slot.role === 'DM') || bySide(opp.filter((o) => o.slot.role === 'CM')) || null;
    case 'W': return oppFullBack(match, p);
    case 'ST': return bySide(opp.filter((o) => o.slot.role === 'CB'));
    default: return null;
  }
}

/** Club adverse (définition) → consignes pour le poste incarné. */
export function roleBriefing(family, opponent, rivalName = 'leur joueur clé', sideWordTxt = 'gauche') {
  const style = opponent.style || 'balanced';
  if (family === 'FB') {
    const b = coachBriefing(opponent, rivalName);
    if (sideWordTxt !== 'gauche') b.title = b.title.replace('gauche', sideWordTxt);
    return b;
  }
  const L = {
    GK: {
      wingplay: ['cover', 'prudent', 'Maîtriser sa surface', ['Ils centrent beaucoup : commande ta surface.', 'Sors sur les centres que tu es sûr de prendre, boxe dans la foule.', `${rivalName} est leur cible dans la surface.`]],
      lowblock: ['support', 'equilibre', 'Gardien libéro', ['Notre ligne sera haute : couvre la profondeur.', 'Relance vite et juste quand on récupère.', `Attention aux contres de ${rivalName}.`]],
      balanced: ['balance', 'equilibre', 'Sécurité et relance', ['Match ouvert : sois décisif sur les face-à-face.', 'Relance courte si c’est propre, long sinon.', `Leur attaquant : ${rivalName}.`]],
    },
    CB: {
      wingplay: ['cover', 'prudent', 'Gagner la surface', ['Leurs ailiers centrent : chaque ballon aérien compte.', `Prends ${rivalName} dans la surface, ne le lâche pas.`, 'Ne sors pas de la ligne sans couverture.']],
      lowblock: ['support', 'equilibre', 'Défendre haut, relancer juste', ['Ils défendent bas : on vit dans leur moitié.', 'Ligne haute, sors sur leurs remises.', `${rivalName} reste haut pour le contre : attention à la profondeur.`]],
      balanced: ['balance', 'equilibre', 'Tenir l’axe', ['Match ouvert : reste aligné avec ton partenaire.', `Ton adversaire direct : ${rivalName}.`, 'Casse une ligne à la relance quand c’est possible.']],
    },
    DM: {
      wingplay: ['cover', 'prudent', 'Protéger la défense', ['Reste devant les centraux, ferme l’axe.', 'Aide sur les côtés quand leurs ailiers accélèrent.', `Surveille ${rivalName} entre les lignes.`]],
      lowblock: ['support', 'equilibre', 'Orienter le jeu', ['Ils défendent bas : fais circuler vite, renverse.', 'Descends entre les centraux si on est pressé.', `Coupe les contres lancés par ${rivalName}.`]],
      balanced: ['balance', 'equilibre', 'L’équilibre de l’équipe', ['Sois toujours disponible pour la relance.', `Ne laisse pas ${rivalName} se retourner.`, 'Protège l’axe en perte de balle.']],
    },
    CM: {
      wingplay: ['cover', 'prudent', 'Fermer et relayer', ['Aide le latéral sur ton côté.', 'Projette-toi seulement si le ballon est sécurisé.', `Ton vis-à-vis : ${rivalName}.`]],
      lowblock: ['support', 'offensif', 'Arriver dans la surface', ['Ils sont regroupés : arrive lancé dans la surface.', 'Offre des angles, combine court.', `Ne laisse pas ${rivalName} partir en contre.`]],
      balanced: ['balance', 'equilibre', 'Relayer', ['Fais le lien entre la défense et l’attaque.', 'Presse dès qu’ils reçoivent dos au jeu.', `Ton vis-à-vis : ${rivalName}.`]],
    },
    AM: {
      wingplay: ['balance', 'equilibre', 'Punir leurs montées', ['Leurs latéraux montent : l’espace sera derrière eux.', 'Reste entre les lignes, oriente vite vers les ailiers.', `Gêne ${rivalName} à la relance.`]],
      lowblock: ['support', 'offensif', 'Trouver la faille', ['Ils défendent bas : cherche les espaces entre les lignes.', 'Frappe de loin si l’axe se ferme.', `${rivalName} te suivra partout : bouge.`]],
      balanced: ['balance', 'equilibre', 'Créer', ['Sois disponible entre les lignes.', 'Dernière passe ou frappe : sois décisif.', `${rivalName} protège leur axe.`]],
    },
    W: {
      wingplay: ['cover', 'prudent', 'Défendre son couloir', ['Leurs latéraux montent beaucoup : suis-les.', `${rivalName} va dédoubler, ne le lâche pas.`, 'En contre, attaque la profondeur.']],
      lowblock: ['support', 'offensif', 'Provoquer', ['Ils défendent bas : provoque en un contre un.', 'Reste large pour étirer leur bloc.', `Ton adversaire direct : ${rivalName}.`]],
      balanced: ['balance', 'equilibre', 'Percuter', ['Alterne appels en profondeur et ballons dans les pieds.', 'Reviens défendre quand on perd le ballon.', `Ton adversaire direct : ${rivalName}.`]],
    },
    ST: {
      wingplay: ['balance', 'equilibre', 'Point d’appui', ['On jouera vite vers toi : fixe, remise, appels.', 'Presse leur relance si c’est le bon moment.', `Ton adversaire direct : ${rivalName}.`]],
      lowblock: ['support', 'offensif', 'Vivre dans la surface', ['Ils défendent bas : sois dans la surface au moment du centre.', 'Fixe les centraux, crée de l’espace pour les milieux.', `${rivalName} est solide dans les airs.`]],
      balanced: ['balance', 'equilibre', 'Menacer la profondeur', ['Leur ligne est haute : attaque son dos, au bon moment.', 'Presse en fermant les passes.', `Ton adversaire direct : ${rivalName}.`]],
    },
  };
  const [focus, mentality, title, lines] = (L[family] || L.CM)[style] || (L[family] || L.CM).balanced;
  return { mentality, tightMarking: false, focus, title, lines };
}
