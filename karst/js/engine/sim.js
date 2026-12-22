// KAR-04 (DESIGN §5.8, §5.12, §9.2) : simulation déterministe de la salle sur 3 millions d'années.
// État = fonction de (graine, année) : les tirages sont indexés (drips.js), les intégrales exactes par pas, et un saut en
// arrière rejoue depuis un point de contrôle. Pur : aucun DOM, aucun three.js, aucun Math.random.
import { createClimate } from './climate.js';
import { createNoise } from './noise.js';
import { createDrip, createDrapery, advancePoint, advanceDrapery, fossilize, profileVolume, R_TIP } from './growth.js';
import {
  HAZARD, CAPACITY, BIRTH_MEAN, DRAPERY_MEAN, sampleCeiling, initialPoints, tryBirth, drawDripAttrs, drawDrapery,
  createSpacing, hashSeed,
} from './drips.js';
import { mulberry32 } from '../../common/engine/rng.js';

export const MAX_STEP = 10_000; // plus grand pas traité d'un bloc (summarize est alloué pour 10 000 ans)
export const CHECKPOINT_EVERY = 250_000; // ans
export const CHECKPOINT_MAX = 13;

/** Tirage uniforme du flux de détachement d'un point : (graine, id, numéro de rupture, k). */
const drawBreak = (seed) => (id, breaks, k) => mulberry32(hashSeed(seed, id, 0x424b, breaks, k))();

/**
 * `createSimulation({ seed, cave, climate? })` → { state, step(years), jumpTo(year), inspect(id), describe(obj),
 * serialize(), restore(json), checkpoints }. `cave` vient de generateCave ; le bruit est recréé s'il est absent (worker).
 */
export function createSimulation({ seed, cave, climate }) {
  const cl = climate ?? createClimate(seed);
  const noise = cave.noise ?? createNoise(seed);
  const samples = sampleCeiling(cave, noise);
  const spacing = createSpacing();
  const state = {
    seed, year: 0, nextBirth: -BIRTH_MEAN * Math.log(1 - mulberry32(hashSeed(seed, 0x42))()),
    nextDrapery: -DRAPERY_MEAN * Math.log(1 - mulberry32(hashSeed(seed, 0x44))()),
    birthCount: 0, draperyCount: 0, living: 0,
    points: [], draperies: [], debris: [],
  };
  const ctx = { climate: cl, hazard: HAZARD, draw: drawBreak(seed), onBreak: onBreak };

  function onBreak(p, volume, year) {
    const rng = mulberry32(hashSeed(seed, p.id, 0x444542)); // « DEB »
    state.debris.push({ id: p.id, n: p.breaks, x: p.x, y: p.floorY, z: p.z, v: Math.round(volume), year: Math.round(year), r: 0.5 + 0.5 * rng() });
  }

  /** Genèse (an 0) : les points initiaux sont posés sur le plafond éclairci. */
  function genesis() {
    const init = initialPoints(samples, seed, cave.grid);
    for (let i = 0; i < init.length; i += 4) {
      const pos = { x: init[i], y: init[i + 1], z: init[i + 2], floorY: init[i + 3] };
      const attrs = drawDripAttrs(seed, state.points.length, pos, 0);
      const p = createDrip(attrs);
      state.points.push(p);
      spacing.add(p.x, p.z, false);
    }
    state.living = state.points.length;
  }

  function objectCount() {
    return state.points.length + state.draperies.length + state.debris.length;
  }

  /** Naissances (Poisson 1/250 an) et draperies (1/5 000 an) entre `from` et `to`, dans la limite de la capacité. */
  function births(from, to) {
    while (state.nextBirth < to) {
      const born = state.nextBirth;
      state.nextBirth += -BIRTH_MEAN * Math.log(1 - mulberry32(hashSeed(seed, state.birthCount, 0x504f49))());
      state.birthCount++;
      if (state.living >= CAPACITY.living || objectCount() >= CAPACITY.objects) continue;
      const id = state.birthCount; // index du flux (points.length figerait le tirage après un échec)
      const pos = tryBirth(samples, seed, id, spacing, cave.grid);
      if (!pos) continue;
      const p = createDrip(drawDripAttrs(seed, id, pos, born));
      state.points.push(p);
      spacing.add(p.x, p.z, false);
      state.living++;
      advancePoint(p, cl.summarize(born, to), born, to, ctx); // pousse depuis son année exacte de naissance
      if (p.dried >= 0) { state.living--; spacing.setFossil(p.x, p.z, true); }
    }
    while (state.nextDrapery < to) {
      const born = state.nextDrapery;
      state.nextDrapery += -DRAPERY_MEAN * Math.log(1 - mulberry32(hashSeed(seed, state.draperyCount, 0x4444))());
      state.draperyCount++;
      if (state.living >= CAPACITY.living || objectCount() >= CAPACITY.objects) continue;
      const id = state.draperyCount; // idem : index du flux, non de la liste
      const attrs = drawDrapery(seed, id, samples, cave, noise, spacing, born);
      if (!attrs) continue;
      const d = createDrapery(attrs);
      state.draperies.push(d);
      state.living++;
      advanceDrapery(d, cl.summarizeScalars(born, to), born, to); // ne lit que sumM/T : pas de tri nécessaire
      // Correctif : poser `dried` ici aussi, sinon le tick suivant redécrémentait `living` (le point pose `dried >= 0`, la
      // draperie n'avait pas d'équivalent — `living` devenait négatif à longue échéance).
      if (d.stopped || to >= d.end) { state.living--; spacing.setFossil(d.pts[0], d.pts[2], true); d.dried = 1; }
    }
  }

  /** Un pas [year, y1). */
  function tick(y1) {
    const y0 = state.year;
    births(y0, y1);
    const S = cl.summarize(y0, y1);
    const pts = state.points;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      // Correctif : les points de la genèse (born = 0) n'ont pas été pré-avancés, contrairement aux nouveau-nés de
      // `births` (nés exactement à y0 > 0, déjà poussés jusqu'à y1). Sans l'exception `y0 === 0`, les points initiaux
      // perdaient toute leur première fenêtre de croissance (10 000 ans aux pas max).
      // Les fossiles sont écartés avant l'appel (advancePoint les ignorait aussi, mais ~400 appels par pas coûtaient
      // ~0,05 ms pour rien à longue échéance) ; l'exception `y0 === 0` vaut pour la genèse (voir plus haut).
      if (p.dried >= 0 || (p.born >= y0 && !(p.born === 0 && y0 === 0))) continue;
      advancePoint(p, S, y0, y1, ctx);
      if (p.dried >= 0) { state.living--; spacing.setFossil(p.x, p.z, true); }
    }
    const dr = state.draperies;
    for (let i = 0; i < dr.length; i++) {
      const d = dr[i];
      if (d.stopped || d.dried || d.born >= y0) continue;
      advanceDrapery(d, S, y0, y1);
      if (d.stopped) { state.living--; spacing.setFossil(d.pts[0], d.pts[2], true); d.dried = 1; }
      else if (y1 >= d.end) { state.living--; spacing.setFossil(d.pts[0], d.pts[2], true); d.dried = 1; }
    }
    state.year = y1;
  }

  // Points de contrôle : instantanés tous les 250 000 ans (13 au plus), pour revenir en arrière sans tout rejouer.
  const checkpoints = [];
  function maybeCheckpoint() {
    const k = Math.floor(state.year / CHECKPOINT_EVERY);
    if (k >= 1 && k > checkpoints.length - 1 && checkpoints.length < CHECKPOINT_MAX + 1) {
      checkpoints.push({ year: state.year, state: structuredClone(state) });
    }
  }

  function advance(to) {
    // Fenêtres canoniques ancrées à 0 (multiples de MAX_STEP) : tout enchaînement de step/jumpTo vers des cibles
    // multiples de MAX_STEP produit exactement les mêmes fenêtres — donc un état bit à bit identique (rejeu).
    while (state.year < to) tick(Math.min(to, (Math.floor(state.year / MAX_STEP) + 1) * MAX_STEP));
    maybeCheckpoint();
  }

  /** Avance de `years` (ou jusqu'à `year` si `absolute`). */
  function step(years) {
    advance(Math.min(3_000_000, state.year + Math.max(0, years)));
    return state;
  }

  /** Va à l'année `year` : en arrière, restaure le dernier point de contrôle ≤ year puis rejoue par pas de 2 000 ans. */
  function jumpTo(year) {
    year = Math.max(0, Math.min(3_000_000, Math.round(year)));
    if (year < state.year) {
      let k = -1;
      for (let i = 0; i < checkpoints.length; i++) if (checkpoints[i].year <= year) k = i;
      restore(structuredClone(k >= 0 ? checkpoints[k].state : checkpoints[0].state)); // checkpoints[0] = genèse (cloné : restore ne doit pas corrompre le point de contrôle)
    }
    advance(year);
    return state;
  }

  // (les points de contrôle démarrent à la genèse, ajoutée après genesis() ci-dessous)

  /** État sérialisable (JSON) : les tampons ne contiennent que leur partie utilisée. */
  function serialize() {
    const cut = (a, n) => Array.from(a.subarray(0, n));
    return {
      ...state,
      points: state.points.map((p) => ({ ...p, rings: cut(p.rings, p.ringCount), hist: cut(p.hist, p.histCount) })),
      draperies: state.draperies.map((d) => ({ ...d, pts: Array.from(d.pts, (v) => Math.round(v * 1e3) / 1e3) })), // 3 décimales (mm) : sans arrondi, 554 draperies × ~100 coordonnées dépassaient 1 Mo de JSON
    };
  }

  /** Recharge un état sérialisé (même graine). */
  function restore(json) {
    Object.assign(state, { ...json, points: [], draperies: [], debris: json.debris.map((d) => ({ ...d })) });
    for (const p of json.points) {
      const q = createDrip(p);
      Object.assign(q, p);
      q.rings = new Uint16Array(Math.max(64, p.rings.length)); q.rings.set(p.rings); q.ringCount = p.ringCount ?? p.rings.length;
      q.hist = new Uint16Array(Math.max(32, p.hist.length)); q.hist.set(p.hist); q.histCount = p.histCount ?? p.hist.length;
      state.points.push(q);
    }
    for (const d of json.draperies) state.draperies.push({ ...d, pts: new Float32Array(d.pts) });
    state.debris = json.debris.map((d) => ({ ...d }));
    // Grille spatiale reconstruite (vivants / fossiles) — `clear()` vide la grille dense et son repli Map.
    spacing.clear();
    for (const p of state.points) spacing.add(p.x, p.z, p.dried >= 0);
    for (const d of state.draperies) spacing.add(d.pts[0], d.pts[2], !!d.dried);
  }

  /** Description d'un objet (pour l'UI, KAR-05) : type, dimensions, âge, anneaux, forme. */
  function describe(obj) {
    if (obj.pts) {
      return { type: 'draperie', born: obj.born, end: obj.end, h: Math.round(obj.h), long: Math.round(obj.pts.length / 4 * 10) / 10, v: obj.v, thick: obj.thick, fossil: !!obj.dried };
    }
    if (obj.r !== undefined && obj.v !== undefined && !obj.tau) {
      return { type: 'debris', x: obj.x, y: obj.y, z: obj.z, v: obj.v, r: obj.r, year: obj.year };
    }
    const rBase = Math.max(R_TIP, Math.sqrt((11 * obj.Vf) / (3 * Math.PI * Math.pow(Math.max(obj.L, 1), 11 / 3))) * Math.pow(Math.max(obj.L, 1), 4 / 3));
    let type = obj.columnYear >= 0 ? 'colonne' : obj.breaks > 0 ? 'moignon' : 'stalactite';
    if (obj.L < 1000) type = 'germination'; // L en mm : jeune = moins d'un mètre
    const shape = rBase / Math.max(obj.L, 1) < 0.05 ? 'fistuleuse' : obj.beta > 1.2 ? 'renflée' : 'classique';
    let terraces = 0;
    for (let i = 2; i < obj.ringCount; i++) if (obj.rings[i] < obj.rings[i - 2] && obj.rings[i - 1] <= obj.rings[i]) terraces++;
    return {
      type, shape, id: obj.id, born: Math.round(obj.born), dried: obj.dried < 0 ? null : Math.round(obj.dried), columnYear: obj.columnYear < 0 ? null : Math.round(obj.columnYear),
      L: Math.round(obj.L), H: Math.round(obj.H), V: Math.round(obj.V), breaks: obj.breaks, eternal: !!obj.eternal,
      rings: obj.ringCount, terraces, tau: Math.round(obj.tau), dc: Math.round(obj.dc * 100) / 100,
    };
  }

  /** Objet (point, draperie) le plus proche de (x, y, z) en mètres, à moins de `radius` m. */
  function inspect(x, y, z, radius = 0.5) {
    let best = null, bd = radius * radius;
    for (const p of state.points) {
      const dx = p.x - x, dz = p.z - z;
      const yTop = p.y - p.L / 1000, yBot = p.floorY;
      const dy = y < yTop ? yTop - y : y > yBot ? y - yBot : 0;
      const d = dx * dx + dz * dz + dy * dy;
      if (d < bd) { bd = d; best = p; }
    }
    for (const d of state.draperies) {
      const dx = d.pts[0] - x, dz = d.pts[2] - z, dy = Math.max(0, y - d.pts[1]);
      const dist = dx * dx + dz * dz + dy * dy;
      if (dist < bd) { bd = dist; best = d; }
    }
    return best ? describe(best) : null;
  }

  genesis();
  checkpoints.push({ year: 0, state: structuredClone(state) }); // point de contrôle de genèse (rejeu arrière depuis 0)
  return { state, step, jumpTo, inspect, describe, serialize, restore, checkpoints, climate: cl, samples, spacing, advance };
}

/** Volume d'un profil (exposé pour les tests de bilan). */
export { profileVolume, fossilize };
