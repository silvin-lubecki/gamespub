// ORA-01 : plateau et repérage (DESIGN.md §2.1, §3.1). Interne = affiché : x = 0…7 (H→A), y = 0…9 (I→R).
// Demi-unités (X = 2x, Y = 2y) dans toute la géométrie : plateau [0,16] × [0,20].
export const COLS = 8;
export const ROWS = 10;
export const WIDTH = 2 * COLS;
export const HEIGHT = 2 * ROWS;

export const SIDES = ['top', 'right', 'bottom', 'left'];

/** Case `E4` (colonne, puis numéro de rangée 1–10 sur l'axe I–R) → { x, y } ; null si inconnue. */
export function parseCell(name) {
  const m = typeof name === 'string' && /^([A-H])([1-9]|10)$/.exec(name);
  if (!m) return null;
  return { x: 7 - (m[1].charCodeAt(0) - 65), y: Number(m[2]) - 1 };
}

/** { x, y } → `'E4'` ; null hors du plateau. */
export function cellName(x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= COLS || y < 0 || y >= ROWS) return null;
  return String.fromCharCode(65 + 7 - x) + (y + 1);
}

/** Point d'entrée : côté et index sur ce côté (0-based) → étiquette. */
export function entryAt(side, index) {
  switch (side) {
    case 'top': return String.fromCharCode(65 + index); // A–H, index i = colonne A+i (x = 7 − i)
    case 'right': return String(index + 1); // 1–10, y = index
    case 'bottom': return String(index + 11); // 11–18, 11 sous la colonne A (x = 7 − index)
    case 'left': return String.fromCharCode(73 + index); // I–R, y = index
    default: return null;
  }
}

/** Inverse de `entryAt` : étiquette → { side, index } ; null si inconnue. */
export function parseEntry(from) {
  const s = String(from);
  let m;
  if ((m = /^([A-H])$/.exec(s))) return { side: 'top', index: m[1].charCodeAt(0) - 65 };
  if ((m = /^(1[0-8]|[1-9])$/.exec(s))) {
    const n = Number(m[1]);
    return n <= 10 ? { side: 'right', index: n - 1 } : { side: 'bottom', index: n - 11 };
  }
  if ((m = /^([I-R])$/.exec(s))) return { side: 'left', index: m[1].charCodeAt(0) - 73 };
  return null;
}

/** Les 36 étiquettes, dans l'ordre : haut, droite, bas, gauche. */
export const ENTRIES = SIDES.flatMap((side) =>
  Array.from({ length: side === 'top' || side === 'bottom' ? COLS : ROWS }, (_, index) => entryAt(side, index)));

/** Départ et direction d'un rayon (demi-unités) : `{ from, start: [X, Y], dir: [dx, dy] }`. */
export function entryStart(from) {
  const e = parseEntry(from);
  if (!e) return null;
  switch (e.side) {
    case 'top': return { from: String(from), start: [2 * (7 - e.index) + 1, 0], dir: [0, 1] };
    case 'right': return { from: String(from), start: [WIDTH, 2 * e.index + 1], dir: [-1, 0] };
    case 'bottom': return { from: String(from), start: [2 * (7 - e.index) + 1, HEIGHT], dir: [0, -1] };
    default: return { from: String(from), start: [0, 2 * e.index + 1], dir: [1, 0] };
  }
}

/** Point de sortie sur le bord (demi-unités) et direction du rayon sortant → étiquette de sortie ; null si hors bord. */
export function exitEntry([X, Y], [dx, dy]) {
  if (Y === 0 && dy === -1) return entryAt('top', 7 - (X - 1) / 2);
  if (X === WIDTH && dx === 1) return entryAt('right', (Y - 1) / 2);
  if (Y === HEIGHT && dy === 1) return entryAt('bottom', 7 - (X - 1) / 2);
  if (X === 0 && dx === -1) return entryAt('left', (Y - 1) / 2);
  return null;
}
