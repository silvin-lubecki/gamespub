// KAR-01 (DESIGN §4.3, H-KAR-2) : value noise 1D/2D/3D semé, interpolation quintique, fbm.
// Pur et déterministe : la table de permutation vient de mulberry32 (common/engine/rng.js) ; aucune allocation par évaluation.
// Le bruit des shaders (§6) est indépendant : il habille, il ne sculpte pas.
import { mulberry32, shuffle } from '../../common/engine/rng.js';

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

/** `createNoise(seed)` → `{ noise1, noise2, noise3, fbm1, fbm2, fbm3 }`, tous dans [−1 ; 1], de moyenne nulle. */
export function createNoise(seed) {
  const rng = mulberry32(seed);
  const table = new Uint8Array(1024); // indices jusqu à 255 + 255 + 2
  const perm = shuffle(rng, Array.from({ length: 256 }, (_, i) => i));
  for (let i = 0; i < 1024; i++) table[i] = perm[i & 255];

  /** Valeur du nœud de réseau (x, y, z entiers) dans [−1 ; 1]. */
  const hash = (x, y, z) => table[table[table[x & 255] + (y & 255)] + (z & 255)] / 127.5 - 1;

  function noise3(x, y, z) {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
    const fx = fade(x - X), fy = fade(y - Y), fz = fade(z - Z);
    const xi = X & 255, yi = Y & 255, zi = Z & 255;
    // Hachage du nœud (xi + dx, yi + dy, zi + dz) : table[table[table[x] + y] + z] — même formule pour les 8 coins,
    // sinon le champ est discontinu aux entiers (yi + 1 ≠ a + 1).
    const x0 = table[xi], x1 = table[xi + 1];
    const node = (h, yy, zz) => table[table[h + yy] + zz];
    const aa = node(x0, yi, zi), ab = node(x0, yi + 1, zi), ba = node(x1, yi, zi), bb = node(x1, yi + 1, zi);
    const ad = node(x0, yi, zi + 1), ae = node(x0, yi + 1, zi + 1), bd = node(x1, yi, zi + 1), be = node(x1, yi + 1, zi + 1);
    const c0 = lerp(aa, ba, fx), c1 = lerp(ab, bb, fx), c2 = lerp(ad, bd, fx), c3 = lerp(ae, be, fx);
    const v = lerp(lerp(c0, c1, fy), lerp(c2, c3, fy), fz);
    return v / 127.5 - 1;
  }

  const noise2 = (x, z) => noise3(x, 0.5, z);
  const noise1 = (x) => noise3(x, 0.5, 0.5);

  // Fractal : lacunarité 2, gain 0,5, normalisé par la somme des amplitudes ; chaque octave est décalée pour être décorrélée.
  const fbm3 = (x, y, z, octaves = 3) => {
    let sum = 0, amp = 1, norm = 0, f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise3(x * f + 31.7 * o, y * f - 17.3 * o, z * f + 11.9 * o);
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  };
  const fbm2 = (x, z, octaves = 3) => fbm3(x, 0.5, z, octaves);
  const fbm1 = (x, octaves = 3) => fbm3(x, 0.5, 0.5, octaves);

  return { noise1, noise2, noise3, fbm1, fbm2, fbm3 };
}
