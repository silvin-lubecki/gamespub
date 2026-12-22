// KAR-05 (DESIGN §8.2) : barre temporelle — constantes pures (six vitesses, aujourd'hui, horizon), date en français, curseur par
// morceaux (10 % du parcours couvrent les 100 000 premières années), chronologie (avance avec report des fractions d'année, pause,
// fin de cycle), rejeu vers une année par tranches (`createSeeker`), paramètres d'URL ; `mountTimebar` lie le DOM. Aucun three.js.
export const SPEEDS = Object.freeze([1, 100, 1000, 10_000, 100_000, 1_000_000]); // ans par seconde
export const DEFAULT_SPEED = 100;
export const TODAY = 20_000; // année de la simulation affichée « aujourd'hui » (§5.1 : le premier cycle finit ici)
export const HORIZON = 3_000_000;
export const MAX_STEP = 10_000; // ans par pas de simulation pendant un rejeu
export const FADE_MS = 4000; // la barre s'estompe après 4 s sans interaction (§8.2)
export const SPLIT = 0.1, SPLIT_YEAR = 100_000; // curseur : premier dixième → [0 ; 100 000]

const NNBSP = '\u202f';
const group = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, NNBSP);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** « −20 000 ans » (passé), « aujourd'hui », « 180 000 ans » (futur), « 2,98 Ma » (≥ 1 Ma) — écart à aujourd'hui, séparateur fine insécable. */
export function formatDate(year) {
  const y = Math.round(year) - TODAY;
  if (y === 0) return "aujourd'hui";
  if (y < 0) return `−${group(-y)} ans`;
  if (y >= 1_000_000) return `${(y / 1_000_000).toFixed(2).replace('.', ',')} Ma`;
  return `${group(y)} ans`;
}

/** Curseur ∈ [0 ; 1] → année (entier) : [0 ; 0,1] → [0 ; 100 000], [0,1 ; 1] → [100 000 ; 3 000 000]. */
export function sliderToYear(s) {
  s = clamp(s, 0, 1);
  return Math.round(s <= SPLIT ? (s / SPLIT) * SPLIT_YEAR : SPLIT_YEAR + ((s - SPLIT) / (1 - SPLIT)) * (HORIZON - SPLIT_YEAR));
}

/** Année → curseur ∈ [0 ; 1] (réciproque exacte aux arrondis près). */
export function yearToSlider(year) {
  const y = clamp(year, 0, HORIZON);
  return y <= SPLIT_YEAR ? (y / SPLIT_YEAR) * SPLIT : SPLIT + ((y - SPLIT_YEAR) / (HORIZON - SPLIT_YEAR)) * (1 - SPLIT);
}

/** Découpe `years` en pas ≤ `maxStep` (le dernier plus court) : `planSteps(25 000)` → [10 000, 10 000, 5 000]. */
export function planSteps(years, maxStep = MAX_STEP) {
  const out = [];
  let rest = Math.max(0, Math.floor(years));
  while (rest > 0) { const s = Math.min(maxStep, rest); out.push(s); rest -= s; }
  return out;
}

/** Paramètres d'URL : `?an=20000&vitesse=1000` (valeurs invalides → défauts). */
export function yearFromSearch(search) {
  const raw = new URLSearchParams(search).get('an');
  if (raw === null) return TODAY;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(clamp(n, 0, HORIZON)) : TODAY;
}
export function speedFromSearch(search) {
  const raw = new URLSearchParams(search).get('vitesse');
  if (raw === null) return DEFAULT_SPEED;
  const n = Number(raw);
  return SPEEDS.includes(n) ? n : DEFAULT_SPEED;
}

/**
 * Chronologie : `advance(dt)` (secondes) retourne les années entières à simuler (report de la part fractionnaire d'une frame à
 * l'autre), nulle en pause ou en fin de cycle (3 Ma). `seek`, `setSpeed`, `pause`, `toggle` sont purs en année de simulation.
 */
export function createTimeline({ year = TODAY, speed = DEFAULT_SPEED, paused = false } = {}) {
  const t = { year: clamp(Math.round(year), 0, HORIZON), speed: SPEEDS.includes(speed) ? speed : DEFAULT_SPEED, paused, carry: 0 };
  return {
    get year() { return t.year; },
    get speed() { return t.speed; },
    get paused() { return t.paused; },
    get ended() { return t.year >= HORIZON; },
    advance(dt) {
      if (t.paused || t.year >= HORIZON || !(dt > 0)) return 0;
      t.carry += dt * t.speed;
      const dy = Math.min(Math.floor(t.carry), HORIZON - t.year);
      t.carry -= Math.floor(t.carry);
      t.year += dy;
      return dy;
    },
    seek(year) { t.year = clamp(Math.round(year), 0, HORIZON); t.carry = 0; },
    setSpeed(speed) { if (SPEEDS.includes(speed)) t.speed = speed; },
    pause(paused = true) { t.paused = !!paused; },
    toggle() { t.paused = !t.paused; },
  };
}

/**
 * Rejeu vers une année (§8.2) par tranches : en arrière, `jumpTo` immédiat (points de contrôle) ; en avant, pas de ≤ `maxStep`
 * tant que `budgetMs` n'est pas épuisé — même résultat que `jumpTo(target)` (fenêtres ancrées du moteur). `tick()` → true tant que
 * le rejeu occupe la frame.
 */
export function createSeeker(sim, { maxStep = MAX_STEP, budgetMs = 8, now = () => performance.now() } = {}) {
  let target = null;
  return {
    get target() { return target; },
    get busy() { return target !== null; },
    seek(year) {
      const y = clamp(Math.round(year), 0, HORIZON);
      if (y < sim.state.year) { sim.jumpTo(y); target = null; return; }
      if (y > sim.state.year) target = y;
    },
    tick() {
      if (target === null) return false;
      const t0 = now();
      while (sim.state.year < target && now() - t0 < budgetMs) sim.step(Math.min(maxStep, target - sim.state.year));
      if (sim.state.year >= target) target = null;
      return true;
    },
  };
}

/**
 * `mountTimebar(doc, timeline, hooks)` : lie `#timebar` (bouton pause, vitesses, date, curseur) à la chronologie. Événements stables
 * par `data-act` (pause, speed, seek). `sync()` rafraîchit les textes, `tick(nowMs)` estime la barre après 4 s sans interaction
 * (piloté par la boucle, aucun setTimeout). `hooks` : { onSeek(year, final), onSpeed(speed), onPause(paused), now() } —
 * l'horloge (ms) est injectable pour les tests.
 */
export function mountTimebar(doc, timeline, { onSeek = () => {}, onSpeed = () => {}, onPause = () => {}, now = () => performance.now() } = {}) {
  const bar = doc.querySelector('#timebar');
  const pauseBtn = bar.querySelector('[data-act="pause"]');
  const speedInput = bar.querySelector('[data-act="speed"]');
  const slider = bar.querySelector('[data-act="seek"]');
  const date = bar.querySelector('[data-role="date"]');
  const speedLabel = bar.querySelector('[data-role="speed-label"]');
  let lastInput = 0, dragging = false;
  const touch = () => { lastInput = now(); };
  const pause = () => {
    if (timeline.ended) { timeline.seek(TODAY); timeline.pause(false); onSeek(TODAY, true); }
    else timeline.toggle();
    onPause(timeline.paused);
    touch(); sync();
  };
  const setSpeed = () => { const v = SPEEDS[Number(speedInput.value)]; timeline.setSpeed(v); onSpeed(v); touch(); sync(); };
  const seek = (final) => { const y = sliderToYear(Number(slider.value) / 1000); timeline.seek(y); onSeek(y, final); touch(); sync(); };
  pauseBtn.addEventListener('click', pause);
  speedInput.addEventListener('input', setSpeed);
  speedInput.addEventListener('change', setSpeed);
  slider.addEventListener('pointerdown', () => { dragging = true; touch(); });
  slider.addEventListener('input', () => seek(false));
  slider.addEventListener('change', () => { dragging = false; seek(true); });
  bar.addEventListener('pointerdown', touch);
  doc.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat) return;
    const tag = e.target?.localName;
    if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'button') return;
    e.preventDefault?.();
    pause();
  });

  function sync() {
    if (date) date.textContent = formatDate(timeline.year);
    if (speedLabel) speedLabel.textContent = `${group(timeline.speed)} ans/s`;
    if (speedInput && !dragging) speedInput.value = String(SPEEDS.indexOf(timeline.speed));
    if (slider && !dragging) slider.value = String(Math.round(yearToSlider(timeline.year) * 1000));
    if (pauseBtn) {
      const label = timeline.ended ? 'Recommencer' : timeline.paused ? 'Reprendre' : 'Pause';
      pauseBtn.setAttribute('aria-label', label);
      pauseBtn.setAttribute('aria-pressed', String(timeline.paused || timeline.ended));
      pauseBtn.dataset.label = label;
      pauseBtn.textContent = timeline.ended ? '↺' : timeline.paused ? '▶' : '❚❚';
    }
  }

  return {
    bar, pauseBtn, speedInput, slider,
    sync,
    tick(nowMs) {
      const idle = !dragging && (nowMs ?? now()) - lastInput > FADE_MS;
      if (idle) bar.classList.add('idle'); else bar.classList.remove('idle');
    },
    wake() { touch(); },
  };
}
