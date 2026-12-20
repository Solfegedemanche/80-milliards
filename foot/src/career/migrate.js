// Migration des carrières V1 / V1.1 vers le modèle V1.2 (habilités + jauges).
//
// Rien n'est perdu : les attributs existants deviennent des habilités (voir
// engine/attrs.js · completeAttrs pour la correspondance), l'expérience
// partielle des anciens « axes » remplit les jauges des habilités liées, et
// l'âge de départ choisi en V1–V1.1 (15 ou 16 ans) est conservé tel quel.
import { familyOfPosition, individuality, overall, APTITUDES, strengthsWeaknesses } from './player.js';
import { skillsFromAttrs, traitsFromAttrs, engineAttrs, skillsFor } from './skills.js';
import { createStore } from './progression.js';
import { buildSessions } from './training.js';
import { upgradeTo13 } from './journey.js';

export const CAREER_MODEL = 3;

/** Profil V1/V1.1 → V1.2 (idempotent). */
export function upgradeProfile(profile) {
  if (!profile || typeof profile !== 'object' || !profile.position) return profile;
  if (profile.v >= 2 && profile.skills) return profile;
  const fam = profile.family || familyOfPosition(profile.position);
  const skills = skillsFromAttrs(profile.attrs || {}, fam);
  const traits = traitsFromAttrs(profile.attrs || {});
  const attrs = engineAttrs(skills, traits);
  return {
    ...profile, v: 2, family: fam, skills, traits,
    talent: profile.talent ?? individuality(profile).talent,
    attrs, legacyOverall: profile.overall, overall: overall(attrs, fam),
    ...strengthsWeaknesses(attrs, fam),
  };
}

/** Saison V1.1 → V1.2 : magasin d'expérience, programme, séances (idempotent). */
export function upgradeSeason(season, profile) {
  if (!season || typeof season !== 'object' || !season.me) return season;
  const fam = season.family || profile.family || familyOfPosition(profile.position);
  // Contexte du joueur pour les gains (âge, talent) : toujours présent après lecture.
  if (!season.pp) season.pp = { family: fam, talent: profile.talent ?? 1, firstName: profile.firstName, lastName: profile.lastName, age: profile.age ?? 16 };
  if (season.v >= 2 && season.me.store) return season;
  const me = season.me;
  const skills = skillsFromAttrs(me.attrs, fam);
  const store = createStore(skills);
  // L'expérience partielle d'un axe (fraction de cran) remplit la jauge de ses habilités.
  const set = APTITUDES[fam === 'GK' ? 'GK' : 'outfield'];
  const ok = new Set(skillsFor(fam));
  for (const a of set) {
    const have = me.xp?.[a.id] || 0;
    const need = Math.max(0.6, a.attrs.length / 3) * (1 + 0.45 * (me.gains?.[a.id] || 0));
    const pct = Math.max(0, Math.min(95, Math.round((have / need) * 100)));
    for (const k of a.attrs) if (ok.has(k)) store.sxp[k] = Math.max(store.sxp[k] || 0, pct);
  }
  const traits = traitsFromAttrs(me.attrs);
  const startSkills = skillsFromAttrs(me.startAttrs || me.attrs, fam);
  const attrs = engineAttrs(skills, traits);
  const startAttrs = engineAttrs(startSkills, traits);
  season.me = {
    ...me, store, traits, startSkills, attrs, startAttrs,
    ovr: overall(attrs, fam), startOvr: overall(startAttrs, fam),
    legacy: { xp: me.xp, gains: me.gains },
  };
  delete season.me.xp; delete season.me.gains;
  season.v = 2;
  season.defaultProgram ||= { mode: 'coach', skills: [], intensity: 'auto' };
  const cur = season.cur;
  if (cur) {
    if (!cur.program) {
      const skillsP = [...new Set([...(cur.advice?.skills || []), ...(strengthsWeaknesses(attrs, fam, 3).weaknesses || []).map((w) => w.k)])].filter((k) => ok.has(k)).slice(0, 3);
      cur.program = { mode: 'coach', skills: skillsP.length ? skillsP : [skillsFor(fam)[0]] };
    }
    if (cur.advice && !cur.advice.skills) cur.advice = { ...cur.advice, skills: cur.program.skills.slice(), axis: cur.program.skills[0] };
    cur.progress ||= [];
    season.me.focus = cur.program.skills[0];
    // Séances non faites : nouvelles formes (avec habilité ciblée) ; les séances faites restent.
    if (Array.isArray(cur.sessions)) {
      const fresh = buildSessions(season.seed, season.week, fam, cur.program, cur.sessions.map((s) => s.day));
      cur.sessions = cur.sessions.map((s, i) => (s.done ? { ...s, skill: s.skill || cur.program.skills[i % cur.program.skills.length], title: s.title || s.kind } : fresh[i]));
    }
    cur.xpWeek = 0;
  }
  return season;
}

/** Carrière complète (profil + saison), sans modifier l'objet d'origine. */
export function upgradeCareer(career) {
  if (!career || typeof career !== 'object') return career;
  if (career.model >= CAREER_MODEL) return career;
  let c = JSON.parse(JSON.stringify(career));
  if (!(c.model >= 2)) {
    if (c.profile) c.profile = upgradeProfile(c.profile);
    if (c.season && c.profile) c.season = upgradeSeason(c.season, c.profile);
    c.model = 2;
  }
  // V1.3 : saisons complètes, monde, historique (voir career/journey.js).
  if (c.season && c.profile) c = upgradeTo13(c);
  else c.model = CAREER_MODEL;
  return c;
}
