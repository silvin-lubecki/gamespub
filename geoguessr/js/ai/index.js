// IA « bruit » (H-GEO-3, mode démo et tests) : devinent la position réelle du lieu, décalée d'un bruit gaussien déterministe.
// Sur les listes du monde, Facile σ ≈ 400 km, Normale σ ≈ 40 km ; σ suit l'échelle du barème de la liste (Paris : 0,6 km et 60 m).
// En phase de résultats, le siège hôte passe à la manche suivante.
import { poolById } from '../spots.js';
import { WORLD_SCALE_KM } from '../engine/scoring.js';

export const SIGMA_KM = Object.freeze({ easy: 400, normal: 40 });
const KM_PER_DEG_LAT = 111.32;

/** Tirage gaussien centré réduit (Box–Muller), deux appels au rng. */
export function gaussian(rng) {
  const u = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

function wrap(lng) {
  let l = lng;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

/** Devinette bruitée autour d'un lieu ; le cosinus est planché (0,2) pour rester proche des pôles. */
export function noisyGuess(target, sigmaKm, rng) {
  const cos = Math.max(0.2, Math.cos((target.lat * Math.PI) / 180));
  return {
    lat: Math.max(-85, Math.min(85, target.lat + (gaussian(rng) * sigmaKm) / KM_PER_DEG_LAT)),
    lng: wrap(target.lng + (gaussian(rng) * sigmaKm) / (KM_PER_DEG_LAT * cos)),
  };
}

export const bots = {
  chooseAction(state, seat, level, rng) {
    if (state.phase !== 'explore') return { type: 'next' };
    if (state.roundScores[seat] !== null) return null;
    const scale = poolById(state.settings?.pool).scaleKm / WORLD_SCALE_KM;
    return { type: 'guess', ...noisyGuess(state.targets[state.round], (SIGMA_KM[level] ?? SIGMA_KM.normal) * scale, rng) };
  },
  fallback: (state) => (state.phase === 'explore' ? { type: 'timeout' } : { type: 'next' }),
};
