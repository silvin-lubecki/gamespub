// ORA-12 : contours et validation (DESIGN.md §4, §5). Pur, déterministe, aucune dépendance hors `gems.js`/`coords.js`.
// Un contour = par couleur de gemme, l'ensemble des segments unitaires des bords des gemmes (clés normalisées) ; une note
// = (couleur, case, masque de 6 traits). La solution est acceptée quand les contours notés égalent ceux de la mine (H-ORA-10).
import { COLS, ROWS, cellName, parseCell } from './coords.js';
import { gemColor, gemEdges, gemVertices } from './gems.js';

/** Les 6 traits d'une case (§4.1), dans l'ordre des bits du masque : côtés haut, droit, bas, gauche, puis diagonales. */
export const STROKES = ['t', 'r', 'b', 'l', 'd1', 'd2'];
export const STROKE_BITS = Object.fromEntries(STROKES.map((s, i) => [s, 1 << i]));
/** Les couleurs de notes : les quatre couleurs de gemme (le blanc réunit carré et triangle). */
export const NOTE_COLORS = ['rouge', 'jaune', 'bleu', 'blanc'];

/** Extrémités (demi-unités) d'un trait de la case `{ x, y }` (ou de son nom) ; null si inconnu. */
export function strokeSegment(cell, stroke) {
  const c = typeof cell === 'string' ? parseCell(cell) : cell;
  const k = STROKES.indexOf(stroke);
  if (!c || c.x < 0 || c.x >= COLS || c.y < 0 || c.y >= ROWS || k < 0) return null;
  const x = 2 * c.x;
  const y = 2 * c.y;
  return [[[x, y], [x + 2, y]], [[x + 2, y], [x + 2, y + 2]], [[x, y + 2], [x + 2, y + 2]], [[x, y], [x, y + 2]],
    [[x, y], [x + 2, y + 2]], [[x + 2, y], [x, y + 2]]][k];
}

/** Trait opposé d'un côté partagé (haut ↔ bas, gauche ↔ droite). */
const OPPOSITE = { t: 'b', r: 'l', b: 't', l: 'r' };
const NEIGHBOUR = { t: [0, -1], r: [1, 0], b: [0, 1], l: [-1, 0] };

/** Arête partagée : côté `stroke` de la case (colonne A à gauche : `r` → colonne suivante, `l` → colonne précédente) → `{ cell, stroke }`
 * du côté opposé de la case voisine ; null hors plateau ou diagonale. */
export function sharedEdge(cell, stroke) {
  const c = typeof cell === 'string' ? parseCell(cell) : cell;
  const d = NEIGHBOUR[stroke];
  if (!c || !d) return null;
  const name = cellName(c.x + d[0], c.y + d[1]);
  return name ? { cell: name, stroke: OPPOSITE[stroke] } : null; // bord du plateau
}

/**
 * Notes après pose de `mask` sur (case, couleur) : les côtés (haut, droit, bas, gauche) sont des arêtes partagées, posées
 * ou retirées aussi sur le côté opposé de la case voisine (ORA-16 : un trait se voit depuis les deux cases). Les diagonales
 * et les bords du plateau restent propres à la case ; une note à masque nul disparaît.
 */
export function setNote(notes, cell, color, mask) {
  const m = new Map(notes.map((n) => [`${n.cell} ${n.color}`, { ...n }]));
  const put = (c, s, bit) => {
    const k = `${c} ${color}`;
    const cur = m.get(k) ?? { cell: c, color, mask: 0 };
    m.set(k, { ...cur, mask: bit ? cur.mask | STROKE_BITS[s] : cur.mask & ~STROKE_BITS[s] });
  };
  m.set(`${cell} ${color}`, { cell, color, mask });
  for (const s of ['t', 'r', 'b', 'l']) {
    const e = sharedEdge(cell, s);
    if (e) put(e.cell, e.stroke, (mask & STROKE_BITS[s]) !== 0);
  }
  return [...m.values()].filter((n) => n.mask !== 0);
}

/** Clé normalisée d'un segment : extrémités ordonnées, `x1,y1;x2,y2`. */
export function segmentKey(a, b) {
  const p = a[1] === b[1] ? (a[0] <= b[0] ? [a, b] : [b, a]) : (a[1] <= b[1] ? [a, b] : [b, a]);
  return `${p[0][0]},${p[0][1]};${p[1][0]},${p[1][1]}`;
}

/** Clé → extrémités ordonnées ; null si mal formée. */
export function parseSegmentKey(key) {
  const m = typeof key === 'string' && /^(-?\d+),(-?\d+);(-?\d+),(-?\d+)$/.exec(key);
  return m ? [[Number(m[1]), Number(m[2])], [Number(m[3]), Number(m[4])]] : null;
}

/** Trait de la case correspondant à un segment (clé) ; null si ce n'est pas un de ses 6 traits. */
export function segmentStroke(cell, key) {
  for (const s of STROKES) {
    const seg = strokeSegment(cell, s);
    if (seg && segmentKey(seg[0], seg[1]) === key) return s;
  }
  return null;
}

/** Point strictement à l'intérieur d'un polygone convexe (sommets dans l'ordre) ? */
function inside(poly, [px, py]) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const c = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
    if (c !== 0) {
      if (sign === 0) sign = Math.sign(c);
      else if (sign !== Math.sign(c)) return false;
    }
  }
  return true;
}

/**
 * Contour d'une gemme : `{ cell, stroke, key }` par segment unitaire de bord (§4.2 : un segment = un trait, pas axial
 * de 2 ou diagonal de (±2, ±2)), attribué à la case du côté de la gemme (test d'intérieur au quart d'unité).
 */
export function gemOutline(gem) {
  const poly = gemVertices(gem);
  if (!poly) return null;
  const out = [];
  for (const [a, b] of gemEdges(gem)) {
    const [dx, dy] = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])];
    const steps = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / 2; // axial : Δ/2 pas ; diagonal : Δx/2 = Δy/2 pas
    for (let i = 0; i < steps; i++) {
      const p = [a[0] + 2 * dx * i, a[1] + 2 * dy * i];
      const q = [p[0] + 2 * dx, p[1] + 2 * dy];
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const hit = [[-dy, dx], [dy, -dx]].map((n) => [m[0] + n[0] * 0.25, m[1] + n[1] * 0.25]).find((pt) => inside(poly, pt));
      if (!hit) continue;
      const cell = { x: Math.floor(hit[0] / 2), y: Math.floor(hit[1] / 2) };
      const key = segmentKey(p, q);
      const stroke = segmentStroke(cell, key);
      if (stroke) out.push({ cell: cellName(cell.x, cell.y), stroke, key });
    }
  }
  return out;
}

const emptyOutline = () => Object.fromEntries(NOTE_COLORS.map((c) => [c, new Set()]));
const addStroke = (outline, color, cell, mask) => {
  for (const stroke of STROKES) {
    if ((mask & STROKE_BITS[stroke]) === 0) continue;
    const [a, b] = strokeSegment(cell, stroke);
    if (a) outline[color].add(segmentKey(a, b));
  }
};

/** Contour d'une mine (§5.1) : `{ rouge: Set, jaune: Set, bleu: Set, blanc: Set }` de clés de segments. */
export function outline(board) {
  const o = emptyOutline();
  for (const gem of board ?? []) {
    const color = gemColor(gem);
    for (const s of gemOutline(gem) ?? []) addStroke(o, color, s.cell, STROKE_BITS[s.stroke]);
  }
  return o;
}

/** Notes exactes d'une mine : une note `{ cell, color, mask }` par (couleur, case) marquée (22 par mine, §4.3). */
export function solutionNotes(board) {
  const masks = new Map();
  for (const gem of board ?? []) {
    const color = gemColor(gem);
    for (const s of gemOutline(gem) ?? []) {
      const k = `${color}:${s.cell}`;
      masks.set(k, { cell: s.cell, color, mask: (masks.get(k)?.mask ?? 0) | STROKE_BITS[s.stroke] });
    }
  }
  return [...masks.values()];
}

/** Contour des notes (§5.2) : même structure que `outline`. */
export function notesOutline(notes) {
  const o = emptyOutline();
  for (const n of notes ?? []) addStroke(o, n.color, n.cell, n.mask);
  return o;
}

const sameSet = (a, b) => a.size === b.size && [...a].every((k) => b.has(k));

/**
 * État par couleur (§5.3) : `'exact'`, `'missing'` (segments réels non notés), `'extra'` (notés en trop) ou
 * `'missing+extra'`. `solved = toutes exactes`.
 */
export function checkColors(notes, board) {
  const real = outline(board);
  const noted = notesOutline(notes);
  return Object.fromEntries(NOTE_COLORS.map((c) => {
    const missing = [...real[c]].some((k) => !noted[c].has(k));
    const extra = [...noted[c]].some((k) => !real[c].has(k));
    return [c, missing && extra ? 'missing+extra' : missing ? 'missing' : extra ? 'extra' : 'exact'];
  }));
}

export const isSolved = (notes, board) => NOTE_COLORS.every((c) => checkColors(notes, board)[c] === 'exact');

/**
 * Diff de fin (§5.4), par couleur, en clés de segments : `missing` (réels non notés dans cette couleur), `extra` (notés
 * sans réel dans aucune couleur), `wrongColor` (notés dans cette couleur, réels dans une autre).
 */
export function diff(notes, board) {
  const real = outline(board);
  const noted = notesOutline(notes);
  const realAny = new Set(NOTE_COLORS.flatMap((c) => [...real[c]]));
  const realColor = new Map(NOTE_COLORS.flatMap((c) => [...real[c]].map((k) => [k, c])));
  return Object.fromEntries(NOTE_COLORS.map((c) => [c, {
    missing: [...real[c]].filter((k) => !noted[c].has(k)).sort(),
    extra: [...noted[c]].filter((k) => !realAny.has(k)).sort(),
    wrongColor: [...noted[c]].filter((k) => realAny.has(k) && realColor.get(k) !== c).sort(),
  }]));
}

/** Notes des formes posées (ORA-18, DESIGN.md §17.2) : contour de chaque gemme agrégé par (couleur, case), avec le reflet des
 * côtés sur la case voisine (comme `setNote`, ORA-16) ; posées par OU. */
export function pieceNotes(pieces) {
  const m = new Map();
  const put = (cell, color, bit) => {
    const k = `${cell} ${color}`;
    const cur = m.get(k);
    m.set(k, cur ? { ...cur, mask: cur.mask | bit } : { cell, color, mask: bit });
  };
  for (const gem of pieces) {
    const color = gemColor(gem);
    if (!color) continue;
    for (const s of gemOutline(gem)) {
      put(s.cell, color, STROKE_BITS[s.stroke]);
      const e = sharedEdge(s.cell, s.stroke);
      if (e) put(e.cell, color, STROKE_BITS[e.stroke]);
    }
  }
  return [...m.values()];
}

/** Notes manuelles ⊕ notes des formes posées : la note effective d'une couleur (validation, verrouillage, écart, écran). */
export function mergeNotes(notes, pieces = []) {
  const m = new Map();
  for (const n of [...notes, ...pieceNotes(pieces)]) {
    const k = `${n.cell} ${n.color}`;
    if (!n.mask) continue;
    const cur = m.get(k);
    m.set(k, cur ? { ...cur, mask: cur.mask | n.mask } : { cell: n.cell, color: n.color, mask: n.mask });
  }
  return [...m.values()];
}
