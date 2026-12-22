// KAR-01/KAR-02 : génération de la grotte — graine depuis l'URL, worker de module (`engine/cave-worker.js`) avec repli
// synchrone. Ici seulement de la colle : le moteur (`engine/`) reste pur.
import { generateCave, sampleField } from '../engine/cave.js';
import { createRockTexture, createCalciteTexture } from '../engine/rock-texture.js';

const WORKER_URL = new URL('../engine/cave-worker.js', import.meta.url);

/** Graine entière de l'URL (`?seed=42`), sinon 1 (un entier sur 32 bits). */
export function seedFromSearch(search) {
  const raw = new URLSearchParams(search).get('seed');
  if (raw === null) return 1;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 0xffffffff ? n : 1;
}

/** Génère la grotte dans un worker de module ; `{ onProgress }` reçoit (valeur 0–1, étape). */
export function generateInWorker(seed, { onProgress = () => {}, WorkerClass = globalThis.Worker } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new WorkerClass(WORKER_URL, { type: 'module' });
    worker.onerror = (e) => reject(new Error(e.message ?? 'worker'));
    worker.onmessage = (event) => {
      const m = event.data;
      if (m.type === 'progress') onProgress(m.value, m.stage);
      else if (m.type === 'error') reject(new Error(m.message));
      else if (m.type === 'done') { worker.terminate(); resolve(m.result); }
    };
    worker.postMessage({ id: 1, type: 'generate', seed });
  });
}

/** Fallback synchrone (même résultat, mêmes octets). */
export async function generateSync(seed, { onProgress = () => {} } = {}) {
  const cave = generateCave(seed, { onProgress });
  return { ...cave, rock: createRockTexture(seed), calcite: createCalciteTexture(seed) };
}

/** Génère dans le worker, ou sur le fil principal si les workers de module sont indisponibles. */
export async function generate(seed, { onProgress = () => {}, WorkerClass = globalThis.Worker } = {}) {
  if (WorkerClass) {
    try { return await generateInWorker(seed, { onProgress, WorkerClass }); } catch { /* repli ci-dessous */ }
  }
  return generateSync(seed, { onProgress });
}

/** Échantillonneur du champ de la grotte générée : `sample(x, y, z)` (mêmes valeurs que dans le worker). */
export function samplerOf(result) {
  return (x, y, z) => sampleField(result.grid, x, y, z);
}
