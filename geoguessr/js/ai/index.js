// IA « bruit » (H-GEO-3) : devinent la position réelle du lieu, décalée d'un bruit gaussien déterministe.
// Facile σ ≈ 400 km, Normale σ ≈ 40 km. En phase de résultats, le siège hôte passe à la manche suivante.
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
    return { type: 'guess', ...noisyGuess(state.targets[state.round], SIGMA_KM[level] ?? SIGMA_KM.normal, rng) };
  },
  fallback: (state) => (state.phase === 'explore' ? { type: 'timeout' } : { type: 'next' }),
};
