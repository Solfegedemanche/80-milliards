// Direction artistique V1 : illustrations vectorielles légères (SVG en ligne).
// Aucune image externe : tout est dessiné ici, en aplats et dégradés, pour
// rester net sur smartphone et léger à charger.
import { LOOKS, NATIONALITIES } from '../career/player.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Portrait du joueur : visage, coupe, maillot numéroté. */
export function avatarSvg(profile, { kit = ['#1d2b45', '#7cf0c5'], size = 96, id = 'av' } = {}) {
  const look = profile.look || { skin: 2, hairStyle: 'court', hairColor: 0 };
  const skin = LOOKS.skin[look.skin] ?? LOOKS.skin[2];
  const hair = LOOKS.hairColor[look.hairColor] ?? LOOKS.hairColor[0];
  const num = profile.number ?? '';
  // Largeur d'épaules légèrement liée à la taille.
  const sh = 40 + Math.max(-4, Math.min(4, ((profile.height || 176) - 176) / 4));
  const hairPath = {
    ras: `<path d="M38 50 Q40 26 60 25 Q80 26 82 50 Q78 38 60 36 Q42 38 38 50Z" fill="${hair}" opacity="0.55"/>`,
    court: `<path d="M36 52 Q34 22 60 21 Q86 22 84 52 Q80 34 60 33 Q40 34 36 52Z" fill="${hair}"/>`,
    boucles: `<g fill="${hair}">${[[40, 36], [48, 28], [58, 24], [68, 25], [77, 30], [82, 40], [37, 46], [52, 31], [64, 30], [74, 37]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="8"/>`).join('')}</g>`,
    tresses: `<path d="M36 54 Q33 22 60 21 Q87 22 84 54 Q80 34 60 33 Q40 34 36 54Z" fill="${hair}"/><g stroke="${skin}" stroke-opacity="0.35" stroke-width="1.6">${[46, 53, 60, 67, 74].map((x) => `<path d="M${x} 24 Q${x} 30 ${x + (x - 60) * 0.2} 36"/>`).join('')}</g>`,
    long: `<path d="M33 70 Q28 20 60 19 Q92 20 87 70 L82 70 Q84 38 60 33 Q36 38 38 70Z" fill="${hair}"/>`,
    crete: `<path d="M52 36 Q52 14 60 12 Q68 14 68 36 Q60 32 52 36Z" fill="${hair}"/><path d="M38 50 Q40 30 52 28 L52 36 Q42 40 38 50Z M82 50 Q80 30 68 28 L68 36 Q78 40 82 50Z" fill="${hair}" opacity="0.35"/>`,
  }[look.hairStyle] || '';
  return `<svg class="avatar" viewBox="0 0 120 140" width="${size}" height="${Math.round(size * 1.17)}" role="img" aria-label="Portrait">
    <defs><linearGradient id="${id}-k" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${kit[0]}"/><stop offset="1" stop-color="${shade(kit[0], -0.25)}"/></linearGradient></defs>
    <path d="M${60 - sh} 140 Q${60 - sh} 100 ${60 - sh * 0.55} 94 L52 88 L68 88 L${60 + sh * 0.55} 94 Q${60 + sh} 100 ${60 + sh} 140Z" fill="url(#${id}-k)"/>
    <path d="M52 88 L60 100 L68 88" fill="none" stroke="${kit[1]}" stroke-width="3" stroke-linejoin="round"/>
    <text x="60" y="128" text-anchor="middle" font-size="20" font-weight="800" fill="${kit[1]}" font-family="system-ui,sans-serif">${esc(num)}</text>
    <rect x="53" y="72" width="14" height="18" rx="5" fill="${shade(skin, -0.12)}"/>
    <ellipse cx="37" cy="55" rx="4" ry="6" fill="${shade(skin, -0.08)}"/><ellipse cx="83" cy="55" rx="4" ry="6" fill="${shade(skin, -0.08)}"/>
    <ellipse cx="60" cy="52" rx="23" ry="27" fill="${skin}"/>
    <ellipse cx="51" cy="55" rx="2.4" ry="2.8" fill="#1a1410"/><ellipse cx="69" cy="55" rx="2.4" ry="2.8" fill="#1a1410"/>
    <path d="M46 48 Q51 45 55 47 M65 47 Q69 45 74 48" stroke="${shade(hair, 0.1)}" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <path d="M55 66 Q60 69 65 66" stroke="${shade(skin, -0.35)}" stroke-width="2" fill="none" stroke-linecap="round"/>
    ${hairPath}
  </svg>`;
}

/** Drapeau simplifié (trois bandes). */
export function flagSvg(natId, w = 22) {
  const n = NATIONALITIES.find((x) => x.id === natId) || NATIONALITIES[0];
  const [a, b, c] = n.colors;
  return `<svg class="flag" viewBox="0 0 3 2" width="${w}" height="${Math.round(w * 0.66)}" aria-hidden="true"><rect width="1" height="2" fill="${a}"/><rect x="1" width="1" height="2" fill="${b}"/><rect x="2" width="1" height="2" fill="${c}"/></svg>`;
}

/** Écusson d'un centre de formation. */
export function crestSvg(ac, size = 48) {
  const [p, s] = ac.colors;
  const shape = {
    shield: 'M24 3 L44 9 L42 30 Q38 42 24 47 Q10 42 6 30 L4 9Z',
    star: 'M24 3 L44 12 L44 30 Q40 42 24 47 Q8 42 4 30 L4 12Z',
    circle: 'M24 3 A22 22 0 1 1 23.9 3Z',
    mountain: 'M6 6 H42 V30 Q38 42 24 47 Q10 42 6 30Z',
    wave: 'M24 3 L45 14 L40 36 L24 47 L8 36 L3 14Z',
    diamond: 'M24 2 L46 24 L24 46 L2 24Z',
  }[ac.crest] || 'M24 3 L44 9 L42 30 Q38 42 24 47 Q10 42 6 30 L4 9Z';
  const emblem = {
    star: `<path d="M24 14 L27 22 L35 22 L29 27 L31 35 L24 30 L17 35 L19 27 L13 22 L21 22Z" fill="${s}"/>`,
    mountain: `<path d="M11 33 L20 19 L25 26 L29 21 L37 33Z" fill="${s}"/>`,
    wave: `<path d="M10 27 Q15 21 20 27 T30 27 T40 27" stroke="${s}" stroke-width="3.5" fill="none"/><circle cx="24" cy="17" r="4" fill="${s}"/>`,
    circle: `<circle cx="24" cy="25" r="9" fill="none" stroke="${s}" stroke-width="3"/><path d="M24 16 V34 M15 25 H33" stroke="${s}" stroke-width="2"/>`,
    diamond: `<path d="M24 13 L35 24 L24 35 L13 24Z" fill="none" stroke="${s}" stroke-width="3"/>`,
    shield: `<path d="M14 17 H34 M14 24 H34 M14 31 H34" stroke="${s}" stroke-width="3"/>`,
  }[ac.crest] || '';
  return `<svg class="crest-svg" viewBox="0 0 48 50" width="${size}" height="${Math.round(size * 1.04)}" aria-hidden="true"><path d="${shape}" fill="${p}" stroke="${s}" stroke-width="2.5"/>${emblem}<text x="24" y="44" text-anchor="middle" font-size="7" font-weight="800" fill="${s}" font-family="system-ui,sans-serif">${esc(ac.short)}</text></svg>`;
}

/** Décors des scènes (bandeau illustré en tête d'écran). */
export function sceneSvg(kind, { colors = ['#16233f', '#7cf0c5'], label: label0 = '' } = {}) {
  const W = 400, H = 190;
  const label = String(label0);
  const [c1, c2] = colors;
  const scenes = {
    // Soir de match : projecteurs, tribunes.
    stade: `
      <defs><linearGradient id="sk-st" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#0d1b33"/><stop offset="1" stop-color="#1e3c4f"/></linearGradient>
      <radialGradient id="lt-st" cx="0.5" cy="0" r="0.8"><stop offset="0" stop-color="#fffbe0" stop-opacity="0.55"/><stop offset="1" stop-color="#fffbe0" stop-opacity="0"/></radialGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#sk-st)"/>
      <path d="M0 96 L400 96 L400 124 L0 124Z" fill="#12202f"/>
      ${Array.from({ length: 34 }, (_, i) => `<rect x="${i * 12}" y="${100 + (i % 3) * 6}" width="7" height="4" rx="2" fill="${['#2f4f6d', '#3b5f7e', '#1f3850'][i % 3]}"/>`).join('')}
      <g><rect x="44" y="20" width="4" height="78" fill="#2a3a4c"/><rect x="30" y="12" width="32" height="12" rx="2" fill="#f7f3d6"/><circle cx="46" cy="18" r="60" fill="url(#lt-st)"/></g>
      <g><rect x="352" y="20" width="4" height="78" fill="#2a3a4c"/><rect x="338" y="12" width="32" height="12" rx="2" fill="#f7f3d6"/><circle cx="354" cy="18" r="60" fill="url(#lt-st)"/></g>
      <path d="M0 124 L400 124 L400 190 L0 190Z" fill="#1f7a4a"/>
      <path d="M0 140 L400 140 M0 162 L400 162" stroke="#24895a" stroke-width="10"/>
      <path d="M200 124 L200 190 M60 190 Q200 150 340 190" stroke="#e6f4ea" stroke-opacity="0.55" stroke-width="2" fill="none"/>`,
    // Terrain d'entraînement de jour : plots, mini-buts, arbres.
    terrain: `
      <defs><linearGradient id="sk-tr" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#9fd3e8"/><stop offset="1" stop-color="#e5f1e4"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#sk-tr)"/>
      ${Array.from({ length: 9 }, (_, i) => `<ellipse cx="${20 + i * 48}" cy="${84 - (i % 2) * 6}" rx="${30 + (i % 3) * 6}" ry="${22 + (i % 2) * 5}" fill="${i % 2 ? '#4f8a5b' : '#3f7a4e'}"/>`).join('')}
      <rect x="0" y="92" width="${W}" height="${H - 92}" fill="#3e9a5e"/>
      ${Array.from({ length: 5 }, (_, i) => `<path d="M0 ${104 + i * 20} L400 ${100 + i * 20}" stroke="#46a668" stroke-width="9"/>`).join('')}
      <path d="M30 96 L370 96 L398 190 L2 190Z" fill="none" stroke="#f4fbf5" stroke-opacity="0.7" stroke-width="2"/>
      <path d="M200 96 L200 190" stroke="#f4fbf5" stroke-opacity="0.5" stroke-width="2"/>
      <g stroke="#f4fbf5" stroke-width="2.5" fill="none"><path d="M296 128 L296 108 L336 108 L336 128"/></g>
      <path d="M296 108 L336 108 L336 128 L296 128Z" fill="#f4fbf5" fill-opacity="0.12"/>
      ${[[90, 150], [130, 140], [170, 152], [210, 141], [250, 151]].map(([x, y]) => `<path d="M${x - 6} ${y} L${x} ${y - 13} L${x + 6} ${y}Z" fill="#ff8a3d"/>`).join('')}
      <circle cx="120" cy="170" r="7" fill="#fff"/><path d="M116 168 L120 165 L124 168 L122 173 L118 173Z" fill="#222"/>
      <g fill="${c2}"><rect x="20" y="118" width="22" height="28" rx="4" opacity="0.9"/></g><text x="31" y="136" text-anchor="middle" font-size="9" font-weight="800" fill="#08121a" font-family="system-ui">${esc(label)}</text>`,
    // Vestiaire : casiers, maillots suspendus, tableau tactique.
    vestiaire: `
      <rect width="${W}" height="${H}" fill="#233041"/>
      <rect x="0" y="150" width="${W}" height="40" fill="#1a2431"/>
      ${Array.from({ length: 7 }, (_, i) => `<g><rect x="${8 + i * 56}" y="18" width="50" height="118" rx="3" fill="#2d3d52" stroke="#3b4e67"/><rect x="${18 + i * 56}" y="26" width="30" height="5" rx="2" fill="#3b4e67"/>
        <path d="M${18 + i * 56} 50 L${26 + i * 56} 44 L${40 + i * 56} 44 L${48 + i * 56} 50 L${44 + i * 56} 58 L${44 + i * 56} 92 L${22 + i * 56} 92 L${22 + i * 56} 58Z" fill="${i === 3 ? c2 : c1}" opacity="${i === 3 ? 1 : 0.85}"/>
        <text x="${33 + i * 56}" y="80" text-anchor="middle" font-size="13" font-weight="800" fill="${i === 3 ? '#08121a' : '#c8d3e2'}" font-family="system-ui">${[2, 4, 6, label || 8, 10, 11, 9][i]}</text></g>`).join('')}
      <rect x="0" y="136" width="${W}" height="14" fill="#8b6a46"/><rect x="0" y="134" width="${W}" height="4" fill="#a3825b"/>
      <g transform="translate(286 150)"><rect width="96" height="34" rx="3" fill="#e8eef3" opacity="0.08"/></g>`,
    // Espace recrutement : baie vitrée sur le terrain, table, dossiers.
    recrutement: `
      <defs><linearGradient id="sk-rc" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f3c98b"/><stop offset="1" stop-color="#e9906a"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="#1d2735"/>
      <rect x="16" y="14" width="368" height="104" rx="4" fill="url(#sk-rc)"/>
      <rect x="16" y="80" width="368" height="38" fill="#3f8e5a"/>
      <path d="M16 96 H384" stroke="#4aa067" stroke-width="8"/>
      ${[108, 200, 292].map((x) => `<rect x="${x}" y="14" width="4" height="104" fill="#1d2735"/>`).join('')}
      <path d="M150 80 Q200 72 250 80" stroke="#fff" stroke-opacity="0.6" stroke-width="1.5" fill="none"/>
      <rect x="0" y="132" width="${W}" height="58" fill="#3a2a20"/><rect x="0" y="128" width="${W}" height="8" fill="#5b4332"/>
      ${[[60, c1], [120, c2], [300, '#f2efe6']].map(([x, c], i) => `<g transform="translate(${x} 140) rotate(${i * 4 - 4})"><rect width="54" height="38" rx="2" fill="${c}"/><rect x="6" y="8" width="30" height="3" fill="#000" opacity="0.25"/><rect x="6" y="15" width="38" height="3" fill="#000" opacity="0.2"/><rect x="6" y="22" width="22" height="3" fill="#000" opacity="0.2"/></g>`).join('')}
      <g transform="translate(205 136)"><rect width="56" height="40" rx="3" fill="#111a26"/><rect x="4" y="4" width="48" height="28" rx="2" fill="#2d4a6b"/><path d="M10 26 L18 18 L26 22 L36 12 L46 16" stroke="#7cf0c5" stroke-width="2" fill="none"/></g>`,
    // Centre de formation : bâtiment aux couleurs du club, drapeau, terrain.
    centre: `
      <defs><linearGradient id="sk-ce" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#8ec5e6"/><stop offset="1" stop-color="#d9ecf3"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#sk-ce)"/>
      <rect x="70" y="48" width="260" height="76" fill="#eef1f4"/><rect x="70" y="48" width="260" height="12" fill="${c1}"/>
      ${Array.from({ length: 8 }, (_, i) => `<rect x="${84 + i * 30}" y="70" width="20" height="16" rx="2" fill="#7aa3c2"/><rect x="${84 + i * 30}" y="96" width="20" height="16" rx="2" fill="#7aa3c2"/>`).join('')}
      <rect x="184" y="96" width="32" height="28" fill="${c1}"/>
      <rect x="40" y="18" width="3" height="106" fill="#5d6b78"/><path d="M43 20 L80 28 L43 38Z" fill="${c2}"/>
      <rect x="0" y="124" width="${W}" height="${H - 124}" fill="#3f9a5f"/>
      <path d="M0 140 H400 M0 164 H400" stroke="#48a869" stroke-width="10"/>
      <path d="M20 128 L380 128 L400 190 L0 190Z" fill="none" stroke="#f4fbf5" stroke-opacity="0.6" stroke-width="2"/>
      <text x="200" y="58" text-anchor="middle" font-size="9" font-weight="800" fill="${c2}" font-family="system-ui" letter-spacing="2">${esc(label.toUpperCase())}</text>`,
  };
  return `<svg class="scene-art" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${scenes[kind] || scenes.stade}</svg>`;
}

/** Éclaircit (k > 0) ou assombrit (k < 0) une couleur #rrggbb. */
export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

/**
 * V1.2 : maillot du club (face), aux couleurs et au numéro du joueur.
 * pattern : 'plain' | 'stripes' | 'sash' | 'hoops' (dérivé de l'identifiant du club).
 */
export function jerseySvg(colors = ['#1d3c8f', '#ffd23f'], number = '', { pattern = 'plain', size = 90, id = 'js' } = {}) {
  const [c1, c2] = colors;
  const body = 'M30 8 L44 4 Q60 14 76 4 L90 8 L112 26 L100 46 L90 40 L90 116 L30 116 L30 40 L20 46 L8 26Z';
  const pat = {
    stripes: [42, 60, 78].map((x) => `<rect x="${x - 5}" y="0" width="10" height="120" fill="${c2}" opacity="0.9"/>`).join(''),
    sash: `<path d="M20 20 L44 4 L104 110 L80 120Z" fill="${c2}" opacity="0.9"/>`,
    hoops: [40, 64, 88].map((y) => `<rect x="0" y="${y}" width="120" height="11" fill="${c2}" opacity="0.9"/>`).join(''),
    plain: `<path d="M8 26 L20 46 L30 40 L30 30Z M112 26 L100 46 L90 40 L90 30Z" fill="${c2}" opacity="0.85"/>`,
  }[pattern] || '';
  return `<svg class="jersey" viewBox="0 0 120 120" width="${size}" height="${size}" aria-hidden="true">
    <defs><clipPath id="${id}-c"><path d="${body}"/></clipPath>
    <linearGradient id="${id}-g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="${shade(c1, 0.12)}"/><stop offset="1" stop-color="${shade(c1, -0.2)}"/></linearGradient></defs>
    <path d="${body}" fill="url(#${id}-g)"/>
    <g clip-path="url(#${id}-c)">${pat}<path d="M0 0 L120 120" stroke="#fff" stroke-opacity="0.08" stroke-width="30"/></g>
    <path d="M44 4 Q60 18 76 4" fill="none" stroke="${c2}" stroke-width="4"/>
    <path d="${body}" fill="none" stroke="rgba(0,0,0,0.35)" stroke-width="2"/>
    <text x="60" y="84" text-anchor="middle" font-size="34" font-weight="900" font-style="italic" fill="${pattern === 'plain' ? c2 : '#ffffff'}" stroke="rgba(0,0,0,0.35)" stroke-width="1" font-family="system-ui,sans-serif">${esc(number)}</text>
  </svg>`;
}

/** Motif de maillot d'un club, stable (dérivé de son identifiant). */
export function kitPattern(id = '') {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return ['plain', 'stripes', 'sash', 'hoops'][h % 4];
}

/**
 * V1.2 : grandes illustrations de tuiles (stade de nuit, vestiaire, centre
 * d'entraînement, salle vidéo), plus riches que les bandeaux de la V1.
 */
export function tileArt(kind, colors = ['#1d3c8f', '#ffd23f'], label = '') {
  if (kind === 'video') {
    const [c1, c2] = colors;
    return `<svg viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="400" height="240" fill="#0b1226"/>
      <rect x="40" y="26" width="320" height="150" rx="6" fill="#13306b"/><rect x="50" y="36" width="300" height="130" rx="4" fill="#1f7a4a"/>
      <path d="M200 36 V166 M50 101 H350" stroke="#e6f4ea" stroke-opacity="0.5" stroke-width="2"/><circle cx="200" cy="101" r="22" fill="none" stroke="#e6f4ea" stroke-opacity="0.5" stroke-width="2"/>
      ${[[120, 80, c1], [150, 120, c1], [240, 70, '#ff8a5c'], [270, 130, '#ff8a5c'], [180, 95, c2]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="7" fill="${c}" stroke="#fff" stroke-width="1.5"/>`).join('')}
      <path d="M150 120 Q190 100 236 72" stroke="#ffd23f" stroke-width="3" fill="none" stroke-dasharray="6 5"/>
      <rect x="0" y="190" width="400" height="50" fill="#070d1c"/>
      ${Array.from({ length: 6 }, (_, i) => `<rect x="${30 + i * 62}" y="200" width="46" height="26" rx="6" fill="#18233f"/>`).join('')}
    </svg>`;
  }
  return sceneSvg(kind, { colors, label });
}
