// ORA-18 : formes à poser (DESIGN.md §17.5–17.7). Pures, sans DOM : palette, accrochage, rotation, conversion pointeur → plateau,
// polygones des formes posées. Le geste (Pointer Events) vit dans `solo-screen.js` ; les tests injectent `rectOf`.
import { COLS, ROWS, WIDTH, HEIGHT, cellName } from '../engine/coords.js';
import { GEMS, SHAPES, shapeOf, gemColor, gemVertices } from '../engine/gems.js';
import { gemOutline } from '../engine/outline.js';
import { el, svg } from '../../common/ui/svg.js';
import { toView, VIEW_W, VIEW_H, PAD, UNIT } from './board-svg.js';
import { NOTE_HEX } from './notes-popup.js';

export const PIECE_LABELS = { rouge: 'Rouge', jaune: 'Jaune', bleu: 'Bleu', 'blanc-carre': 'Carré blanc', 'blanc-triangle': 'Triangle blanc' };
export const PIECES_HINT = 'Glissez une forme sur le plateau, touchez-la pour la tourner, glissez-la hors du plateau pour la retirer.';
export const REMOVE_HINT = 'Relâchez pour retirer la forme.';
export const DRAG_THRESHOLD = 8; // px : en dessous, c'est un toucher (rotation), pas un glissement
const TOUCH_LIFT = 48; // px : le fantôme s'élève sous un doigt pour rester visible

const f = (n) => String(Math.round(n * 100) / 100);
const pieceName = (id) => PIECE_LABELS[id] ?? id;
const pieceColor = (id) => gemColor({ id });
const isWhite = (color) => color === 'blanc';

/** Dessin d'une forme dans son orientation (repère de sa boîte, une unité de demi-case) ; taille en px d'une demi-case. */
export function pieceShapeSvg(id, o, { cls = '', unit = 8 } = {}) {
  const s = SHAPES[id]?.orients[o];
  const color = pieceColor(id);
  if (!s || !color) return '';
  const lines = s.lines.map((l) => el('line', { x1: l[0][0], y1: l[0][1], x2: l[1][0], y2: l[1][1], class: 'ora-piece-line' })).join('');
  return svg({ w: s.w + 2, h: s.h + 2, fluid: false, viewBox: `-1 -1 ${s.w + 2} ${s.h + 2}`, width: (s.w + 2) * unit, height: (s.h + 2) * unit,
    class: `ora-piece-shape${isWhite(color) ? ' is-blanc' : ''}${cls ? ` ${cls}` : ''}`, style: `--note:${NOTE_HEX[color]}`, 'aria-hidden': 'true' },
  el('polygon', { points: s.verts.map((p) => p.join(',')).join(' '), class: 'ora-piece-face' }) + lines);
}

/** Palette des cinq formes (ordre de `GEMS`), au-dessus du plateau. Posée : marqueur et bouton ✕ ; verrouillée : cadenas, désactivée.
 * `orients` : orientation courante de chaque forme de la palette ; `removing` : la palette s'illumine « Retirer ». */
export function palettePiecesHtml(view, orients = {}, { removing = false } = {}) {
  const cell = (g) => {
    const p = view.pieces?.find((x) => x.id === g.id) ?? null;
    const locked = view.locked?.[g.color] === true;
    const o = orients[g.id] ?? p?.o ?? 0;
    const state = `${p ? ' posée' : ''}${locked ? ', verrouillée' : ''}`;
    const btn = el('button', { type: 'button', 'data-piece': g.id, 'data-piece-drag': true, 'data-piece-palette': g.id,
      class: `ora-piece-btn${p ? ' is-placed' : ''}${locked ? ' is-locked' : ''}`, disabled: locked || undefined, 'data-locked': locked || undefined,
      'aria-label': `${pieceName(g.id)}${state} : toucher pour tourner, glisser pour ${p ? 'déplacer' : 'poser'}` },
    pieceShapeSvg(g.id, o) + (p ? el('span', { class: 'ora-piece-dot', 'aria-hidden': 'true' }) : '')
      + (locked ? el('span', { class: 'ora-lock', 'aria-hidden': 'true' }, '🔒') : ''));
    const remove = p && !locked ? el('button', { type: 'button', class: 'ora-piece-remove', 'data-piece-remove': g.id, 'aria-label': `Retirer ${pieceName(g.id)}` }, '✕') : '';
    return el('div', { class: `ora-piece-slot${p ? ' is-placed' : ''}`, 'data-piece-slot': g.id }, [btn, remove]);
  };
  return `<div class="ora-pieces${removing ? ' is-remove' : ''}" role="group" aria-label="Formes à poser">${GEMS.map(cell).join('')}</div>
<p class="ora-pieces-hint">${removing ? REMOVE_HINT : PIECES_HINT}</p>`;
}

/** Polygones des formes posées sur le plateau (`data-piece-drag` : glisser = déplacer, toucher = popup de la case sous le doigt).
 * Couleur verrouillée : dessinée, non saisissable. */
export function piecesHitSvg(pieces = [], locked = {}) {
  const poly = (p) => {
    const color = pieceColor(p.id);
    const isLocked = locked[color] === true;
    const a = { 'data-piece': p.id, style: `--note:${NOTE_HEX[color]}`,
      class: `ora-piece-hit${isWhite(color) ? ' is-blanc' : ''}${isLocked ? ' is-locked' : ''}` };
    const points = gemVertices(p).map((v) => toView(v).map(f).join(',')).join(' ');
    return el('polygon', { points, ...a, ...(isLocked ? { 'aria-hidden': 'true' } : { 'data-piece-drag': true, role: 'button', tabindex: 0,
      'aria-label': `${pieceName(p.id)} posée : glisser pour la déplacer, toucher pour ses notes` }) });
  };
  return `<g class="ora-pieces-layer">${pieces.map(poly).join('')}</g>`;
}

/** Aperçu pointillé de la forme pendant le glissement. */
export const previewSvg = (gem) => el('polygon', { points: gemVertices(gem).map((v) => toView(v).map(f).join(',')).join(' '),
  class: `ora-piece-preview${isWhite(pieceColor(gem.id)) ? ' is-blanc' : ''}`, style: `--note:${NOTE_HEX[pieceColor(gem.id)]}` });

/** Pointeur (px du plateau rendu) → coordonnées du plateau (demi-unités). 360 px de large → 528 unités. */
export function clientToBoard(rect, clientX, clientY) {
  return [((clientX - rect.left) * VIEW_W) / rect.width - PAD, ((clientY - rect.top) * VIEW_H) / rect.height - PAD].map((v) => v / UNIT);
}

/** Écart de saisie (demi-unités) entre le pointeur et l'origine de la forme : centre pour la palette, point saisi sur le plateau. */
export function grabOffset(id, o, gem, X, Y) {
  const s = SHAPES[id]?.orients[o];
  if (!s) return null;
  return gem && Number.isFinite(X) ? [X - gem.x, Y - gem.y] : [s.w / 2, s.h / 2];
}

/** Position arrondie (coordonnées paires) d'une forme suivie par le pointeur, bornée au plateau ; null à plus d'une demi-case hors
 * de la grille (le joueur retire la forme). `grab` : voir `grabOffset`. */
export function snapPiece(id, o, X, Y, grab) {
  const s = SHAPES[id]?.orients[o];
  if (!s || ![X, Y].every(Number.isFinite)) return null;
  if (X < -1 || X > WIDTH + 1 || Y < -1 || Y > HEIGHT + 1) return null;
  const [gx, gy] = grab ?? [s.w / 2, s.h / 2];
  const snap = (v, g, max) => Math.min(Math.max(2 * Math.round((v - g) / 2), 0), max);
  return { id, o, x: snap(X, gx, WIDTH - s.w), y: snap(Y, gy, HEIGHT - s.h) };
}

/** Quart de tour sur le plateau (DESIGN.md §17.4) : autour du centre de la boîte, ramené dans le plateau par décalage pair. */
export function rotateInPlace(gem) {
  const s = shapeOf(gem);
  if (!s) return null;
  const orients = SHAPES[gem.id].orients;
  const o = (gem.o + 1) % orients.length;
  const t = orients[o];
  const clamp = (v, max) => Math.max(0, Math.min(v, max)); // bornes paires : le résultat reste pair
  return { id: gem.id, o, x: clamp(gem.x + (s.w - t.w) / 2, WIDTH - t.w), y: clamp(gem.y + (s.h - t.h) / 2, HEIGHT - t.h) };
}

/** Relâchement : sur le plateau → poser / déplacer ; sur la palette → retirer ; ailleurs → rien. */
export function dropAction({ id, o, preview, overPalette }) {
  if (preview) return { type: 'piece', id, o, x: preview.x, y: preview.y };
  return overPalette ? { type: 'piece-remove', id } : null;
}

/** Case du plateau sous un pointeur (coordonnées plateau) ; null hors grille. */
export function cellUnder(X, Y) {
  const x = Math.floor(X / 2);
  const y = Math.floor(Y / 2);
  return x >= 0 && x < COLS && y >= 0 && y < ROWS ? cellName(x, y) : null;
}

/** Première case du contour d'une forme posée (popup au clavier). */
export const firstCell = (gem) => gemOutline(gem)?.[0]?.cell ?? null;

/** Fantôme de glissement : balisage à une taille donnée (px par demi-case du plateau rendu). */
export const ghostHtml = (id, o, unit) => `<div class="ora-drag-ghost" data-drag-ghost aria-hidden="true">${pieceShapeSvg(id, o, { unit })}</div>`;

/** Taille du fantôme et position (bord supérieur gauche, px écran) : centré sous le pointeur, élevé de 48 px sous un doigt. */
export function ghostBox(gem, clientX, clientY, unit, touch) {
  const s = SHAPES[gem.id].orients[gem.o];
  return { width: (s.w + 2) * unit, height: (s.h + 2) * unit, left: clientX - ((s.w + 2) * unit) / 2, top: clientY - ((s.h + 2) * unit) / 2 - (touch ? TOUCH_LIFT : 0) };
}
