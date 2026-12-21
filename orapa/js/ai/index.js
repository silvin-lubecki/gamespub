// ORA-14: no game AI in v2 (DESIGN.md §9) — the engine itself answers the questions. This stub only drives the single seat
// of an `?autoplay=1` demo so that the game ends on its own: it asks rays among the entries not asked yet (uniformly), then
// reveals once the 36 entries are exhausted. It never takes a note. Pure: randomness comes from the driver's `rng`.
import { ENTRIES } from '../engine/coords.js';

const freeRays = (state) => ENTRIES.filter((from) => !state.rays.some((r) => r.from === from));

export const bots = {
  chooseAction(state, seat, level, rng) {
    const free = freeRays(state);
    return free.length ? { type: 'ray', from: free[Math.floor(rng() * free.length)] } : { type: 'reveal' };
  },
  // Without randomness (fallback of the bot driver): first free entry, else reveal.
  fallback: (state) => (freeRays(state)[0] ? { type: 'ray', from: freeRays(state)[0] } : { type: 'reveal' }),
};
