// KAR-01 (DESIGN §4.2–§4.5, §5.2, H-KAR-1, H-KAR-2) : génération déterministe de la grotte, hors DOM.
// Pipeline : squelette → champ de densité sur grille (f < 0 : air, f > 0 : roche) → maillage marching cubes → attributs par sommet
// (normale, ao, sky, fissure) → candidats de plafond pour les gouttes. `carveFloor` creuse un passage dans le sol, puis on remaille.
// Unité : le mètre. Tout est pur : même graine → mêmes octets.
import { mulberry32 } from '../../common/engine/rng.js';
import { createNoise } from './noise.js';

export const CELL = 0.25; // pas de la grille (§4.3)
export const MARGIN = 5; // marge de roche autour de la boîte englobante du squelette
export const NOISE = Object.freeze({ large: 0.55, lambdaLarge: 3.5, fine: 0.18, lambdaFine: 1.1, strata: 0.12, period: 1.7 });
const UNION_K = 2; // union lisse des ellipsoïdes de la salle (§4.2)
const FLOOR_K = 1.5; // union lisse avec le sol, différence lisse avec les piliers
const BUFFER = 3; // n'évalue que les cellules à moins de R + 3 m d'un élément (§4.3)
export const GOUR_BOTTOM = -0.6; // fond d'un gour : le test §9.2 veut de l'air sous y = −0,5 m
const CANDIDATE_CELL = 1.2; // pas (m) de l'éclaircie des candidats de plafond

const range = (rng, a, b) => a + (b - a) * rng();
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
/** Minimum lisse polynomial. */
export const smin = (a, b, k) => {
  const h = clamp01(0.5 + 0.5 * (b - a) / k);
  if (h === 0) return b;
  if (h === 1) return a;
  return b + (a - b) * h - k * h * (1 - h);
};
const smax = (a, b, k) => -smin(-a, -b, k);

// ------------------------------------------------------------------ squelette (§4.2)

/** Point du segment a–b le plus proche de (x, y, z). */
function closestOnSegment(a, b, x, y, z) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const t = clamp01(((x - a.x) * abx + (y - a.y) * aby + (z - a.z) * abz) / (abx * abx + aby * aby + abz * abz));
  return [a.x + abx * t, a.y + aby * t, a.z + abz * t];
}

/** `generateSkeleton(seed)` → { room, entrance, galleries, pillars, gours, opening, roomCenter, box }. */
export function generateSkeleton(seed) {
  const rng = mulberry32(seed);
  // Salle : 2 à 3 ellipsoïdes (rayons 6–9 × 4–6 × 5–8), le premier centré sur l'origine.
  const room = [];
  for (let i = 0, n = 2 + Math.floor(rng() * 2); i < n; i++) {
    const cy = range(rng, 3, 5);
    room.push({
      c: i === 0 ? { x: 0, y: cy, z: 0 } : { x: range(rng, -3, 3), y: cy, z: range(rng, -3, 3) },
      r: { x: range(rng, 6, 9), y: range(rng, 4, 6), z: range(rng, 5, 8) },
    });
  }
  const roomCenter = { ...room[0].c };

  // Galerie d'entrée : segments de 5 à 8 m, rayon 1,4 à 1,8 m, pente ≤ 5°, de la salle vers la face −x.
  const E = { x: -room[0].r.x * 0.55, y: room[0].c.y - 0.5, z: 0 };
  const entrance = [];
  let a = E;
  let yaw = 0;
  // Trois segments tournant toujours du même côté (11–14° par segment, 35–43° au total, écart KAR-01 vs « 1 à 2 segments ») :
  // aucune ligne de vue droite ne relie la salle à l'ouverture, sinon `sky` vaudrait 1 jusque dans la salle (§9.2).
  const turn = rng() < 0.5 ? -1 : 1;
  for (let i = 0; i < 3; i++) {
    yaw += turn * range(rng, 0.2, 0.25);
    const raw = { x: -Math.cos(yaw), y: range(rng, -0.087, 0.087), z: Math.sin(yaw) };
    const len = Math.hypot(raw.x, raw.y, raw.z);
    const d = { x: raw.x / len, y: raw.y / len, z: raw.z / len };
    const L = range(rng, 5, 8);
    const b = { x: a.x + d.x * L, y: a.y + d.y * L, z: a.z + d.z * L };
    entrance.push({ a, b, r: range(rng, 1.4, 1.8), d });
    a = b;
  }
// ------------------------------------------------------------------ champ de densité (§4.3)

  // Galeries secondaires en impasse : 0 à 2, partant du cœur de la salle.
  const galleries = [];
  for (let i = 0, n = Math.floor(rng() * 3); i < n; i++) {
    let p = { ...room[0].c };
    let g = rng() * Math.PI * 2;
    for (let s = 0, m = 2 + Math.floor(rng() * 2); s < m; s++) {
      g += range(rng, -0.6, 0.6);
      const pitch = range(rng, -0.17, 0.1);
      const d = { x: Math.cos(g) * Math.cos(pitch), y: Math.sin(pitch), z: Math.sin(g) * Math.cos(pitch) };
      const L = range(rng, 4, 7);
      const b = { x: p.x + d.x * L, y: Math.max(p.y + d.y * L, 1.6), z: p.z + d.z * L };
      galleries.push({ a: p, b, r: range(rng, 2, 3.5) });
      p = b;
    }
  }

  // Piliers soustraits : 0 à 2.
  const pillars = [];
  for (let i = 0, n = Math.floor(rng() * 3); i < n; i++) {
    const x = range(rng, -0.5, 0.5) * room[0].r.x;
    const z = range(rng, -0.5, 0.5) * room[0].r.z;
    const r = range(rng, 0.6, 1.2);
    // Loin du centre (test §9.2 : air au centre) et de l'entrée.
    if (Math.hypot(x - E.x, z - E.z) < 3 + r || Math.hypot(x, z) < 4 + r) continue;
    pillars.push({ a: { x, y: -1.5, z }, b: { x, y: room[0].c.y + room[0].r.y + 2, z }, r });
  }

  // Gours : 1 à 2 vasques en lentille, fond sous le plan d'eau (−0,1 m).
  const gours = [];
  for (let i = 0, n = 1 + Math.floor(rng() * 2); i < n; i++) {
    const x = range(rng, -0.6, 0.6) * room[0].r.x;
    const z = range(rng, -0.6, 0.6) * room[0].r.z;
    if (gours.some((g) => Math.hypot(g.x - x, g.z - z) < 6) || Math.hypot(x - E.x, z - E.z) < 2.5) continue;
    gours.push({ x, z, r: range(rng, 1.5, 3), depth: -GOUR_BOTTOM, waterLevel: -0.1 });
  }

  const box = skeletonBox(room, entrance, galleries, pillars);
  // Prolongée hors de la grille : l'ouverture traverse toute la marge de roche jusqu'à la face −x, dans l'axe du dernier segment.
  const last = entrance[entrance.length - 1];
  const extra = (box.min.x - 1 - last.b.x) / last.d.x;
  entrance.push({ a: last.b, b: { x: box.min.x - 1, y: last.b.y + last.d.y * extra, z: last.b.z + last.d.z * extra }, r: last.r, d: last.d });
  // Ouverture : où l'axe du dernier segment traverse la face −x de la boîte ; trois points visés par les rayons de `sky`.
  const t = (box.min.x - last.b.x) / last.d.x;
  const O = { x: box.min.x, y: last.b.y + last.d.y * t, z: last.b.z + last.d.z * t };
  const w = 0.2 * last.r;
  const opening = [O, { x: O.x, y: O.y - w, z: O.z - w }, { x: O.x, y: O.y + w, z: O.z + w }];
  return { seed, room, entrance, galleries, pillars, gours, opening, roomCenter, box };
}

function skeletonBox(room, entrance, galleries, pillars) {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  const grow = (x, y, z, rx, ry, rz) => {
    min.x = Math.min(min.x, x - rx); min.y = Math.min(min.y, y - ry); min.z = Math.min(min.z, z - rz);
    max.x = Math.max(max.x, x + rx); max.y = Math.max(max.y, y + ry); max.z = Math.max(max.z, z + rz);
  };
  for (const e of room) grow(e.c.x, e.c.y, e.c.z, e.r.x, e.r.y, e.r.z);
  for (const s of [...entrance, ...galleries, ...pillars]) { grow(s.a.x, s.a.y, s.a.z, s.r, s.r, s.r); grow(s.b.x, s.b.y, s.b.z, s.r, s.r, s.r); }
  return { min: { x: min.x - MARGIN - 2, y: Math.min(min.y, -MARGIN), z: min.z - MARGIN }, max: { x: max.x + MARGIN, y: max.y + MARGIN, z: max.z + MARGIN } };
}

// ------------------------------------------------------------------ champ de densité (§4.3)

/** Altitude du sol : plan y = 0 + 0,25 m de sédiments (fbm2), abaissé en lentille sous les gours. */
export function floorHeight(skel, noise, x, z) {
  let h = 0.25 * noise.fbm2(x / 4, z / 4, 2);
  for (const g of skel.gours) {
    const q = Math.hypot(x - g.x, z - g.z) / g.r;
    if (q < 1) h = Math.min(h, -g.depth * (1 - q * q));
  }
  return h;
}

/** Champ f(p) : négatif dans l'air, positif dans la roche. */
export function fieldAt(skel, noise, x, y, z) {
  let air = Infinity;
  for (const e of skel.room) {
    const m = (e.r.x + e.r.y + e.r.z) / 3;
    air = smin(air, (Math.hypot((x - e.c.x) / e.r.x, (y - e.c.y) / e.r.y, (z - e.c.z) / e.r.z) - 1) * m, UNION_K);
  }
  for (const s of [...skel.entrance, ...skel.galleries]) {
    const c = closestOnSegment(s.a, s.b, x, y, z);
    air = smin(air, Math.hypot(x - c[0], y - c[1], z - c[2]) - s.r, FLOOR_K);
  }
  const floor = floorHeight(skel, noise, x, z);
  air = smax(air, floor - y, FLOOR_K); // l'air existe qu'au-dessus du sol
  for (const p of skel.pillars) {
    const c = closestOnSegment(p.a, p.b, x, y, z);
    air = smax(air, Math.hypot(x - c[0], y - c[1], z - c[2]) - p.r, FLOOR_K);
  }
  // Relief ; il s'atténue près du sol (sédiments lisses) pour garantir la roche sous y = −0,5 m hors gours.
  const fade = clamp01((y - floor) / 1.5);
  const relief = NOISE.large * noise.fbm3(x / NOISE.lambdaLarge, y / NOISE.lambdaLarge, z / NOISE.lambdaLarge, 3)
    + NOISE.fine * noise.fbm3(x / NOISE.lambdaFine, y / NOISE.lambdaFine, z / NOISE.lambdaFine, 2);
  const strata = NOISE.strata * Math.sin((2 * Math.PI * (y + 0.6 * noise.fbm3(x / 5, y / 5, z / 5, 2))) / NOISE.period);
  return air + fade * relief + strata;
}

/** Grille (boîte + 5 m, pas 0,25 m, Float32Array) : `data[i + nx * (j + ny * k)]` ; hors tampon → +1 (roche). */
export function computeGrid(skel, noise) {
  const origin = { x: Math.floor(skel.box.min.x / CELL) * CELL, y: Math.floor(skel.box.min.y / CELL) * CELL, z: Math.floor(skel.box.min.z / CELL) * CELL };
  const nx = Math.ceil((skel.box.max.x - origin.x) / CELL) + 1;
  const ny = Math.ceil((skel.box.max.y - origin.y) / CELL) + 1;
  const nz = Math.ceil((skel.box.max.z - origin.z) / CELL) + 1;
  const data = new Float32Array(nx * ny * nz).fill(1);
  const mask = new Uint8Array(nx * ny * nz);
  const near = (x, y, z, r) => {
    const i0 = Math.max(0, Math.floor((x - r - origin.x) / CELL)), i1 = Math.min(nx - 1, Math.ceil((x + r - origin.x) / CELL));
    const j0 = Math.max(0, Math.floor((y - r - origin.y) / CELL)), j1 = Math.min(ny - 1, Math.ceil((y + r - origin.y) / CELL));
    const k0 = Math.max(0, Math.floor((z - r - origin.z) / CELL)), k1 = Math.min(nz - 1, Math.ceil((z + r - origin.z) / CELL));
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) mask[i + nx * (j + ny * k)] = 1;
  };
  // Salle : ellipsoïde grossi de BUFFER (moins de cellules évaluées qu'une sphère englobante).
  for (const e of skel.room) {
    const rx = e.r.x + BUFFER, ry = e.r.y + BUFFER, rz = e.r.z + BUFFER;
    const i0 = Math.max(0, Math.floor((e.c.x - rx - origin.x) / CELL)), i1 = Math.min(nx - 1, Math.ceil((e.c.x + rx - origin.x) / CELL));
    const j0 = Math.max(0, Math.floor((e.c.y - ry - origin.y) / CELL)), j1 = Math.min(ny - 1, Math.ceil((e.c.y + ry - origin.y) / CELL));
    const k0 = Math.max(0, Math.floor((e.c.z - rz - origin.z) / CELL)), k1 = Math.min(nz - 1, Math.ceil((e.c.z + rz - origin.z) / CELL));
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = (origin.x + i * CELL - e.c.x) / rx, dy = (origin.y + j * CELL - e.c.y) / ry, dz = (origin.z + k * CELL - e.c.z) / rz;
      if (dx * dx + dy * dy + dz * dz <= 1) mask[i + nx * (j + ny * k)] = 1;
    }
  }
  for (const s of [...skel.entrance, ...skel.galleries, ...skel.pillars]) {
    const r = s.r + BUFFER;
    const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y, s.b.z - s.a.z);
    const steps = Math.max(1, Math.ceil(L / r));
    for (let t = 0; t <= steps; t++) near(s.a.x + (s.b.x - s.a.x) * t / steps, s.a.y + (s.b.y - s.a.y) * t / steps, s.a.z + (s.b.z - s.a.z) * t / steps, r);
  }
  let evaluated = 0;
  for (let k = 0; k < nz; k++) {
    const z = origin.z + k * CELL;
    for (let j = 0; j < ny; j++) {
      const y = origin.y + j * CELL, row = nx * (j + ny * k);
      for (let i = 0; i < nx; i++) {
        if (!mask[row + i]) continue;
        data[row + i] = fieldAt(skel, noise, origin.x + i * CELL, y, z);
        evaluated++;
      }
    }
  }
  return { data, nx, ny, nz, cell: CELL, origin, evaluated };
}

/** Échantillonneur trilinéaire du champ ; hors grille → +1 (roche). */
export function sampleField(grid, x, y, z) {
  const { nx, ny, nz, cell, origin, data } = grid;
  const gx = (x - origin.x) / cell, gy = (y - origin.y) / cell, gz = (z - origin.z) / cell;
  let i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
  const tx = gx - i, ty = gy - j, tz = gz - k;
  if (i < 0) { i = 0; } else if (i > nx - 2) { i = nx - 2; }
  if (j < 0) { j = 0; } else if (j > ny - 2) { j = ny - 2; }
  if (k < 0) { k = 0; } else if (k > nz - 2) { k = nz - 2; }
  // Hors grille : le bord vaut +1 dans une bande fantôme d'une cellule.
  const outside = x < origin.x - cell || y < origin.y - cell || z < origin.z - cell || x > origin.x + (nx - 1) * cell + cell || y > origin.y + (ny - 1) * cell + cell || z > origin.z + (nz - 1) * cell + cell;
  if (outside) return 1;
  const s = nx, q = nx * ny, b = i + s * j + q * k;
  const d0 = data[b], d1 = data[b + 1], ds = data[b + s], ds1 = data[b + s + 1];
  const dq = data[b + q], dq1 = data[b + q + 1], dqs = data[b + q + s], dqs1 = data[b + q + s + 1];
  const c00 = d0 + (d1 - d0) * tx, c10 = ds + (ds1 - ds) * tx;
  const c01 = dq + (dq1 - dq) * tx, c11 = dqs + (dqs1 - dqs) * tx;
  const c0 = c00 + (c10 - c00) * ty, c1 = c01 + (c11 - c01) * ty;
  return c0 + (c1 - c0) * tz;
}

// ------------------------------------------------------------------ marching cubes (§4.4)

// Coin b = x + 2y + 4z ; faces = cycle de 4 coins (l'arête entre deux coins consécutifs est portée par l'axe qui change).
const FACES = [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]];
const CORNER = Array.from({ length: 8 }, (_, b) => [b & 1, (b >> 1) & 1, (b >> 2) & 1]);
const AXIS_DELTA = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** `marchingCubes(grid)` → { positions: Float32Array, indices: Uint32Array, count, triangles } ; triangles orientés vers l'air. */
export function marchingCubes(grid) {
  const { nx, ny, nz, cell, origin, data } = grid;
  const s = nx, q = nx * ny;
  const vertexOf = new Int32Array(3 * nx * ny * nz).fill(-1);
  const positions = [], indices = [];
  const c = new Float64Array(8);
  // Point sur l'arête partant du nœud (i, j, k) le long de l'axe.
  const edgePoint = (axis, i, j, k) => {
    const idx = i + s * j + q * k;
    const key = axis * nx * ny * nz + idx;
    let v = vertexOf[key];
    if (v >= 0) return v;
    const d = AXIS_DELTA[axis];
    const fa = data[idx], fb = data[idx + d[0] + s * d[1] + q * d[2]];
    const t = fa / (fa - fb);
    v = positions.length / 3;
    positions.push(origin.x + (i + d[0] * t) * cell, origin.y + (j + d[1] * t) * cell, origin.z + (k + d[2] * t) * cell);
    vertexOf[key] = v;
    return v;
  };

  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const idx = i + s * j + q * k;
        let inside = 0;
        for (let b = 0; b < 8; b++) {
          const v = data[idx + (b & 1) + s * ((b >> 1) & 1) + q * ((b >> 2) & 1)];
          c[b] = v;
          if (v < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        // Arêtes coupées par face (2 ou 4), appariées ; chaque point reçoit exactement deux voisins → boucles fermées.
        // Une arête du cube (coin + axe) partagée par deux faces → même objet.
        const edges = new Map();
        const edgeOn = (axis, corner) => {
          const key = corner * 3 + axis;
          let e = edges.get(key);
          if (!e) edges.set(key, (e = { axis, corner }));
          return e;
        };
        const neighbours = new Map();
        const link = (e1, e2) => {
          if (!neighbours.has(e1)) neighbours.set(e1, []);
          if (!neighbours.has(e2)) neighbours.set(e2, []);
          neighbours.get(e1).push(e2);
          neighbours.get(e2).push(e1);
        };
        for (const face of FACES) {
          const cut = [];
          for (let e = 0; e < 4; e++) {
            const a = face[e], b = face[(e + 1) % 4];
            if ((c[a] < 0) === (c[b] < 0)) continue;
            const axis = (a ^ b) === 1 ? 0 : (a ^ b) === 2 ? 1 : 2;
            cut.push({ edge: edgeOn(axis, Math.min(a, b)), a, b });
          }
          if (cut.length === 2) link(cut[0].edge, cut[1].edge);
          else if (cut.length === 4) {
            const centreAir = c[face[0]] + c[face[1]] + c[face[2]] + c[face[3]] < 0;
            for (const corner of face) {
              if ((c[corner] < 0) !== centreAir) continue;
              const around = cut.filter((x) => x.a === corner || x.b === corner);
              link(around[0].edge, around[1].edge);
            }
          }
        }
        // Boucles → triangles en éventail, orientés vers l'air (−∇f) au centre du triangle.
        const done = new Set();
        for (const start of neighbours.keys()) {
          if (done.has(start)) continue;
          const loop = [start];
          done.add(start);
          let prev = null, cur = start;
          for (;;) {
            const n = neighbours.get(cur);
            const next = n[0] === prev ? n[1] : n[0];
            if (next === start || next === undefined || done.has(next)) break;
            loop.push(next); done.add(next);
            prev = cur; cur = next;
          }
          if (loop.length < 3) continue;
          const ids = loop.map((edge) => {
            const o = CORNER[edge.corner];
            return edgePoint(edge.axis, i + o[0], j + o[1], k + o[2]);
          });
          for (let t = 1; t < ids.length - 1; t++) {
            let a = ids[0], b = ids[t], d = ids[t + 1];
            if (!facesAir(positions, [a, b, d], c, origin, cell, i, j, k)) { const tmp = b; b = d; d = tmp; }
            indices.push(a, b, d);
          }
        }
      }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices), count: positions.length / 3, triangles: indices.length / 3 };
}

/** Le triangle (a, b, d) est-il orienté vers l'air ? Normale géométrique · (−∇f) > 0, ∇f par dérivée trilinéaire des coins du cube. */
function facesAir(positions, tri, c, origin, cell, i, j, k) {
  const P = (v) => [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
  const [p0, p1, p2] = tri.map(P);
  const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const w = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const cx = (p0[0] + p1[0] + p2[0]) / 3, cy = (p0[1] + p1[1] + p2[1]) / 3, cz = (p0[2] + p1[2] + p2[2]) / 3;
  const tx = (cx - origin.x) / cell - i, ty = (cy - origin.y) / cell - j, tz = (cz - origin.z) / cell - k;
  const g = [0, 0, 0];
  for (let b = 0; b < 8; b++) {
    const o = CORNER[b];
    const weight = (o[1] ? ty : 1 - ty) * (o[2] ? tz : 1 - tz) * (o[0] ? 1 : -1);
    g[0] += c[b] * weight;
    g[1] += c[b] * ((o[0] ? tx : 1 - tx) * (o[2] ? tz : 1 - tz) * (o[1] ? 1 : -1));
    g[2] += c[b] * ((o[0] ? tx : 1 - tx) * (o[1] ? ty : 1 - ty) * (o[2] ? 1 : -1));
  }
  return n[0] * g[0] + n[1] * g[1] + n[2] * g[2] < 0;
}

/** Gradient ∇f par différences centrales aux nœuds, interpolé trilinéairement au point. */
export function fieldGradient(grid, x, y, z) {
  const { nx, ny, nz, cell, origin, data } = grid;
  const gx = (x - origin.x) / cell, gy = (y - origin.y) / cell, gz = (z - origin.z) / cell;
  const i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
  const tx = gx - i, ty = gy - j, tz = gz - k;
  const s = nx, q = nx * ny;
  const at = (ii, jj, kk) => (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz ? 1 : data[ii + s * jj + q * kk]);
  const out = [0, 0, 0];
  for (let b = 0; b < 8; b++) {
    const o = CORNER[b];
    const ii = i + o[0], jj = j + o[1], kk = k + o[2];
    const w = (o[0] ? tx : 1 - tx) * (o[1] ? ty : 1 - ty) * (o[2] ? tz : 1 - tz);
    out[0] += w * (at(ii + 1, jj, kk) - at(ii - 1, jj, kk)) / (2 * cell);
    out[1] += w * (at(ii, jj + 1, kk) - at(ii, jj - 1, kk)) / (2 * cell);
    out[2] += w * (at(ii, jj, kk + 1) - at(ii, jj, kk - 1)) / (2 * cell);
  }
  return out;
}

// ------------------------------------------------------------------ attributs (§4.4, §5.2)

/** `bakeAttributes(grid, mesh, skel, noise)` → { normals: Int8Array (×3, ±127), ao, sky, fissure: Uint8Array (0–255 ↔ 0–1) }. */
export function bakeAttributes(grid, mesh, skel, noise) {
  const { positions, count } = mesh;
  const normals = new Int8Array(count * 3);
  const ao = new Uint8Array(count), sky = new Uint8Array(count), fissure = new Uint8Array(count);
  const targets = skel.opening;
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    const g = fieldGradient(grid, x, y, z);
    const len = Math.hypot(g[0], g[1], g[2]) || 1;
    const nx = -g[0] / len, ny = -g[1] / len, nz = -g[2] / len;
    normals[v * 3] = Math.round(nx * 127);
    normals[v * 3 + 1] = Math.round(ny * 127);
    normals[v * 3 + 2] = Math.round(nz * 127);
    // AO : ouverture le long de la normale à 0,5 / 1 / 2 m, dans [0,25 ; 1].
    let open = 0;
    for (const d of [0.5, 1, 2]) open += clamp01(-sampleField(grid, x + nx * d, y + ny * d, z + nz * d) / d);
    ao[v] = Math.round(255 * (0.25 + 0.75 * open / 3));
    // Sky : trois rayons sphere-tracés vers l'ouverture d'entrée.
    let visible = 0;
    for (const T of targets) {
      let px = x + nx * 0.1, py = y + ny * 0.1, pz = z + nz * 0.1;
      for (let steps = 0; steps < 300; steps++) {
        const dx = T.x - px, dy = T.y - py, dz = T.z - pz;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 0.6) { visible++; break; }
        const step = Math.min(dist, Math.max(0.1, -sampleField(grid, px, py, pz)));
        px += dx / dist * step; py += dy / dist * step; pz += dz / dist * step;
        if (sampleField(grid, px, py, pz) >= 0) break;
      }
    }
    sky[v] = Math.round(255 * visible / targets.length);
    fissure[v] = Math.round(255 * Math.pow(1 - Math.abs(noise.fbm3(x / 2.5, y / 2.5, z / 2.5, 3)), 8));
  }
  return { normals, ao, sky, fissure };
}

/** Altitude du sol sous un point : on descend la grille par pas de 0,1 m jusqu'à f ≥ 0 (borné à −1,5 m). */
export function floorBelow(grid, x, y, z, step = 0.1) {
  let h = y;
  while (h > -1.5 && sampleField(grid, x, h, z) < 0) h -= step;
  return Math.max(h, -1.5);
}

/** `findCeilingCandidates(grid, mesh, normals, skel)` → Float32Array (x, y, z par candidat) : plafond de la salle, ≥ 1,5 m de vide, un par cellule. */
export function findCeilingCandidates(grid, mesh, normals, skel) {
  const { positions, count } = mesh;
  const taken = new Set();
  const out = [];
  for (let v = 0; v < count; v++) {
    if (normals[v * 3 + 1] > -0.5 * 127) continue;
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    if (!skel.room.some((e) => Math.hypot((x - e.c.x) / e.r.x, (y - e.c.y) / e.r.y, (z - e.c.z) / e.r.z) < 1.25)) continue;
    const key = `${Math.floor(x / CANDIDATE_CELL)},${Math.floor(z / CANDIDATE_CELL)}`;
    if (taken.has(key)) continue;
    if (y - floorBelow(grid, x, y, z) < 1.5) continue;
    taken.add(key);
    out.push(x, y, z);
  }
  return new Float32Array(out);
}

// ------------------------------------------------------------------ carve (§5.12)

/** Indice de la cellule contenant le point (−1 si hors grille). */
export function cellOf(grid, p) {
  const i = Math.floor((p.x - grid.origin.x) / grid.cell), j = Math.floor((p.y - grid.origin.y) / grid.cell), k = Math.floor((p.z - grid.origin.z) / grid.cell);
  if (i < 0 || j < 0 || k < 0 || i >= grid.nx || j >= grid.ny || k >= grid.nz) return -1;
  return i + grid.nx * (j + grid.ny * k);
}

/** Creuse le sol dans une bande rectangulaire (profondeur en m), sauf sous un piédestal ; renvoie une nouvelle grille. */
export function carveFloor(grid, band) {
  const data = grid.data.slice();
  const { nx, ny, nz, cell, origin } = grid;
  for (let k = 0; k < nz; k++) {
    const z = origin.z + k * cell;
    for (let i = 0; i < nx; i++) {
      const x = origin.x + i * cell;
      if (x < band.x0 || x > band.x1 || z < band.z0 || z > band.z1) continue;
      if ((band.pedestals ?? []).some((p) => Math.hypot(x - p.x, z - p.z) < p.r)) continue;
      for (let j = 0; j < ny; j++) {
        const y = origin.y + j * cell;
        if (y < -band.depth || y > 0.75) continue;
        const idx = i + nx * (j + ny * k);
        data[idx] = Math.min(data[idx], -band.depth - y);
      }
    }
  }
  return { ...grid, data };
}

/** Masque (Uint8Array) de l'air connexe à `from` (6-connexité) ; `from` hors grille ou dans la roche → tout zéro. */
export function reachableAir(grid, from) {
  const { nx, ny, nz, data } = grid;
  const total = nx * ny * nz;
  const seen = new Uint8Array(total);
  const start = cellOf(grid, from);
  if (start < 0 || data[start] >= 0) return seen;
  const queue = new Int32Array(total);
  let head = 0, tail = 0;
  queue[tail++] = start;
  seen[start] = 1;
  const s = nx, q = nx * ny;
  while (head < tail) {
    const idx = queue[head++];
    const i = idx % s, j = Math.floor(idx / s) % ny;
    const next = [i > 0 ? idx - 1 : -1, i < nx - 1 ? idx + 1 : -1, j > 0 ? idx - s : -1, j < ny - 1 ? idx + s : -1, idx - q >= 0 ? idx - q : -1, idx + q < total ? idx + q : -1];
    for (const n of next) {
      if (n < 0 || seen[n] || data[n] >= 0) continue;
      seen[n] = 1;
      queue[tail++] = n;
    }
  }
  return seen;
}

// ------------------------------------------------------------------ pipeline

/** `generateCave(seed, { onProgress })` → { seed, skeleton, noise, grid, mesh, attrs, ceiling, stats } (`noise` : cache pour `remesh`). */
export function generateCave(seed, { onProgress = () => {} } = {}) {
  const t0 = Date.now();
  const noise = createNoise(seed);
  const skeleton = generateSkeleton(seed);
  onProgress(0.05, 'squelette');
  const grid = computeGrid(skeleton, noise);
  onProgress(0.35, 'champ');
  const mesh = marchingCubes(grid);
  onProgress(0.55, 'maillage');
  const attrs = bakeAttributes(grid, mesh, skeleton, noise);
  onProgress(0.9, 'attributs');
  const ceiling = findCeilingCandidates(grid, mesh, attrs.normals, skeleton);
  const stats = { ms: Date.now() - t0, triangles: mesh.triangles, vertices: mesh.count, evaluated: grid.evaluated, candidates: ceiling.length / 3, cells: grid.nx * grid.ny * grid.nz };
  onProgress(1, 'prêt');
  return { seed, skeleton, noise, grid, mesh, attrs, ceiling, stats };
}

/** Remaille une grille (après carve) en réutilisant squelette et bruit ; `cache` : { skeleton, noise } de la grotte d'origine. */
export function remesh(grid, cache) {
  const mesh = marchingCubes(grid);
  const attrs = bakeAttributes(grid, mesh, cache.skeleton, cache.noise);
  return { grid, mesh, attrs, stats: { triangles: mesh.triangles, vertices: mesh.count } };
}
