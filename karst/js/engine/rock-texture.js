// KAR-01 (DESIGN §6.1, D-KAR-6) : texture 3D de roche, pure et déterministe (même bruit que noise.js) ; KAR-03 : texture 2D de calcite (§6.2).
// `Uint8Array` 64 × 64 × 64 × 4 (RGBA8) sur 8 m de côté : R = fbm λ ≈ 2,5 m, G = fbm λ ≈ 0,25 m, B = stratification
// (sinus de y, période 0,35 m, gauchi par R), A = hauteur (relief). Calculée dans le worker, chargée telle quelle en Data3DTexture.
import { createNoise } from './noise.js';

export const ROCK_SIZE = 64;
export const ROCK_EXTENT = 8; // m, pour `p / 8` dans le shader

/** `createRockTexture(seed, size = 64)` → Uint8Array(size³ × 4). */
export function createRockTexture(seed, size = ROCK_SIZE) {
  const noise = createNoise((seed ^ 0x524f434b) >>> 0); // « ROCK » : table de permutation distincte de celle de la grotte
  const out = new Uint8Array(size * size * size * 4);
  const step = ROCK_EXTENT / size;
  for (let k = 0; k < size; k++) {
    const z = k * step;
    for (let j = 0; j < size; j++) {
      const y = j * step;
      for (let i = 0; i < size; i++) {
        const x = i * step;
        const r = noise.fbm3(x / 2.5, y / 2.5, z / 2.5); // veines, variations de teinte
        const g = noise.fbm3(x / 0.25 + 7.3, y / 0.25, z / 0.25 + 3.1); // grain
        const b = Math.sin((2 * Math.PI * (y + 0.6 * r)) / 0.35); // strates gauchies
        const cavity = 1 - Math.abs(noise.noise3(x / 0.6, y / 0.6, z / 0.6)); // cavités
        const a = 0.5 + 0.25 * r + 0.2 * g - 0.3 * cavity * cavity;
        const o = 4 * (i + size * (j + size * k));
        out[o] = 127.5 + 127.5 * r;
        out[o + 1] = 127.5 + 127.5 * g;
        out[o + 2] = 127.5 + 127.5 * b;
        out[o + 3] = Math.max(0, Math.min(255, Math.round(255 * a)));
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ calcite (KAR-03, DESIGN §6.2)

export const CALCITE_SIZE = 256;

/**
 * `createCalciteTexture(seed, size = 256)` → Uint8Array(size² × 4), texture 2D de calcite pour les spéléothèmes (KAR-05) :
 * `u` = angle autour de l'axe, `v` = distance le long du profil (en cm). R = traînées d'écoulement (bruit étiré le long de v,
 * raccordable en u : le bruit est échantillonné sur un cercle), G = impuretés (argile, oxydes), B = translucidité, A = grain fin.
 */
export function createCalciteTexture(seed, size = CALCITE_SIZE) {
  const noise = createNoise((seed ^ 0x43414c43) >>> 0); // « CALC »
  const out = new Uint8Array(size * size * 4);
  const cell = 2 * Math.PI / 16; // 16 périodes de traînées sur le tour de l'axe
  for (let j = 0; j < size; j++) {
    const v = (j / size) * 10; // profil de 10 unités
    for (let i = 0; i < size; i++) {
      const a = (i / size) * 2 * Math.PI;
      const cx = Math.cos(a) * cell, cz = Math.sin(a) * cell;
      const streak = noise.fbm3(cx * 9, v * 0.6, cz * 9, 3); // étiré le long de v
      const impurity = noise.fbm3(cx * 5 + 5.1, v * 1.5 + 2.7, cz * 5 + 9.4, 3);
      const translucency = 0.5 + 0.5 * noise.fbm3(cx * 3 + 3.3, v * 0.8, cz * 3 + 1.1, 2);
      const grain = 0.5 + 0.5 * noise.noise3(cx * 40, v * 25, cz * 40);
      const o = 4 * (i + size * j);
      out[o] = 127.5 + 127.5 * streak;
      out[o + 1] = 127.5 + 127.5 * impurity;
      out[o + 2] = Math.round(255 * translucency);
      out[o + 3] = Math.round(255 * grain);
    }
  }
  return out;
}
