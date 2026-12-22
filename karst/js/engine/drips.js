// KAR-04 (DESIGN §5.2, §5.5, §5.8, H-KAR-4) : placement des points de goutte et tirage de leurs attributs.
// Pur et déterministe : chaque tirage dépend uniquement de (graine, indice) via mulberry32 — jamais d'un état de RNG mutable —
// donc un point a les mêmes attributs quel que soit le découpage du temps en pas. Aucun DOM, aucun three.js.
import { mulberry32 } from '../../common/engine/rng.js';
import { floorBelow, sampleField, fieldAt } from './cave.js';

export const INITIAL_MAX = 200; // points posés à l'an 0 (attendu : 150 à 250)
export const BIRTH_MEAN = 250; // ans entre deux naissances (processus de Poisson)
export const DRAPERY_MEAN = 5000; // ans entre deux draperies
export const DRAPERY_FEED = 20_000; // ans, alimentation moyenne d'une draperie
export const CAPACITY = Object.freeze({ living: 500, objects: 1500 }); // §5.12
export const SPACING = Object.freeze({ living: 0.35, fossil: 0.6, jitterMin: 0.12, jitterMax: 0.3, tries: 20, minClearance: 1.5 });
export const ATTRS = Object.freeze({ tauMin: 30, tauMax: 3000, dcMin: 0.2, dcMax: 1.0, uMin: 0.7, uMax: 1.4, thetaMax: 0.03, betaMin: 0.5, betaMax: 1.5, eternalShare: 0.15, lSeuilMin: 3, lSeuilMax: 7 });
/** Danger de tarissement (§5.8) : λ0 = 1/6 000 ; V_seuil (mm³) calibré pour une espérance de vie ≈ 6 000 ans à climat constant. */
export const HAZARD = Object.freeze({ lambda0: 1 / 6000, vSeuil: 3e7 });

/** Mélange 32 bits déterministe de plusieurs entiers (clé de flux aléatoire). */
export function hashSeed(...parts) {
  let h = 0x811c9dc5;
  for (const p of parts) {
    h ^= (p | 0) + 0x9e3779b9 + (h << 6) + (h >>> 2);
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

export const stream = (seed, index, salt) => mulberry32(hashSeed(seed, index, salt));


/**
 * Attributs d'un point (§5.2) : τ log-uniforme dans [30 s ; 3 000 s], Δc uniforme [0,2 ; 1,0] mmol/L, u ∈ [0,7 ; 1,4],
 * inclinaison ≤ 0,03 rad, azimut uniforme, β ∈ [0,5 ; 1,5], 15 % d'éternels (risque ÷ 10), L_seuil ∈ [3 ; 7] m, dangers tirés.
 */
export function drawDripAttrs(seed, index, pos, born) {
  const rng = stream(seed, index, 0x44525031); // « DRP1 »
  const lt = Math.log(ATTRS.tauMin), ht = Math.log(ATTRS.tauMax);
  const tau = Math.exp(lt + (ht - lt) * rng());
  const dc = ATTRS.dcMin + (ATTRS.dcMax - ATTRS.dcMin) * rng();
  const u = ATTRS.uMin + (ATTRS.uMax - ATTRS.uMin) * rng();
  const theta = ATTRS.thetaMax * rng();
  const azim = 2 * Math.PI * rng();
  const beta = ATTRS.betaMin + (ATTRS.betaMax - ATTRS.betaMin) * rng();
  const eternal = rng() < ATTRS.eternalShare ? 1 : 0;
  const lSeuil = (ATTRS.lSeuilMin + (ATTRS.lSeuilMax - ATTRS.lSeuilMin) * rng()) * 1000;
  const eDry = -Math.log(1 - rng());
  const eBreak = -Math.log(1 - rng());
  const tilt = Math.tan(theta) * Math.max(0, pos.y - pos.floorY); // décalage horizontal du plancher (m)
  return {
    id: index, born, x: pos.x, y: pos.y, z: pos.z, fx: pos.x + Math.cos(azim) * tilt, floorY: pos.floorY,
    tau, dc, u, theta, azim, beta, eternal, lSeuil, eDry, eBreak,
  };
}

/**
 * Échantillons de plafond pondérés par la fissure : sommets à normale descendante, dans la salle, ≥ 1,5 m de vide.
 * → { pts: Float32Array (x, y, z, floorY, poids), cum: Float64Array (poids cumulés, pour le tirage binaire) }.
 */
export function sampleCeiling(cave, noise) {
  const { mesh, attrs, grid, skeleton } = cave;
  const out = [];
  const cum = [0];
  for (let v = 0; v < mesh.count; v++) {
    if (attrs.normals[v * 3 + 1] > -0.5 * 127) continue;
    const x = mesh.positions[v * 3], y = mesh.positions[v * 3 + 1], z = mesh.positions[v * 3 + 2];
    if (!skeleton.room.some((e) => Math.hypot((x - e.c.x) / e.r.x, (y - e.c.y) / e.r.y, (z - e.c.z) / e.r.z) < 1.25)) continue;
    const floorY = floorBelow(grid, x, y, z);
    if (y - floorY < SPACING.minClearance) continue;
    const w = 0.2 + 0.8 * (attrs.fissure[v] / 255);
    out.push(x, y, z, floorY, w);
    cum.push(cum[cum.length - 1] + w);
  }
  return { pts: new Float32Array(out), cum: new Float64Array(cum) };
}

/** Tire un échantillon (indice) proportionnellement à son poids ; `bias` élève la fissure (crêtes des draperies). */
export function pickSample(samples, u, bias = 1) {
  const n = samples.cum.length - 1;
  if (bias !== 1) {
    // tirage par rejet sur le poids relatif (≤ 8 essais, sinon uniforme) : évite une seconde table cumulée
    for (let k = 0; k < 8; k++) {
      const i = pickSample(samples, u);
      const w = samples.pts[i * 5 + 4];
      if (((u * 7919) % 1) < Math.pow(w, bias - 1)) return i;
      u = (u * 0.6180339887 + 0.317) % 1;
    }
  }
  const target = u * samples.cum[n];
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples.cum[mid + 1] < target) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Grille spatiale (pas `cell`) des objets posés : teste les distances vivants (0,35 m) et fossiles (0,6 m). */
export function createSpacing(cell = SPACING.fossil) {
  // Grille dense indexée (± 128 cellules, soit ± 77 m) : un `Map.get` par cellule voisine coûtait ~0,2 ms/pas aux
  // naissances (7 200 requêtes), l'accès direct par indice est ~3× plus rapide ; hors bornes, repli sur une Map.
  const OFF = 128, DIM = 2 * OFF;
  const dense = new Array(DIM * DIM).fill(null);
  const cells = new Map(); // repli hors bornes (jamais atteint avec la bbox de la grotte)
  const denseIdx = (x, z) => {
    const i = Math.floor(x / cell) + OFF, j = Math.floor(z / cell) + OFF;
    return i >= 0 && i < DIM && j >= 0 && j < DIM ? i * DIM + j : -1;
  };
  const bucketAt = (k) => (k >= 0 ? dense[k] : cells.get(k));
  return {
    cell, cells, clear() { dense.fill(null); cells.clear(); },
    add(x, z, fossil) {
      const k = denseIdx(x, z);
      let a = bucketAt(k);
      if (!a) { a = []; if (k >= 0) dense[k] = a; else cells.set(k, a); }
      a.push(x, z, fossil ? 1 : 0);
    },
    setFossil(x, z, fossil) {
      const a = bucketAt(denseIdx(x, z));
      if (!a) return;
      for (let i = 0; i < a.length; i += 3) if (a[i] === x && a[i + 1] === z) a[i + 2] = fossil ? 1 : 0;
    },
    /** `ok(x, z)` : aucun vivant à < 0,35 m et aucun fossile à < 0,6 m. */
    ok(x, z) {
      return check(x, z, false);
    },
    /** `okLiving(x, z)` : aucun vivant à < 0,35 m, fossiles ignorés — critère des draperies (§5.7 « sans point de
     * goutte dominant ») : un fossile tarri ne capte plus l'eau de la crête. Sans cette distinction, le plafond
     * saturé de fossiles interdisait toute draperie au-delà de ~100 000 ans (0 % de succès à 3 Ma). */
    okLiving(x, z) {
      return check(x, z, true);
    },
  };

  function check(x, z, livingOnly) {
    const cx = Math.floor(x / cell) + OFF, cz = Math.floor(z / cell) + OFF;
    for (let i = -1; i <= 1; i++) {
      const row = (cx + i) * DIM;
      for (let j = -1; j <= 1; j++) {
        const ci = cz + j;
        if (cx + i < 0 || cx + i >= DIM || ci < 0 || ci >= DIM) continue;
        const a = dense[row + ci];
        if (!a) continue;
        for (let k = 0; k < a.length; k += 3) {
          if (livingOnly && a[k + 2]) continue; // les fossiles sont ignorés pour les draperies
          const dx = a[k] - x, dz = a[k + 1] - z, d2 = dx * dx + dz * dz;
          const r = a[k + 2] ? SPACING.fossil : SPACING.living;
          if (d2 < r * r) return false;
        }
      }
    }
    return true;
  }
}

/**
 * Points de l'an 0 : échantillons ordonnés par clé U^(1/poids) (tirage pondéré sans remise), acceptés à ≥ 0,35 m les uns
 * des autres, jusqu'à INITIAL_MAX. → Float32Array (x, y, z, floorY).
 */
export function initialPoints(samples, seed, grid) {
  const n = samples.cum.length - 1;
  const keys = new Float64Array(n);
  const rng = mulberry32(hashSeed(seed, 0x494e4954)); // « INIT »
  for (let i = 0; i < n; i++) keys[i] = Math.pow(rng(), 1 / samples.pts[i * 5 + 4]);
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => keys[b] - keys[a]);
  const spacing = createSpacing();
  const out = [];
  for (const i of order) {
    const x = samples.pts[i * 5], z = samples.pts[i * 5 + 2];
    if (!spacing.ok(x, z)) continue;
    spacing.add(x, z, false);
    out.push(x, samples.pts[i * 5 + 1], z, samples.pts[i * 5 + 3]);
    if (out.length >= INITIAL_MAX * 4) break;
  }
  return new Float32Array(out);
}

/**
 * Naissance : 20 essais d'un échantillon pondéré + gigue (0,12–0,30 m), à distance réglementaire des vivants et des fossiles,
 * ≥ 1,5 m de vide sous le point. → { x, y, z, floorY } ou null (naissance abandonnée).
 */
export function tryBirth(samples, seed, index, spacing, grid) {
  const rng = stream(seed, index, 0x42495254); // « BIRT »
  for (let t = 0; t < SPACING.tries; t++) {
    const i = pickSample(samples, rng());
    const ang = 2 * Math.PI * rng();
    const rad = SPACING.jitterMin + (SPACING.jitterMax - SPACING.jitterMin) * rng();
    const x = samples.pts[i * 5] + Math.cos(ang) * rad, z = samples.pts[i * 5 + 2] + Math.sin(ang) * rad;
    if (!spacing.ok(x, z)) continue;
    const y = samples.pts[i * 5 + 1];
    const floorY = floorBelow(grid, x, y, z);
    if (y - floorY < SPACING.minClearance) continue;
    return { x, y, z, floorY };
  }
  return null;
}

/**
 * Draperie (§5.5) : polyligne de 10 à 30 points espacés de 10 cm le long de la crête de fissure, épaisseur 5–30 mm,
 * bord descendant à 0,02–0,10 mm/an, alimentation exponentielle (20 000 ans). → attrs ou null.
 */
export function drawDrapery(seed, index, samples, cave, noise, spacing, born) {
  const rng = stream(seed, index, 0x44524150); // « DRAP »
  const start = pickSample(samples, rng(), 3);
  const x0 = samples.pts[start * 5], y0 = samples.pts[start * 5 + 1], z0 = samples.pts[start * 5 + 2];
  if (!spacing.okLiving(x0, z0)) return null; // critère draperie : aucun vivant (point de goutte dominant), fossiles ignorés
  const n = 10 + Math.floor(rng() * 21);
  const h = 0.05;
  const f = (x, y, z) => fieldAt(cave.skeleton, noise, x, y, z);
  const gx = (f(x0 + h, y0, z0) - f(x0 - h, y0, z0)) / (2 * h), gz = (f(x0, y0, z0 + h) - f(x0, y0, z0 - h)) / (2 * h);
  const gl = Math.hypot(gx, gz) || 1;
  let dx = -gz / gl, dz = gx / gl; // perpendiculaire au gradient = le long de la crête
  if (rng() < 0.5) { dx = -dx; dz = -dz; }
  const pts = [];
  let x = x0, y = y0, z = z0;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      x += dx * 0.1; z += dz * 0.1;
      // plafond : première roche (f ≥ 0) en remontant depuis l'air, ± 0,25 m autour du point précédent
      let found = NaN;
      for (let dy = -0.25; dy <= 0.25; dy += 0.05) {
        const yy = y + dy;
        if (sampleField(cave.grid, x, yy, z) < 0 && sampleField(cave.grid, x, yy + 0.05, z) >= 0) { found = yy; break; }
      }
      if (Number.isNaN(found)) break;
      y = found; // point dans l'air (yy), juste sous le plafond : floorBelow exige de partir d'un point aérien
      // (s'il partait de la roche à yy+0,05, il rendrait y et le garde « sol à 0 » tuerait la marche)
    }
    const floorY = floorBelow(cave.grid, x, y, z);
    if (y - floorY < 0.3) break;
    pts.push(x, y, z, floorY);
  }
  if (pts.length < 10 * 4) return null;
  spacing.add(x0, z0, false);
  return {
    id: index, born, end: born + -DRAPERY_FEED * Math.log(1 - rng()),
    v: 0.02 + 0.08 * rng(), thick: 5 + 25 * rng(), pts: new Float32Array(pts),
  };
}
