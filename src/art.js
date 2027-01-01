// Bespoke inline SVG illustrations for all Shop items & 4-tier Hunter Rank portraits

export function getItemIllustrationSvg(category, id, compact = false) {
  const cls = compact ? 'item-svg-thumb' : 'item-svg-hero';
  const wrap = (inner, accent = '#35d07f') => `
    <svg class="${cls}" viewBox="0 0 180 68" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="bg-${id}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${accent}" stop-opacity="0.16"/>
          <stop offset="100%" stop-color="#0a1115" stop-opacity="0.05"/>
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="178" height="66" rx="10" fill="url(#bg-${id})" stroke="${accent}" stroke-opacity="0.28"/>
      ${inner}
    </svg>
  `;

  // Night Shotguns (5)
  if (id === 'remington') {
    return wrap(`
      <path d="M18 46 L46 38 L52 44 L22 52 Z" fill="#8b5a34"/>
      <rect x="46" y="34" width="38" height="10" rx="2" fill="#4f5d68"/>
      <rect x="84" y="34" width="76" height="4.5" rx="1.5" fill="#738491"/>
      <rect x="84" y="40" width="54" height="3.5" rx="1" fill="#5b6a75"/>
      <rect x="92" y="39" width="24" height="6" rx="2" fill="#9a643b"/>
    `, '#9aa8b4');
  }
  if (id === 'benelli') {
    return wrap(`
      <path d="M16 46 L48 37 L54 44 L20 53 Z" fill="#2c353d"/>
      <rect x="48" y="33" width="40" height="11" rx="2" fill="#3a4650"/>
      <rect x="88" y="33" width="74" height="4.5" rx="1.5" fill="#687a89"/>
      <rect x="88" y="39.5" width="60" height="3.5" rx="1" fill="#4e5c68"/>
      <circle cx="80" cy="31" r="2.2" fill="#35d07f"/>
      <rect x="156" y="30" width="3" height="4" fill="#35d07f"/>
    `, '#3b9eff');
  }
  if (id === 'browning') {
    return wrap(`
      <path d="M14 47 L46 38 L52 44 L18 53 Z" fill="#7d4a26"/>
      <rect x="46" y="34" width="42" height="10" rx="2" fill="#b89858"/>
      <rect x="88" y="34" width="78" height="4" rx="1" fill="#7c8e9c"/>
      <line x1="88" y1="32.5" x2="164" y2="32.5" stroke="#c8d6e0" stroke-width="1.4" stroke-dasharray="6 3"/>
      <rect x="92" y="39.5" width="34" height="5.5" rx="2" fill="#7d4a26"/>
    `, '#d4af5f');
  }
  if (id === 'winchester') {
    return wrap(`
      <path d="M14 46 L44 37 L50 44 L18 52 Z" fill="#2a3238"/>
      <rect x="44" y="33" width="40" height="11" rx="2" fill="#475663"/>
      <rect x="84" y="33" width="80" height="4.5" rx="1" fill="#7c8e9e"/>
      <rect x="84" y="39.5" width="76" height="4" rx="1.5" fill="#596b7a"/>
      <rect x="90" y="38.5" width="36" height="6" rx="2" fill="#35d07f" fill-opacity="0.5"/>
    `, '#35d07f');
  }
  if (id === 'beretta') {
    return wrap(`
      <path d="M14 46 L46 37 L52 44 L18 53 Z" fill="#26313a"/>
      <rect x="14" y="45" width="6" height="8" rx="1" fill="#35d07f"/>
      <rect x="46" y="32" width="44" height="12" rx="3" fill="#6d8294"/>
      <rect x="52" y="35" width="26" height="5" rx="1.5" fill="#d4af5f"/>
      <rect x="90" y="33" width="76" height="4.5" rx="1.5" fill="#9fb2c2"/>
      <rect x="90" y="39.5" width="58" height="3.5" rx="1" fill="#657888"/>
    `, '#f6b73c');
  }

  // Daytime Air Rifles (3)
  if (id === 'air_rifle_default') {
    return wrap(`
      <path d="M22 46 L52 38 L58 44 L26 52 Z" fill="#9c6b3f"/>
      <rect x="52" y="35" width="36" height="8" rx="2" fill="#5f6f7d"/>
      <rect x="88" y="36" width="68" height="3.5" rx="1" fill="#899aa8"/>
    `, '#7dd3fc');
  }
  if (id === 'air_pcp_rapid') {
    return wrap(`
      <path d="M18 46 L48 38 L54 44 L22 52 Z" fill="#2c3a44"/>
      <rect x="48" y="34" width="38" height="10" rx="2" fill="#465c6b"/>
      <circle cx="72" cy="31" r="5" fill="#35d07f" stroke="#0c151c" stroke-width="1.5"/>
      <rect x="86" y="34" width="72" height="3.5" rx="1" fill="#92a8b8"/>
      <rect x="86" y="39.5" width="58" height="5.5" rx="2.5" fill="#3b9eff"/>
    `, '#3b9eff');
  }
  if (id === 'air_magnum_sniper') {
    return wrap(`
      <path d="M14 46 L48 37 L54 44 L18 53 Z" fill="#303840"/>
      <rect x="48" y="34" width="42" height="10" rx="2" fill="#4d5b66"/>
      <rect x="56" y="22" width="44" height="6.5" rx="2" fill="#212a32" stroke="#f6b73c" stroke-width="1.2"/>
      <rect x="90" y="35" width="74" height="4.5" rx="1.5" fill="#9bb0c0"/>
      <line x1="130" y1="40" x2="122" y2="56" stroke="#7d8f9e" stroke-width="2.2"/>
      <line x1="134" y1="40" x2="142" y2="56" stroke="#7d8f9e" stroke-width="2.2"/>
    `, '#f6b73c');
  }

  // Ammunition (6)
  if (category === 'ammo') {
    const ammoPalette = {
      poongsan: { hull: '#c94141', accent: '#f08a8a', tip: '#e0b85c', badge: 'STD' },
      spread_birdshot: { hull: '#d99b26', accent: '#ffe082', tip: '#f6d57a', badge: 'WIDE' },
      low_recoil_buck: { hull: '#269488', accent: '#79f2d8', tip: '#d4b46a', badge: 'LOW-R' },
      remington_ammo: { hull: '#2e7d4a', accent: '#79f2b2', tip: '#e2bd62', badge: 'BAL' },
      heavy_slug: { hull: '#343d46', accent: '#cbd5e1', tip: '#e2e8f0', badge: 'SLUG' },
      federal: { hull: '#8b2635', accent: '#f6b73c', tip: '#ffd966', badge: 'PREM' }
    };
    const p = ammoPalette[id] || ammoPalette.poongsan;
    const shells = [52, 82, 112].map((x) => `
      <rect x="${x}" y="20" width="16" height="24" rx="2" fill="${p.hull}"/>
      <rect x="${x}" y="42" width="16" height="10" rx="1" fill="${p.tip}"/>
      <rect x="${x - 1}" y="50" width="18" height="3" rx="1" fill="#b8923a"/>
    `).join('');
    return wrap(`
      ${shells}
      <text x="150" y="39" text-anchor="middle" fill="${p.accent}" font-size="10" font-weight="800" font-family="JetBrains Mono, monospace">${p.badge}</text>
    `, p.accent);
  }

  // Thermal Cameras (4)
  if (id === 'thermal_t1') {
    return wrap(`
      <rect x="48" y="22" width="76" height="24" rx="12" fill="#2d3b46" stroke="#647888"/>
      <circle cx="122" cy="34" r="10" fill="#131e28" stroke="#ff9800" stroke-width="2.5"/>
      <circle cx="122" cy="34" r="5" fill="#ff6a00" fill-opacity="0.7"/>
    `, '#ff9800');
  }
  if (id === 'thermal_t2_wide') {
    return wrap(`
      <rect x="42" y="20" width="82" height="28" rx="7" fill="#293944" stroke="#3b9eff"/>
      <circle cx="124" cy="34" r="13" fill="#101a24" stroke="#3b9eff" stroke-width="2.5"/>
      <path d="M138 22 L156 14 M138 46 L156 54" stroke="#79f2b2" stroke-width="2" stroke-linecap="round"/>
      <circle cx="124" cy="34" r="6" fill="#ff8c24"/>
    `, '#3b9eff');
  }
  if (id === 'thermal_t2') {
    return wrap(`
      <rect x="36" y="23" width="94" height="22" rx="6" fill="#2c3a46" stroke="#ff8c24"/>
      <rect x="70" y="14" width="16" height="9" rx="2" fill="#4f606e"/>
      <circle cx="132" cy="34" r="11" fill="#101824" stroke="#ff6a00" stroke-width="2.5"/>
      <circle cx="132" cy="34" r="5" fill="#ffb74d"/>
    `, '#ff8c24');
  }
  if (id === 'thermal_t3') {
    return wrap(`
      <rect x="34" y="18" width="98" height="32" rx="6" fill="#24303a" stroke="#f6b73c" stroke-width="1.6"/>
      <rect x="44" y="11" width="38" height="7" rx="2" fill="#3b4d5c"/>
      <circle cx="134" cy="34" r="14" fill="#0d1520" stroke="#f6b73c" stroke-width="2.5"/>
      <circle cx="134" cy="34" r="7" fill="#ff5722"/>
      <circle cx="52" cy="34" r="3" fill="#35d07f"/>
    `, '#f6b73c');
  }

  // Hunting Dogs (4)
  if (category === 'dog') {
    const dogColors = {
      dog_t1: { body: '#9a7652', collar: '#93a9bd', glow: '#93a9bd' },
      dog_t2: { body: '#825d3b', collar: '#3b9eff', glow: '#3b9eff' },
      dog_t2_guard: { body: '#5a4a3f', collar: '#f6b73c', glow: '#f6b73c' },
      dog_t3: { body: '#667582', collar: '#35d07f', glow: '#35d07f' }
    };
    const dc = dogColors[id] || dogColors.dog_t1;
    return wrap(`
      <ellipse cx="86" cy="38" rx="24" ry="12" fill="${dc.body}"/>
      <circle cx="114" cy="24" r="9.5" fill="${dc.body}"/>
      <polygon points="108,16 112,7 117,15" fill="${dc.body}"/>
      <rect x="102" y="29" width="12" height="4.5" rx="2" fill="${dc.collar}"/>
      <path d="M62 36 Q50 28 54 18" stroke="${dc.body}" stroke-width="4.5" fill="none" stroke-linecap="round"/>
      <line x1="70" y1="47" x2="66" y2="60" stroke="${dc.body}" stroke-width="4.5" stroke-linecap="round"/>
      <line x1="80" y1="48" x2="82" y2="60" stroke="${dc.body}" stroke-width="4.5" stroke-linecap="round"/>
      <line x1="98" y1="47" x2="96" y2="60" stroke="${dc.body}" stroke-width="4.5" stroke-linecap="round"/>
      <line x1="106" y1="46" x2="112" y2="60" stroke="${dc.body}" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="136" cy="22" r="10" fill="none" stroke="${dc.glow}" stroke-opacity="0.6" stroke-width="1.5" stroke-dasharray="3 3"/>
    `, dc.glow);
  }

  // Consumables (4)
  if (id === 'breath_stabilizer') {
    return wrap(`
      <rect x="68" y="20" width="44" height="28" rx="14" fill="#1e3a4c" stroke="#3b9eff" stroke-width="2"/>
      <rect x="90" y="20" width="22" height="28" rx="11" fill="#35d07f" fill-opacity="0.75"/>
      <line x1="80" y1="34" x2="100" y2="34" stroke="#ffffff" stroke-width="2.2"/>
      <line x1="90" y1="26" x2="90" y2="42" stroke="#ffffff" stroke-width="2.2"/>
    `, '#35d07f');
  }
  if (id === 'lure_whistle') {
    return wrap(`
      <path d="M46 38 L94 28 L94 44 L46 42 Z" fill="#d4af5f"/>
      <circle cx="102" cy="36" r="10" fill="#b58d3c" stroke="#ffe082" stroke-width="1.8"/>
      <path d="M122 26 Q130 36 122 46 M132 20 Q144 36 132 52" stroke="#f6b73c" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    `, '#f6b73c');
  }
  if (id === 'recoil_pad') {
    return wrap(`
      <rect x="64" y="16" width="52" height="36" rx="8" fill="#2a3540" stroke="#79f2b2" stroke-width="2"/>
      <line x1="74" y1="24" x2="106" y2="24" stroke="#647888" stroke-width="3" stroke-linecap="round"/>
      <line x1="74" y1="34" x2="106" y2="34" stroke="#35d07f" stroke-width="3" stroke-linecap="round"/>
      <line x1="74" y1="44" x2="106" y2="44" stroke="#647888" stroke-width="3" stroke-linecap="round"/>
    `, '#79f2b2');
  }
  // thermal_battery
  return wrap(`
    <rect x="62" y="20" width="56" height="28" rx="6" fill="#22313c" stroke="#ff9800" stroke-width="2"/>
    <rect x="118" y="28" width="6" height="12" rx="2" fill="#ff9800"/>
    <polygon points="88,24 78,36 89,36 86,44 98,32 88,32" fill="#ffe082"/>
  `, '#ff9800');
}

// 7-Tier Hunter Rank Character Portrait SVG
export function getHunterAvatarSvg(rankId = 'rookie') {
  const themes = {
    rookie: { ring: '#8a9e9a', bg1: '#1c2426', bg2: '#0f1416', coat: '#3c484a', hat: '#4d5c5f', accent: '#9bb2ad', gear: '' },
    apprentice: { ring: '#7fa89e', bg1: '#172729', bg2: '#0d1518', coat: '#32484a', hat: '#435d60', accent: '#a8cfc6', gear: '' },
    standard: { ring: '#5e9e90', bg1: '#132829', bg2: '#0b1619', coat: '#274446', hat: '#375e60', accent: '#8ad4c4', gear: '<rect x="26" y="42" width="12" height="5" rx="2" fill="#35d07f" fill-opacity="0.65"/>' },
    skilled: { ring: '#44b888', bg1: '#112c26', bg2: '#091715', coat: '#22443b', hat: '#2f5c50', accent: '#79e8b8', gear: '<rect x="24" y="22" width="16" height="4.5" rx="2" fill="#44b888"/>' },
    veteran: { ring: '#35d07f', bg1: '#112e26', bg2: '#0a1715', coat: '#203d34', hat: '#2c4f43', accent: '#79f2b2', gear: '<rect x="22" y="22" width="20" height="5" rx="2" fill="#35d07f"/><circle cx="27" cy="24.5" r="2" fill="#081a14"/><circle cx="37" cy="24.5" r="2" fill="#081a14"/>' },
    master: { ring: '#6ef0aa', bg1: '#14332a', bg2: '#0a1915', coat: '#1e3c35', hat: '#285247', accent: '#a8ffd0', gear: '<path d="M21 23 L43 23 L41 29 L23 29 Z" fill="#35d07f"/><circle cx="27" cy="26" r="2" fill="#071812"/><circle cx="37" cy="26" r="2" fill="#071812"/>' },
    legend: { ring: '#98ffca', bg1: '#1a382c', bg2: '#0a1612', coat: '#23362f', hat: '#2d473d', accent: '#d8ffea', gear: '<path d="M20 23 L44 23 L41 29.5 L23 29.5 Z" fill="#79f2b2"/><circle cx="27" cy="26.2" r="2" fill="#e25454"/><circle cx="37" cy="26.2" r="2" fill="#e25454"/>' }
  };
  const t = themes[rankId] || themes.rookie;
  return `
    <svg class="hunter-portrait-svg" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <radialGradient id="hbg-${rankId}" cx="50%" cy="35%" r="65%">
          <stop offset="0%" stop-color="${t.bg1}"/>
          <stop offset="100%" stop-color="${t.bg2}"/>
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill="url(#hbg-${rankId})" stroke="${t.ring}" stroke-width="2.2"/>
      <!-- Shoulders / Tactical Jacket -->
      <path d="M12 58 Q16 42 32 42 Q48 42 52 58 Z" fill="${t.coat}"/>
      <!-- Head -->
      <circle cx="32" cy="29" r="10" fill="#d9b89c"/>
      <!-- Hat / Hood -->
      <path d="M20 25 Q22 14 32 14 Q42 14 44 25 Z" fill="${t.hat}"/>
      <rect x="17" y="23" width="30" height="3.5" rx="1.5" fill="${t.hat}"/>
      <!-- Tactical Optics / Vest Accent -->
      ${t.gear}
      <!-- Subtle Rifle Strap -->
      <line x1="22" y1="44" x2="40" y2="58" stroke="${t.accent}" stroke-width="2.2" stroke-opacity="0.75"/>
    </svg>
  `;
}

// Monochrome tactical line SVG icons unified with FLIR HUD style
export function getUiIconSvg(name, size = 16) {
  const paths = {
    profile: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M6 16.5c.8-1.5 2-2.2 3-2.2s2.2.7 3 2.2"/><line x1="14.5" y1="9.5" x2="18.5" y2="9.5"/><line x1="14.5" y1="13.5" x2="18.5" y2="13.5"/>',
    lobby: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/>',
    shop: '<path d="M4 9h16l-1.5 11H5.5L4 9z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/><line x1="9" y1="14" x2="15" y2="14"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7"/><circle cx="12" cy="17" r=".8" fill="currentColor"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4v2a3 3 0 0 0 3 3"/><path d="M17 6h3v2a3 3 0 0 1-3 3"/><line x1="12" y1="14" x2="12" y2="19"/><line x1="8" y1="19" x2="16" y2="19"/>',
    demo: '<polygon points="6,4 19,12 6,20"/>',
    energy: '<polygon points="13,2 5,13 11,13 10,22 19,10 13,10"/>',
    moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.9" y1="4.9" x2="7" y2="7"/><line x1="17" y1="17" x2="19.1" y2="19.1"/><line x1="19.1" y1="4.9" x2="17" y2="7"/><line x1="7" y1="17" x2="4.9" y2="19.1"/>',
    bird: '<path d="M3 16c4-1 7-4 9-8 1.5 2 4 3 9 2-2.5 3-5.5 5-9.5 5.5L8 19l1-3.5C6.5 16 4.5 16 3 16z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
    thermal: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.8"/><path d="M3 8a11 11 0 0 0 0 8M21 8a11 11 0 0 1 0 8"/>',
    scope: '<circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/><line x1="8" y1="11" x2="14" y2="11"/><line x1="11" y1="8" x2="11" y2="14"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><line x1="12" y1="12" x2="18.5" y2="6.5"/>',
    dog: '<path d="M6 16v-4l3-4 2-3 2 2h3l2 3-1 2h-2v4M8 16v4M15 16v4"/>',
    briefing: '<rect x="5" y="4" width="14" height="17" rx="2"/><line x1="9" y1="4" x2="15" y2="4"/><line x1="8.5" y1="10" x2="15.5" y2="10"/><line x1="8.5" y1="14" x2="15.5" y2="14"/>',
    info: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="10" x2="12" y2="16"/><circle cx="12" cy="7.2" r=".8" fill="currentColor"/>',
    speaker: '<polygon points="4,9 9,9 14,5 14,19 9,15 4,15"/><path d="M17 9.5a4 4 0 0 1 0 5M19.5 7a7.5 7.5 0 0 1 0 10"/>',
    speaker_off: '<polygon points="4,9 9,9 14,5 14,19 9,15 4,15"/><line x1="17" y1="9" x2="22" y2="15"/><line x1="22" y1="9" x2="17" y2="15"/>',
    sliders: '<line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2" fill="currentColor"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2" fill="currentColor"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="11" cy="17" r="2" fill="currentColor"/>',
    warning: '<path d="M12 3L2.5 19.5h19L12 3z"/><line x1="12" y1="9.5" x2="12" y2="14"/><circle cx="12" cy="16.8" r=".8" fill="currentColor"/>',
    boar: '<ellipse cx="11" cy="13" rx="6.5" ry="4.5"/><path d="M17 12l3.5 1-1.5 2.5-2.5-.5"/><path d="M18.5 12.5l2-2"/><line x1="7.5" y1="17" x2="7.5" y2="20"/><line x1="14.5" y1="17" x2="14.5" y2="20"/>',
    water_deer: '<ellipse cx="10.5" cy="14" rx="5.5" ry="3.2"/><path d="M14.5 12l3-5 2.5 1.2-2.5 4.8"/><line x1="7.5" y1="17" x2="7.5" y2="20.5"/><line x1="13.5" y1="17" x2="13.5" y2="20.5"/>',
    magpie: '<path d="M3 15l5-2c2-3 5-5 8-5l4 1-2.5 2.5c-1.5 2.5-4.5 4-8.5 4.5L3 15z"/>',
    badger: '<ellipse cx="11" cy="14" rx="6.5" ry="3.8"/><path d="M16.5 13l4 1-1.2 2-3-.5"/><line x1="7.5" y1="12.5" x2="17" y2="12.5"/><line x1="7.5" y1="17.5" x2="7.5" y2="20"/><line x1="14" y1="17.5" x2="14" y2="20"/>',
    cormorant: '<path d="M3 16l6-2c2-3 4-7 7-8l3 1-1.5 2c-1 2.5-3.5 5.5-8 6.5L3 16z"/>',
    ranger_kim: '<path d="M12 3l7 3v5c0 4.5-3 7.8-7 10-4-2.2-7-5.5-7-10V6l7-3z"/><circle cx="12" cy="11" r="2.2"/>',
    hunter_han: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.2"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/>',
    scout_park: '<circle cx="12" cy="12" r="8.5"/><polygon points="12,6.5 14.5,12 12,17.5 9.5,12"/>',
    rookie: '<path d="M7 15l5-4 5 4"/>',
    apprentice: '<path d="M7 13l5-4 5 4"/><line x1="8" y1="17" x2="16" y2="17"/>',
    standard: '<path d="M6 12l6-5 6 5M6 17l6-5 6 5"/>',
    skilled: '<path d="M6 11l6-5 6 5M6 16l6-5 6 5"/><circle cx="12" cy="19" r="1.2" fill="currentColor"/>',
    veteran: '<path d="M6 10l6-5 6 5M6 15l6-5 6 5M6 20l6-5 6 5"/>',
    master: '<polygon points="12,3 15,9 21,10 16.5,14 17.5,20 12,17 6.5,20 7.5,14 3,10 9,9"/>',
    legend: '<polygon points="12,2.5 14.8,8.4 21.2,9.2 16.4,13.6 17.6,20 12,16.8 6.4,20 7.6,13.6 2.8,9.2 9.2,8.4"/><circle cx="12" cy="12" r="2" fill="currentColor"/>'
  };
  const body = paths[name] || paths.target;
  return `<svg class="ui-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// Compact mountain ridge silhouette SVG for the 5 zone selection cards
export function getZoneRidgeSvg(theme = 'alpine_rock') {
  const configs = {
    alpine_rock: {
      bgTop: '#0b1824',
      bgBot: '#182d40',
      back: '#1e3a52',
      front: '#0e2030',
      accent: '#7ea8cc',
      backPath: 'M0 24 L14 9 L26 17 L40 5 L54 16 L66 8 L76 14 L76 32 L0 32 Z',
      frontPath: 'M0 28 L18 16 L32 23 L48 13 L62 22 L76 18 L76 32 L0 32 Z'
    },
    valley_crag: {
      bgTop: '#07171a',
      bgBot: '#133034',
      back: '#1a4247',
      front: '#0c2326',
      accent: '#72b8bc',
      backPath: 'M0 10 L16 8 L28 22 L42 24 L58 9 L76 11 L76 32 L0 32 Z',
      frontPath: 'M0 18 L18 16 L34 27 L48 27 L64 15 L76 19 L76 32 L0 32 Z'
    },
    highland_ridge: {
      bgTop: '#0d1528',
      bgBot: '#1e2e4a',
      back: '#283d60',
      front: '#132036',
      accent: '#9db8dc',
      backPath: 'M0 22 Q20 11 40 16 Q58 20 76 12 L76 32 L0 32 Z',
      frontPath: 'M0 26 Q24 18 46 22 Q62 25 76 19 L76 32 L0 32 Z'
    },
    deep_forest: {
      bgTop: '#061414',
      bgBot: '#102b2a',
      back: '#163b38',
      front: '#0a1f1e',
      accent: '#5fb89c',
      backPath: 'M0 20 Q12 10 24 16 Q38 8 52 15 Q65 10 76 17 L76 32 L0 32 Z',
      frontPath: 'M0 26 Q14 19 28 24 Q44 17 58 23 Q68 20 76 24 L76 32 L0 32 Z'
    },
    volcanic_oreum: {
      bgTop: '#10121c',
      bgBot: '#212536',
      back: '#2e3347',
      front: '#171a26',
      accent: '#9aa4bd',
      backPath: 'M0 24 Q18 22 30 11 Q42 22 58 14 Q68 20 76 22 L76 32 L0 32 Z',
      frontPath: 'M0 28 Q22 25 38 18 Q54 25 76 24 L76 32 L0 32 Z'
    }
  };
  const c = configs[theme] || configs.alpine_rock;
  return `
    <svg class="zone-ridge-svg" viewBox="0 0 76 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="zg-${theme}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${c.bgTop}"/>
          <stop offset="100%" stop-color="${c.bgBot}"/>
        </linearGradient>
      </defs>
      <rect width="76" height="32" rx="6" fill="url(#zg-${theme})"/>
      <circle cx="62" cy="7" r="2.2" fill="${c.accent}" fill-opacity="0.7"/>
      <path d="${c.backPath}" fill="${c.back}"/>
      <path d="${c.frontPath}" fill="${c.front}"/>
    </svg>
  `;
}
