// Illustrations V1.2.1 : stade, centre d'entraînement, vestiaire.
// Vectoriel léger, profondeur par perspective, éclairage et brume ; aux
// couleurs du club. Ambiance de soirée de match des années 2015-2017, sans
// reprendre aucun visuel existant.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function shade(hex, k) {
  const n = parseInt(String(hex).slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
let uid = 0;
const r1 = (n) => Math.round(n * 10) / 10;

/** Pelouse en perspective : bandes convergentes vers un point de fuite. */
function pitch(y0, y1, { vx = 200, vy = -260, light = '#2f9a58', dark = '#278a4d', lines = true, W = 400 } = {}) {
  const xAt = (x, y) => vx + (x - vx) * ((y - vy) / (y1 - vy));
  const n = 14, out = [];
  for (let i = 0; i < n; i++) {
    const a = -200 + (i * (W + 400)) / n, b = -200 + ((i + 1) * (W + 400)) / n;
    out.push(`<path d="M${r1(xAt(a, y0))} ${y0} L${r1(xAt(b, y0))} ${y0} L${b} ${y1} L${a} ${y1}Z" fill="${i % 2 ? light : dark}"/>`);
  }
  if (lines) {
    const tl = -40, tr = W + 40;
    out.push(`<path d="M${r1(xAt(tl, y0 + 4))} ${y0 + 4} L${r1(xAt(tr, y0 + 4))} ${y0 + 4} M${vx} ${y0 + 4} L${vx} ${y1}" stroke="#f2fbf4" stroke-opacity="0.7" stroke-width="1.6" fill="none"/>`);
    const cy = y0 + (y1 - y0) * 0.42, rx = 62, ry = (y1 - y0) * 0.2;
    out.push(`<ellipse cx="${vx}" cy="${r1(cy)}" rx="${rx}" ry="${r1(ry)}" stroke="#f2fbf4" stroke-opacity="0.6" stroke-width="1.6" fill="none"/>`);
  }
  return out.join('');
}

/** Foule : motif de points colorés (léger : un seul motif réutilisé). */
function crowdPattern(id, c1, c2) {
  return `<pattern id="${id}" width="9" height="7" patternUnits="userSpaceOnUse">
    <circle cx="2" cy="2" r="1.6" fill="${c1}" opacity="0.85"/><circle cx="6.5" cy="2.6" r="1.5" fill="#d9d2c6" opacity="0.55"/>
    <circle cx="4.2" cy="5.6" r="1.5" fill="${c2}" opacity="0.6"/><circle cx="8.4" cy="5.8" r="1.3" fill="#3c4a63" opacity="0.8"/></pattern>`;
}

export function stadiumScene(colors, label, W = 400, H = 190) {
  const [c1, c2] = colors;
  const id = `st${++uid}`;
  const beams = [[38, 14], [362, 14]].map(([x, y]) => `
    <path d="M${x - 16} ${y + 6} L${x + 16} ${y + 6} L${x + (x < 200 ? 170 : -60)} ${H} L${x + (x < 200 ? 40 : -190)} ${H}Z" fill="url(#${id}-beam)" opacity="0.55"/>
    <rect x="${x - 2}" y="${y + 8}" width="4" height="${100 - y}" fill="#1b2738"/>
    <rect x="${x - 18}" y="${y - 6}" width="36" height="14" rx="2" fill="#1b2738"/>
    ${[0, 1, 2, 3].map((i) => `<circle cx="${x - 12 + i * 8}" cy="${y - 2}" r="2.6" fill="#fffbe6"/><circle cx="${x - 12 + i * 8}" cy="${y + 4}" r="2.6" fill="#fffbe6"/>`).join('')}
    <circle cx="${x}" cy="${y + 1}" r="34" fill="url(#${id}-glow)"/>`).join('');
  return `<defs>
    <linearGradient id="${id}-sky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#060b18"/><stop offset="0.7" stop-color="#14284a"/><stop offset="1" stop-color="#27486a"/></linearGradient>
    <linearGradient id="${id}-beam" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff8d8" stop-opacity="0.5"/><stop offset="1" stop-color="#fff8d8" stop-opacity="0"/></linearGradient>
    <radialGradient id="${id}-glow"><stop offset="0" stop-color="#fffbe6" stop-opacity="0.8"/><stop offset="1" stop-color="#fffbe6" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}-board" x1="0" x2="1"><stop offset="0" stop-color="${shade(c1, -0.2)}"/><stop offset="0.5" stop-color="${shade(c1, 0.15)}"/><stop offset="1" stop-color="${shade(c1, -0.2)}"/></linearGradient>
    <linearGradient id="${id}-shade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
    ${crowdPattern(`${id}-crowd`, c1, c2)}
  </defs>
  <rect width="${W}" height="${H}" fill="url(#${id}-sky)"/>
  <path d="M-10 46 Q200 26 410 46 L410 116 L-10 116Z" fill="#0f1a2b"/>
  <path d="M-10 58 Q200 40 410 58 L410 86 Q200 72 -10 86Z" fill="url(#${id}-crowd)"/>
  <path d="M-10 86 Q200 72 410 86 L410 92 Q200 79 -10 92Z" fill="${shade(c1, -0.35)}"/>
  <path d="M-10 92 Q200 79 410 92 L410 112 Q200 102 -10 112Z" fill="url(#${id}-crowd)" opacity="0.9"/>
  <path d="M-10 40 Q200 18 410 40 L410 50 Q200 30 -10 50Z" fill="#0a1220"/>
  <path d="M-10 50 Q200 30 410 50 L410 64 Q200 46 -10 64Z" fill="url(#${id}-shade)"/>
  ${[60, 130, 200, 270, 340].map((x) => `<path d="M${x} ${r1(30 + Math.abs(x - 200) * 0.06)} L${x} ${r1(46 + Math.abs(x - 200) * 0.06)}" stroke="#1d2a3f" stroke-width="2"/>`).join('')}
  <path d="M-10 112 Q200 102 410 112 L410 121 Q200 111 -10 121Z" fill="url(#${id}-board)"/>
  <text x="200" y="${115.5}" text-anchor="middle" dominant-baseline="middle" font-size="7" font-weight="800" letter-spacing="3" fill="${c2}" font-family="system-ui,sans-serif">${esc(String(label || '').toUpperCase())}</text>
  ${pitch(120, H)}
  ${beams}
  <rect width="${W}" height="${H}" fill="url(#${id}-shade)" opacity="0.25"/>`;
}

export function centreScene(colors, label, W = 400, H = 190) {
  const [c1, c2] = colors;
  const id = `ce${++uid}`;
  return `<defs>
    <linearGradient id="${id}-sky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#6fb3dc"/><stop offset="1" stop-color="#d7ebf2"/></linearGradient>
    <linearGradient id="${id}-glass" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#9cc7e2"/><stop offset="0.45" stop-color="#3d6f97"/><stop offset="0.55" stop-color="#5f8fb4"/><stop offset="1" stop-color="#25496c"/></linearGradient>
    <linearGradient id="${id}-wing" x1="0" x2="1"><stop offset="0" stop-color="#c9d2da"/><stop offset="1" stop-color="#eef2f5"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#${id}-sky)"/>
  <g fill="#fff" opacity="0.65"><ellipse cx="80" cy="28" rx="34" ry="8"/><ellipse cx="104" cy="24" rx="20" ry="7"/><ellipse cx="310" cy="18" rx="40" ry="7"/></g>
  <path d="M0 104 Q60 80 120 96 Q180 74 260 92 Q330 78 400 96 L400 124 L0 124Z" fill="#5c8f6a" opacity="0.7"/>
  ${Array.from({ length: 12 }, (_, i) => `<ellipse cx="${10 + i * 36}" cy="${108 - (i % 3) * 3}" rx="${18 + (i % 2) * 6}" ry="${14 + (i % 3) * 2}" fill="${i % 2 ? '#3f7a52' : '#356c47'}"/>`).join('')}
  <path d="M60 60 L120 52 L120 118 L60 120Z" fill="url(#${id}-wing)"/>
  ${[0, 1, 2].map((i) => `<path d="M${68 + i * 17} ${r1(64 - i * 1.2)} l12 -1.6 l0 14 l-12 1.6Z M${68 + i * 17} ${r1(88 - i * 1.2)} l12 -1.6 l0 14 l-12 1.6Z" fill="#6d93b3"/>`).join('')}
  <rect x="120" y="50" width="222" height="70" fill="url(#${id}-glass)"/>
  ${Array.from({ length: 11 }, (_, i) => `<rect x="${126 + i * 20}" y="50" width="3" height="70" fill="#e9eef2"/>`).join('')}
  <rect x="120" y="84" width="222" height="3" fill="#e9eef2"/>
  <path d="M108 40 L356 40 L348 52 L114 52Z" fill="${c1}"/><path d="M114 52 L348 52 L348 55 L114 55Z" fill="${shade(c1, -0.4)}"/>
  <text x="231" y="48.5" text-anchor="middle" font-size="7.5" font-weight="800" letter-spacing="2.5" fill="${c2}" font-family="system-ui,sans-serif">${esc(String(label || '').toUpperCase())}</text>
  <rect x="216" y="94" width="30" height="26" fill="${shade(c1, -0.15)}"/><rect x="219" y="97" width="24" height="23" fill="#1d3550"/><rect x="216" y="92" width="30" height="3" fill="${c2}"/>
  ${[[30, c1], [44, c2], [372, c1]].map(([x, c]) => `<rect x="${x}" y="34" width="2" height="86" fill="#69788a"/><path d="M${x + 2} 36 Q${x + 12} 33 ${x + 22} 38 L${x + 22} 50 Q${x + 12} 46 ${x + 2} 49Z" fill="${c}"/>`).join('')}
  ${pitch(120, H, { vx: 200, vy: -320, light: '#47aa66', dark: '#3d9a5b' })}
  ${[[96, 150], [124, 146], [152, 151], [180, 147]].map(([x, y]) => `<path d="M${x - 5} ${y} L${x} ${y - 10} L${x + 5} ${y}Z" fill="#ff8a3d"/><ellipse cx="${x}" cy="${y}" rx="5" ry="1.4" fill="#000" opacity="0.15"/>`).join('')}
  ${[0, 1, 2, 3].map((i) => `<g transform="translate(${268 + i * 12} 130)"><rect x="-2.5" y="0" width="5" height="22" rx="2" fill="${c1}"/><circle cx="0" cy="-3" r="3.5" fill="${c1}"/><rect x="-1" y="22" width="2" height="5" fill="#333"/></g>`).join('')}
  <g transform="translate(318 162)"><path d="M0 0 L0 -18 L34 -18 L34 0" stroke="#f4fbf5" stroke-width="2.5" fill="none"/><path d="M0 -18 L6 -12 L28 -12 L34 -18 M6 -12 L6 2 M28 -12 L28 2" stroke="#f4fbf5" stroke-width="1" opacity="0.5" fill="none"/></g>
  <circle cx="140" cy="174" r="5.5" fill="#fff"/><path d="M137.5 172.5 L140 170.6 L142.5 172.5 L141.5 175.6 L138.5 175.6Z" fill="#222"/>`;
}

export function lockerScene(colors, label, W = 400, H = 190) {
  const [c1, c2] = colors;
  const id = `vs${++uid}`;
  const nums = [2, 5, 6, label || 8, 10, 11, 7];
  const stalls = nums.map((n, i) => {
    const x = 6 + i * 56, hi = i === 3;
    return `<g>
      <rect x="${x}" y="22" width="52" height="112" rx="3" fill="url(#${id}-wood)"/>
      <rect x="${x + 3}" y="26" width="46" height="104" rx="2" fill="#1a2433"/>
      <rect x="${x + 10}" y="30" width="32" height="7" rx="1.5" fill="${hi ? c2 : '#2f3e55'}"/>
      <path d="M${x + 15} 47 L${x + 22} 42 Q${x + 26} 46 ${x + 30} 42 L${x + 37} 47 L${x + 42} 56 L${x + 38} 59 L${x + 37} 54 L${x + 37} 86 L${x + 15} 86 L${x + 15} 54 L${x + 14} 59 L${x + 10} 56Z" fill="${c1}" opacity="${hi ? 1 : 0.8}"/>
      <path d="M${x + 22} 42 Q${x + 26} 47 ${x + 30} 42" stroke="${c2}" stroke-width="1.6" fill="none"/>
      <text x="${x + 26}" y="75" text-anchor="middle" font-size="12" font-weight="900" font-style="italic" fill="${c2}" font-family="system-ui,sans-serif" opacity="${hi ? 1 : 0.75}">${esc(n)}</text>
      <path d="M${x + 12} 120 q4 -6 12 -4 l4 4 l-16 0Z M${x + 28} 120 q4 -6 12 -4 l4 4 l-16 0Z" fill="${hi ? '#f2f2f2' : '#3a4659'}"/>
      ${hi ? `<path d="M${x + 26} 0 L${x - 6} 134 L${x + 58} 134Z" fill="url(#${id}-spot)"/>` : ''}
    </g>`;
  }).join('');
  return `<defs>
    <linearGradient id="${id}-wall" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#121a27"/><stop offset="1" stop-color="#1f2b3c"/></linearGradient>
    <linearGradient id="${id}-wood" x1="0" x2="1"><stop offset="0" stop-color="#6e5238"/><stop offset="1" stop-color="#8a6a4a"/></linearGradient>
    <linearGradient id="${id}-spot" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff6d6" stop-opacity="0.45"/><stop offset="1" stop-color="#fff6d6" stop-opacity="0.04"/></linearGradient>
    <radialGradient id="${id}-floor" cx="0.5" cy="0.3" r="0.7"><stop offset="0" stop-color="#2a3546"/><stop offset="1" stop-color="#121a26"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#${id}-wall)"/>
  <rect x="0" y="0" width="${W}" height="10" fill="#0b111b"/>
  ${[60, 200, 340].map((x) => `<rect x="${x - 14}" y="8" width="28" height="3" rx="1.5" fill="#fff6d6" opacity="0.8"/>`).join('')}
  ${stalls}
  <rect x="0" y="134" width="${W}" height="56" fill="url(#${id}-floor)"/>
  <rect x="0" y="134" width="${W}" height="10" fill="#9a7650"/><rect x="0" y="144" width="${W}" height="3" fill="#5a4330"/>
  <ellipse cx="200" cy="172" rx="70" ry="13" fill="none" stroke="${c1}" stroke-width="5" opacity="0.75"/>
  <ellipse cx="200" cy="172" rx="56" ry="9.5" fill="none" stroke="${c2}" stroke-width="2" opacity="0.6"/>
  <ellipse cx="200" cy="172" rx="22" ry="4.5" fill="${c1}" opacity="0.6"/>`;
}
