// ORA-01 : catalogue des gemmes (DESIGN.md §2.2, §3.2). Sommets en demi-unités, relatifs au coin haut-gauche (x, y) de
// la boîte englobante. Une gemme posée : `{ id, o, x, y }` (H-ORA-2).
import { WIDTH, HEIGHT } from './coords.js';

/** Rotation d'un quart de tour (sens horaire, y vers le bas) dans une boîte w×h : (x, y) → (h − y, x). */
const turn = (pt, h) => (typeof pt[0] === 'number' ? [h - pt[1], pt[0]] : pt.map((p) => turn(p, h)));
const turnAll = (points, h) => points.map((p) => turn(p, h));
const key = (verts) => verts.map((p) => p.join(',')).sort().join(';');

/**
 * Les 4 rotations d'une pièce canonique (sommets, lignes, boîte w×h), dédupupliées par ensemble de sommets.
 * `o = 0` est la forme canonique.
 */
function rotations(verts, lines, w, h) {
  const seen = new Set();
  return Array.from({ length: 4 }, (_, k) => {
    let [v, l, bw, bh] = [verts, lines, w, h];
    for (let i = 0; i < k; i++) {
      [v, l] = [turnAll(v, bh), turnAll(l, bh)];
      [bw, bh] = [bh, bw];
    }
    return { verts: v, lines: l, w: bw, h: bh };
  }).filter((o) => {
    const k = key(o.verts);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const PARALLELOGRAM = rotations([[0, 0], [2, 2], [2, 6], [0, 4]], [[[0, 2], [2, 2]], [[0, 4], [2, 4]]], 2, 6);
const RIGHT_TRIANGLE = rotations([[0, 0], [4, 0], [0, 4]], [[[2, 0], [2, 2]], [[0, 2], [2, 2]]], 4, 4);
const ISOCELEES = rotations([[4, 0], [8, 4], [0, 4]], [[[4, 0], [4, 4]], [[2, 2], [6, 2]]], 8, 4);
const DIAMOND = rotations([[2, 0], [4, 2], [2, 4], [0, 2]], [[[2, 0], [2, 4]], [[0, 2], [4, 2]]], 4, 4);

/**
 * `SHAPES[id] = { orients: [{ verts, lines, w, h }] }`. Les orientations sont les rotations de la pièce, lignes visibles
 * dessus (règle a) : le miroir n'est pas atteignable. Seul le parallélogramme y est sensible (H-ORA-2) : ses rotations
 * de 180° et 270° sont son miroir, donc 2 orientations, pas 4.
 */
export const SHAPES = {
  rouge: { orients: PARALLELOGRAM.slice(0, 2) },
  jaune: { orients: RIGHT_TRIANGLE },
  bleu: { orients: ISOCELEES },
  'blanc-carre': { orients: DIAMOND },
  'blanc-triangle': { orients: ISOCELEES },
};

/** Les cinq pièces, dans l'ordre fixe du catalogue, avec leur couleur. */
export const GEMS = [
  { id: 'rouge', color: 'rouge' },
  { id: 'jaune', color: 'jaune' },
  { id: 'bleu', color: 'bleu' },
  { id: 'blanc-carre', color: 'blanc' },
  { id: 'blanc-triangle', color: 'blanc' },
];
export const GEM_IDS = GEMS.map((g) => g.id);

/** Couleur d'une gemme posée ; null si son id est inconnu. */
export const gemColor = (gem) => GEMS.find((g) => g.id === gem?.id)?.color ?? null;

/** Forme (sommets relatifs, lignes, boîte) d'une gemme posée ; null si l'orientation est inconnue. */
export function shapeOf(gem) {
  return SHAPES[gem?.id]?.orients[gem?.o] ?? null;
}

/** Sommets absolus (demi-unités) d'une gemme posée. */
export function gemVertices(gem) {
  const s = shapeOf(gem);
  return s ? s.verts.map(([X, Y]) => [X + gem.x, Y + gem.y]) : null;
}

/** Lignes de surface décoratives absolues (paires de points) ; elles ne jouent pas. */
export function gemLines(gem) {
  const s = shapeOf(gem);
  return s ? s.lines.map(([a, b]) => [[a[0] + gem.x, a[1] + gem.y], [b[0] + gem.x, b[1] + gem.y]]) : null;
}

/** Arêtes absolues (paires de sommets consécutifs, polygone fermé). */
export function gemEdges(gem) {
  const v = gemVertices(gem);
  if (!v) return null;
  return v.map((a, i) => [a, v[(i + 1) % v.length]]);
}

/** Aire signée double d'un polygone (entier exact) ; `area` en demi-unités². */
export function doubleArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return s;
}
export const area = (poly) => Math.abs(doubleArea(poly)) / 2;

/**
 * Toutes les positions élémentaires d'une pièce sur le plateau vide : `{ id, o, x, y }`, `x` et `y` pairs, boîte dans
 * le plateau (règle c).
 */
export function positions(id) {
  const out = [];
  for (const [o, s] of SHAPES[id].orients.entries()) {
    for (let y = 0; y <= HEIGHT - s.h; y += 2) {
      for (let x = 0; x <= WIDTH - s.w; x += 2) out.push({ id, o, x, y });
    }
  }
  return out;
}
