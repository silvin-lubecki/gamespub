// Barème (H-GEO-1) : 5000 × exp(−d / échelle), d en km (haversine) ; 5000 sous le rayon du score parfait. Échelle et rayon dépendent
// de la liste de lieux (js/spots.js : Paris 3 km / 25 m, France 200 km / 100 m, listes du monde 2000 km / 150 m).
export const MAX_SCORE = 5000;
export const WORLD_SCALE_KM = 2000;
export const BULLSEYE_KM = 0.15;
const EARTH_KM = 6371.0088;
const RAD = Math.PI / 180;

const validLat = (lat) => Number.isFinite(lat) && lat >= -90 && lat <= 90;
const validLng = (lng) => Number.isFinite(lng) && lng >= -180 && lng <= 180;

/** Distance orthodromique en kilomètres. */
export function haversineKm(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Points d'une manche pour une distance en km, au barème `{ scaleKm, bullseyeKm }` (monde par défaut). */
export function scoreForDistance(km, { scaleKm = WORLD_SCALE_KM, bullseyeKm = BULLSEYE_KM } = {}) {
  if (km < bullseyeKm) return MAX_SCORE;
  return Math.round(MAX_SCORE * Math.exp(-km / scaleKm));
}

export const isValidCoord = (lat, lng) => validLat(lat) && validLng(lng);
