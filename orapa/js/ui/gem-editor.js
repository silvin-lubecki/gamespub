// ORA-04 : éditeur de gemmes (DESIGN.md §8.2), partagé par la pose (ORA-04) et la proposition (ORA-05).
// `createGemEditor()` est un modèle pur (sans DOM, testé sous Node) ; `mountGemEditor` branche le pointeur et le clavier
// sur un conteneur et ne fait que re-rendre des chaînes SVG. La légalité est immédiate : `checkPartial` sur les gemmes
// posées + le fantôme, gemme cachée (H-ORA-5), puis `validatePlacement` complet quand les cinq sont posées.
import { esc } from '../../common/ui/svg.js';
import { GEM_IDS, SHAPES } from '../engine/gems.js';
import { checkPartial, hiddenGem, validatePlacement, randomPlacement } from '../engine/placement.js';
import { WIDTH, HEIGHT } from '../engine/coords.js';
import { LIFT, GEM_LABELS, anchorAt, shifted, turned, clientToBoard, boardSvg, gemMiniSvg } from './board-svg.js';

/** Motif lisible d'un refus de placement. */
export const PLACEMENT_ERRORS = Object.freeze({
  'bad-gems': 'il faut les cinq gemmes',
  'bad-placement': 'position non alignée sur la grille',
  'out-of-board': 'dépasse le plateau',
  overlap: 'chevauche une gemme',
  'edge-contact': 'touche une gemme par un côté',
  hidden: 'est entièrement cachée',
  'no-exit': 'bloque un rayon à l’intérieur de la mine',
});
/** `null` si la mine (même partielle) est légale, sinon `{ code, gem, text }`. */
export function placementError(gems) {
  const err = checkPartial(gems);
  if (err) return { ...err, text: `${GEM_LABELS[err.gem?.id] ?? 'Une gemme'} ${PLACEMENT_ERRORS[err.code]}.` };
  const k = hiddenGem(gems);
  if (k >= 0) return { code: 'hidden', gem: gems[k], text: `${GEM_LABELS[gems[k].id]} ${PLACEMENT_ERRORS.hidden}.` };
  const full = gems.length === GEM_IDS.length ? validatePlacement(gems) : null;
  return full ? { ...full, text: PLACEMENT_ERRORS[full.code] } : null;
}

/**
 * Modèle de l'éditeur : `placed` (gemmes posées, dans l'ordre du catalogue), `selected` (id ou null), `ghost` (gemme en
 * cours de glisser). `grab(id, point)` prend une gemme (de la barre ou posée, en gardant son orientation) et la fait
 * suivre `moveTo(point)` ; `drop(moved)` la pose, ou la remet à sa place si le doigt n'a pas bougé (simple sélection).
 */
export function createGemEditor({ gems = [] } = {}) {
  let placed = GEM_IDS.map((id) => gems.find((g) => g.id === id)).filter(Boolean).map((g) => ({ ...g }));
  let selected = null;
  let ghost = null;
  let origin = null;
  const find = (id) => placed.find((g) => g.id === id);
  const all = () => (ghost ? [...placed, ghost] : placed);
  const model = {
    get placed() { return placed.map((g) => ({ ...g })); },
    get selected() { return selected; },
    get ghost() { return ghost ? { ...ghost } : null; },
    get error() { return placementError(all()); },
    /** `true` quand les cinq gemmes sont posées et forment une mine valide. */
    get valid() { return !ghost && placed.length === GEM_IDS.length && validatePlacement(placed) === null; },
    all,
    select(id) { if (GEM_IDS.includes(id)) selected = id; },
    /** Prend la gemme `id` (posée ou de la barre, orientation conservée) et l'ancre au point `[X, Y]` (demi-unités). */
    grab(id, point) {
      if (!GEM_IDS.includes(id) || ghost) return false;
      origin = find(id) ?? null;
      placed = placed.filter((g) => g.id !== id);
      const o = origin?.o ?? 0;
      selected = id;
      ghost = anchorAt(id, o, point);
      return true;
    },
    moveTo([X, Y]) { if (ghost) ghost = anchorAt(ghost.id, ghost.o, [X, Y]); },
    /** Termine la prise : pose la gemme, ou la remet d'où elle vient si elle n'a pas été déplacée. */
    drop(moved) {
      if (!ghost) return;
      if (!moved && origin) placed = [...placed.filter((g) => g.id !== origin.id), origin].sort((a, b) => GEM_IDS.indexOf(a.id) - GEM_IDS.indexOf(b.id));
      else if (moved) placed = [...placed.filter((g) => g.id !== ghost.id), ghost].sort((a, b) => GEM_IDS.indexOf(a.id) - GEM_IDS.indexOf(b.id));
      ghost = null;
      origin = null;
    },
    cancel() { model.drop(false); },
    /** ⟳ / R : orientation suivante de la gemme sélectionnée (posée ou fantôme). */
    rotate() {
      if (ghost) { ghost = turned(ghost); return true; }
      const g = find(selected);
      if (!g) return false;
      placed = placed.map((p) => (p === g ? turned(g) : p));
      return true;
    },
    /** Retirer / Supprimer : la gemme sélectionnée retourne dans la barre. */
    remove() {
      if (!find(selected)) return false;
      placed = placed.filter((g) => g.id !== selected);
      return true;
    },
    /** Flèches : déplace la gemme posée ; une gemme de la barre sélectionnée part du centre du plateau. */
    nudge(dx, dy) {
      if (ghost) { ghost = shifted(ghost, dx, dy); return true; }
      const g = find(selected);
      if (g) placed = placed.map((p) => (p === g ? shifted(g, dx, dy) : p));
      else {
        if (!GEM_IDS.includes(selected)) return false;
        placed = [...placed, anchorAt(selected, 0, [WIDTH / 2, HEIGHT / 2])];
      }
      return true;
    },
    /** Tirage local `randomPlacement` : les cinq gemmes sont posées et restent modifiables. */
    randomize(rng) {
      const p = randomPlacement(rng);
      placed = p.map((g) => ({ ...g }));
      ghost = null;
      origin = null;
      selected = null;
    },
    /** Pose les gemmes données (pré-remplissage « Remplir » à partir des notes, ORA-06) ; elles restent modifiables. */
    load(gems) {
      placed = GEM_IDS.map((id) => gems.find((g) => g.id === id)).filter(Boolean).map((g) => ({ ...g }));
      ghost = null; origin = null; selected = null;
    },
    reset() { placed = []; ghost = null; origin = null; selected = null; },
  };
  return model;
}

/** Boutons de la barre : une gemme posée y prend un contour gris ; la sélection est annoncée par `aria-pressed`. */
export function barHtml(model) {
  const byId = new Map(model.placed.map((g) => [g.id, g]));
  return `<div class="ora-bar" role="group" aria-label="Gemmes">${GEM_IDS.map((id) => {
    const placed = byId.has(id);
    const sel = model.selected === id && !model.ghost;
    return `<button type="button" class="ora-gem-btn${placed ? ' is-placed' : ''}${sel ? ' is-selected' : ''}" data-gem="${id}" data-focus="gem-${id}" `
      + `aria-pressed="${sel}" aria-label="${esc(GEM_LABELS[id])}${placed ? ', posée' : ', à poser'}" title="${esc(GEM_LABELS[id])}">${gemMiniSvg(id, { placed })}</button>`;
  }).join('')}</div>`;
}

/** Commandes : ⟳ (R) et Retirer (Suppr), actives quand une gemme est sélectionnée. */
export function controlsHtml(model) {
  const has = model.selected !== null;
  const placed = model.placed.some((g) => g.id === model.selected) || model.ghost !== null;
  return `<div class="ora-controls">`
    + `<button type="button" class="btn secondary" data-act="rotate" data-focus="rotate" aria-keyshortcuts="R"${has ? '' : ' disabled'}>⟳ Tourner <kbd>R</kbd></button>`
    + `<button type="button" class="btn secondary" data-act="remove" data-focus="remove" aria-keyshortcuts="Delete"${placed ? '' : ' disabled'}>Retirer <kbd>Suppr</kbd></button></div>`;
}

/** Motif du refus en cours (région vivante : le texte est posé hors du HTML re-rendu). */
export const messageText = (model) => model.error?.text ?? '';

/** Rendu complet de l'éditeur (barre, plateau, commandes). */
export function editorHtml(model, { label = 'Ma mine' } = {}) {
  return `<div class="ora-editor">${barHtml(model)}`
    + `<div class="ora-board-wrap">${boardSvg({ gems: model.placed, ghost: model.ghost, error: model.error, label })}</div>`
    + controlsHtml(model) + '</div>';
}

const KEYS = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] };

/**
 * Monte l'éditeur dans `host` : `model` (créé par `createGemEditor`), `onChange(model)` après chaque modification,
 * et `render()` pour repeindre après une modification directe du modèle. Retourne `{ render, dispose }`.
 */
export function mountGemEditor(host, model, { onChange = () => {}, doc = host.ownerDocument } = {}) {
  const root = doc.createElement('div');
  root.className = 'ora-editor-root';
  root.setAttribute('tabindex', '-1');
  host.append(root);
  const live = doc.createElement('p');
  live.className = 'sr-only';
  live.setAttribute('role', 'status');
  host.append(live);
  let drag = null; // { moved, startX, startY, offset } ; `offset` : écart doigt ↔ centre du fantôme (demi-unités)
  let focusKey = null;

  const render = () => {
    root.innerHTML = editorHtml(model);
    live.textContent = messageText(model);
    if (focusKey) {
      const t = root.querySelector(`[data-focus="${focusKey}"]`);
      if (t && !t.disabled) t.focus?.();
      else { focusKey = null; root.focus?.(); }
    }
  };
  const boardPoint = (e) => {
    const rect = root.querySelector('.ora-board-svg')?.getBoundingClientRect?.();
    return rect ? clientToBoard(e.clientX, e.clientY, rect) : [0, 0];
  };
  const done = () => { render(); onChange(model); };
  const gemId = (t) => t?.closest?.('[data-gem]')?.dataset.gem ?? null;

  const onPointerDown = (e) => {
    if (drag) return;
    const id = gemId(e.target);
    const onBoard = Boolean(e.target.closest?.('.ora-board-svg'));
    if (!id && onBoard && model.selected !== null) {
      // Pose au doigt : la gemme sélectionnée (de la barre ou posée) vient se poser là où l'on touche.
      const p = boardPoint(e);
      model.grab(model.selected, p);
      model.drop(true);
      e.preventDefault();
      focusKey = `gem-${model.selected}`;
      done();
      return;
    }
    if (!id) return;
    e.preventDefault();
    const fromBar = Boolean(e.target.closest('.ora-bar'));
    const p = boardPoint(e);
    // ORA-09 : une gemme posée ne saute pas — le fantôme garde sa place et l'écart doigt ↔ centre est conservé pendant le
    // glisser ; depuis la barre, elle est seulement soulevée du doigt (LIFT).
    const held = fromBar ? null : model.placed.find((g) => g.id === id) ?? null;
    const s = held ? SHAPES[held.id].orients[held.o] : null;
    const offset = s ? [held.x + s.w / 2 - p[0], held.y + s.h / 2 - p[1]] : [0, -LIFT];
    model.grab(id, [p[0] + offset[0], p[1] + offset[1]]);
    drag = { moved: false, startX: e.clientX, startY: e.clientY, offset };
    focusKey = `gem-${id}`;
    root.setPointerCapture?.(e.pointerId);
    done();
  };
  const onPointerMove = (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6) drag.moved = true;
    if (drag.moved) { const p = boardPoint(e); model.moveTo([p[0] + drag.offset[0], p[1] + drag.offset[1]]); done(); }
  };
  const onPointerUp = (e) => {
    if (!drag) return;
    const { moved } = drag;
    drag = null;
    model.drop(moved);
    done();
  };
  const onClick = (e) => {
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    const id = gemId(e.target); // clavier (Entrée/Espace sur un bouton de la barre) : sélection sans glisser
    if (id) { focusKey = `gem-${id}`; model.select(id); done(); }
    else if (act === 'rotate') { focusKey = 'rotate'; model.rotate(); done(); }
    else if (act === 'remove') { focusKey = `gem-${model.selected}`; model.remove(); done(); }
  };
  const onKeyDown = (e) => {
    const d = KEYS[e.key];
    if (d && model.selected !== null) { e.preventDefault(); model.nudge(...d); done(); return; }
    if (e.key === 'r' || e.key === 'R') { if (model.rotate()) { e.preventDefault(); done(); } }
    else if (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Effacer') { if (model.remove()) { e.preventDefault(); done(); } }
    else if (e.key === 'Escape' && model.ghost) { model.cancel(); done(); }
  };
  const onFocusIn = (e) => { focusKey = e.target.closest?.('[data-focus]')?.dataset.focus ?? null; };
  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointermove', onPointerMove);
  root.addEventListener('pointerup', onPointerUp);
  root.addEventListener('pointercancel', onPointerUp);
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeyDown);
  root.addEventListener('focusin', onFocusIn);
  render();
  return { render, dispose() { root.remove(); live.remove(); } };
}
