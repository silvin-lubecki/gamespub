// KAR-02 (DESIGN §7, §8) : amorçage de la vue — détection WebGL2, introduction, gestes, boucle rAF, qualité, dérive,
// hooks de débogage (`?debug=1`). Seul module de `js/ui/` (hormis `controls.js`) à toucher au DOM.
import * as THREE from '../vendor/three/three.module.min.js';
import { bindControls } from './controls.js';
import { generate, samplerOf, seedFromSearch } from './generate.js';
import { createOrbit, orbit, zoom, pan, stepOrbit, resolveCollisions, screenRay, raycastField, cameraBasis, ORBIT } from '../gl/camera.js';
import { createRenderer } from '../gl/renderer.js';
import { createQualityController } from '../gl/quality.js';
import { createSimulation } from '../engine/sim.js';
import { pickSpeleothem } from '../gl/speleothems.js';
import { createTimeline, createSeeker, mountTimebar, planSteps, formatDate, yearFromSearch, speedFromSearch } from './timebar.js';
import { mountCards } from './cards.js';

const IDLE_DRIFT_MS = 8000; // DESIGN §7 : après 8 s sans entrée, la caméra dérive.
const DRIFT_RATE = Math.PI / 180 / 1000; // ~1°/s en lacet.

/** Faux WebGL2 visible ? (try/catch : `getContext` peut renvoyer null ou lever.) */
export function hasWebGL2(doc = document) {
  const canvas = doc.createElement('canvas');
  try { return !!canvas.getContext('webgl2'); } catch { return false; }
}

/** « Entrer » / « Entrer sans son » : mémorise `karst:sound` et referme l'intro (DESIGN §8.1). */
export function enterCave({ doc = document, win = window, onStart = () => {}, muted = false } = {}) {
  doc.getElementById('intro').hidden = true;
  try { win.localStorage.setItem('karst:sound', muted ? 'off' : 'on'); } catch { /* stockage refusé */ }
  onStart();
}

/**
 * `boot({ document, window, cave })` : crée le rendu, les gestes et la boucle. `cave` : résultat de `generate` (KAR-01).
 * Retourne les crochets de débogage — `{ ready, seed, stats, camera, setQuality, version, dispose }` — utilisés par les
 * tests e2e via `?debug=1`.
 */
export async function boot({ document: doc = document, window: win = window, cave } = {}) {
  const version = doc.querySelector('meta[name="version"]')?.content ?? 'dev';
  const canvas = doc.getElementById('scene');
  const status = doc.getElementById('status');
  if (!hasWebGL2(doc)) {
    status.hidden = true;
    doc.getElementById('unsupported').hidden = false;
    return { ready: false, seed: cave.seed, version };
  }

  const reducedMotion = !!win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const sample = samplerOf(cave);
  const center = cave.skeleton?.roomCenter ?? [0, 0, 0];
  const cam = createOrbit({ target: center, yaw: Math.PI, pitch: 0.15, distance: 3.5 });

  // Qualité (DESIGN §7.8) : Auto par défaut, mémorisée dans localStorage, jamais dans l'état du moteur.
  let savedLevel = null;
  try { savedLevel = win.localStorage.getItem('karst:quality'); } catch { /* stockage refusé */ }
  const level = savedLevel === 'haute' || savedLevel === 'basse' ? savedLevel : 'auto';

  const renderer = createRenderer({
    canvas, context: canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }), cave, reducedMotion,
    onContextLost: () => { status.hidden = false; status.textContent = 'Contexte graphique perdu — reprise en cours…'; },
    onContextRestored: () => { status.textContent = ''; status.hidden = true; },
  });
  const controller = createQualityController({
    level,
    devicePixelRatio: win.devicePixelRatio ?? 1,
    onApply: (state) => renderer.applyQuality(state),
  });

  // Boucle : une seule rAF, temps injecté, aucun objet three créé ici (les rayures sont créées une fois, hors boucle).
  const scratch = { rayO: new THREE.Vector3(), rayD: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), fallback: cam.target.clone() };
  let raf = 0, running = false, entered = false, started = false;
  let idleSince = 0, lastT = 0, driftOn = !reducedMotion, lastStats = null, frameMs = 1000 / 60, frameCount = 0;
  const debugOn = new URLSearchParams(win.location.search).get('debug') === '1';
  const debugEl = doc.getElementById('debug');

  const controls = bindControls(canvas, {
    onOrbit: (dx, dy) => { orbit(cam, dx, dy); idleSince = lastT; },
    onPan: (dx, dy) => {
      const basis = cameraBasis(cam, scratch.right, scratch.up);
      pan(cam, dx, dy, { right: basis.right, up: basis.up, heightPx: canvas.clientHeight || 1 });
      idleSince = lastT;
    },
    onZoom: (f) => { zoom(cam, f); idleSince = lastT; },
    onTap: (x, y) => { idleSince = lastT; pickAt(x, y); },
    onDrag: (active) => { if (active) idleSince = lastT; },
    onDoubleTap: (x, y) => {
      idleSince = lastT;
      const rect = canvas.getBoundingClientRect();
      const ndcX = ((x - rect.left) / (rect.width || 1)) * 2 - 1;
      const ndcY = -(((y - rect.top) / (rect.height || 1)) * 2 - 1);
      const { origin, dir } = screenRay(cam, ndcX, ndcY, (rect.width || 1) / (rect.height || 1), scratch.rayO, scratch.rayD);
      const hit = raycastField(sample, origin, dir);
      if (hit) { // glissement de la cible vers le point touché (§7.2), reculé de 0,35 m par raycastField
        cam.slide = { from: cam.target.clone(), to: hit, t: 0 };
        if (reducedMotion) { cam.target.copy(hit); cam.slide = null; }
        zoom(cam, 0.6);
      }
    },
  });
  win.addEventListener('resize', () => renderer.resize());

  // KAR-05 (DESIGN §8.2) : simulation (année `?an=`, défaut aujourd'hui), chronologie, rejeu par tranches, barre temporelle, fiches.
  const sim = createSimulation({ seed: cave.seed, cave });
  const year0 = yearFromSearch(win.location.search);
  sim.jumpTo(year0);
  const timeline = createTimeline({ year: year0, speed: speedFromSearch(win.location.search) });
  const seeker = createSeeker(sim);
  const timebar = mountTimebar(doc, timeline, { onSeek: (year) => seeker.seek(year) });
  timebar.sync();
  const cards = mountCards(doc);
  const pickAt = (x, y) => {
    const rect = canvas.getBoundingClientRect();
    const ndcX = ((x - rect.left) / (rect.width || 1)) * 2 - 1;
    const ndcY = -(((y - rect.top) / (rect.height || 1)) * 2 - 1);
    const { origin, dir } = screenRay(cam, ndcX, ndcY, (rect.width || 1) / (rect.height || 1), scratch.rayO, scratch.rayD);
    const hit = pickSpeleothem(sim.state, [origin.x, origin.y, origin.z], [dir.x, dir.y, dir.z]);
    if (hit) cards.show(hit, { describe: sim.describe, year: timeline.year }); else cards.hide();
  };

  // Introduction (DESIGN §8.1) : « Entrer » (son) ou « Entrer sans son » ; le son lui-même arrive avec KAR-06.
  doc.getElementById('intro').hidden = false;
  const enter = (muted) => () => { entered = true; enterCave({ doc, win, onStart: () => {}, muted }); };
  doc.getElementById('btn-enter').addEventListener('click', enter(false));
  doc.getElementById('btn-enter-muted').addEventListener('click', enter(true));

  // HUD (§7.2) : nouvelle grotte, dérive, à propos.
  const hud = doc.getElementById('hud');
  hud.hidden = false;
  const btnDrift = doc.getElementById('btn-drift');
  btnDrift.disabled = reducedMotion;
  btnDrift.addEventListener('click', () => { driftOn = !driftOn; btnDrift.setAttribute('aria-pressed', String(driftOn)); });
  doc.getElementById('btn-new').addEventListener('click', () => {
    // Graine suivante déterministe simple (pas de Math.random : le moteur reste pur).
    win.location.search = `?seed=${(cave.seed * 48271) % 0x7fffffff}`;
  });
  doc.getElementById('btn-about').addEventListener('click', () => {
    doc.getElementById('about-seed').textContent = String(cave.seed);
    doc.getElementById('about-version').textContent = version === 'dev' ? 'dev' : `v${version}`;
    doc.getElementById('about').showModal();
  });
  doc.getElementById('about-close').addEventListener('click', () => doc.getElementById('about').close());
  const select = doc.getElementById('quality');
  select.value = level;
  select.addEventListener('change', () => {
    controller.setLevel(select.value);
    try { win.localStorage.setItem('karst:quality', select.value); } catch { /* stockage refusé */ }
  });

  function frame(t) {
    raf = 0;
    const dt = lastT ? Math.min((t - lastT) / 1000, 0.25) : 1 / 60;
    lastT = t;
    frameMs = frameCount ? 0.9 * frameMs + 0.1 * dt * 1000 : dt * 1000;
    frameCount += 1;
    if (!started) { started = true; status.hidden = true; }
    if (!renderer.lost) {
      if (driftOn && entered && t - idleSince > IDLE_DRIFT_MS) orbit(cam, DRIFT_RATE * dt * 1000, 0, 1);
      stepOrbit(cam, dt, { dragging: controls.dragging, reducedMotion });
      resolveCollisions(cam, sample, scratch.fallback);
      const dy = timeline.advance(dt);
      if (dy > 0) for (const step of planSteps(dy)) sim.step(step);
      if (seeker.tick() || dy > 0) timebar.sync();
      timebar.tick(t);
      if (cards.shown && frameCount % 30 === 0) cards.refresh(timeline.year);
      renderer.render(cam, t / 1000, sim);
      lastStats = renderer.stats();
      controller.observe(frameMs, dt);
      if (debugOn && frameCount % 30 === 0) {
        const q = controller.state;
        debugEl.hidden = false;
        debugEl.value = `${(1000 / frameMs).toFixed(1)} i/s · ${frameMs.toFixed(1)} ms\n`
          + `${lastStats.triangles.toLocaleString('fr-FR')} triangles · ${lastStats.calls} appels\n`
          + `DPR ${lastStats.dpr.toFixed(2)} · ombres ${lastStats.shadow} px · ${lastStats.hdr ? 'HDR' : 'SDR'} · ${q.level}${q.tier === null ? '' : `/${q.tier}`}\n`
          + `${formatDate(timeline.year)} · ${sim.state.living} vivants · ${Math.round(lastStats.speleothems).toLocaleString('fr-FR')} tris spéléothèmes · ${timeline.speed.toLocaleString('fr-FR')} ans/s${timeline.paused ? ' · pause' : ''}`;
      }
    }
    if (running) raf = win.requestAnimationFrame(frame);
  }
  running = true;
  idleSince = win.performance.now();
  raf = win.requestAnimationFrame(frame);

  return {
    get ready() { return !!lastStats; },
    get seed() { return cave.seed; },
    get stats() { return lastStats; },
    get camera() { return cam; },
    setQuality: (l) => controller.setLevel(l),
    get version() { return version; },
    get entered() { return entered; },
    get year() { return timeline.year; },
    get living() { return sim.state.living; },
    get sim() { return sim; },
    get timeline() { return timeline; },
    get speleothems() { return renderer.speleothems; },
    seek: (year) => { timeline.seek(year); seeker.seek(year); timebar.sync(); },
    enter,
    dispose() { running = false; if (raf) win.cancelAnimationFrame(raf); controls.detach(); renderer.dispose(); },
  };
}

/** Point d'entrée : graine → génération (worker de module, repli synchrone) → rendu. */
export async function startApp({ document: doc = document, window: win = window } = {}) {
  const seed = seedFromSearch(win.location.search);
  const status = doc.getElementById('status');
  const onProgress = (value, stage) => { status.textContent = `Génération : ${Math.round(value * 100)} % (${stage})`; };
  const cave = await generate(seed, { onProgress, WorkerClass: globalThis.Worker });
  return boot({ document: doc, window: win, cave });
}
