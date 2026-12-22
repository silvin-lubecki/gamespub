// KAR-02 (DESIGN §3.2, §6) : géométries three.js à partir des tableaux typés du moteur. Aucune allocation dans la boucle :
// tout est construit une fois par grotte. KAR-03 : attribut `humide` (§6.3, D-KAR-8) et quads des gours (§6.4). `position`/`normal`/`uv` sont les attributs standards de three.js.
import * as THREE from '../vendor/three/three.module.min.js';

const attr = (array, size, normalized = false) => new THREE.BufferAttribute(array, size, normalized);

export const HUMIDITY = Object.freeze({ haloRadius: 1, streakRadius: 0.35, streakLength: 2, gourHeight: 0.3, gourMargin: 2 });

/**
 * Humidité cuite par sommet (DESIGN §6.3, D-KAR-8), ∈ [0 ; 1] → uint8 : max de l'attribut `fissure` du plafond, du halo (rayon
 * 1 m) et de la traînée (2 m sous le point, 0,35 m de large) de chaque point de goutte vivant, et du voisinage des gours
 * (`y < niveau + 0,3 m` à moins de 2 m du plan d'eau). `points` : Float32Array (x, y, z par point) ; par défaut les candidats de
 * plafond de la grotte (les points vivants du moteur de croissance arrivent avec KAR-04/05). Le fbm des flaques est ajouté dans le shader.
 * Retourne un Uint8Array (ne modifie pas `cave`).
 */
export function bakeHumidity(cave, points = cave.ceiling, { haloRadius = HUMIDITY.haloRadius, streakRadius = HUMIDITY.streakRadius, streakLength = HUMIDITY.streakLength, gourHeight = HUMIDITY.gourHeight, gourMargin = HUMIDITY.gourMargin } = {}) {
  const { positions, count } = cave.mesh;
  const { normals, fissure } = cave.attrs;
  const out = new Uint8Array(count);
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    let wet = baseHumidity(cave, v, x, y, z, { gourHeight, gourMargin });
    for (let p = 0; p < points.length; p += 3) wet = Math.max(wet, pointHalo(x, y, z, points[p], points[p + 1], points[p + 2], { haloRadius, streakRadius, streakLength }));
    out[v] = toByte(wet);
  }
  return out;
}

const toByte = (wet) => Math.round(255 * Math.min(1, Math.max(0, wet)));

/** Halo d'un point de percolation (§6.3) sur le sommet (x, y, z) : auréole sphérique 1 − d / rayon (1 m) et traînée sous le point
 * (0,35 m de large, 2 m de haut, 0,6 × …). 0 hors de portée. Pur : partagé par `bakeHumidity` et l'humidité incrémentale. */
export function pointHalo(x, y, z, px, py, pz, { haloRadius = HUMIDITY.haloRadius, streakRadius = HUMIDITY.streakRadius, streakLength = HUMIDITY.streakLength } = {}) {
  const dx = x - px, dy = y - py, dz = z - pz;
  let wet = 0;
  const flat = Math.hypot(dx, dz);
  if (y <= py + 0.05 && flat < streakRadius && -dy < streakLength) wet = 0.6 * (1 - flat / streakRadius) * (1 + dy / streakLength);
  const d = Math.hypot(dx, dy, dz);
  if (d < haloRadius) wet = Math.max(wet, 1 - d / haloRadius);
  return wet;
}

/** Humidité sans les points de percolation : fissure du plafond (la normale pointe vers le bas) et voisinage des gours. */
function baseHumidity(cave, v, x, y, z, { gourHeight, gourMargin }) {
  const { normals, fissure } = cave.attrs;
  let wet = normals[v * 3 + 1] < -0.3 * 127 ? fissure[v] / 255 : 0;
  for (const g of cave.skeleton.gours) wet = Math.max(wet, gourHalo(x, y, z, g, { gourHeight, gourMargin }));
  return wet;
}

function gourHalo(x, y, z, g, { gourHeight = HUMIDITY.gourHeight, gourMargin = HUMIDITY.gourMargin } = {}) {
  const edge = Math.hypot(x - g.x, z - g.z) - g.r;
  if (y < g.waterLevel + gourHeight && edge < gourMargin) return (1 - edge / gourMargin) * (1 - (y - g.waterLevel) / gourHeight);
  return 0;
}

const HUMID_CELL = 0.5; // m, case de la grille (x, z) des sommets et des points
const cellKey = (cx, cz) => (cx + 4096) * 8192 + (cz + 4096);

/**
 * Humidité incrémentale (KAR-05, §6.3) : même résultat octet pour octet que `bakeHumidity(cave, points)`, mais chaque point vivant
 * ajouté (`setPoint(i, [x, y, z])`) ou retiré (`setPoint(i, null)`) ne recalcule que les sommets à portée (grille (x, z) de 0,5 m).
 * `flush()` pousse les plages modifiées vers l'attribut `humide` du maillage de la roche (`attach(attribute)`, BufferAttribute uint8).
 */
export function createHumidity(cave, opts = {}) {
  const { haloRadius = HUMIDITY.haloRadius, streakRadius = HUMIDITY.streakRadius, streakLength = HUMIDITY.streakLength, gourHeight = HUMIDITY.gourHeight, gourMargin = HUMIDITY.gourMargin } = opts;
  const { positions, count } = cave.mesh;
  const data = new Uint8Array(count);
  const base = new Float32Array(count);
  const vertexCells = new Map();
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    base[v] = baseHumidity(cave, v, x, y, z, { gourHeight, gourMargin });
    data[v] = toByte(base[v]);
    const k = cellKey(Math.floor(x / HUMID_CELL), Math.floor(z / HUMID_CELL));
    let list = vertexCells.get(k);
    if (!list) vertexCells.set(k, list = []);
    list.push(v);
  }
  const reach = Math.ceil(Math.max(haloRadius, streakRadius) / HUMID_CELL);
  const points = []; // [x, y, z] ou null, par indice
  const pointCells = new Map();
  let attribute = null, dirtyMin = Infinity, dirtyMax = -1, version = 0;

  function refresh(x, z) { // recalcule tous les sommets des cases à portée de (x, z)
    const cx = Math.floor(x / HUMID_CELL), cz = Math.floor(z / HUMID_CELL);
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        const list = vertexCells.get(cellKey(cx + i, cz + j));
        if (!list) continue;
        for (const v of list) {
          const vx = positions[v * 3], vy = positions[v * 3 + 1], vz = positions[v * 3 + 2];
          let wet = base[v];
          const ox = Math.floor(vx / HUMID_CELL), oz = Math.floor(vz / HUMID_CELL);
          for (let a = -reach; a <= reach; a++) {
            for (let b = -reach; b <= reach; b++) {
              const cell = pointCells.get(cellKey(ox + a, oz + b));
              if (!cell) continue;
              for (const idx of cell) {
                const p = points[idx];
                wet = Math.max(wet, pointHalo(vx, vy, vz, p[0], p[1], p[2], { haloRadius, streakRadius, streakLength }));
              }
            }
          }
          const byte = toByte(wet);
          if (byte !== data[v]) { data[v] = byte; if (v < dirtyMin) dirtyMin = v; if (v > dirtyMax) dirtyMax = v; }
        }
      }
    }
  }

  function setPoint(i, p) {
    const old = points[i] ?? null;
    if (old) {
      const cell = pointCells.get(cellKey(Math.floor(old[0] / HUMID_CELL), Math.floor(old[2] / HUMID_CELL)));
      cell.delete(i);
    }
    points[i] = p ? [p[0], p[1], p[2]] : null;
    if (p) {
      const k = cellKey(Math.floor(p[0] / HUMID_CELL), Math.floor(p[2] / HUMID_CELL));
      let cell = pointCells.get(k);
      if (!cell) pointCells.set(k, cell = new Set());
      cell.add(i);
      refresh(p[0], p[2]);
    }
    if (old) refresh(old[0], old[2]);
    version += 1;
  }

  return {
    data, points, version,
    setPoint,
    /** Remplace tous les points par `list` (Float32Array x, y, z par point) — même résultat que `bakeHumidity(cave, list)`. */
    sync(list) {
      const n = Math.floor(list.length / 3);
      for (let i = 0; i < points.length; i++) if (i >= n && points[i]) setPoint(i, null);
      for (let i = 0; i < n; i++) {
        const p = points[i], x = list[i * 3], y = list[i * 3 + 1], z = list[i * 3 + 2];
        if (!p || p[0] !== x || p[1] !== y || p[2] !== z) setPoint(i, [x, y, z]);
      }
    },
    attach(attr) { attribute = attr; },
    flush() {
      if (!attribute || dirtyMax < 0) return false;
      attribute.addUpdateRange(dirtyMin, dirtyMax - dirtyMin + 1);
      attribute.needsUpdate = true;
      dirtyMin = Infinity; dirtyMax = -1;
      return true;
    },
  };
}

/**
 * BufferGeometry indexée de la roche : `position` (float32), `normal` (int8 normalisé), `ao`, `sky`, `fissure`, `humide` (uint8 normalisés).
 * `cave` : résultat de `generateCave` (`mesh.positions`, `mesh.indices`, `attrs`). Les tableaux ne sont pas copiés.
 */
export function createCaveGeometry(cave, humide = bakeHumidity(cave)) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attr(cave.mesh.positions, 3));
  geometry.setAttribute('normal', attr(cave.attrs.normals, 3, true));
  geometry.setAttribute('ao', attr(cave.attrs.ao, 1, true));
  geometry.setAttribute('sky', attr(cave.attrs.sky, 1, true));
  geometry.setAttribute('fissure', attr(cave.attrs.fissure, 1, true));
  geometry.setAttribute('humide', attr(humide, 1, true));
  geometry.setIndex(new THREE.BufferAttribute(cave.mesh.indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Quad de l'entrée (lumière du jour), dans le plan x = ouverture, orienté vers +x (vers l'intérieur de la grotte).
 * `skeleton.opening` : [O, O − w(y,z), O + w(y,z)] ; le quad est 1,3× plus large que le tube pour déborder dans la roche.
 */
export function createSkyGeometry(skeleton) {
  const [o, minus, plus] = skeleton.opening;
  const w = Math.hypot(plus.y - minus.y, plus.z - minus.z) / 2 * 1.3;
  const x = o.x + 0.05;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attr(new Float32Array([
    x, o.y - w, o.z + w, x, o.y - w, o.z - w, x, o.y + w, o.z + w, x, o.y + w, o.z - w,
  ]), 3));
  geometry.setAttribute('uv', attr(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Plans d'eau des gours (DESIGN §6.4, D-KAR-9) : un quad horizontal par gour à `y = waterLevel`, tous fusionnés en une seule
 * géométrie (un appel de dessin). `skeleton.gours` : [{ x, z, r, waterLevel }]. Le quad peut dépasser du gour : le roc du bord
 * (champ ≥ 0) est plus haut que l'eau et le masque naturellement.
 */
export function createWaterGeometry(skeleton) {
  const n = skeleton.gours.length;
  const position = new Float32Array(n * 12), normal = new Float32Array(n * 12), index = new Uint16Array(n * 6);
  skeleton.gours.forEach((g, i) => {
    const v = i * 4;
    for (const [k, [sx, sz]] of [[-1, -1], [1, -1], [-1, 1], [1, 1]].entries()) {
      position.set([g.x + sx * g.r, g.waterLevel, g.z + sz * g.r], (v + k) * 3);
      normal.set([0, 1, 0], (v + k) * 3);
    }
    index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attr(position, 3));
  geometry.setAttribute('normal', attr(normal, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Triangle plein écran de la passe de post (attribut `position` seul, jamais frustum-cullé par l'appelant). */
export function createPostGeometry() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', attr(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return geometry;
}
