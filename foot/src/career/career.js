// Carrière (V1) : enchaînement création → détection → propositions → signature.
//
// L'état de carrière est une donnée pure, sauvegardée après chaque étape.
// Les écrans (ui/) ne font que l'afficher et appeler ces transitions.
import { finalizeProfile, validateProfile } from './player.js';
import { createDetection } from './detection.js';
import { computeOffers } from './recruitment.js';
import { academyById } from './academies.js';

export const STAGES = ['creation', 'detection', 'offers', 'signed'];

export function newCareer(mode = 'libre', storyId = null) {
  return { v: 1, model: 3, mode, storyId, stage: 'creation', draft: null, profile: null, detection: null, recruitment: null, signed: null, log: [] };
}

/** Valide le profil créé et ouvre la journée de détection. */
export function confirmProfile(career, draft, seed = 1) {
  const errs = validateProfile(draft);
  if (errs.length) throw new Error(errs.join(' '));
  const profile = finalizeProfile(draft);
  return {
    ...career, stage: 'detection', draft: null, profile,
    detection: createDetection(profile, seed),
    log: [...career.log, { type: 'created', text: `${profile.firstName} ${profile.lastName} se présente à la journée de détection.` }],
  };
}

/** Clôt la détection : calcule le rapport d'observation et les propositions. */
export function closeDetection(career) {
  if (career.detection?.phase !== 'done') throw new Error('Détection incomplète');
  const recruitment = computeOffers(career.profile, career.detection);
  return { ...career, stage: 'offers', recruitment, log: [...career.log, { type: 'offers', text: `${recruitment.offers.length} centre(s) intéressé(s).` }] };
}

/** Le joueur choisit librement une proposition. */
export function signOffer(career, academyId) {
  const offer = career.recruitment?.offers.find((o) => o.academyId === academyId);
  if (!offer) throw new Error('Proposition introuvable');
  const ac = academyById(academyId);
  return {
    ...career, stage: 'signed',
    signed: { academyId, status: offer.status, contract: offer.contract, playingLabel: offer.playingLabel, season: 1, week: 1 },
    log: [...career.log, { type: 'signed', text: offer.status === 'offre' ? `Signature au ${ac.name}.` : `Stage d’essai au ${ac.name}.` }],
  };
}
