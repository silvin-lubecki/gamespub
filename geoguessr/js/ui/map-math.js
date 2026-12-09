// GEO-02 : fonctions pures de la carte « slippy » (projection Web Mercator, tuiles de 256 px), testées en Node.
// Aucun DOM ici. Zoom entier 1–12 ; la latitude est bornée à ±85,0511° (bords de la projection).
export const TILE = 256;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 12;
const MAX_LAT = 85.05112878;

export const clampZoom = (zoom) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom)));
export const clampLat = (lat) => Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
/** Longitude ramenée dans [−180, 180]. */
export const wrapLng = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;
export const worldSize = (zoom) => TILE * 2 ** zoom;

/** Coordonnées « monde » (pixels depuis l'angle nord-ouest) d'un point, y borné aux bords. */
export function project(lat, lng, zoom) {
  const size = worldSize(zoom);
  const clamped = clampLat(lat);
  const rad = (clamped * Math.PI) / 180;
  const x = ((wrapLng(lng) + 180) / 360) * size;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * size;
  return { x, y: Math.max(0, Math.min(size, y)) };
}

export function unproject(x, y, zoom) {
  const size = worldSize(zoom);
  const n = Math.PI - (2 * Math.PI * y) / size;
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng: ((x / size) * 360) - 180 };
}

/** Point monde → point du viewport, pour une caméra `{lat, lng, zoom}` affichée centrée dans `w × h`. */
export function toViewport(lat, lng, camera, w, h) {
  const c = project(camera.lat, camera.lng, camera.zoom);
  const p = project(lat, lng, camera.zoom);
  // Antiméridien : plus court écart en x sur un monde cylindrique (la carte peut montrer deux fois le même bord).
  const size = worldSize(camera.zoom);
  const dx = ((((p.x - c.x) % size) + size * 1.5) % size) - size / 2;
  return { x: dx + w / 2, y: p.y - c.y + h / 2 };
}

/** Point du viewport → coordonnées géographiques (drag de la carte, clic). */
export function fromViewport(x, y, camera, w, h) {
  const c = project(camera.lat, camera.lng, camera.zoom);
  const lng = x - w / 2 + c.x;
  const lat = y - h / 2 + c.y;
  return { lat: unproject(0, lat, camera.zoom).lat, lng: wrapLng(unproject(lng, 0, camera.zoom).lng) };
}

/** Tuiles couvrant le viewport : `{x, y, key, slot}` (x enroulé modulo 2^zoom ; hors des bords nord/sud, aucune tuile).
 * `key` identifie l'image (même tuile OSM) ; `slot`, sa place à l'écran : aux petits zooms le monde est plus étroit que la carte et
 * la même tuile y figure plusieurs fois, d'où une clé de place distincte (x non enroulé). */
export function tiles(camera, w, h) {
  const n = 2 ** camera.zoom;
  const c = project(camera.lat, camera.lng, camera.zoom);
  const left = c.x - w / 2;
  const top = c.y - h / 2;
  const x0 = Math.floor(left / TILE);
  const x1 = Math.floor((left + w) / TILE);
  const y0 = Math.max(0, Math.floor(top / TILE));
  const y1 = Math.min(n - 1, Math.floor((top + h) / TILE));
  const out = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const wx = ((x % n) + n) % n;
      out.push({ x: wx, y, key: `${camera.zoom}/${wx}/${y}`, slot: `${camera.zoom}/${x}/${y}`, px: x * TILE - left, py: y * TILE - top });
    }
  }
  return out;
}

/** Caméra montrant tous les points (boîte englobante, marge `padding` px) ; zoom borné à MIN_ZOOM–MAX_ZOOM. */
export function fitCamera(points, w, h, padding = 24) {
  if (points.length === 0) return { lat: 20, lng: 10, zoom: MIN_ZOOM };
  if (points.length === 1) return { lat: points[0].lat, lng: points[0].lng, zoom: 3 };
  let minLat = Infinity; let maxLat = -Infinity; let minLng = Infinity; let maxLng = -Infinity;
  for (const p of points) {
    minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
    minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng);
  }
  // Antiméridien : si l'écart dépasse 180°, on enroule les longitudes de l'autre côté.
  let lngs = points.map((p) => p.lng);
  if (maxLng - minLng > 180) lngs = lngs.map((l) => (l < 0 ? l + 360 : l));
  const minL = Math.min(...lngs);
  const maxL = Math.max(...lngs);
  const midLng = wrapLng((minL + maxL) / 2);
  const midLat = (minLat + maxLat) / 2;
  for (let zoom = MAX_ZOOM; zoom >= MIN_ZOOM; zoom--) {
    const c = project(midLat, midLng, zoom);
    const size = worldSize(zoom);
    const inside = points.every((p) => {
      const q = project(p.lat, p.lng, zoom);
      const dx = ((((q.x - c.x) % size) + size * 1.5) % size) - size / 2;
      return Math.abs(dx) <= w / 2 - padding && Math.abs(q.y - c.y) <= h / 2 - padding;
    });
    if (inside) return { lat: midLat, lng: midLng, zoom };
  }
  return { lat: midLat, lng: midLng, zoom: MIN_ZOOM };
}

/** Points d'un segment à dessiner (interpolation linéaire par le plus court chemin en longitude). */
export function linePoints(from, to, count = 32) {
  let dLng = to.lng - from.lng;
  if (dLng > 180) dLng -= 360;
  if (dLng < -180) dLng += 360;
  const out = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    out.push({ lat: from.lat + (to.lat - from.lat) * t, lng: wrapLng(from.lng + dLng * t) });
  }
  return out;
}

/** Tuile OSM standard (politique : usage privé à faible volume, attribution visible ; voir README). */
export const osmTileUrl = ({ x, y }, zoom) => `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
