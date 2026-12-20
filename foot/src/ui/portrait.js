// Portraits V1.2.1 : direction sportive semi-réaliste (vectoriel léger).
// Volumes par dégradés et ombres portées simples, proportions adultes,
// maillot du club. Une seule description d'apparence (look.js) sert au
// portrait et à la silhouette sur le terrain.
//
// Vieillissement : `ageStage` (0 à 3, voir look.js) agit sur la mâchoire,
// les marques du visage et les cheveux ; les étapes 2 et 3 sont prêtes
// pour une carrière plus longue.
import { resolveLook } from './look.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function shade(hex, k) {
  const n = parseInt(String(hex).slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const c = (s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
  return `#${((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0')}`;
}
const f1 = (n) => Math.round(n * 10) / 10;

/** Géométrie du visage : largeur des pommettes, de la mâchoire, menton. */
const FACE_GEO = {
  ovale: { cw: 22.5, jw: 16.5, chin: 84, cwid: 6.5, cheekY: 52 },
  carre: { cw: 23.5, jw: 20.5, chin: 82, cwid: 10, cheekY: 53 },
  long: { cw: 21, jw: 15.5, chin: 88, cwid: 6.5, cheekY: 52 },
  rond: { cw: 24.5, jw: 19, chin: 81, cwid: 9, cheekY: 55 },
  anguleux: { cw: 23, jw: 18.5, chin: 85, cwid: 4.5, cheekY: 51 },
};

function headPath(g) {
  const { cw, jw, chin, cwid, cheekY } = g;
  const R = (x) => f1(60 + x), Lx = (x) => f1(60 - x);
  return `M60 22 C${R(cw * 0.8)} 22 ${R(cw)} 32 ${R(cw)} ${cheekY - 4}`
    + ` C${R(cw)} ${cheekY + 8} ${R(jw + 2)} ${chin - 12} ${R(jw)} ${chin - 8}`
    + ` C${R(jw - 3)} ${chin - 3} ${R(cwid + 3)} ${chin} ${R(cwid)} ${chin}`
    + ` Q60 ${chin + 1.6} ${Lx(cwid)} ${chin}`
    + ` C${Lx(cwid + 3)} ${chin} ${Lx(jw - 3)} ${chin - 3} ${Lx(jw)} ${chin - 8}`
    + ` C${Lx(jw + 2)} ${chin - 12} ${Lx(cw)} ${cheekY + 8} ${Lx(cw)} ${cheekY - 4}`
    + ` C${Lx(cw)} 32 ${Lx(cw * 0.8)} 22 60 22Z`;
}

/** Calotte de cheveux suivant la forme du crâne ; `line` = hauteur de la lisière. */
function capPath(g, { lift = 0, line = 36, side = 46, puff = 0 } = {}) {
  const w = g.cw + 1.5 + puff;
  return `M${f1(60 - w)} ${side} C${f1(60 - w - 1)} ${30 - lift} ${f1(60 - w * 0.6)} ${17 - lift} 60 ${17 - lift}`
    + ` C${f1(60 + w * 0.6)} ${17 - lift} ${f1(60 + w + 1)} ${30 - lift} ${f1(60 + w)} ${side}`
    + ` L${f1(60 + g.cw - 1)} ${side} Q${f1(60 + g.cw - 3)} ${line} ${f1(60 + g.cw * 0.45)} ${line - 1}`
    + ` Q60 ${line + 1.5} ${f1(60 - g.cw * 0.45)} ${line - 1} Q${f1(60 - g.cw + 3)} ${line} ${f1(60 - g.cw + 1)} ${side}Z`;
}

function hairLayers(style, g, hair, id) {
  const fill = `url(#${id}-h)`;
  const dark = shade(hair, -0.35);
  switch (style) {
    case 'ras':
      return { back: '', front: `<path d="${capPath(g, { line: 33, side: 47 })}" fill="${hair}" opacity="0.45"/><path d="${capPath(g, { line: 33, side: 47 })}" fill="url(#${id}-grain)" opacity="0.5"/>` };
    case 'court':
      // Dégradé court sur les côtés, volume sur le dessus.
      return { back: '', front: `<path d="${capPath(g, { line: 34, side: 49 })}" fill="${hair}" opacity="0.55"/><path d="${capPath(g, { lift: 3, line: 33, side: 40 })}" fill="${fill}"/><path d="M${f1(60 - g.cw * 0.5)} 25 Q60 19 ${f1(60 + g.cw * 0.6)} 26" stroke="${shade(hair, 0.3)}" stroke-width="1.4" fill="none" opacity="0.6"/>` };
    case 'boucles': {
      const pts = [];
      for (let i = 0; i < 13; i++) {
        const a = Math.PI * (1.05 + (i / 12) * 0.9);
        const r = g.cw + 2.5;
        pts.push([60 + Math.cos(a) * r, 38 + Math.sin(a) * (r * 0.95)]);
      }
      pts.push([52, 26], [60, 24], [68, 26], [56, 30], [64, 30]);
      return { back: '', front: `<path d="${capPath(g, { lift: 4, line: 34, side: 46, puff: 2 })}" fill="${dark}"/><g fill="${fill}">${pts.map(([x, y]) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="5.4"/>`).join('')}</g><g fill="${shade(hair, 0.25)}" opacity="0.45">${pts.slice(0, 13).filter((_, i) => i % 2).map(([x, y]) => `<circle cx="${f1(x - 1.2)}" cy="${f1(y - 1.4)}" r="1.8"/>`).join('')}</g>` };
    }
    case 'tresses': {
      const rows = [-14, -7, 0, 7, 14];
      return { back: '', front: `<path d="${capPath(g, { line: 34, side: 48 })}" fill="${fill}"/><g stroke="${shade(hair, 0.28)}" stroke-width="1.2" fill="none" opacity="0.75">${rows.map((x) => `<path d="M${60 + x} ${f1(19 + Math.abs(x) * 0.25)} Q${f1(60 + x * 1.25)} 28 ${f1(60 + x * 1.45)} ${f1(35 + Math.abs(x) * 0.35)}"/>`).join('')}</g><g stroke="${dark}" stroke-width="0.8" opacity="0.6">${rows.map((x) => `<path d="M${f1(60 + x + 3.5)} 21 Q${f1(60 + (x + 3.5) * 1.25)} 28 ${f1(60 + (x + 3.5) * 1.45)} 35"/>`).join('')}</g>` };
    }
    case 'long':
      return {
        back: `<path d="M${f1(60 - g.cw - 3)} 40 Q${f1(60 - g.cw - 7)} 74 ${f1(60 - g.cw + 1)} 86 L${f1(60 + g.cw - 1)} 86 Q${f1(60 + g.cw + 7)} 74 ${f1(60 + g.cw + 3)} 40Z" fill="${dark}"/>`,
        front: `<path d="${capPath(g, { lift: 3, line: 35, side: 58, puff: 1.5 })}" fill="${fill}"/><path d="M${f1(60 - 4)} 19 Q${f1(60 - g.cw * 0.7)} 26 ${f1(60 - g.cw + 1)} 42" stroke="${shade(hair, 0.3)}" stroke-width="1.3" fill="none" opacity="0.55"/>`,
      };
    case 'crete':
      return { back: '', front: `<path d="${capPath(g, { line: 34, side: 48 })}" fill="${hair}" opacity="0.35"/><path d="M52 34 Q51 16 60 9 Q69 16 68 34 Q60 31 52 34Z" fill="${fill}"/><path d="M57 14 Q60 11 63 14" stroke="${shade(hair, 0.35)}" stroke-width="1.2" fill="none"/>` };
    default:
      return { back: '', front: '' };
  }
}

function beardLayer(beard, g, hair, skin) {
  const { jw, chin, cwid, cw } = g;
  const col = mix(hair, skin, 0.15);
  const jaw = `M${f1(60 - cw + 1)} 58 C${f1(60 - jw - 1)} ${chin - 12} ${f1(60 - jw + 1)} ${chin - 6} ${f1(60 - cwid)} ${chin} Q60 ${chin + 1.6} ${f1(60 + cwid)} ${chin} C${f1(60 + jw - 1)} ${chin - 6} ${f1(60 + jw + 1)} ${chin - 12} ${f1(60 + cw - 1)} 58`
    + ` L${f1(60 + cw - 3)} 64 Q${f1(60 + 12)} 71 66 74 Q60 72 54 74 Q48 71 ${f1(60 - cw + 3)} 64Z`;
  switch (beard) {
    case 'ombre': return `<path d="${jaw}" fill="${col}" opacity="0.16"/><path d="M53 70.5 Q60 68.5 67 70.5" stroke="${col}" stroke-width="2.2" opacity="0.18" fill="none"/>`;
    case 'courte': return `<path d="${jaw}" fill="${col}" opacity="0.72"/><path d="M52.5 71 Q60 67.5 67.5 71 Q60 69.8 52.5 71Z" fill="${col}" opacity="0.85" stroke="${col}" stroke-width="1.6"/>`;
    case 'bouc': return `<path d="M54 76 Q60 ${chin + 2} 66 76 Q63 ${chin - 1} 60 ${chin - 0.5} Q57 ${chin - 1} 54 76Z" fill="${col}" opacity="0.8"/><path d="M53 71 Q60 67.5 67 71" stroke="${col}" stroke-width="2" opacity="0.75" fill="none"/>`;
    default: return '';
  }
}

/**
 * Portrait du joueur. `profile` : profil de carrière (look facultatif), ou
 * tout objet { firstName, lastName, number, age, height, look }.
 */
export function portraitSvg(profile, { kit = ['#1d2b45', '#7cf0c5'], size = 96, id = 'av', pattern = 'plain' } = {}) {
  const L = resolveLook(profile);
  const g0 = FACE_GEO[L.face] || FACE_GEO.ovale;
  // Les plus jeunes : mâchoire un peu moins marquée.
  const g = L.ageStage === 0 ? { ...g0, jw: g0.jw - 1, chin: g0.chin - 1 } : g0;
  const skin = L.skin;
  let hair = L.hair;
  if (L.ageStage >= 3) hair = mix(hair, '#a3a3a3', 0.35);
  const [k1, k2] = kit;
  const num = profile.number ?? '';
  const sh = 42 + Math.max(-4, Math.min(5, ((profile.height || 178) - 178) / 4));
  const hl = hairLayers(L.hairStyle, g, hair, id);
  const brow = shade(hair, L.hairStyle === 'ras' ? 0.05 : -0.05);
  const eyeY = 53.5;
  const lines = L.ageStage >= 2 ? `<path d="M51 64 Q49 69 51.5 73 M69 64 Q71 69 68.5 73" stroke="${shade(skin, -0.3)}" stroke-width="0.9" fill="none" opacity="${L.ageStage >= 3 ? 0.55 : 0.3}"/>` : '';
  const pat = {
    stripes: [46, 60, 74].map((x) => `<rect x="${x - 4}" y="88" width="8" height="52" fill="${k2}" opacity="0.85"/>`).join(''),
    sash: `<path d="M24 96 L40 90 L100 140 L80 140Z" fill="${k2}" opacity="0.85"/>`,
    hoops: [104, 124].map((y) => `<rect x="0" y="${y}" width="120" height="9" fill="${k2}" opacity="0.85"/>`).join(''),
    plain: '',
  }[pattern] || '';
  const body = `M${60 - sh} 140 Q${60 - sh} 104 ${f1(60 - sh * 0.62)} 97 Q50 92 49 88 L71 88 Q70 92 ${f1(60 + sh * 0.62)} 97 Q${60 + sh} 104 ${60 + sh} 140Z`;
  return `<svg class="avatar" viewBox="0 0 120 140" width="${size}" height="${Math.round(size * 1.17)}" role="img" aria-label="Portrait">
  <defs>
    <linearGradient id="${id}-s" x1="0" x2="1" y1="0" y2="0.3"><stop offset="0" stop-color="${shade(skin, 0.1)}"/><stop offset="0.55" stop-color="${skin}"/><stop offset="1" stop-color="${shade(skin, -0.2)}"/></linearGradient>
    <linearGradient id="${id}-h" x1="0" x2="0.4" y1="0" y2="1"><stop offset="0" stop-color="${shade(hair, 0.22)}"/><stop offset="1" stop-color="${shade(hair, -0.15)}"/></linearGradient>
    <linearGradient id="${id}-k" x1="0" x2="0.5" y1="0" y2="1"><stop offset="0" stop-color="${shade(k1, 0.14)}"/><stop offset="1" stop-color="${shade(k1, -0.3)}"/></linearGradient>
    <pattern id="${id}-grain" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.6" fill="${shade(hair, -0.4)}"/></pattern>
    <clipPath id="${id}-b"><path d="${body}"/></clipPath>
  </defs>
  ${hl.back}
  <path d="${body}" fill="url(#${id}-k)"/>
  <g clip-path="url(#${id}-b)">${pat}<path d="M${60 - sh} 112 Q${60 - sh * 0.7} 100 ${f1(60 - sh * 0.62)} 97 L${f1(60 - sh * 0.5)} 140 L${60 - sh} 140Z" fill="#000" opacity="0.18"/><path d="M${60 + sh} 112 Q${60 + sh * 0.7} 100 ${f1(60 + sh * 0.62)} 97 L${f1(60 + sh * 0.5)} 140 L${60 + sh} 140Z" fill="#000" opacity="0.22"/><path d="M20 140 L100 60" stroke="#fff" stroke-opacity="0.07" stroke-width="22"/></g>
  <path d="M${f1(60 - sh * 0.62)} 97 Q${60 - sh * 0.8} 110 ${f1(60 - sh * 0.72)} 140 M${f1(60 + sh * 0.62)} 97 Q${60 + sh * 0.8} 110 ${f1(60 + sh * 0.72)} 140" stroke="${k2}" stroke-width="1.6" fill="none" opacity="0.7"/>
  <path d="M50 86 L50 92 Q60 101 70 92 L70 86Z" fill="${shade(skin, -0.22)}"/>
  <path d="M51 76 L51 91 Q60 97 69 91 L69 76Z" fill="url(#${id}-s)"/>
  <path d="M51 80 Q60 ${g.chin + 4} 69 80 L69 84 Q60 ${g.chin + 7} 51 84Z" fill="${shade(skin, -0.35)}" opacity="0.35"/>
  <path d="M48.5 90 Q60 103 71.5 90" fill="none" stroke="${k2}" stroke-width="3.2" stroke-linecap="round"/>
  <path d="M${f1(60 - sh * 0.33)} 112 l3.5 -1.6 l3.5 1.6 l0 4 q-3.5 3 -7 0Z" fill="${k2}" opacity="0.9"/>
  <text x="${f1(60 + sh * 0.36)}" y="121" text-anchor="middle" font-size="13" font-weight="800" fill="${pattern === 'plain' ? k2 : '#ffffff'}" stroke="rgba(0,0,0,0.4)" stroke-width="${pattern === 'plain' ? 0 : 0.8}" font-family="system-ui,sans-serif">${esc(num)}</text>
  <ellipse cx="${f1(60 - g.cw + 0.5)}" cy="55" rx="3.6" ry="6" fill="${shade(skin, -0.12)}"/><ellipse cx="${f1(60 + g.cw - 0.5)}" cy="55" rx="3.6" ry="6" fill="${shade(skin, -0.2)}"/>
  <path d="${headPath(g)}" fill="url(#${id}-s)"/>
  <path d="M${f1(60 + g.cw - 2)} 44 C${f1(60 + g.cw - 1)} 62 ${f1(60 + g.jw + 1)} ${g.chin - 10} ${f1(60 + g.cwid + 2)} ${g.chin - 0.5} Q${f1(60 + g.jw - 3)} ${g.chin - 12} ${f1(60 + g.cw - 6)} 60Z" fill="#000" opacity="0.1"/>
  <path d="M${f1(60 + g.cw - 3)} 58 Q${f1(60 + g.cw - 6)} 66 ${f1(60 + g.jw - 3)} 71 Q${f1(60 + g.cw - 3)} 65 ${f1(60 + g.cw - 1.5)} 58Z" fill="#000" opacity="0.08"/>
  ${beardLayer(L.beard, g, hair, skin)}
  <path d="M46 ${eyeY - 6} Q51 ${eyeY - 9} 56 ${eyeY - 7} L56 ${eyeY - 5.6} Q51 ${eyeY - 7.2} 46.4 ${eyeY - 4.6}Z M64 ${eyeY - 7} Q69 ${eyeY - 9} 74 ${eyeY - 6} L73.6 ${eyeY - 4.6} Q69 ${eyeY - 7.2} 64 ${eyeY - 5.6}Z" fill="${brow}"/>
  <path d="M46.5 ${eyeY} Q51 ${eyeY - 3.4} 55.5 ${eyeY} Q51 ${eyeY + 2.3} 46.5 ${eyeY}Z M64.5 ${eyeY} Q69 ${eyeY - 3.4} 73.5 ${eyeY} Q69 ${eyeY + 2.3} 64.5 ${eyeY}Z" fill="#f4efe8"/>
  <circle cx="51.3" cy="${eyeY - 0.2}" r="1.9" fill="#3a2a1e"/><circle cx="69.3" cy="${eyeY - 0.2}" r="1.9" fill="#3a2a1e"/>
  <circle cx="51.9" cy="${eyeY - 0.9}" r="0.55" fill="#fff"/><circle cx="69.9" cy="${eyeY - 0.9}" r="0.55" fill="#fff"/>
  <path d="M46.2 ${eyeY - 0.2} Q51 ${eyeY - 3.8} 55.8 ${eyeY - 0.4} M64.2 ${eyeY - 0.4} Q69 ${eyeY - 3.8} 73.8 ${eyeY - 0.2}" stroke="${shade(skin, -0.55)}" stroke-width="1.1" fill="none" stroke-linecap="round"/>
  <path d="M47 ${eyeY + 2.6} Q51 ${eyeY + 4} 55 ${eyeY + 2.4} M65 ${eyeY + 2.4} Q69 ${eyeY + 4} 73 ${eyeY + 2.6}" stroke="${shade(skin, -0.25)}" stroke-width="0.8" fill="none" opacity="0.5"/>
  <path d="M59 ${eyeY + 1} Q61.5 ${eyeY + 7} 63.6 ${eyeY + 11} Q61 ${eyeY + 12.6} 57.4 ${eyeY + 11.6}" stroke="${shade(skin, -0.3)}" stroke-width="1.2" fill="none" stroke-linecap="round" opacity="0.8"/>
  <path d="M56.3 ${eyeY + 11.2} Q57.6 ${eyeY + 12.4} 58.6 ${eyeY + 11.8} M61.4 ${eyeY + 11.8} Q62.4 ${eyeY + 12.4} 63.7 ${eyeY + 11.2}" stroke="${shade(skin, -0.45)}" stroke-width="1" fill="none"/>
  <path d="M60 ${eyeY + 2} Q58.4 ${eyeY + 7} 58.2 ${eyeY + 10}" stroke="${shade(skin, 0.25)}" stroke-width="1" fill="none" opacity="0.6"/>
  <path d="M54 ${eyeY + 18} Q57 ${eyeY + 16.6} 60 ${eyeY + 17.2} Q63 ${eyeY + 16.6} 66 ${eyeY + 18}" stroke="${shade(skin, -0.45)}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
  <path d="M55.5 ${eyeY + 18.6} Q60 ${eyeY + 21.6} 64.5 ${eyeY + 18.6}" stroke="${shade(skin, -0.2)}" stroke-width="1.8" fill="none" opacity="0.55" stroke-linecap="round"/>
  ${lines}
  ${hl.front}
</svg>`;
}
