// Moteur pur et déterministe : deviner où l'on est, de manche en manche, chacun à son tour. État JSON, rng dans l'état.
import { seedState, shuffleState } from '../../common/engine/rng.js';
import { DEFAULT_POOL, POOL_IDS, poolById } from '../spots.js';
import { haversineKm, isValidCoord, scoreForDistance } from './scoring.js';

export const STATE_VERSION = 3; // 3 : listes de lieux (réglage `pool`) et barème par liste ; les parties sauvegardées avant ne sont pas reprises
export const ROUND_OPTIONS = [3, 5, 10];
export const TIMEOUT_OPTIONS = [0, 60, 120, 300];
export const DEFAULT_SETTINGS = Object.freeze({ totalRounds: 5, timeout: 120, pool: DEFAULT_POOL });

/** Réglages complets (champs absents → défaut) ou null si une valeur n'est pas proposée. */
export function normalizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  // Le formulaire (common/ui/solo-setup.js) livre des chaînes pour les listes déroulantes : on convertit.
  const num = (value, fallback) => (value == null || value === '' ? fallback : Number(value));
  const totalRounds = num(source.totalRounds, DEFAULT_SETTINGS.totalRounds);
  const timeout = num(source.timeout, DEFAULT_SETTINGS.timeout);
  const pool = source.pool == null || source.pool === '' ? DEFAULT_SETTINGS.pool : source.pool;
  if (!ROUND_OPTIONS.includes(totalRounds) || !TIMEOUT_OPTIONS.includes(timeout) || !POOL_IDS.includes(pool)) return null;
  return { totalRounds, timeout, pool };
}

/** Lieux de la partie : tirage déterministe distinct dans la liste `poolId` (H-GEO-2) ; les lieux non tirés forment la réserve
 * (`spare`) qui remplace un lieu sans panorama (action `skip`). */
export function drawTargets(totalRounds, rngState, poolId = DEFAULT_POOL) {
  const shuffled = shuffleState(poolById(poolId).spots, rngState);
  const spots = shuffled.array.map(([lat, lng, label, country]) => ({ lat, lng, label, country }));
  return { targets: spots.slice(0, totalRounds), spare: spots.slice(totalRounds), rng: shuffled.rng };
}

export function createGame({ seed, names, seatCount, settings }) {
  const normalized = normalizeSettings(settings);
  if (!normalized) throw new Error('geoguessr: réglages invalides');
  if (!Number.isInteger(seatCount) || seatCount < 1 || names.length < seatCount) throw new Error('geoguessr: sièges invalides');
  if (normalized.totalRounds > poolById(normalized.pool).spots.length) throw new Error('geoguessr: liste de lieux trop petite');
  const { targets, spare, rng } = drawTargets(normalized.totalRounds, seedState(seed), normalized.pool);
  return {
    v: STATE_VERSION,
    seatCount,
    names: names.slice(0, seatCount),
    settings: normalized,
    rng,
    round: 0,
    totalRounds: normalized.totalRounds,
    phase: 'explore',
    targets,
    spare,
    current: 0,
    guesses: Array(seatCount).fill(null),
    roundScores: Array(seatCount).fill(null),
    scores: Array(seatCount).fill(0),
    ranking: null,
  };
}

export function parseAction(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.type === 'guess') return isValidCoord(raw.lat, raw.lng) ? { type: 'guess', lat: raw.lat, lng: raw.lng } : null;
  if (raw.type === 'timeout' || raw.type === 'next' || raw.type === 'skip') return { type: raw.type };
  return null;
}

export function applyAction(state, seat, action) {
  const refusal = (error) => ({ ok: false, error });
  if (state.phase === 'over') return refusal('over');
  if (action?.type === 'next') {
    if (state.phase !== 'results') return refusal('bad-phase');
    if (seat !== 0) return refusal('not-host');
    if (state.round + 1 >= state.totalRounds) {
      // Classement : score décroissant, puis ordre de devinette, c'est-à-dire ordre des sièges (H-GEO-6).
      const ranking = state.scores.map((score, s) => [score, s]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, s]) => s);
      return { ok: true, state: { ...state, phase: 'over', current: 0, ranking }, events: [{ type: 'over', ranking }] };
    }
    const round = state.round + 1;
    return {
      ok: true,
      state: { ...state, round, phase: 'explore', current: 0, guesses: Array(state.seatCount).fill(null), roundScores: Array(state.seatCount).fill(null) },
      events: [{ type: 'next', round }],
    };
  }
  if (state.phase !== 'explore') return refusal('bad-phase');
  if (seat !== state.current) return refusal('not-your-turn');
  if (action?.type === 'skip') {
    // Lieu sans panorama (constaté par le client) : remplacé par le prochain lieu de la réserve, avant toute devinette de la manche.
    if (state.roundScores.some((s) => s !== null)) return refusal('bad-phase');
    if (!state.spare?.length) return refusal('no-spare');
    const targets = state.targets.slice();
    targets[state.round] = state.spare[0];
    return { ok: true, state: { ...state, targets, spare: state.spare.slice(1) }, events: [{ type: 'skip', round: state.round }] };
  }
  const target = state.targets[state.round];
  let score = 0;
  let guess = null;
  let type = 'timeout';
  if (action?.type === 'guess') {
    if (!isValidCoord(action.lat, action.lng)) return refusal('bad-action');
    guess = { lat: action.lat, lng: action.lng };
    score = scoreForDistance(haversineKm(guess, target), poolById(state.settings.pool));
    type = 'guess';
  } else if (action?.type !== 'timeout') {
    return refusal('bad-action');
  }
  const guesses = state.guesses.slice();
  const roundScores = state.roundScores.slice();
  const scores = state.scores.slice();
  guesses[seat] = guess;
  roundScores[seat] = score;
  scores[seat] += score;
  // Tour suivant : premier siège pas encore joué, en balayant depuis le suivant.
  const pending = [];
  for (let k = 1; k <= state.seatCount; k++) pending.push((seat + k) % state.seatCount);
  const nextSeat = pending.find((s) => roundScores[s] === null);
  const events = [{ type, seat, score }];
  if (nextSeat === undefined) {
    events.push({ type: 'results', round: state.round });
    return { ok: true, state: { ...state, phase: 'results', current: 0, guesses, roundScores, scores }, events };
  }
  return { ok: true, state: { ...state, current: nextSeat, guesses, roundScores, scores }, events };
}

/** Vue d'un siège : lieu et devinettes des autres masqués hors résultats (H-GEO-5). */
export function viewFor(state, seat) {
  const reveal = state.phase !== 'explore';
  const target = state.targets[Math.min(state.round, state.targets.length - 1)];
  return {
    you: seat,
    seatCount: state.seatCount,
    names: state.names.slice(),
    settings: state.settings,
    round: state.round,
    totalRounds: state.totalRounds,
    phase: state.phase,
    current: currentSeat(state),
    scores: state.scores.slice(),
    roundScores: state.roundScores.slice(),
    guesses: state.guesses.map((g, s) => (reveal || s === seat ? g : null)),
    distances: reveal ? state.guesses.map((g) => (g ? Math.round(haversineKm(g, target)) : null)) : null,
    // Le siège au trait reçoit la position (panorama, GEO-02), jamais le nom ni le pays avant les résultats.
    target: reveal ? target : (state.phase === 'explore' && state.current === seat ? { lat: target.lat, lng: target.lng } : null),
    ranking: state.ranking ? state.ranking.slice() : null,
  };
}

/** Événements visibles par un siège : les devinettes (et leurs points) des autres sont masquées hors résultats (H-GEO-5). */
export function redactEvents(events, you) {
  return events.filter((e) => e.type === 'guess' || e.type === 'timeout' ? e.by === you : true);
}

export const currentSeat = (state) => (state.phase === 'over' ? null : state.current);
export const isOver = (state) => state.phase === 'over';

export const engine = { STATE_VERSION, createGame, parseAction, applyAction, viewFor, currentSeat, isOver, redactEvents };
