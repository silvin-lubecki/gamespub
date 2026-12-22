// KAR-01 (DESIGN §9.1) : worker de génération. `handleMessage(data, state)` est pur (testé dans Node) et partagé avec la boucle
// du worker (`runWorker(self)`), qui ne fait que poster les réponses et transférer les tampons (zéro copie).
// Entrants : { id, type: 'generate', seed } | { id, type: 'carve', grid, band } (après un 'generate').
// Sortants : { id, type: 'progress', value, stage }*, puis { id, type: 'done', result } ou { id, type: 'error', message }.
// Aucun DOM, aucun three.js.
import { generateCave, remesh, carveFloor } from './cave.js';
import { createRockTexture, createCalciteTexture } from './rock-texture.js';

/** Tampons transférables d'un résultat (les tableaux typés sont détachés côté expéditeur après `postMessage`). */
export function transferablesOf(result) {
  const out = [];
  for (const part of [result.grid, result.mesh, result.attrs]) {
    for (const v of Object.values(part ?? {})) if (ArrayBuffer.isView(v)) out.push(v.buffer);
  }
  for (const key of ['ceiling', 'rock', 'calcite']) if (ArrayBuffer.isView(result[key])) out.push(result[key].buffer);
  return out;
}

/**
 * `handleMessage(data, state = {}, { onProgress })` → { reply, state } (sans `reply` si le message est inconnu → `error`).
 * `state.cache` ({ skeleton, noise }) est conservé entre messages pour remailler après un carve.
 */
export function handleMessage(data, state = {}, { onProgress = () => {} } = {}) {
  try {
    if (data.type === 'generate') {
      const cave = generateCave(data.seed, { onProgress: (value, stage) => onProgress({ id: data.id, type: 'progress', value, stage }) });
      const rock = createRockTexture(data.seed), calcite = createCalciteTexture(data.seed); // KAR-05 : texture 2D de calcite
      const { seed, skeleton, noise, grid, mesh, attrs, ceiling, stats } = cave;
      const result = { seed, skeleton, grid, mesh, attrs, ceiling, rock, calcite, stats };
      return { reply: { id: data.id, type: 'done', result }, state: { cache: { skeleton, noise } } };
    }
    if (data.type === 'carve') {
      if (!state.cache) throw new Error('carve avant generate');
      const grid = carveFloor(data.grid, data.band);
      const { mesh, attrs, stats } = remesh(grid, state.cache);
      return { reply: { id: data.id, type: 'done', result: { grid, mesh, attrs, stats } } };
    }
    throw new Error(`message inconnu : ${data.type}`);
  } catch (e) {
    return { reply: { id: data.id, type: 'error', message: String(e?.message ?? e) } };
  }
}

/** Boucle d'un `Worker` de module : `runWorker(self)`. Le fichier se termine par cet appel quand il tourne dans un worker. */
export function runWorker(scope) {
  let state = {};
  scope.onmessage = (event) => {
    const { reply, state: next } = handleMessage(event.data, state, { onProgress: (m) => scope.postMessage(m) });
    if (next) state = next;
    const transfer = reply.type === 'done' ? transferablesOf(reply.result) : [];
    scope.postMessage(reply, transfer);
  };
}

// Dans un worker de module : `self` existe et n'a pas de `document` (Node n'a pas de `self` global).
if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && !('document' in self)) runWorker(self);
