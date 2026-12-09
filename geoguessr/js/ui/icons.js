// GEO-02 : icônes SVG inline (aucune image externe, le jeu reste hors ligne). Dessins maison, dans l'esprit de GeoGuessr (H-GEO-7).
// Toutes les icônes héritent de `currentColor` sauf mention contraire ; `aria-hidden` : le texte accessible est porté par l'élément parent.

const svg = (body, viewBox = '0 0 24 24') => `<svg viewBox="${viewBox}" aria-hidden="true" focusable="false">${body}</svg>`;

/** Pin de carte plein (logo, compteur de manches). */
export const PIN = svg('<path fill="currentColor" d="M12 1.5a7.5 7.5 0 0 0-7.5 7.5c0 5.6 7.5 13.5 7.5 13.5s7.5-7.9 7.5-13.5A7.5 7.5 0 0 0 12 1.5zm0 10.5a3 3 0 1 1 0-6 3 3 0 0 1 0 6z"/>');

/** Pin plein, sans trou (pastille du compteur de manches, numéro par-dessus). */
export const PIN_SOLID = svg('<path fill="currentColor" d="M12 1.5a7.5 7.5 0 0 0-7.5 7.5c0 5.6 7.5 13.5 7.5 13.5s7.5-7.9 7.5-13.5A7.5 7.5 0 0 0 12 1.5z"/>');

/** Logo : pin rouge cerclé de blanc. */
export const LOGO = svg('<path fill="#e5383b" stroke="#fff" stroke-width="1.6" d="M12 1.5a7.5 7.5 0 0 0-7.5 7.5c0 5.6 7.5 13.5 7.5 13.5s7.5-7.9 7.5-13.5A7.5 7.5 0 0 0 12 1.5z"/>'
  + '<circle cx="12" cy="9" r="3" fill="#fff"/>');

/** Visage de joueur (avatar) ; fond = couleur du siège (`--seat-color`). */
export const FACE = svg('<circle cx="16" cy="16" r="15" fill="var(--seat-color, #7950f2)"/>'
  + '<circle cx="16" cy="13" r="6.2" fill="#ffd8b1"/>'
  + '<path fill="#4a2c1d" d="M9.6 12.2c0-4 2.9-6.4 6.4-6.4s6.4 2.4 6.4 6.4c-1.4-1.6-3.6-2.5-6.4-2.5s-5 .9-6.4 2.5z"/>'
  + '<circle cx="13.8" cy="13.4" r=".9" fill="#2b2b2b"/><circle cx="18.2" cy="13.4" r=".9" fill="#2b2b2b"/>'
  + '<path fill="none" stroke="#c0392b" stroke-width="1.1" stroke-linecap="round" d="M14 16.3q2 1.4 4 0"/>'
  + '<path fill="#fff" fill-opacity=".9" d="M6.5 26.5c1.6-3.6 5.3-5.6 9.5-5.6s7.9 2 9.5 5.6A14.9 14.9 0 0 1 16 31a14.9 14.9 0 0 1-9.5-4.5z"/>', '0 0 32 32');

/** Robot (siège IA) ; même cadre que FACE. */
export const ROBOT = svg('<circle cx="16" cy="16" r="15" fill="var(--seat-color, #7950f2)"/>'
  + '<path stroke="#fff" stroke-width="1.4" d="M16 5.5v3"/><circle cx="16" cy="5" r="1.4" fill="#fff"/>'
  + '<rect x="8.5" y="9" width="15" height="11" rx="3" fill="#e9ecef"/>'
  + '<circle cx="12.8" cy="14.2" r="1.8" fill="#4dabf7"/><circle cx="19.2" cy="14.2" r="1.8" fill="#4dabf7"/>'
  + '<rect x="12.5" y="17.3" width="7" height="1.2" rx=".6" fill="#868e96"/>'
  + '<path fill="#fff" fill-opacity=".9" d="M7.5 27c1.2-3.2 4.6-5.2 8.5-5.2s7.3 2 8.5 5.2A14.9 14.9 0 0 1 16 31a14.9 14.9 0 0 1-8.5-4z"/>', '0 0 32 32');

/** Drapeau à damier (lieu à trouver), blanc sur fond du marqueur. */
export const FINISH = svg('<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M6 21V3.5"/>'
  + '<path fill="currentColor" d="M6.8 4h12.4v9H6.8z" opacity=".35"/>'
  + '<path fill="currentColor" d="M6.8 4h3.1v3H6.8zm6.2 0h3.1v3H13zM9.9 7H13v3H9.9zm6.2 0h3.1v3h-3.1zM6.8 10h3.1v3H6.8zm6.2 0h3.1v3H13z"/>');

/** Drapeau blanc (« Je ne sais pas »). */
export const FLAG = svg('<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M5 21V4m0 0c3-1.6 5.5 1.6 8.5 0S17 2.5 19 3.5v9c-2-1-3.5.4-5.5 1.5s-5.5-1.6-8.5 0"/>');

/** Porte de sortie (« Quitter »). */
export const EXIT = svg('<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M14 4H6v16h8M10 12h10m-3-3.5L20.5 12 17 15.5"/>');

/** Chevrons de taille de carte et punaise (épingler). */
export const GROW = svg('<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M17 17 7 7m0 7V7h7"/>');
export const SHRINK = svg('<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="m7 7 10 10m0-7v7h-7"/>');
export const PUSHPIN = svg('<path fill="currentColor" d="M14.8 2.6 21.4 9.2l-1.5 1.5-1-.5-3.6 3.6.4 3.9-1.6 1.6-3.6-3.6-5.3 5.3-1.2-1.2 5.3-5.3-3.6-3.6 1.6-1.6 3.9.4 3.6-3.6-.5-1z"/>');

/** Coupe (carte Classement), lecture (bouton Suivant), maison (Quitter depuis les résultats). */
export const TROPHY = svg('<path fill="currentColor" d="M7 3h10v2h3v2.5A4.5 4.5 0 0 1 16.2 12 5 5 0 0 1 13 14.8V18h3v2.5H8V18h3v-3.2A5 5 0 0 1 7.8 12 4.5 4.5 0 0 1 4 7.5V5h3zm0 4H6v.5a2.5 2.5 0 0 0 1.2 2.1A8 8 0 0 1 7 8zm10 0v1a8 8 0 0 1-.2 1.6A2.5 2.5 0 0 0 18 7.5V7z"/>');
export const PLAY = svg('<path fill="currentColor" d="M7 4.5v15a1 1 0 0 0 1.5.86l12.2-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/>');
export const HOME = svg('<path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M3.5 11 12 4l8.5 7M6 9.5V20h4.5v-5h3v5H18V9.5"/>');

/** Drapeaux (pays du lieu, barre de résultats) : France, sinon un globe. Rectangles arrondis 3:2. */
const flagFrame = (body) => svg(`<defs><clipPath id="geo-flag-r"><rect width="30" height="20" rx="3"/></clipPath></defs><g clip-path="url(#geo-flag-r)">${body}</g>`
  + '<rect width="30" height="20" rx="3" fill="none" stroke="#fff" stroke-opacity=".6"/>', '0 0 30 20');
export const FLAG_FR = flagFrame('<path fill="#0055a4" d="M0 0h10v20H0z"/><path fill="#fff" d="M10 0h10v20H10z"/><path fill="#ef4135" d="M20 0h10v20H20z"/>');
export const GLOBE = svg('<circle cx="12" cy="12" r="9" fill="#4dabf7"/><path fill="#69db7c" d="M8 6.5c2 .5 3 2 2.5 3.5S8 12 8.5 14s2 2.5 1.5 4.5A9 9 0 0 1 5.2 7.5zm6.5 1.5c1.5-.5 3.5.5 4 2s-.5 3-2 3.5-1-2-2-2.5-1.5-2.5 0-3z"/>'
  + '<circle cx="12" cy="12" r="9" fill="none" stroke="#fff" stroke-width="1.2"/>');
const FLAGS = { France: FLAG_FR };
export const flagFor = (country) => FLAGS[country] ?? GLOBE;

/** Illustration de l'accueil : globe quadrillé, trajet en pointillés et pin rouge planté. */
export const HERO = svg('<defs><radialGradient id="geo-hero-g" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#9775fa"/>'
  + '<stop offset="1" stop-color="#3b2399"/></radialGradient></defs>'
  + '<circle cx="100" cy="100" r="70" fill="url(#geo-hero-g)"/>'
  + '<g fill="none" stroke="#d0bfff" stroke-opacity=".45" stroke-width="1.5">'
  + '<ellipse cx="100" cy="100" rx="70" ry="24"/><ellipse cx="100" cy="100" rx="70" ry="50"/><path d="M30 100h140"/>'
  + '<ellipse cx="100" cy="100" rx="24" ry="70"/><ellipse cx="100" cy="100" rx="50" ry="70"/><path d="M100 30v140"/></g>'
  + '<path fill="#69db7c" fill-opacity=".85" d="M62 70c10-8 24-6 30 2s-2 16 4 22-4 14-12 12-8-10-16-10-14-8-12-14 0-8 6-12zm56 22c8-4 20 0 22 8s-4 16-10 22-14 4-14-4 4-8 0-14 -6-10 2-12z"/>'
  + '<path fill="none" stroke="#fecd19" stroke-width="2.5" stroke-dasharray="5 5" stroke-linecap="round" d="M48 136c30 22 80 22 108-14"/>'
  + '<circle cx="48" cy="136" r="5" fill="#fecd19"/>'
  + '<g transform="translate(132 46)"><path fill="#e5383b" stroke="#fff" stroke-width="3" d="M24 4a20 20 0 0 0-20 20c0 15 20 36 20 36s20-21 20-36A20 20 0 0 0 24 4z"/>'
  + '<circle cx="24" cy="24" r="7.5" fill="#fff"/></g>', '0 0 200 200');

/** Icônes des listes de lieux (cartes de l'écran Jouer) : tour Eiffel, hexagone tricolore, temple, gratte-ciel, montagne et route. */
export const POOL_ICONS = Object.freeze({
  paris: svg('<path fill="currentColor" d="M12 1.5l.9 4.5h-1.8zM10.8 7h2.4l.8 5H10zm-1.4 6h5.2l1.2 3.5H8.2zM7.6 17.5h8.8L19 22h-3.2c-.6-2-2-3-3.8-3s-3.2 1-3.8 3H5z"/>'),
  france: svg('<path fill="#0055a4" d="M9 2.5 4 5l.5 5L2 12l2.5 3.5L4 20l5 1.5V2.5z"/><path fill="#fff" d="M9 2.5h6v19H9z"/>'
    + '<path fill="#ef4135" d="M15 2.5 19 4l1.5 4L22 11l-2 4 .5 4.5-5.5 2z"/>'),
  monuments: svg('<path fill="currentColor" d="M12 2 2.5 7v1.5h19V7zM4.5 10h2.2v8H4.5zm4.2 0h2.2v8H8.7zm4.4 0h2.2v8h-2.2zm4.2 0h2.2v8h-2.2zM3 19.5h18V22H3z"/>'),
  villes: svg('<path fill="currentColor" d="M3 22V11h4V7h3V3h4v8h3V6h4v16zm3-8v2h2v-2zm0 4v2h2v-2zm6-11v2h2V7zm0 4v2h2v-2zm0 4v2h2v-2zm6-3v2h2v-2zm0 4v2h2v-2z"/>'),
  europe: svg('<circle cx="12" cy="12" r="10" fill="#1e3a8a"/><g fill="#fecd19">'
    + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => { const a = (k * Math.PI) / 6; return `<circle cx="${(12 + 6.2 * Math.sin(a)).toFixed(2)}" cy="${(12 - 6.2 * Math.cos(a)).toFixed(2)}" r="1.1"/>`; }).join('') + '</g>'),
  merveilles: svg('<path fill="currentColor" d="M1.5 21 8 9l3 5 3.5-7L22.5 21z"/><path fill="#74c0fc" d="M13.6 11.2h1.8V21h-1.8z"/><circle cx="18.5" cy="4.5" r="2.2" fill="#fecd19"/>'),
  routes: svg('<path fill="currentColor" d="M9.5 2h5l5.5 20H4z"/><path fill="#fecd19" d="M11.4 4h1.2l.3 3.5h-1.8zm-.3 5.5h1.8l.4 4.5h-2.6zm-.5 6.5h2.8l.5 5h-3.8z"/>'),
  perdus: svg('<path fill="currentColor" d="M2 20 9 7l4 6.5 2.5-3.5L22 20z"/><path fill="none" stroke="#fecd19" stroke-width="1.6" stroke-dasharray="2 2" stroke-linecap="round" d="M12 22c-1-2 2-3 0-5"/>'),
});

/** Avatar d'un siège : robot pour une IA, visage sinon. */
export const avatar = (bot = false) => (bot ? ROBOT : FACE);

/** Chrono « mm:ss » (le HUD de GeoGuessr), secondes négatives ramenées à 0. */
export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Points avec séparateur de milliers « 2 284 » (espace fine insécable, comme en français). */
export const formatPoints = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');

/** Distance « 850 m », « 3,4 km », « 1 169 km » (les lieux sont à Paris : les écarts sont souvent sous le kilomètre). */
export function formatDistance(km) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${(Math.round(km * 10) / 10).toString().replace('.', ',')} km`;
  return `${formatPoints(km)} km`;
}
