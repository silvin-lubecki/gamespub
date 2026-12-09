// Mémoire des lieux joués (H-GEO-11), propre à ce navigateur : par liste, les derniers lieux vus en résultats (« lat,lng »), tirés
// en dernier aux parties suivantes. En salle, seule compte la mémoire de l'hôte (c'est lui qui tire les lieux).
const key = (pool) => `geo:recent:${pool}`;
/** Taille de la mémoire : 60 % de la liste (60 lieux sur 100), pour que le tirage garde toujours du choix. */
export const recentLimit = (poolSize) => Math.floor(poolSize * 0.6);

const defaultStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** Lieux récents de la liste `pool`, du plus ancien au plus récent ([] si rien, stockage absent ou illisible). */
export function loadRecent(pool, storage = defaultStorage()) {
  try {
    const list = JSON.parse(storage?.getItem(key(pool)) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
}

/** Ajoute un lieu vu (déplacé en fin s'il y était déjà), en gardant les `limit` derniers. */
export function recordRecent(pool, { lat, lng }, limit, storage = defaultStorage()) {
  const id = `${lat},${lng}`;
  const list = [...loadRecent(pool, storage).filter((x) => x !== id), id].slice(-limit);
  try { storage?.setItem(key(pool), JSON.stringify(list)); } catch { /* stockage indisponible : pas de mémoire */ }
  return list;
}
