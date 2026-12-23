// ORA-12 : moteur du casse-tête solo (DESIGN.md §6). Pur, immuable, déterministe ; le hasard vit dans `createGame` (tirage
// de la mine). Pas de tour, pas de chronomètre : le joueur interroge gratuitement puis note des contours ; la solution est
// acceptée automatiquement à l'égalité des quatre contours (H-ORA-10). Un coup = une note modifiée (H-ORA-12). Mode facile :
// couleur au contour exact verrouillée (H-ORA-13). « Voir la solution » = fin comparative, pas une défaite.
// ORA-18 (DESIGN.md §17) : formes posées. `pieces` = gemmes du joueur `{ id, o, x, y }` (au plus un par id, ordre de pose) ;
// leurs contours se fusionnent aux notes manuelles (`mergeNotes`) pour la validation, le verrouillage et l'écart de fin. Un coup
// = une case de l'empreinte d'une forme dont la note fusionnée change (H-ORA-14).
import { mulberry32, seedState } from '../../common/engine/rng.js';
import { WIDTH, HEIGHT, parseCell } from './coords.js';
import { gemColor, shapeOf } from './gems.js';
import { NOTE_COLORS, checkColors, setNote, gemOutline, mergeNotes } from './outline.js';
import { cellContents, randomPlacement } from './placement.js';
import { traceRay } from './rays.js';

export const STATE_VERSION = 3;
export const MODES = ['facile', 'normal'];
export const REASONS = ['solved', 'reveal'];

const isInt = (n) => Number.isInteger(n);
const fail = (error) => ({ ok: false, error });
export const normalizeMode = (mode) => (mode === undefined || mode === null ? 'normal' : mode);

/** Action bien formée, champs superflus retirés ; `null` sinon (→ `bad-action`). */
export function parseAction(raw) {
  if (!raw || typeof raw !== 'object') return null;
  switch (raw.type) {
    case 'ray': return typeof raw.from === 'string' ? { type: 'ray', from: raw.from } : null;
    case 'cell': return typeof raw.cell === 'string' ? { type: 'cell', cell: raw.cell } : null;
    case 'note':
      return typeof raw.cell === 'string' && typeof raw.color === 'string' && typeof raw.mask === 'number'
        ? { type: 'note', cell: raw.cell, color: raw.color, mask: raw.mask } : null;
    case 'piece':
      return typeof raw.id === 'string' && isInt(raw.o) && isInt(raw.x) && isInt(raw.y)
        ? { type: 'piece', id: raw.id, o: raw.o, x: raw.x, y: raw.y } : null;
    case 'piece-remove': return typeof raw.id === 'string' ? { type: 'piece-remove', id: raw.id } : null;
    case 'undo': return { type: 'undo' };
    case 'reveal': return { type: 'reveal' };
    default: return null;
  }
}

/**
 * Nouvelle partie : `seatCount` doit valoir 1 (défaut) ; `mode` dans `settings` (ou en propre), `normal` par défaut ;
 * `board = randomPlacement` par graine (même graine → même mine) ; phase `play` d'emblée.
 */
export function createGame({ seed, names, seatCount, settings, mode } = {}) {
  if (seatCount !== undefined && seatCount !== 1) throw new Error('orapa : exactement 1 siège');
  const m = normalizeMode(settings?.mode ?? mode);
  if (!MODES.includes(m)) throw new Error('orapa : mode inconnu');
  const board = randomPlacement(mulberry32(seedState(seed)));
  return {
    v: STATE_VERSION, seatCount: 1, rng: seedState(seed), names: (names ?? []).slice(0, 1),
    mode: m, phase: 'play', board, rays: [], cells: [], notes: [], pieces: [], history: [], moves: 0,
    locked: Object.fromEntries(NOTE_COLORS.map((c) => [c, false])), over: null,
  };
}

export const questionsOf = (state) => state.rays.length + state.cells.length;

function finish(state, reason, events) {
  return { ok: true, state: { ...state, phase: 'over', over: { reason } }, events: [...events, { type: 'over', reason }] };
}

/** Après un coup : verrouillage (facile) des couleurs devenues exactes, puis validation complète (tous modes). */
function afterMove(state, events) {
  let s = state;
  const status = checkColors(mergeNotes(s.notes, s.pieces), s.board);
  if (s.mode === 'facile') {
    for (const color of NOTE_COLORS) {
      if (s.locked[color] || status[color] !== 'exact') continue;
      s = { ...s, locked: { ...s.locked, [color]: true } };
      events.push({ type: 'locked', color });
    }
    if (NOTE_COLORS.every((c) => s.locked[c])) return finish(s, 'solved', [...events, { type: 'solved', moves: s.moves, questions: questionsOf(s) }]);
    return { ok: true, state: s, events };
  }
  if (NOTE_COLORS.every((c) => status[c] === 'exact')) {
    return finish(s, 'solved', [...events, { type: 'solved', moves: s.moves, questions: questionsOf(s) }]);
  }
  return { ok: true, state: s, events };
}

/** Coups d'un changement de forme (H-ORA-14) : cases de son empreinte (avant ∪ après) dont la note fusionnée de sa couleur change. */
function pieceMoves(state, color, gems, pieces) {
  const cells = new Set(gems.flatMap((g) => (g ? gemOutline(g).map((s) => s.cell) : [])));
  const masks = (list) => new Map(mergeNotes(state.notes, list).filter((n) => n.color === color).map((n) => [n.cell, n.mask]));
  const a = masks(state.pieces);
  const b = masks(pieces);
  let k = 0;
  for (const c of cells) if ((a.get(c) ?? 0) !== (b.get(c) ?? 0)) k++;
  return k;
}

export function applyAction(state, seat, raw) {
  if (state.phase === 'over') return fail('over');
  if (!isInt(seat) || seat !== 0) return fail('bad-action');
  const action = parseAction(raw);
  if (!action) return fail('bad-action');
  if (action.type === 'ray') {
    const ray = traceRay(state.board, action.from);
    if (!ray) return fail('bad-entry');
    if (ray.loop) return fail('no-exit');
    const record = { from: ray.from, exit: ray.exit, color: ray.color };
    const event = { type: 'ray', ...record };
    if (state.rays.some((r) => r.from === ray.from)) return { ok: true, state, events: [event] }; // re-demande : no-op, réponse rejouée
    return { ok: true, state: { ...state, rays: [...state.rays, record] }, events: [event] };
  }
  if (action.type === 'cell') {
    const c = parseCell(action.cell);
    if (!c) return fail('bad-cell');
    const record = { cell: action.cell, color: cellContents(state.board, c) };
    const event = { type: 'cell', ...record };
    if (state.cells.some((x) => x.cell === action.cell)) return { ok: true, state, events: [event] };
    return { ok: true, state: { ...state, cells: [...state.cells, record] }, events: [event] };
  }
  if (action.type === 'note') {
    const c = parseCell(action.cell);
    if (!c) return fail('bad-cell');
    if (!NOTE_COLORS.includes(action.color)) return fail('bad-color');
    if (!isInt(action.mask) || action.mask < 0 || action.mask > 63) return fail('bad-mask');
    if (state.locked[action.color]) return fail('locked');
    const { cell, color, mask } = action;
    const i = state.notes.findIndex((n) => n.cell === cell && n.color === color);
    const before = i < 0 ? 0 : state.notes[i].mask;
    if (before === mask) return { ok: true, state, events: [] }; // popup validée sans changement : pas un coup
    const notes = setNote(state.notes, cell, color, mask); // arêtes partagées : le côté posé apparaît sur la case voisine
    const s = { ...state, notes, history: [...state.history, { kind: 'note', cell, color, before, after: mask }], moves: state.moves + 1 };
    return afterMove(s, [{ type: 'note', cell, color, mask, moves: s.moves }]);
  }
  if (action.type === 'undo') {
    const last = state.history[state.history.length - 1];
    if (!last) return fail('empty-history');
    if (state.locked[last.kind === 'piece' ? gemColor(last) : last.color]) return fail('locked'); // ORA-18 : une forme d'une couleur verrouillée ne se reprend pas
    if (last.kind === 'piece') {
      const others = state.pieces.filter((p) => p.id !== last.id);
      const at = last.before ? Math.min(last.index, others.length) : 0;
      const pieces = last.before ? [...others.slice(0, at), last.before, ...others.slice(at)] : others;
      return { ok: true, state: { ...state, pieces, history: state.history.slice(0, -1), moves: state.moves - last.moves }, events: [] };
    }
    const notes = setNote(state.notes, last.cell, last.color, last.before);
    return { ok: true, state: { ...state, notes, history: state.history.slice(0, -1), moves: state.moves - 1 }, events: [] };
  }
  // ORA-18 : poser, déplacer, tourner (`piece`) ou retirer (`piece-remove`) une forme. Pas de contrôle de chevauchement (indice interdit).
  if (action.type === 'piece' || action.type === 'piece-remove') {
    const color = gemColor(action);
    if (!color) return fail('bad-gem');
    const box = action.type === 'piece' ? shapeOf(action) : null;
    if (action.type === 'piece' && (!box || action.x % 2 !== 0 || action.y % 2 !== 0)) return fail('bad-placement');
    if (action.type === 'piece' && (action.x < 0 || action.y < 0 || action.x + box.w > WIDTH || action.y + box.h > HEIGHT)) return fail('out-of-board');
    if (state.locked[color]) return fail('locked');
    const cur = state.pieces.find((p) => p.id === action.id);
    if (action.type === 'piece' ? cur?.o === action.o && cur.x === action.x && cur.y === action.y : !cur) return { ok: true, state, events: [] };
    const after = action.type === 'piece' ? { id: action.id, o: action.o, x: action.x, y: action.y } : null;
    const i = state.pieces.findIndex((p) => p.id === action.id);
    const before = i < 0 ? null : state.pieces[i];
    const index = i < 0 ? state.pieces.length : i;
    const pieces = after ? (i < 0 ? [...state.pieces, after] : state.pieces.map((p) => (p.id === action.id ? after : p))) : state.pieces.filter((p) => p.id !== action.id);
    const moves = pieceMoves(state, color, [before, after], pieces);
    // rien ne change = 0 coup, pas d'entrée d'historique
    const s = { ...state, pieces, history: moves ? [...state.history, { kind: 'piece', id: action.id, index, before, after, moves }] : state.history, moves: state.moves + moves };
    return afterMove(s, [action.type === 'piece' ? { type: 'piece', ...after, moves: s.moves } : { type: 'piece-removed', id: action.id, moves: s.moves }]);
  }
  // reveal : « Voir la solution », fin comparative (pas une défaite)
  return finish(state, 'reveal', [{ type: 'revealed' }]);
}

export function viewFor(state, seat) {
  const over = state.phase === 'over';
  return {
    v: state.v, phase: state.phase, mode: state.mode, seatCount: state.seatCount,
    rays: state.rays.map((r) => ({ ...r })), cells: state.cells.map((c) => ({ ...c })),
    notes: state.notes.map((n) => ({ ...n })), pieces: state.pieces.map((p) => ({ ...p })), moves: state.moves, questions: questionsOf(state),
    locked: { ...state.locked }, over: state.over ? { ...state.over } : null,
    board: over ? state.board.map((g) => ({ ...g })) : null,
    // ORA-13 : gemmes des couleurs verrouillées (contour entièrement déduit, H-ORA-13) — l'écran facile les dessine remplies.
    lockedGems: state.board.filter((g) => state.locked[gemColor(g)]).map((g) => ({ ...g })),
    log: [...state.rays.map((r) => ({ type: 'ray', ...r })), ...state.cells.map((c) => ({ type: 'cell', ...c }))],
  };
}

export const currentSeat = (state) => (state.phase === 'play' ? 0 : null);
export const isOver = (state) => state.phase === 'over';

/** Par défense : liste blanche de types et de champs (aucune coordonnée de gemme de la mine ; `piece` porte la forme du joueur). */
const EVENT_FIELDS = {
  ray: ['from', 'exit', 'color'], cell: ['cell', 'color'], note: ['cell', 'color', 'mask', 'moves'],
  piece: ['id', 'o', 'x', 'y', 'moves'], 'piece-removed': ['id', 'moves'],
  locked: ['color'], solved: ['moves', 'questions'], revealed: [], over: ['reason'],
};
export const redactEvents = (events) => events.flatMap((e) => {
  const fields = EVENT_FIELDS[e.type];
  return fields ? [Object.fromEntries(['type', ...fields].map((k) => [k, e[k]]))] : [];
});

export const engine = { STATE_VERSION, createGame, applyAction, viewFor, currentSeat, isOver, redactEvents };
