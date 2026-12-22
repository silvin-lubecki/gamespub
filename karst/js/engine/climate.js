// KAR-04 (DESIGN §5.8, H-KAR-8) : climat commun à la salle sur 3 millions d'années, pur et déterministe.
// `m(y)` ∈ [0,2 ; 2,5] : humide et chaud vers 2,5, glaciaire vers 0,3. Évalué par pas de 10 ans (valeur constante sur le pas) ;
// `summarize(y0, y1)` donne les sommes exactes d'un intervalle (pas à pas, sans boucle par point) : le moteur (sim.js) et
// les lois (growth.js) n'utilisent qu'elles, donc l'état ne dépend pas du découpage en pas (aux sommes flottantes près).
import { mulberry32 } from '../../common/engine/rng.js';
import { createNoise } from './noise.js';

export const CLIMATE_STEP = 10; // ans (§5.8)
export const GLACIAL = Object.freeze({ period: 100_000, interglacial: 12_000, transition: 2_000, warm: 0.35, cold: -0.66 });
export const VISIT_YEAR = 20_000; // « aujourd'hui » : au milieu d'un interglaciaire (§5.8)
export const HORIZON = 3_000_000; // an 3 000 000
export const M_MIN = 0.2;
export const M_MAX = 2.5;
const TAU = 2 * Math.PI;
// Union Float32/Uint32 pour trier exactement les m par leurs bits (m > 0 : les bits croissent avec la valeur).
const f32u = new Float32Array(1), f32b = new Uint32Array(f32u.buffer);
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** `createClimate(seed)` → `{ seed, phase, m(year), glacial(year), glacialG(year), at(i), cumulative(y), summarize(y0, y1) }`. */
export function createClimate(seed) {
  const rng = mulberry32((seed ^ 0x434c494d) >>> 0); // « CLIM »
  const phi1 = rng() * TAU;
  // L'interglaciaire (12 000 ans) est centré sur l'année de visite, à ± 3 000 ans près selon la graine.
  const phase = (GLACIAL.interglacial / 2 - VISIT_YEAR + (rng() - 0.5) * 6_000) % GLACIAL.period;
  const noise = createNoise((seed ^ 0x434c494d) >>> 0);
  const steps = Math.ceil(HORIZON / CLIMATE_STEP) + 1;
  const cache = new Float32Array(steps).fill(NaN); // m par pas de 10 ans, construit paresseusement
  let cum = null; // somme cumulée Σ m·10 (Float64Array), construite paresseusement

  /** Cycle glaciaire G(y) : +0,35 dans l'interglaciaire, −0,55 dans le glaciaire, transitions lissées sur 2 000 ans. */
  function glacialG(year) {
    const c = ((year + phase) % GLACIAL.period + GLACIAL.period) % GLACIAL.period;
    const h = GLACIAL.transition / 2;
    const s = smoothstep(-h, h, c) * (1 - smoothstep(GLACIAL.interglacial - h, GLACIAL.interglacial + h, c));
    return GLACIAL.cold + (GLACIAL.warm - GLACIAL.cold) * s;
  }

  /** `m(year)` : 1 + 0,30 sin(2πy/11) + 0,20 sin(2πy/230 + φ₁) + 0,35·fbm1(y/90) + G(y), borné. */
  function m(year) {
    const y = Math.max(0, year);
    const v = 1 + 0.30 * Math.sin(TAU * y / 11) + 0.20 * Math.sin(TAU * y / 230 + phi1) + 0.35 * noise.fbm1(y / 90) + glacialG(y);
    return v < M_MIN ? M_MIN : v > M_MAX ? M_MAX : v;
  }

  /** Valeur du pas de 10 ans d'indice i (constante sur [10 i, 10 i + 10)). */
  function at(i) {
    if (i < 0 || i >= steps) return m(i * CLIMATE_STEP); // hors cache : hors horizon, calcule directement (le garde doit précéder la lecture du cache, sinon `cache[i]` hors bornes rend `undefined`)
    let v = cache[i];
    if (Number.isNaN(v)) {
      cache[i] = m(i * CLIMATE_STEP); // stocke en Float32 puis relit : la valeur retournée est toujours celle du cache,
      v = cache[i]; // sinon le premier appel rendrait le Float64 et les suivants le Float32 (rejeu non déterministe)
    }
    return v;
  }

  /** Somme cumulée C(y) = Σ m sur les pas entiers ≤ y (en années de climat) ; construite paresseusement. */
  function cumulative(y) {
    if (!cum) {
      cum = new Float64Array(steps + 1);
      for (let i = 0; i < steps; i++) cum[i + 1] = cum[i] + at(i) * CLIMATE_STEP;
    }
    const i = Math.min(steps, Math.max(0, Math.floor(y / CLIMATE_STEP)));
    return cum[i] + (y - i * CLIMATE_STEP) * at(i);
  }

  /** Comme `summarize` mais sans tri ni préfixes : seules les sommes scalaires sont garanties (T, sumM, gT…).
   * `advanceDrapery` ne lit que sumM et T — le tri de 1 000 échantillons par draperie née coûtait ~0,1 ms/pas. */
  function summarizeScalars(y0, y1) {
    const T = y1 - y0;
    out.T = T; out.sumM = 0; out.sumQ = 0; out.S2 = 0; out.gT = 0; out.gS2 = 0; out.n = 0;
    let i = Math.floor(y0 / CLIMATE_STEP);
    const iEnd = Math.ceil(y1 / CLIMATE_STEP);
    let runQ = 0;
    for (; i < iEnd; i++) {
      const a = Math.max(y0, i * CLIMATE_STEP), b = Math.min(y1, (i + 1) * CLIMATE_STEP);
      const w = b - a;
      if (!(w > 0)) continue;
      const mv = at(i);
      const al = 0.5 + 0.5 * mv;
      const q = mv * al;
      out.sumM += mv * w;
      out.sumQ += q * w;
      const s2 = runQ * w + 0.5 * q * w * w;
      out.S2 += s2;
      if (mv < 0.5) { out.gT += w; out.gS2 += s2; }
      runQ += q * w;
    }
    return out;
  }

  // Tampons réutilisés par summarize (aucune allocation par pas).
  const maxSamples = Math.ceil(10_000 / CLIMATE_STEP) + 3;
  const sortM = new Float64Array(maxSamples);
  const sortW = new Float64Array(maxSamples);
  const keys = new Float64Array(maxSamples); // clés de tri (bits de m)·1024 + indice
  const tmpM = new Float64Array(maxSamples), tmpW = new Float64Array(maxSamples);
  const order = new Uint16Array(maxSamples);
  const out = {
    T: 0, sumM: 0, sumQ: 0, S2: 0, gT: 0, gS2: 0, n: 0,
    m: new Float64Array(maxSamples), w: new Float64Array(maxSamples),
    pw: new Float64Array(maxSamples + 1), pa: new Float64Array(maxSamples + 1), pa2: new Float64Array(maxSamples + 1), pq: new Float64Array(maxSamples + 1),
  };

  /**
   * Sommes exactes de l'intervalle [y0, y1) pour m constant par pas de 10 ans. Réutilise le même objet (à consommer avant l'appel suivant).
   * - T, sumM = ∫ m, sumQ = ∫ q avec q = m (0,5 + 0,5 m) (facteur commun des flux), S2 = ∫ q(u) (y1 − u) du (intégrale seconde) ;
   * - gT, gS2 : mêmes intégrales restreintes aux années glaciaires (m < 0,5) ;
   * - n échantillons triés par m décroissant : m[], w[] (poids en années) et les préfixes pw, pa (∫ 0,5 + 0,5 m), pa2 (∫ (0,5 + 0,5 m)²), pq (∫ q).
   */
  function summarize(y0, y1) {
    const T = y1 - y0;
    out.T = T; out.sumM = 0; out.sumQ = 0; out.S2 = 0; out.gT = 0; out.gS2 = 0; out.n = 0;
    if (!(T > 0)) {
      out.pw[0] = out.pa[0] = out.pa2[0] = out.pq[0] = 0;
      return out;
    }
    let i = Math.floor(y0 / CLIMATE_STEP);
    const iEnd = Math.ceil(y1 / CLIMATE_STEP);
    let runQ = 0;
    let n = 0;
    for (; i < iEnd; i++) {
      const a = Math.max(y0, i * CLIMATE_STEP), b = Math.min(y1, (i + 1) * CLIMATE_STEP);
      const w = b - a;
      if (!(w > 0)) continue;
      const mv = at(i);
      const al = 0.5 + 0.5 * mv;
      const q = mv * al;
      out.sumM += mv * w;
      out.sumQ += q * w;
      const s2 = runQ * w + 0.5 * q * w * w;
      out.S2 += s2;
      if (mv < 0.5) { out.gT += w; out.gS2 += s2; }
      runQ += q * w;
      sortM[n] = mv; sortW[n] = w; n++;
    }
    out.n = n;
    if (n > maxSamples) throw new Error(`summarize(${y0}, ${y1}) : fenêtre > 10 000 ans — tampons de tri dépassés (le moteur n'utilise que des pas ≤ MAX_STEP)`);
    // Tri par m décroissant : clé Float64 exacte = (bits Float32 de m)·1024 + indice, tri natif croissant, lecture
    // inversée. Ordre identique au tri par insertion stable (m décroissant, égalités par indice croissant), mais
    // O(n log n) : une fenêtre de 10 000 ans compte 1 000 échantillons et le tri par insertion coûtait ~0,3 ms.
    for (let k = 0; k < n; k++) {
      f32u[0] = sortM[k];
      keys[k] = f32b[0] * 1024 + k;
    }
    keys.subarray(0, n).sort();
    for (let k = 0; k < n; k++) {
      const s = keys[n - 1 - k] % 1024; // décroissant ; indice récupéré par modulo (clés entières exactes)
      tmpM[k] = sortM[s]; tmpW[k] = sortW[s];
    }
    sortM.set(tmpM.subarray(0, n)); sortW.set(tmpW.subarray(0, n));
    out.pw[0] = out.pa[0] = out.pa2[0] = out.pq[0] = 0;
    for (let k = 0; k < n; k++) {
      const al = 0.5 + 0.5 * sortM[k];
      out.m[k] = sortM[k]; out.w[k] = sortW[k];
      out.pw[k + 1] = out.pw[k] + sortW[k];
      out.pa[k + 1] = out.pa[k] + al * sortW[k];
      out.pa2[k + 1] = out.pa2[k] + al * al * sortW[k];
      out.pq[k + 1] = out.pq[k] + al * sortM[k] * sortW[k];
    }
    return out;
  }

  /** Part glaciaire (m < 0,5) d'une période de 100 000 ans débutant à `from` (test §9.2). */
  function glacialShare(from, years = GLACIAL.period) {
    let g = 0;
    for (let y = from; y < from + years; y += CLIMATE_STEP) if (m(y) < 0.5) g++;
    return g / (years / CLIMATE_STEP);
  }

  return { seed, phase, phi1, m, glacialG, at, cumulative, summarize, summarizeScalars, glacialShare };
}

/** Climat constant `m` (tests §5.9, §9.2 f) : même interface, résumés exacts. */
export function constantClimate(value = 1) {
  const out = { T: 0, sumM: 0, sumQ: 0, S2: 0, gT: 0, gS2: 0, n: 1, m: new Float64Array(1), w: new Float64Array(1), pw: new Float64Array(2), pa: new Float64Array(2), pa2: new Float64Array(2), pq: new Float64Array(2) };
  const al = 0.5 + 0.5 * value, q = value * al;
  return {
    seed: null, phase: 0, constant: value,
    m: () => value,
    glacialG: () => 0,
    at: () => value,
    cumulative: (y) => value * y,
    summarize: (y0, y1) => {
      const T = Math.max(0, y1 - y0);
      out.T = T; out.sumM = value * T; out.sumQ = q * T; out.S2 = 0.5 * q * T * T;
      out.gT = value < 0.5 ? T : 0; out.gS2 = value < 0.5 ? out.S2 : 0;
      out.m[0] = value; out.w[0] = T; out.pw[0] = out.pa[0] = out.pa2[0] = out.pq[0] = 0;
      out.pw[1] = T; out.pa[1] = al * T; out.pa2[1] = al * al * T; out.pq[1] = q * T;
      return out;
    },
    summarizeScalars: (y0, y1) => {
      const T = Math.max(0, y1 - y0);
      const s = { T, sumM: value * T, sumQ: q * T, S2: 0.5 * q * T * T, gT: value < 0.5 ? T : 0, gS2: value < 0.5 ? 0.5 * q * T * T : 0, n: 1 };
      return s;
    },
  };
}
