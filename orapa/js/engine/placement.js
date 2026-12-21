// ORA-01 : validation du placement et tirage aléatoire (DESIGN.md §2.3, §6).
// Règles du livret a à e, hypothèses H-ORA-4 (contacts), H-ORA-5 (gemme cachée), H-ORA-6 (`no-exit`, ORA-02).
import { shuffle } from '../../common/engine/rng.js';
import { COLS, ROWS, SIDES, entryAt, entryStart, parseCell } from './coords.js';
import { GEM_IDS, SHAPES, gemColor, gemEdges, gemVertices, positions } from './gems.js';
import { traceRay } from './rays.js';
import { ENTRIES } from './coords.js';

const isEven = (n) => Number.isInteger(n) && n % 2 === 0;
const cross = (ax, ay, bx, by) => ax * by - ay * bx;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];

/** Forme et position valides (règle b) : id connu, orientation connue, coordonnées paires. */
export const isWellFormed = (gem) => gem !== null && typeof gem === 'object'
  && SHAPES[gem.id]?.orients[gem.o] !== undefined && isEven(gem.x) && isEven(gem.y);

/** Règle c : tous les sommets dans le plateau (bord compris). */
export const isInBoard = (gem) => {
  const s = SHAPES[gem.id].orients[gem.o];
  return gem.x >= 0 && gem.y >= 0 && gem.x + s.w <= 2 * COLS && gem.y + s.h <= 2 * ROWS;
};

const project = (poly, nx, ny) => {
  let min = Infinity;
  let max = -Infinity;
  for (const [x, y] of poly) {
    const p = x * nx + y * ny;
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return [min, max];
};

/** Normales des arêtes de deux polygones convexes, dédupupliquées à signe près. */
function axes(edgesA, edgesB) {
  const seen = new Set();
  const out = [];
  for (const [a, b] of [...edgesA, ...edgesB]) {
    let [dx, dy] = sub(b, a);
    if (dx < 0 || (dx === 0 && dy < 0)) [dx, dy] = [-dx, -dy];
    const [nx, ny] = [-dy, dx];
    const k = `${nx},${ny}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push([nx, ny]);
    }
  }
  return out;
}

/**
 * Intérieurs disjoints ? (axes séparateurs, inégalités larges : un contact ponctuel ou le long d'une arête n'est pas un
 * chevauchement). `edgesA`/`edgesB` : arêtes absolues des deux polygones convexes.
 */
export function separated(polyA, edgesA, polyB, edgesB) {
  for (const [nx, ny] of axes(edgesA, edgesB)) {
    const [amin, amax] = project(polyA, nx, ny);
    const [bmin, bmax] = project(polyB, nx, ny);
    if (amax <= bmin || bmax <= amin) return true;
  }
  return false;
}

/** Intersection de deux segments colinéaires (longueur > 0 s'ils partagent une portion d'arête). */
function collinearOverlap(e1, e2) {
  const d1 = sub(e1[1], e1[0]);
  if (cross(d1[0], d1[1], ...sub(e2[0], e2[1])) !== 0 || cross(d1[0], d1[1], ...sub(e2[0], e1[0])) !== 0) return 0;
  const len = Math.abs(d1[0]) + Math.abs(d1[1]); // arêtes horizontales, verticales ou à 45° : norme L1 proportionnelle
  const t = (p) => (Math.abs(d1[0]) ? (p[0] - e1[0][0]) / d1[0] : (p[1] - e1[0][1]) / d1[1]);
  const [a, b] = [t(e2[0]), t(e2[1])].sort((p, q) => p - q);
  return Math.max(0, Math.min(1, b) - Math.max(0, a)) * len;
}

/** Arête partagée entre deux gemmes bien formées (règle d, H-ORA-4) : paire d'arêtes colinéaires d'intersection > 0. */
export function edgeContact(gemA, gemB) {
  const ea = gemEdges(gemA);
  const eb = gemEdges(gemB);
  if (!ea || !eb) return false;
  return ea.some((a) => eb.some((b) => collinearOverlap(a, b) > 0));
}

/** Chevauchement (intérieur commun) entre deux gemmes bien formées. */
export function overlap(gemA, gemB) {
  const pa = gemVertices(gemA);
  const pb = gemVertices(gemB);
  if (!pa || !pb) return false;
  return !separated(pa, gemEdges(gemA), pb, gemEdges(gemB));
}

/** Erreur de forme, de dépassement, de chevauchement ou de contact d'arête sur un ensemble (même partiel) de gemmes. */
export function checkPartial(gems) {
  for (const gem of gems) {
    if (!isWellFormed(gem)) return { code: 'bad-placement', gem };
    if (!isInBoard(gem)) return { code: 'out-of-board', gem };
  }
  for (let j = 1; j < gems.length; j++) {
    for (let i = 0; i < j; i++) {
      if (overlap(gems[i], gems[j])) return { code: 'overlap', gem: gems[j] };
      if (edgeContact(gems[i], gems[j])) return { code: 'edge-contact', gem: gems[j] };
    }
  }
  return null;
}

/**
 * Première gemme rencontrée par le rayon de l'entrée `from` (index dans `gems`, −1 si aucune) : plus petit impact sur les
 * arêtes non parallèles, indépendamment de ce que le rayon fait ensuite.
 */
export function firstHit(gems, from) {
  const { start, dir } = entryStart(from);
  let best = null;
  gems.forEach((gem, i) => {
    const edges = gemEdges(gem);
    if (!edges) return;
    for (const [a, b] of edges) {
      const [ex, ey] = sub(b, a);
      const den = cross(dir[0], dir[1], ex, ey);
      if (den === 0) continue; // arête parallèle au rayon
      const [px, py] = sub(a, start);
      const t = cross(px, py, ex, ey) / den; // paramètre sur la demi-droite
      const u = cross(px, py, dir[0], dir[1]) / den; // paramètre sur l'arête
      if (t < 0 || u < 0 || u > 1) continue;
      if (!best || t < best.t) best = { t, i };
    }
  });
  return best ? best.i : -1;
}

/** Bords depuis lesquels la gemme `index` est atteinte en premier par au moins un rayon (H-ORA-5). */
export function visibleSides(gems, index) {
  const sides = new Set();
  for (const side of SIDES) {
    const n = side === 'top' || side === 'bottom' ? COLS : ROWS;
    for (let i = 0; i < n; i++) {
      if (firstHit(gems, entryAt(side, i)) === index) sides.add(side);
    }
  }
  return SIDES.filter((s) => sides.has(s));
}

/** Index de la première gemme cachée des quatre bords (H-ORA-5), −1 si toutes sont vues en premier par un bord. */
export const hiddenGem = (gems) => gems.findIndex((_, i) => visibleSides(gems, i).length === 0);

/**
 * Contenu d'une case (H-ORA-7) : couleur de la gemme qui occupe une partie de la case, `null` sinon. Une gemme qui n'y
 * touche que par un coin ou le long d'un bord n'y est pas. `cell` : `{ x, y }` ou nom `'E4'`.
 */
export function cellContents(gems, cell) {
  const c = typeof cell === 'string' ? parseCell(cell) : cell;
  if (!c) return null;
  const [x0, y0] = [2 * c.x, 2 * c.y];
  const square = [[x0, y0], [x0 + 2, y0], [x0 + 2, y0 + 2], [x0, y0 + 2]];
  const edges = square.map((a, i) => [a, square[(i + 1) % 4]]);
  for (const gem of gems) {
    const poly = gemVertices(gem);
    if (poly && !separated(poly, gemEdges(gem), square, edges)) return gemColor(gem);
  }
  return null;
}

/**
 * Validation d'un placement complet (§6) : `null` si valide, sinon `{ code, gem? }`, dans l'ordre `bad-gems` (les 5 ids,
 * un chacun), `bad-placement`, `out-of-board`, `overlap`, `edge-contact`, `hidden`, `no-exit` (ORA-02).
 */
export function validatePlacement(gems) {
  const list = Array.isArray(gems) ? gems : [];
  const ids = list.map((g) => g?.id).sort();
  if (list.length !== GEM_IDS.length || ids.some((id, i) => id !== [...GEM_IDS].sort()[i])) return { code: 'bad-gems' };
  const err = checkPartial(list);
  if (err) return err;
  const k = hiddenGem(list);
  if (k >= 0) return { code: 'hidden', gem: list[k] };
  // H-ORA-6 : un rayon qui ne ressort pas en 64 réflexions (non construit à ce jour, testé par propriété).
  return ENTRIES.some((from) => traceRay(list, from).loop) ? { code: 'no-exit' } : null;
}

/** Placement de repli : valide par construction (vérifié par les tests). */
export const FALLBACK_PLACEMENT = [
  { id: 'rouge', o: 0, x: 0, y: 0 },
  { id: 'jaune', o: 2, x: 12, y: 0 },
  { id: 'bleu', o: 2, x: 2, y: 8 },
  { id: 'blanc-carre', o: 0, x: 12, y: 6 },
  { id: 'blanc-triangle', o: 2, x: 4, y: 14 },
];

/**
 * Placement valide aléatoire (même générateur → même plateau) : échantillonnage avec rejet, par gemme dans un ordre tiré
 * (orientation et position tirées, 60 essais avec validation incrémentale), puis `validatePlacement` complet ; 400
 * tentatives, à défaut `FALLBACK_PLACEMENT`. `rng` : fonction `() → [0, 1)` (mulberry32 de `common/engine/rng.js`).
 */
export function randomPlacement(rng) {
  const all = Object.fromEntries(GEM_IDS.map((id) => [id, positions(id)]));
  for (let attempt = 0; attempt < 400; attempt++) {
    const order = shuffle(rng, GEM_IDS);
    const placed = [];
    for (const id of order) {
      let ok = false;
      for (let tries = 0; tries < 60 && !ok; tries++) {
        const p = all[id][Math.floor(rng() * all[id].length)];
        if (!checkPartial([...placed, p])) {
          placed.push(p);
          ok = true;
        }
      }
      if (!ok) break;
    }
    if (placed.length === GEM_IDS.length && validatePlacement(placed) === null) return GEM_IDS.map((id) => placed.find((g) => g.id === id));
  }
  return FALLBACK_PLACEMENT.map((g) => ({ ...g }));
}
