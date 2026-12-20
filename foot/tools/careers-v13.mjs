// Carrières simulées sur plusieurs saisons (V1.3) : mesures pour le bilan.
// Usage : node tools/careers-v13.mjs [saisons=3] [carrières=8]
import { createRng } from '../src/core/rng.js';
import { finalizeProfile, randomProfile } from '../src/career/player.js';
import { ensureSeason, resolveIntersaison } from '../src/career/journey.js';
import { advance } from '../src/career/pace.js';
import { resolveEvent, confirmPlan, simulateTraining } from '../src/career/season.js';

const SEASONS = Number(process.argv[2] || 3);
const N = Number(process.argv[3] || 8);
const POS = ['GK', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'ST'];
const ACS = ['corvelune', 'mirevent', 'sablecourt', 'hautepierre', 'portaurore', 'valdeceze'];

export function makeCareer(i, pos = POS[i % POS.length], ac = ACS[i % ACS.length]) {
  const profile = finalizeProfile(randomProfile(createRng(100 + i * 7), pos));
  const c = { v: 1, model: 3, mode: 'libre', stage: 'signed', profile, detection: { seed: 10 + i }, signed: { academyId: ac, status: 'offre', contract: 'Convention', playingLabel: '—', season: 1, week: 1 }, log: [] };
  return ensureSeason(c);
}

export function playSeasons(career, seasons, pick = (p) => p.choices[0].id, choose = (ev) => ev.choices[0].id) {
  const out = [];
  let guard = 0;
  while ((career.history?.seasons.length || 0) < seasons && guard++ < 500) {
    const r = advance(career, { untilEvent: true });
    if (career.pending) {
      const p = career.pending;
      out.push({ year: p.year, verdict: p.verdict, cat: p.cat, merit: p.merit });
      if ((career.history?.seasons.length || 0) >= seasons) break;
      resolveIntersaison(career, pick(p));
      continue;
    }
    const cur = career.season.cur;
    if (cur?.event && !cur.event.choice && cur.event.major && cur.step === 'event') resolveEvent(career.season, career.profile, choose(cur.event, career));
    else if (r.done === 0 && cur?.event?.major && !cur.event.choice) {
      // L'événement majeur arrive avant la fin des séances : on les simule d'abord.
      advanceTo(career);
    }
  }
  return out;
}

/** Joueur ambitieux : rejoint un club qui l'aligne plus haut quand on le lui propose. */
export function ambitious(p) {
  const best = p.choices.filter((c) => c.offer).sort((a, b) => b.offer.level - a.offer.level)[0];
  const here = p.input?.levels?.[p.cat] ?? 0;
  if (best && (p.verdict === 'liberation' || best.offer.level > here + 1.5)) return best.id;
  return p.choices[0].id;
}

function advanceTo(career) {
  const s = career.season;
  if (s.cur.step === 'plan') confirmPlan(s);
  if (s.cur.step === 'training') simulateTraining(s);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const t = Date.now();
    const c = makeCareer(i);
    const dec = playSeasons(c, SEASONS, ambitious);
    const bytes = JSON.stringify(c).length;
    const h = c.history.seasons;
    console.log(`#${i} ${c.profile.position} ${c.season.academyId} talent ${c.profile.talent?.toFixed?.(2)} | ` + h.map((s) => `${s.label} ${s.cats.join('>')} ${s.club.short} ${s.ovr[0]}→${s.ovr[1]} m${s.stats.apps}/${s.stats.starts}t avg ${s.stats.avg} g${s.stats.goals} r${s.league.rank}`).join(' | ') + ` | décisions ${dec.map((d) => `${d.verdict}:${d.cat || '-'}`).join(',')} | ${Math.round(bytes / 1024)} Ko ${Date.now() - t} ms`);
  }
  console.log('total', Date.now() - t0, 'ms');
}
