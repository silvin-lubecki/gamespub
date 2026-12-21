// ORA-02 : tracé d'un rayon (DESIGN.md §2.4, §5). Hypothèse H-ORA-1 : bord à 45° = quart de tour (réflexion
// spéculaire), bord horizontal ou vertical perpendiculaire au rayon = demi-tour. Garde-fou H-ORA-6 : 64 réflexions au plus.
import { WIDTH, HEIGHT, entryStart, exitEntry } from './coords.js';
import { gemColor, gemEdges } from './gems.js';
import { COLOR_BITS, colorId } from './colors.js';

export const MAX_REFLECTIONS = 64;

const cross = (ax, ay, bx, by) => ax * by - ay * bx;
const EPS = 1e-9;

/**
 * Nouvelle direction après un impact sur l'arête `a`→`b` (y vers le bas) : perpendiculaire → demi-tour ; « \ » → (dy, dx) ;
 * « / » (bas-gauche ↔ haut-droit) → (−dy, −dx).
 */
export function reflect([dx, dy], a, b) {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  if (ex === 0 || ey === 0) return [-dx || 0, -dy || 0];
  return ex * ey > 0 ? [dy || 0, dx || 0] : [-dy || 0, -dx || 0];
}

/**
 * Prochain impact sur les arêtes des gemmes depuis `start` dans la direction `dir` : plus petit paramètre `t > 0`.
 * Renvoie `{ point, color, edge }` ou `null`. Les arêtes parallèles au rayon sont ignorées.
 */
export function nextHit(gems, start, dir, atStart = false) {
  let best = null;
  for (const gem of gems) {
    const edges = gemEdges(gem);
    if (!edges) continue;
    for (const [a, b] of edges) {
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const den = cross(dir[0], dir[1], ex, ey);
      if (den === 0) continue;
      const px = a[0] - start[0];
      const py = a[1] - start[1];
      const t = cross(px, py, ex, ey) / den;
      const u = cross(px, py, dir[0], dir[1]) / den;
      if ((atStart ? t < -EPS : t <= EPS) || u < -EPS || u > 1 + EPS) continue;
      if (!best || t < best.t) best = { t, a, b, color: gemColor(gem) };
    }
  }
  if (!best) return null;
  return { point: [start[0] + best.t * dir[0], start[1] + best.t * dir[1]], color: best.color, edge: [best.a, best.b] };
}

/**
 * `traceRay(gems, from)` → `{ from, exit, color, path, loop: false }` (`path` = départ, impacts, sortie, en demi-unités ;
 * `color` = identifiant de l'ensemble des couleurs touchées) ou `{ from, loop: true }` à la 64ᵉ réflexion (H-ORA-6).
 */
export function traceRay(gems, from) {
  const e = entryStart(from);
  if (!e) return null;
  const list = Array.isArray(gems) ? gems : [];
  let { start, dir } = e;
  const path = [start];
  let mask = 0;
  for (let n = 0; n < MAX_REFLECTIONS; n++) {
    // Une gemme posée contre le bord peut recouvrir une entrée : le rayon la touche d'emblée (demi-tour, ressort par la même entrée).
    const hit = nextHit(list, start, dir, n === 0);
    if (!hit) {
      // Sortie : distance jusqu'au bord du plateau dans cette direction.
      const t = dir[0] !== 0 ? (dir[0] > 0 ? WIDTH - start[0] : start[0]) : (dir[1] > 0 ? HEIGHT - start[1] : start[1]);
      const out = [start[0] + t * dir[0], start[1] + t * dir[1]];
      return { from: e.from, exit: exitEntry(out, dir), color: colorId(mask), mask, path: [...path, out], loop: false };
    }
    mask |= COLOR_BITS[hit.color] ?? 0;
    path.push(hit.point);
    dir = reflect(dir, hit.edge[0], hit.edge[1]);
    start = hit.point;
  }
  return { from: e.from, loop: true };
}
