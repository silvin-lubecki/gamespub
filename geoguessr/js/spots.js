// Listes de lieux (H-GEO-2), choisies au lancement (réglage `pool`). Chaque liste porte son barème (H-GEO-1 : échelle et rayon du
// score parfait, à la taille de la zone), ses rayons de recalage Street View (js/ui/panorama.js : un lieu sans panorama dans le
// dernier rayon est écarté au profit du suivant, action `skip`) et la vue de départ de la mini carte. Listes éditées à la main.
import { FRANCE } from './pools/france.js';
import { MONUMENTS } from './pools/monuments.js';
import { EUROPE } from './pools/europe.js';
import { MERVEILLES } from './pools/merveilles.js';
import { PARIS } from './pools/paris.js';
import { ROUTES } from './pools/routes.js';
import { PERDUS } from './pools/perdus.js';
import { VILLES } from './pools/villes.js';

const WORLD = Object.freeze({ lat: 20, lng: 10, zoom: 1 });
const freeze = (spots) => Object.freeze(spots.map(Object.freeze));

/** { id, label, blurb, scaleKm, bullseyeKm, radii (m), camera, spots: [lat, lng, label, country][] } */
export const POOLS = Object.freeze([
  { id: 'paris', label: 'Paris', blurb: 'Paris et petite couronne', scaleKm: 3, bullseyeKm: 0.025, radii: [50, 200],
    camera: { lat: 48.8600, lng: 2.3400, zoom: 11 }, spots: freeze(PARIS) },
  { id: 'france', label: 'France', blurb: 'Lieux notables de France', scaleKm: 200, bullseyeKm: 0.1, radii: [50, 200, 1000],
    camera: { lat: 46.6, lng: 2.4, zoom: 5 }, spots: freeze(FRANCE) },
  { id: 'europe', label: 'Europe', blurb: 'Villes et villages d’Europe', scaleKm: 500, bullseyeKm: 0.1, radii: [200, 1000, 5000],
    camera: { lat: 51, lng: 14, zoom: 3 }, spots: freeze(EUROPE) },
  { id: 'monuments', label: 'Monuments du monde', blurb: 'Sites célèbres', scaleKm: 2000, bullseyeKm: 0.15, radii: [50, 200, 1000],
    camera: WORLD, spots: freeze(MONUMENTS) },
  { id: 'merveilles', label: 'Merveilles naturelles', blurb: 'Volcans, canyons, cascades', scaleKm: 2000, bullseyeKm: 0.15, radii: [200, 1000, 5000],
    camera: WORLD, spots: freeze(MERVEILLES) },
  { id: 'villes', label: 'Villes du monde', blurb: 'Grandes villes', scaleKm: 2000, bullseyeKm: 0.15, radii: [200, 1000, 5000],
    camera: WORLD, spots: freeze(VILLES) },
  { id: 'routes', label: 'Routes et paysages', blurb: 'Campagnes du monde', scaleKm: 2000, bullseyeKm: 0.15, radii: [1000, 5000, 20000],
    camera: WORLD, spots: freeze(ROUTES) },
  { id: 'perdus', label: 'Coins perdus', blurb: 'Au bout du monde', scaleKm: 2000, bullseyeKm: 0.15, radii: [1000, 5000, 20000],
    camera: WORLD, spots: freeze(PERDUS) },
].map((p) => Object.freeze({ ...p, radii: Object.freeze(p.radii), camera: Object.freeze({ ...p.camera }) })));

export const DEFAULT_POOL = 'paris';
export const POOL_IDS = Object.freeze(POOLS.map((p) => p.id));

/** Liste d'identifiant `id` (liste par défaut si inconnu). */
export const poolById = (id) => POOLS.find((p) => p.id === id) ?? POOLS.find((p) => p.id === DEFAULT_POOL);

/** Nom du lieu à ces coordonnées exactes, toutes listes confondues (diagnostic côté client : le moteur ne livre que la position,
 * H-GEO-5), ou null. */
export function spotLabel(lat, lng) {
  for (const pool of POOLS) {
    const spot = pool.spots.find(([la, ln]) => la === lat && ln === lng);
    if (spot) return spot[2];
  }
  return null;
}
