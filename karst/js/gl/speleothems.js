// KAR-05 (DESIGN §6.1–§6.3, §6.5, §7.6) : spéléothèmes — stalactites, stalagmites, colonnes et draperies dans une seule BufferGeometry
// (un appel de dessin, ombres comprises) : région statique (fossiles au LOD 0, reconstruite rarement) et région dynamique (vivants,
// remaillés en place par une file budgétée de 1,5 ms par frame). Les builders purs écrivent des anneaux datés (année de formation par
// sommet, §6.2) ; le LOD (4 niveaux) suit la taille écran avec hystérésis et se répartit sous un budget de triangles par intérêt.
// Pur : `fitBudget`, `lodForPixels`, `stalactiteRings`, `stalagmiteRings`, `buildObject`, `countObject`, `pickSpeleothem`.
import * as THREE from '../vendor/three/three.module.min.js';
import { profileRadius, draperyThickness, R_TIP, RING_HEIGHT, HIST_STEP } from '../engine/growth.js';
import { SPELEOTHEM_VERTEX, SPELEOTHEM_FRAGMENT, speleothemUniforms, SHARED_WITH_CAVE } from './shaders/speleothem.js';

export const LOD_LEVELS = Object.freeze([
  Object.freeze({ rings: 6, sectors: 6 }), Object.freeze({ rings: 10, sectors: 8 }),
  Object.freeze({ rings: 18, sectors: 12 }), Object.freeze({ rings: 32, sectors: 16 }),
]);
export const LOD_PIXELS = Object.freeze([0, 60, 160, 400]); // taille écran minimale (px) de chaque niveau
export const LIVING_TRIANGLE_BUDGET = 150_000; // §7.6 : ≤ 150 000 triangles pour les objets remaillés
export const REMESH_BUDGET_MS = 1.5; // §7.6 : ≤ 1,5 ms par frame consacrée au remaillage
export const FISTULEUSE_RATIO = 0.05; // rayon de base / L : tube creux (même critère que `describe`)
export const FOSSIL_WET = 0.43; // rugosité 0,35 pour un fossile (mix(0,5, 0,15, humide))
const DYNAMIC_VERTICES = 98_304; // région dynamique : 96 Ki sommets (≈ 4,3 Mo), 150 000 triangles max
const DYNAMIC_INDICES = 458_752;
const ABSORB_DEAD = 150; // fossiles entassés dans la région dynamique avant absorption dans la région statique
const SCRATCH_VERTICES = 4096;
const LOBE_AMPLITUDE = 0.1; // 6 lobes : ±10 % de rayon sur le flanc (§6.5)

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const phaseOf = (obj) => ((obj.id * 0.6180339887) % 1) * Math.PI * 2;

// ------------------------------------------------------------------ profils purs (anneaux datés)

/** Année à laquelle une stalactite mesurait `length` (mm) : `hist` échantillonne L tous les 100 ans depuis la naissance (§5.4). */
export function histYear(p, length, year) {
  const h = p.hist, n = p.histCount;
  if (!(length > 0) || n === 0) return p.born;
  if (length > h[n - 1]) return year;
  let k = 1;
  while (k < n && h[k] < length) k++;
  const l0 = h[k - 1], l1 = h[k];
  return p.born + (k - 1 + (l1 > l0 ? (length - l0) / (l1 - l0) : 0)) * HIST_STEP;
}

/**
 * Anneaux d'une stalactite au LOD donné, de la pointe (bas) vers le plafond : { y, r (mm), year, arc (cm depuis la pointe), lobeW }.
 * Profil `profileRadius` (z^(4/3) × renflement β), répartition des anneaux en t^1,3 (dense près de la pointe), date par `histYear`.
 */
export function stalactiteRings(p, lod, year) {
  const L = p.L, n = lod.rings, out = [];
  let arc = 0, prevY = p.y - L / 1000, prevR = null;
  for (let i = 0; i <= n; i++) {
    const z = L * Math.pow(i / n, 1.3);
    const r = profileRadius(z, L, p.Vf, p.beta);
    const y = p.y - (L - z) / 1000 + (i === n ? 0.02 : 0); // anneau de base enfoncé de 2 cm dans la roche
    if (prevR !== null) arc += Math.hypot(r - prevR, (y - prevY) * 1000) / 10;
    out.push({ y, r, year: histYear(p, L - z, year), arc, lobeW: smooth(0.15 * L, 0.4 * L, z) * (1 - smooth(0.85 * L, L, z)) });
    prevY = y; prevR = r;
  }
  return out;
}

/**
 * Anneaux d'une stalagmite au LOD donné, du sol (socle évasé) vers le sommet : rayon interpolé des anneaux du moteur (tous les 2 mm,
 * dixièmes de mm, §5.6), date estimée par la part de volume (Σ r²·2 mm) sous la hauteur. { y, r (mm), year, arc, lobeW }.
 */
export function stalagmiteRings(p, lod, year) {
  const H = p.H, rc = p.ringCount;
  if (!(H > 0) || rc === 0) return [];
  const n = lod.rings;
  const end = p.columnYear >= 0 ? p.columnYear : p.dried >= 0 ? p.dried : year;
  const cum = new Float64Array(rc + 1);
  for (let k = 0; k < rc; k++) cum[k + 1] = cum[k] + (p.rings[k] / 10) ** 2;
  const radiusAt = (h) => {
    const k = Math.min(Math.max(h / RING_HEIGHT - 1, 0), rc - 1);
    const k0 = Math.floor(k), k1 = Math.min(rc - 1, k0 + 1);
    return (p.rings[k0] + (p.rings[k1] - p.rings[k0]) * (k - k0)) / 10;
  };
  const out = [];
  const push = (h, r, yr, lobeW) => {
    const y = p.floorY + h / 1000 - (h === 0 ? 0.01 : 0);
    if (out.length) arc += Math.hypot(r - out[out.length - 1].r, (y - out[out.length - 1].y) * 1000) / 10;
    out.push({ y, r, year: yr, arc, lobeW });
  };
  let arc = 0;
  push(0, radiusAt(RING_HEIGHT) * 1.5 + 2, p.born, 0); // socle (§6.5)
  for (let i = 0; i <= n; i++) {
    const h = i === n ? H : RING_HEIGHT + (H - RING_HEIGHT) * i / n;
    const r = i === n ? Math.max(radiusAt(Math.max(0, H - RING_HEIGHT)) * 0.7, 1) : radiusAt(h);
    const k = Math.min(rc, Math.round(h / RING_HEIGHT));
    push(h, r, p.born + (cum[rc] > 0 ? cum[k] / cum[rc] : h / H) * (end - p.born), smooth(0.05 * H, 0.2 * H, h) * (1 - smooth(0.8 * H, H, h)));
  }
  return out;
}

/** Rangées d'une draperie (nombre de subdivisions verticales) pour un LOD. */
export const draperyRows = (lod) => Math.max(1, lod.rings >> 2);

/** Comptes exacts d'un objet au LOD donné : { v, i } (sommets, indices). Zéro pour un objet sans volume. */
export function countObject(kind, obj, lod) {
  const S = lod.sectors, R = lod.rings;
  if (kind === 'drapery') {
    const n = Math.floor(obj.pts.length / 4), rows = draperyRows(lod);
    if (n < 2 || !(obj.h > 0)) return { v: 0, i: 0 };
    return { v: n * (rows + 1) * 2, i: (n - 1) * rows * 12 };
  }
  let v = 0, i = 0;
  const tube = (rings, capBottom, capTop) => { v += rings * S + (capBottom ? 1 : 0) + (capTop ? 1 : 0); i += (rings - 1) * S * 6 + (capBottom ? S * 3 : 0) + (capTop ? S * 3 : 0); };
  if (obj.L > 0 && obj.histCount > 0) tube(R + 1, true, false);
  if (obj.H > 0 && obj.ringCount > 0) tube(R + 2, false, true);
  return { v, i };
}

/** Triangles d'un objet au LOD donné (coût pour `fitBudget`). */
export const triangleCost = (kind, obj, lod) => countObject(kind, obj, lod).i / 3;

// ------------------------------------------------------------------ émission (écrivain vers des tampons)

/** Tampon de travail réutilisé par les builders (aucune allocation dans la boucle de rendu). */
export function createWriter(capacity = SCRATCH_VERTICES) {
  return {
    n: 0, ni: 0,
    position: new Float32Array(capacity * 3), normal: new Int8Array(capacity * 3), uv: new Float32Array(capacity * 2),
    naissance: new Float32Array(capacity), mat: new Float32Array(capacity * 4), fistuleuse: new Uint8Array(capacity),
    index: new Uint32Array(capacity * 8),
  };
}

function pushVertex(w, x, y, z, nx, ny, nz, u, v, age, radius, wet, m, sky, fist) {
  const i = w.n++;
  w.position[i * 3] = x; w.position[i * 3 + 1] = y; w.position[i * 3 + 2] = z;
  const nl = Math.hypot(nx, ny, nz) || 1;
  w.normal[i * 3] = Math.round((nx / nl) * 127); w.normal[i * 3 + 1] = Math.round((ny / nl) * 127); w.normal[i * 3 + 2] = Math.round((nz / nl) * 127);
  w.uv[i * 2] = u; w.uv[i * 2 + 1] = v;
  w.naissance[i] = age;
  const k = i * 4;
  w.mat[k] = radius; w.mat[k + 1] = wet; w.mat[k + 2] = m; w.mat[k + 3] = sky;
  w.fistuleuse[i] = Math.round(255 * Math.min(1, Math.max(0, fist)));
}
const tri = (w, a, b, c) => { const k = w.ni; w.index[k] = a; w.index[k + 1] = b; w.index[k + 2] = c; w.ni += 3; };

/**
 * Tube de révolution vertical : anneaux du bas vers le haut, `sectors` secteurs, 6 lobes là où `lobeW` > 0, caches en bas/pointe et
 * en haut/sommet en option. Normales par différence finie du profil (tangente (dr, dy) → normale (dy, −dr)). Attributs §6.2 :
 * `naissance` = année de l'anneau − naissance, `mat` = (rayon mm, humide, climat m, ciel), `fistuleuse` = pointe creuse.
 */
function emitTube(w, rings, sectors, x, z, { born, capBottom, capTop, phase, fist, wet, sky, mAt }) {
  const base = w.n, n = rings.length, off = capBottom ? 1 : 0;
  if (capBottom) {
    const r0 = rings[0];
    pushVertex(w, x, r0.y - r0.r / 1000, z, 0, -1, 0, 0.5, r0.arc / 10, r0.year - born, r0.r, wet, mAt(r0.year), sky, fist ? 1 : 0);
  }
  for (let i = 0; i < n; i++) {
    const rg = rings[i], prev = rings[Math.max(0, i - 1)], next = rings[Math.min(n - 1, i + 1)];
    const dr = next.r - prev.r, dy = (next.y - prev.y) * 1000;
    const nl = Math.hypot(dy, dr) || 1;
    const nry = dy / nl, nny = -dr / nl;
    const m = mAt(rg.year), fistW = fist ? Math.max(0, 1 - rg.arc / 1.5) : 0;
    for (let s = 0; s < sectors; s++) {
      const a = (s / sectors) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const r = (rg.r * (1 + LOBE_AMPLITUDE * rg.lobeW * Math.cos(6 * a + phase))) / 1000;
      pushVertex(w, x + c * r, rg.y, z + sn * r, c * nry, nny, sn * nry, s / sectors, rg.arc / 10, rg.year - born, rg.r, wet, m, sky, fistW);
    }
  }
  if (capTop) {
    const rn = rings[n - 1];
    pushVertex(w, x, rn.y + rn.r / 1000, z, 0, 1, 0, 0.5, rn.arc / 10, rn.year - born, rn.r, wet, mAt(rn.year), sky, 0);
  }
  for (let i = 0; i < n - 1; i++) {
    for (let s = 0; s < sectors; s++) {
      const a = base + off + i * sectors + s, b = base + off + i * sectors + (s + 1) % sectors;
      tri(w, a, a + sectors, b); tri(w, b, a + sectors, b + sectors);
    }
  }
  if (capBottom) for (let s = 0; s < sectors; s++) tri(w, base, base + 1 + s, base + 1 + (s + 1) % sectors);
  if (capTop) {
    const c = base + off + n * sectors, r0 = base + off + (n - 1) * sectors;
    for (let s = 0; s < sectors; s++) tri(w, c, r0 + (s + 1) % sectors, r0 + s);
  }
}

/**
 * Draperie (§5.5, §6.5) : ruban le long de la crête (pts : cx, cy, cz, floorY × n), `rows` rangées vers le bas, bord inférieur ondulant,
 * épaisseur `thick` en haut → 0 en bas, deux faces (normales opposées). Dates interpolées de la crête (naissance) au bord (dernière année).
 */
function emitRibbon(w, d, rows, year, { wet, sky, mAt, phase }) {
  const pts = d.pts, n = Math.floor(pts.length / 4), h = d.h;
  if (n < 2 || !(h > 0)) return;
  const base = w.n;
  const end = Math.min(year, d.end);
  let arc = 0;
  for (let j = 0; j < n; j++) {
    const cx = pts[j * 4], cy = pts[j * 4 + 1], cz = pts[j * 4 + 2];
    const jp = Math.max(0, j - 1), jn = Math.min(n - 1, j + 1);
    let tx = pts[jn * 4] - pts[jp * 4], tz = pts[jn * 4 + 2] - pts[jp * 4];
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const nx = -tz, nz = tx;
    if (j > 0) arc += Math.hypot(cx - pts[(j - 1) * 4], cz - pts[(j - 1) * 4 + 2]) * 100;
    const wave = 1 + 0.1 * Math.sin(j * 1.9 + phase) + 0.06 * Math.sin(j * 4.7 + 2 * phase);
    for (let i = 0; i <= rows; i++) {
      const f = i / rows;
      const depth = h * f * (i === rows ? wave : 1);
      const y = cy - depth / 1000 + (i === 0 ? 0.02 : 0); // rangée de crête enfoncée de 2 cm dans la roche
      const thickMm = draperyThickness(depth, h, d.thick);
      const half = thickMm / 2000;
      const yr = d.born + (depth / h) * (end - d.born);
      for (const side of [1, -1]) {
        pushVertex(w, cx + nx * half * side, y, cz + nz * half * side, nx * side, 0, nz * side, arc / 10, depth / 10, yr - d.born, Math.max(thickMm, 0.5), wet, mAt(yr), sky, 0);
      }
    }
  }
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < rows; i++) {
      const a = base + (j * (rows + 1) + i) * 2, b = a + 2 * (rows + 1), c = a + 2, e = b + 2;
      tri(w, a, c, e); tri(w, a, e, b); // face avant
      tri(w, a + 1, e + 1, c + 1); tri(w, a + 1, b + 1, e + 1); // face arrière
    }
  }
}

/**
 * Maillage d'un objet au LOD donné dans `w` → { vCount, iCount }. `env` : { living, year, sky(obj), mAt(year), wet(obj) }.
 * Point : stalactite (toujours si L > 0) + stalagmite (si H > 0) ; draperie : ruban.
 */
export function buildObject(w, item, lod, env) {
  const obj = item.obj, v0 = w.n, i0 = w.ni;
  const living = item.living;
  const wet = living ? 1 : FOSSIL_WET;
  // Fossile : les dates se figent à sa mort (point : `dried` ; draperie : fin d'alimentation `end`).
  const year = living ? env.year : item.kind === 'drapery' ? obj.end : obj.dried >= 0 ? obj.dried : env.year;
  const phase = phaseOf(obj);
  if (item.kind === 'drapery') {
    emitRibbon(w, obj, draperyRows(lod), year, { wet, sky: env.skyAt(obj.pts[0], obj.pts[1], obj.pts[2]), mAt: env.mAt, phase });
  } else {
    if (obj.L > 0 && obj.histCount > 0) {
      const rBase = profileRadius(obj.L, obj.L, obj.Vf, 0);
      emitTube(w, stalactiteRings(obj, lod, year), lod.sectors, obj.x, obj.z, {
        born: obj.born, capBottom: true, capTop: false, phase, fist: rBase / Math.max(obj.L, 1) < FISTULEUSE_RATIO, wet, sky: env.skyAt(obj.x, obj.y, obj.z), mAt: env.mAt,
      });
    }
    if (obj.H > 0 && obj.ringCount > 0) {
      emitTube(w, stalagmiteRings(obj, lod, year), lod.sectors, obj.x, obj.z, { born: obj.born, capBottom: false, capTop: true, phase, fist: false, wet, sky: env.skyAt(obj.x, obj.floorY, obj.z), mAt: env.mAt });
    }
  }
  return { vCount: w.n - v0, iCount: w.ni - i0 };
}

// ------------------------------------------------------------------ LOD, budget, sélection

/** Niveau de LOD pour une taille écran (px) avec hystérésis de 15 % par rapport au niveau `current` (−1 : aucun). */
export function lodForPixels(px, current = -1) {
  let lod = 0;
  for (let l = 1; l < LOD_LEVELS.length; l++) if (px >= LOD_PIXELS[l]) lod = l;
  if (current >= 0 && current !== lod) {
    if (current > lod && px >= LOD_PIXELS[current] * 0.85) lod = current;
    else if (current < lod && px < LOD_PIXELS[lod] * 1.15) lod = current;
  }
  return lod;
}

/**
 * Répartit les niveaux de LOD sous `budget` triangles (greedy par intérêt, §7.6) : chaque objet part du niveau 0 s'il tient, puis
 * monte d'un cran par passe, dans l'ordre des intérêts décroissants, sans dépasser son niveau `max` (taille écran).
 * `items` : [{ interest, max, cost(lod) }] → niveaux (−1 : non dessiné).
 */
export function fitBudget(items, budget, { interest = (it) => it.interest, max = (it) => it.max, cost = (it, l) => it.cost(l) } = {}) {
  const lods = new Array(items.length).fill(-1);
  let used = 0;
  const order = items.map((_, i) => i).sort((a, b) => interest(items[b]) - interest(items[a]));
  for (const i of order) {
    if (max(items[i]) < 0) continue; // hors champ : non dessiné
    const c = cost(items[i], 0);
    if (used + c <= budget) { lods[i] = 0; used += c; }
  }
  for (let progress = true; progress;) {
    progress = false;
    for (const i of order) {
      if (lods[i] < 0 || lods[i] >= max(items[i])) continue;
      const delta = cost(items[i], lods[i] + 1) - cost(items[i], lods[i]);
      if (used + delta <= budget) { used += delta; lods[i] += 1; progress = true; }
    }
  }
  return lods;
}

function rayCylinder(ox, oy, oz, dx, dy, dz, x, z, y0, y1, r) {
  const a = dx * dx + dz * dz;
  if (a < 1e-12) return null;
  const fx = ox - x, fz = oz - z;
  const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
    if (t < 0) continue;
    const y = oy + t * dy;
    if (y >= y0 && y <= y1) return t;
  }
  return null;
}

function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const fx = ox - cx, fy = oy - cy, fz = oz - cz;
  const b = 2 * (fx * dx + fy * dy + fz * dz), c = fx * fx + fy * fy + fz * fz - r * r;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / 2;
  return t >= 0 ? t : null;
}

/**
 * Spéléothème sous un rayon (clic, §7.2) : stalactites et stalagmites comme cylindres verticaux de rayon maximal, draperies comme
 * sphères le long de la crête (diamètre = hauteur du rideau). → l'objet le plus proche à moins de `maxDist` m, ou null. Pur.
 */
export function pickSpeleothem(state, origin, dir, maxDist = 30) {
  let best = null, bestT = maxDist;
  const [ox, oy, oz] = origin, [dx, dy, dz] = dir;
  for (const p of state.points) {
    if (p.L > 0) {
      const r = Math.max(profileRadius(p.L, p.L, p.Vf, p.beta), R_TIP) / 1000 + 0.01;
      const t = rayCylinder(ox, oy, oz, dx, dy, dz, p.x, p.z, p.y - p.L / 1000, p.y, r);
      if (t !== null && t < bestT) { bestT = t; best = p; }
    }
    if (p.H > 0 && p.ringCount > 0) {
      let rMax = 0;
      for (let k = 0; k < p.ringCount; k++) rMax = Math.max(rMax, p.rings[k]);
      const t = rayCylinder(ox, oy, oz, dx, dy, dz, p.x, p.z, p.floorY, p.floorY + p.H / 1000, rMax / 1000 + 0.01);
      if (t !== null && t < bestT) { bestT = t; best = p; }
    }
  }
  for (const d of state.draperies) {
    if (!(d.h > 0)) continue;
    const r = Math.max(0.05, d.h / 2000);
    for (let j = 0; j < d.pts.length; j += 4) {
      const t = raySphere(ox, oy, oz, dx, dy, dz, d.pts[j], d.pts[j + 1] - d.h / 2000, d.pts[j + 2], r);
      if (t !== null && t < bestT) { bestT = t; best = d; }
    }
  }
  return best;
}

// ------------------------------------------------------------------ échantillonnage de la roche (ciel)

/** `sky(x, y, z)` : visibilité du ciel de l'attribut `sky` au sommet de roche le plus proche (grille (x, z) de 0,5 m). Pur. */
export function createRockSampler(cave, cell = 0.5) {
  const { positions, count } = cave.mesh, sky = cave.attrs.sky;
  const cells = new Map();
  for (let v = 0; v < count; v++) {
    const k = (Math.floor(positions[v * 3] / cell) + 4096) * 8192 + Math.floor(positions[v * 3 + 2] / cell) + 4096;
    let list = cells.get(k);
    if (!list) cells.set(k, list = []);
    list.push(v);
  }
  return (x, y, z) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    let best = 1e9, v = -1;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = cells.get((cx + i + 4096) * 8192 + cz + j + 4096);
        if (!list) continue;
        for (const u of list) {
          const d = (positions[u * 3] - x) ** 2 + (positions[u * 3 + 1] - y) ** 2 + (positions[u * 3 + 2] - z) ** 2;
          if (d < best) { best = d; v = u; }
        }
      }
    }
    return v < 0 ? 0 : sky[v] / 255;
  };
}

// ------------------------------------------------------------------ maillage three.js

const LAYERS = Object.freeze([['position', 3, false], ['normal', 3, true], ['uv', 2, false], ['naissance', 1, false], ['mat', 4, false], ['fistuleuse', 1, true]]);
const livingOf = (kind, obj) => (kind === 'drapery' ? !(obj.dried || obj.stopped) : obj.dried < 0);

/**
 * `SpeleothemMesh(cave, caveUniformsMap, { humidity, now })` : maillage fusionné (statique + dynamique) et file de remaillage.
 * `update(state, camera, { budgetMs, heightPx, climate })` synchronise les objets, répartit le LOD et remaille dans le budget.
 * Aucun objet three.js ni tampon créé dans `update` : tout est alloué ici ou lors d'une reconstruction de la région statique.
 */
export class SpeleothemMesh {
  constructor(cave, caveUniformsMap, { humidity = null, now = () => performance.now() } = {}) {
    this.cave = cave;
    this.humidity = humidity;
    this.clock = now;
    this.skyAt = createRockSampler(cave);
    this.uniforms = speleothemUniforms();
    for (const k of SHARED_WITH_CAVE) this.uniforms[k] = caveUniformsMap[k];
    this.material = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SPELEOTHEM_VERTEX, fragmentShader: SPELEOTHEM_FRAGMENT, uniforms: this.uniforms });
    this.geometry = new THREE.BufferGeometry();
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.writer = createWriter();
    this.items = new Map();
    this.lastState = null; this.lastPoints = null; this.lastDraperies = null;
    this.frustum = new THREE.Frustum();
    this.view = new THREE.Matrix4();
    this.sphere = new THREE.Sphere();
    this.center = new THREE.Vector3();
    this.rel = new Uint32Array(SCRATCH_VERTICES * 8);
    this.env = { year: 0, mAt: () => 1, skyAt: this.skyAt };
    this.dynamic = [];
    this.staticV = 0; this.staticI = 0; this.dynV = 0; this.dynI = 0; this.deadDynamic = 0;
    this.forceFull = true; this.indexStale = false;
    this.lastBuildMs = 0; this.triangles = 0; this.living = 0;
    this.humidSlots = new Map(); this.humidFree = []; this.humidUsed = 0;
    this.allocate(0, DYNAMIC_VERTICES);
  }

  /** Plages de téléversement des attributs, dans l'ordre de `LAYERS`. */
  clearRanges() {
    for (const [name] of LAYERS) this.attributes[name].clearUpdateRanges();
    this.indexAttr.clearUpdateRanges();
  }

  /** (Ré)alloue les tampons : région statique de `staticCap` sommets puis région dynamique. Les anciens tampons GPU sont libérés. */
  allocate(staticCap, dynamicCap) {
    if (this.attributes) this.geometry.dispose();
    this.staticCap = staticCap;
    this.capacity = staticCap + dynamicCap;
    this.dynVertexCursor = staticCap; this.dynIndexCursor = 0;
    this.arrays = { position: new Float32Array(this.capacity * 3), normal: new Int8Array(this.capacity * 3), uv: new Float32Array(this.capacity * 2), naissance: new Float32Array(this.capacity), mat: new Float32Array(this.capacity * 4), fistuleuse: new Uint8Array(this.capacity) };
    this.index = new Uint32Array(staticCap * 8 + DYNAMIC_INDICES);
    this.attributes = {};
    for (const [name, size, normalized] of LAYERS) this.attributes[name] = new THREE.BufferAttribute(this.arrays[name], size, normalized);
    const g = this.geometry;
    for (const [name] of LAYERS) g.setAttribute(name, this.attributes[name]);
    this.indexAttr = new THREE.BufferAttribute(this.index, 1);
    g.setIndex(this.indexAttr);
    g.setDrawRange(0, 0);
  }

  /** Oublie tout (nouvel état après un saut temporel) : la région statique sera reconstruite au prochain `update`. */
  reset() {
    this.items.clear();
    this.lastState = null; this.lastPoints = null; this.lastDraperies = null;
    this.staticV = 0; this.staticI = 0; this.dynV = 0; this.dynI = 0; this.deadDynamic = 0;
    this.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
    this.forceFull = true; this.indexStale = false;
    this.triangles = 0;
    if (this.humidity) {
      for (let i = 0; i < this.humidUsed; i++) this.humidity.setPoint(i, null);
      this.humidUsed = 0; this.humidSlots.clear(); this.humidFree = [];
    }
  }

  /** Synchronise les objets de l'état (naissances, morts, saut temporel) avec les items ; absorbe les fossiles au besoin. */
  sync(state) {
    // Nouvel état (autre simulation) ou saut temporel en arrière (`jumpTo` remplace les tableaux points/draperies) : tout reconstruire.
    const fresh = state !== this.lastState || state.points !== this.lastPoints || state.draperies !== this.lastDraperies;
    if (fresh) this.reset();
    let absorb = false;
    const see = (obj, kind) => {
      let it = this.items.get(obj);
      const living = livingOf(kind, obj);
      if (!it) {
        it = { obj, kind, living, lod: -1, slot: null, dirty: true, relocate: true, static: fresh && !living, interest: 0, max: 0, builtYear: -1 };
        this.items.set(obj, it);
      } else if (it.living && !living) {
        it.living = false; it.dirty = true; it.relocate = true;
        this.deadDynamic += 1;
        absorb = absorb || this.deadDynamic >= ABSORB_DEAD;
        this.releaseHumidity(it);
      }
      return it;
    };
    for (const p of state.points) see(p, 'point');
    for (const d of state.draperies) see(d, 'drapery');
    if (fresh || absorb) {
      for (const it of this.items.values()) if (!it.living) it.static = true;
      this.rebuildStatic();
    }
    this.lastState = state; this.lastPoints = state.points; this.lastDraperies = state.draperies;
    this.living = 0;
    for (const it of this.items.values()) if (it.living) { this.living += 1; this.assignHumidity(it); }
  }

  assignHumidity(it) {
    if (!this.humidity || this.humidSlots.has(it)) return;
    const i = this.humidFree.pop() ?? this.humidUsed++;
    this.humidSlots.set(it, i);
    const o = it.obj;
    if (it.kind === 'point') this.humidity.setPoint(i, [o.x, o.y, o.z]);
    else this.humidity.setPoint(i, [o.pts[0], o.pts[1], o.pts[2]]);
  }

  releaseHumidity(it) {
    if (!this.humidity) return;
    const i = this.humidSlots.get(it);
    if (i === undefined) return;
    this.humidSlots.delete(it);
    this.humidity.setPoint(i, null);
    this.humidFree.push(i);
  }

  /** Reconstruit la région statique (fossiles, LOD 0) à taille exacte et remet la région dynamique à zéro. */
  rebuildStatic() {
    const fossils = [...this.items.values()].filter((it) => it.static);
    let v = 0, i = 0;
    for (const it of fossils) { const c = countObject(it.kind, it.obj, LOD_LEVELS[0]); v += c.v; i += c.i; }
    this.allocate(v, DYNAMIC_VERTICES);
    this.staticV = v; this.staticI = i;
    this.deadDynamic = 0;
    const w = this.writer, env = this.env;
    let cursor = 0, ic = 0;
    for (const it of fossils) {
      w.n = 0; w.ni = 0;
      const built = buildObject(w, it, LOD_LEVELS[0], env);
      this.copyIn(w, built, cursor);
      for (let k = 0; k < built.iCount; k++) this.index[ic + k] = w.index[k] + cursor;
      it.slot = { v0: cursor, vCount: built.vCount, vCap: built.vCount, i0: ic, iCount: built.iCount, iCap: built.iCount };
      it.lod = 0; it.dirty = false; it.relocate = false;
      cursor += built.vCount; ic += built.iCount;
    }
    for (const it of this.items.values()) if (!it.static) { it.slot = null; it.dirty = true; it.relocate = true; it.lod = -1; }
    this.dynV = 0; this.dynI = 0; this.dynVertexCursor = v; this.dynIndexCursor = 0;
    this.forceFull = true; this.indexStale = false;
  }

  copyIn(w, built, v0) {
    const a = this.arrays, n = built.vCount;
    a.position.set(w.position.subarray(0, n * 3), v0 * 3);
    a.normal.set(w.normal.subarray(0, n * 3), v0 * 3);
    a.uv.set(w.uv.subarray(0, n * 2), v0 * 2);
    a.naissance.set(w.naissance.subarray(0, n), v0);
    a.mat.set(w.mat.subarray(0, n * 4), v0 * 4);
    a.fistuleuse.set(w.fistuleuse.subarray(0, n), v0);
  }

  /** Tasse la région dynamique : sommets déplacés vers le bas (copyWithin sûr), index réécrits à la suite. */
  compactDynamic() {
    const slotted = [...this.items.values()].filter((it) => it.slot && !it.static).sort((a, b) => a.slot.v0 - b.slot.v0);
    const rel = this.rel, a = this.arrays;
    let vc = this.staticCap;
    const relocated = [];
    for (const it of slotted) {
      const s = it.slot, n = s.vCount;
      const dv = s.v0 - vc;
      if (dv !== 0) {
        a.position.copyWithin(vc * 3, s.v0 * 3, (s.v0 + n) * 3);
        a.normal.copyWithin(vc * 3, s.v0 * 3, (s.v0 + n) * 3);
        a.uv.copyWithin(vc * 2, s.v0 * 2, (s.v0 + n) * 2);
        a.naissance.copyWithin(vc, s.v0, s.v0 + n);
        a.mat.copyWithin(vc * 4, s.v0 * 4, (s.v0 + n) * 4);
        a.fistuleuse.copyWithin(vc, s.v0, s.v0 + n);
        s.v0Old = s.v0; s.v0 = vc;
        relocated.push(it);
      }
      vc += n;
    }
    this.dynV = vc - this.staticCap; this.dynVertexCursor = vc;
    if (relocated.length) this.indexStale = true;
    this.rebuildDynamicIndex();
  }

  /** Index dynamiques : consécutifs, relatifs aux sommets de chaque item (items entrés, sortis, déplacés ou changés de LOD). */
  rebuildDynamicIndex() {
    const items = [...this.items.values()].filter((it) => it.slot && !it.static).sort((a, b) => a.slot.i0 - b.slot.i0);
    const rel = this.rel, base = this.staticI;
    let ic = 0;
    for (const it of items) {
      const s = it.slot;
      for (let k = 0; k < s.iCount; k++) rel[k] = this.index[base + s.i0 + k] - (s.v0Old ?? s.v0);
      for (let k = 0; k < s.iCount; k++) this.index[base + ic + k] = rel[k] + s.v0;
      delete s.v0Old;
      s.i0 = ic; ic += s.iCount;
    }
    this.dynI = ic; this.dynIndexCursor = ic;
    this.indexAttr.clearUpdateRanges(); this.indexAttr.addUpdateRange(base, Math.max(ic, 1)); this.indexAttr.needsUpdate = true;
  }

  /**
   * Une frame : synchronise, choisit les LOD (taille écran, frustum, budget), remaille la file sale dans `budgetMs`.
   * `camera` : THREE.PerspectiveCamera déjà positionnée ; `heightPx` : hauteur du tampon de dessin.
   */
  update(state, camera, { budgetMs = REMESH_BUDGET_MS, heightPx = 720, climate = null } = {}) {
    const t0 = this.clock();
    this.env.year = state.year;
    this.env.mAt = climate ? (y) => climate.m(y) : () => 1;
    this.sync(state);
    const year = state.year;
    // Planges de téléversement : celles de la frame précédente ont été consommées par le rendu ; on repart de zéro
    // (une plage n'est ajoutée que pour les sommets réécrits cette frame — jamais de tampon entier par erreur).
    this.clearRanges();
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.view);
    const pxScale = heightPx * 0.5 * camera.projectionMatrix.elements[5];
    const camPos = camera.position, sphere = this.sphere, center = this.center, dynamic = this.dynamic;
    dynamic.length = 0;
    for (const it of this.items.values()) {
      if (it.static) continue;
      const o = it.obj;
      let size, cx, cy, cz;
      if (it.kind === 'drapery') {
        cx = o.pts[0]; cz = o.pts[2]; cy = o.pts[1] - o.h / 2000;
        let len = 0;
        for (let j = 4; j < o.pts.length; j += 4) len += Math.hypot(o.pts[j] - o.pts[j - 4], o.pts[j + 2] - o.pts[j - 2]);
        size = Math.max(len, o.h / 1000);
      } else {
        cx = o.x; cz = o.z; cy = (o.y - o.L / 2000 + o.floorY) / 2;
        size = Math.max(o.L, o.H) / 1000;
      }
      if (!(size > 0)) { it.lod = -1; it.max = -1; if (it.slot) { it.slot = null; this.indexStale = true; } continue; }
      center.set(cx, cy, cz);
      sphere.set(center, size * 0.6 + 0.15);
      const dist = Math.max(center.distanceTo(camPos), 0.05);
      const px = (size * pxScale) / dist;
      it.max = this.frustum.intersectsSphere(sphere) ? lodForPixels(px, it.lod) : -1;
      it.interest = it.living ? px * 2 + 40 : px;
      dynamic.push(it);
    }
    const lods = fitBudget(dynamic, LIVING_TRIANGLE_BUDGET, { max: (it) => it.max, cost: (it, l) => triangleCost(it.kind, it.obj, LOD_LEVELS[l]) });
    let indexStale = this.indexStale;
    this.indexStale = false;
    const queue = [];
    for (let k = 0; k < dynamic.length; k++) {
      const it = dynamic[k], lod = lods[k];
      if (lod !== it.lod) { it.lod = lod; it.dirty = true; it.relocate = true; }
      if (it.living && it.builtYear !== year) it.dirty = true;
      if (it.lod >= 0 && it.dirty) queue.push(it);
      if (it.lod < 0 && it.slot) { it.slot = null; indexStale = true; }
    }
    queue.sort((a, b) => b.interest - a.interest);
    const env = this.env, w = this.writer;
    let built = 0;
    for (const it of queue) {
      if (!this.forceFull && built > 0 && this.clock() - t0 > budgetMs) break;
      w.n = 0; w.ni = 0;
      const b = buildObject(w, it, LOD_LEVELS[it.lod], env);
      if (!it.slot || it.relocate) { // nouveau, changement de LOD ou objet mort : ajout en fin de région dynamique
        if (this.dynVertexCursor + b.vCount > this.capacity) this.compactDynamic();
        if (this.dynVertexCursor + b.vCount > this.capacity) { it.dirty = true; continue; }
        it.slot = { v0: this.dynVertexCursor, vCount: b.vCount, vCap: b.vCount, i0: this.dynIndexCursor, iCount: b.iCount, iCap: b.iCount };
        this.dynVertexCursor += b.vCount; this.dynIndexCursor += b.iCount;
        this.copyIn(w, b, it.slot.v0);
        for (let k = 0; k < b.iCount; k++) this.index[this.staticI + it.slot.i0 + k] = w.index[k] + it.slot.v0;
        it.relocate = false;
        indexStale = true;
      } else { // même LOD : remaillage en place, index inchangés
        this.copyIn(w, b, it.slot.v0);
      }
      for (const [name, size] of LAYERS) this.attributes[name].addUpdateRange(it.slot.v0 * size, b.vCount * size);
      it.dirty = false; it.builtYear = year;
      built += 1;
    }
    if (indexStale) this.rebuildDynamicIndex();
    for (const [name] of LAYERS) if (this.attributes[name].updateRanges.length) this.attributes[name].needsUpdate = true;
    this.dynV = this.dynVertexCursor - this.staticCap;
    this.geometry.setDrawRange(0, this.staticI + this.dynI);
    this.mesh.visible = this.staticI + this.dynI > 0;
    this.forceFull = false;
    this.lastBuildMs = this.clock() - t0;
    this.triangles = (this.staticI + this.dynI) / 3;
    if (this.humidity) this.humidity.flush();
    return { built, ms: this.lastBuildMs, triangles: this.triangles, pending: queue.length - built };
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
