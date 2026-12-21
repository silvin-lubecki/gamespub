// ORA-02 : moteur d'Orapa Mine (DESIGN.md §4) : état, actions, vues par siège. Pur, immuable, déterministe ; le hasard
// (premier joueur) vit dans l'état (`rng` fonctionnel de common/engine/rng.js). Information cachée : `boards` est privé,
// une vue ne révèle la mine adverse qu'à la fin. ORA-10 : `abandon` (phase de jeu, même hors de son tour) → `over { reason: 'abandon' }`.
import { seedState, next } from '../../common/engine/rng.js';
import { parseCell, parseEntry } from './coords.js';
import { GEM_IDS } from './gems.js';
import { cellContents, validatePlacement } from './placement.js';
import { traceRay } from './rays.js';

export const STATE_VERSION = 1;
export const REASONS = ['proposal', 'wrong-proposal', 'catch-up-question', 'draw', 'abandon'];

const isInt = (n) => Number.isInteger(n);
const GEM_KEYS = ['id', 'o', 'x', 'y'];
const normalizeGems = (gems) => gems.map((g) => Object.fromEntries(GEM_KEYS.map((k) => [k, g[k]])));

/** Validation stricte de forme (`parseAction`) : `{ id, o, x, y }` × 5. Les ids inconnus ou doublons passent ici et sont
 * refusés par le moteur (`invalid-placement` / proposition fausse). */
export const isGemList = (gems) => Array.isArray(gems) && gems.length === GEM_IDS.length && gems.every((g) => g !== null && typeof g === 'object'
  && typeof g.id === 'string' && isInt(g.o) && isInt(g.x) && isInt(g.y));

/** Action bien formée, champs superflus retirés ; `null` sinon (→ `bad-action`). */
export function parseAction(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type === 'setup') return isGemList(raw.gems) ? { type: 'setup', gems: normalizeGems(raw.gems) } : null;
  if (raw.type === 'abandon') return { type: 'abandon' }; // ORA-10 : voir la solution (phase de jeu, même hors de son tour)
  if (raw.type === 'propose') return isGemList(raw.gems) ? { type: 'propose', gems: normalizeGems(raw.gems) } : null;
  if (raw.type === 'ray') return typeof raw.from === 'string' ? { type: 'ray', from: raw.from } : null;
  if (raw.type === 'cell') {
    return typeof raw.cell === 'string' ? { type: 'cell', cell: raw.cell } : null;
  }
  return null;
}

const fail = (error, extra) => ({ ok: false, error, ...(extra ? { reason: extra } : {}) });

export function createGame({ seed, names, seatCount }) {
  const n = seatCount;
  if (n !== 2) throw new Error('orapa : exactement 2 sièges');
  return {
    v: STATE_VERSION, seatCount: n, rng: seedState(seed), names: names.slice(0, n),
    phase: 'setup', boards: Array(n).fill(null), ready: Array(n).fill(false),
    first: null, turn: null, turnCount: 0, catchUp: false,
    rays: [], cells: [], proposals: [], over: null,
  };
}

/** Une proposition est juste si les cinq gemmes adverses y sont, identiques (id, orientation, position). */
export const isCorrectProposal = (gems, board) => Array.isArray(gems) && Array.isArray(board) && board.length === gems.length
  && board.every((g) => gems.some((p) => p.id === g.id && p.o === g.o && p.x === g.x && p.y === g.y));

const finish = (state, over, events) => ({ ok: true, state: { ...state, over, phase: 'over', turn: null, catchUp: false }, events: [...events, { type: 'over', winner: over.winner, reason: over.reason }] });

/** Action de prospection (`ray`, `cell`) : appliquée, puis tour suivant ou fin (H-ORA-8). */
function prospect(state, record, events) {
  const rays = 'from' in record ? [...state.rays, record] : state.rays;
  const cells = 'cell' in record ? [...state.cells, record] : state.cells;
  events.push(redactEvents([record])[0]);
  const s = { ...state, rays, cells };
  if (state.catchUp) return finish(s, { winner: state.first, reason: 'catch-up-question' }, events);
  return { ok: true, state: { ...s, turn: 1 - state.turn, turnCount: state.turnCount + 1 }, events };
}

export function applyAction(state, seat, raw) {
  if (state.phase === 'over') return fail('over');
  const action = parseAction(raw);
  if (!isInt(seat) || seat < 0 || seat >= state.seatCount) return fail('bad-action');
  if (!action) return fail('bad-action');
  if (action.type === 'setup') {
    if (state.phase !== 'setup') return fail('wrong-phase');
    if (state.ready[seat]) return fail('already-ready');
    const err = validatePlacement(action.gems);
    if (err) return fail('invalid-placement', err.code);
    const gems = normalizeGems(action.gems);
    const boards = state.boards.map((b, i) => (i === seat ? gems : b));
    const ready = state.boards.map((_, i) => (i === seat ? true : state.ready[i]));
    const events = [{ type: 'ready', by: seat }];
    if (ready.every(Boolean)) {
      const r = next(state.rng);
      return { ok: true, state: { ...state, boards, ready, rng: r.rng, phase: 'play', first: Math.floor(r.value * 2), turn: Math.floor(r.value * 2), turnCount: 1 }, events };
    }
    return { ok: true, state: { ...state, boards, ready }, events };
  }
  // ORA-10 : abandon, même hors de son tour (refusé en pose et après la fin) : l'adversaire gagne, puis les deux mines sont révélées.
  if (action.type === 'abandon' && state.phase === 'play') return finish(state, { winner: 1 - seat, reason: 'abandon' }, [{ type: 'abandoned', by: seat }]);
  if (state.phase !== 'play') return fail('wrong-phase');
  if (seat !== state.turn) return fail('not-your-turn');
  const events = [];
  if (action.type === 'ray') {
    const ray = traceRay(state.boards[1 - seat], action.from);
    if (!ray) return fail('bad-entry');
    if (ray.loop) return fail('no-exit');
    return prospect(state, { type: 'ray', by: seat, owner: 1 - seat, from: ray.from, exit: ray.exit, color: ray.color, path: ray.path }, events);
  }
  if (action.type === 'cell') {
    const cell = parseCell(action.cell);
    if (!cell) return fail('bad-cell');
    return prospect(state, { type: 'cell', by: seat, owner: 1 - seat, cell: action.cell, color: cellContents(state.boards[1 - seat], cell) }, events);
  }
  // propose
  const correct = isCorrectProposal(action.gems, state.boards[1 - seat]);
  const s = { ...state, proposals: [...state.proposals, { by: seat, correct }] };
  events.push({ type: 'proposed', by: seat, correct });
  if (state.catchUp) {
    return correct ? finish(s, { winner: null, reason: 'draw' }, events) : finish(s, { winner: state.first, reason: 'wrong-proposal' }, events);
  }
  if (!correct) return finish(s, { winner: 1 - seat, reason: 'wrong-proposal' }, events);
  if (seat !== state.first) return finish(s, { winner: seat, reason: 'proposal' }, events);
  events.push({ type: 'catch-up', seat: 1 - seat });
  return { ok: true, state: { ...s, catchUp: true, turn: 1 - seat }, events };
}

/** Journal public (feuille de solutions partagée, H-ORA-9) : rayons (sans `path`), cases, propositions. */
const publicRay = ({ by, owner, from, exit, color }) => ({ by, owner, from, exit, color });

export function viewFor(state, seat) {
  const s = state;
  const over = s.phase === 'over' ? { ...s.over, boards: s.boards } : null;
  return {
    phase: s.phase, you: seat, names: s.names, seatCount: s.seatCount,
    first: s.first, turn: s.turn, turnCount: s.turnCount, catchUp: s.catchUp, ready: [...s.ready],
    mine: s.boards[seat] ? normalizeGems(s.boards[seat]) : null,
    opponent: over ? normalizeGems(s.boards[1 - seat]) : null,
    raysOnMine: s.rays.filter((r) => r.owner === seat).map((r) => ({ by: r.by, from: r.from, exit: r.exit, color: r.color, path: r.path.map((p) => [...p]) })),
    log: [...s.rays.map(publicRay), ...s.cells.map((c) => ({ ...c })), ...s.proposals.map((p) => ({ ...p }))],
    over, winner: over ? over.winner : null, current: s.phase === 'over' ? null : s.turn,
  };
}

/** Par défense : liste blanche de types et de champs (aucune coordonnée de gemme, aucun `path`). */
const EVENT_FIELDS = {
  ready: ['by'], ray: ['by', 'owner', 'from', 'exit', 'color'], cell: ['by', 'owner', 'cell', 'color'],
  proposed: ['by', 'correct'], abandoned: ['by'], 'catch-up': ['seat'], over: ['winner', 'reason'],
};
export const redactEvents = (events) => events.flatMap((e) => {
  const fields = EVENT_FIELDS[e.type];
  return fields ? [Object.fromEntries([['type', e.type], ...fields.map((f) => [f, e[f] ?? null])])] : [];
});

export const currentSeat = (state) => {
  if (state.phase === 'over') return null;
  if (state.phase === 'play') return state.turn;
  const i = state.ready.indexOf(false);
  return i < 0 ? null : i;
};
export const isOver = (state) => state.phase === 'over';
export const engine = { STATE_VERSION, createGame, applyAction, viewFor, currentSeat, isOver, redactEvents };
