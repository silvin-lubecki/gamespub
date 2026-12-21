// ORA-03 : IA « Facile », seul niveau de v1 (DESIGN.md §7). Aucune déduction, ne propose jamais.
// Pose : `randomPlacement` (valide par construction). Question : 75 % un rayon parmi les entrées que ce siège n'a pas
// encore demandées, sinon une case non demandée ; entrées toutes demandées → rayon au hasard (une case ne se répète
// pas tant qu'il en reste). Pur : le hasard vient du `rng` du pilote, l'état n'est jamais modifié.
// IA déductive : 2ᵉ itération, hors v1.
import { COLS, ENTRIES, ROWS, cellName } from '../engine/coords.js';
import { FALLBACK_PLACEMENT, randomPlacement } from '../engine/placement.js';

const CELLS = [];
for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) CELLS.push(cellName(x, y));

const askedBy = (state, seat, key) => new Set(state[key].filter((q) => q.by === seat).map((q) => q[key === 'rays' ? 'from' : 'cell']));
const pick = (pool, rng) => pool[Math.floor(rng() * pool.length)];

const freeRays = (state, seat) => ENTRIES.filter((from) => !askedBy(state, seat, 'rays').has(from));
const freeCells = (state, seat) => CELLS.filter((cell) => !askedBy(state, seat, 'cells').has(cell));

export const bots = {
  chooseAction(state, seat, level, rng) {
    if (state.phase === 'setup') return { type: 'setup', gems: randomPlacement(rng) };
    const rays = freeRays(state, seat);
    if (rng() < 0.75 || !freeCells(state, seat).length) return { type: 'ray', from: pick(rays.length ? rays : ENTRIES, rng) };
    return { type: 'cell', cell: pick(freeCells(state, seat), rng) };
  },
  // Sans hasard (repli du pilote d'IA) : placement constant valide, puis rayon depuis la première entrée libre.
  fallback: (state, seat) => (state.phase === 'setup'
    ? { type: 'setup', gems: FALLBACK_PLACEMENT.map((g) => ({ ...g })) }
    : { type: 'ray', from: freeRays(state, seat)[0] ?? 'A' }),
};
