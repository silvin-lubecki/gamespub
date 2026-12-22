// ORA-04 : plateau SVG (DESIGN.md §8.1) — écran solo v2 (ORA-13). Fonctions pures → chaînes SVG, testables sans DOM.
// Géométrie de la vue : une demi-unité du plateau vaut `UNIT` unités du `viewBox`, avec une marge d'une case et demie (`PAD`)
// pour les étiquettes de bord et les marqueurs de laser (ORA-16 : cercle plus large en dehors de la grille, label lisible). À 360 px de large, une case (2 demi-unités) fait 36 px et une entrée (PAD) aussi : cibles ≥ 24 px.
import { el, esc, svg } from '../../common/ui/svg.js';
import { COLS, ROWS, WIDTH, HEIGHT, ENTRIES, cellName, parseEntry } from '../engine/coords.js';
import { SHAPES, shapeOf, gemVertices, gemLines } from '../engine/gems.js';
import { COLOR_LABELS, colorHex } from '../engine/colors.js';

export const UNIT = 24;
export const PAD = 3 * UNIT;
export const VIEW_W = 2 * PAD + WIDTH * UNIT;
export const VIEW_H = 2 * PAD + HEIGHT * UNIT;
const OUTLINE = '#4a4038';
/** Couleur de remplissage des pièces (les deux blanches partagent la même teinte). */
export const GEM_HEX = { rouge: '#d81f2a', jaune: '#f2d21b', bleu: '#2b6cb8', 'blanc-carre': '#ffffff', 'blanc-triangle': '#ffffff' };
const f = (n) => String(Math.round(n * 100) / 100);

/** Demi-unités du plateau → point du `viewBox`. */
export const toView = ([X, Y]) => [PAD + X * UNIT, PAD + Y * UNIT];
/** Point d'entrée `from` → coin `[x, y]` et taille `[w, h]` de sa cible (unités du `viewBox`). */
export function entryTarget(from) {
  const e = parseEntry(from);
  if (!e) return null;
  const c = 2 * UNIT;
  if (e.side === 'top') return { x: PAD + (7 - e.index) * c, y: 0, w: c, h: PAD };
  if (e.side === 'bottom') return { x: PAD + (7 - e.index) * c, y: VIEW_H - PAD, w: c, h: PAD };
  if (e.side === 'right') return { x: VIEW_W - PAD, y: PAD + e.index * c, w: PAD, h: c };
  return { x: 0, y: PAD + e.index * c, w: PAD, h: c };
}
// Les étiquettes de bord se serrent contre la grille : le reste de la marge (côté extérieur) reste libre pour les
// marqueurs de laser (ORA-16), qui ne recouvrent plus les étiquettes (17, E…).
const LABEL_POS = { top: [0.5, 0.82], right: [0.18, 0.5], bottom: [0.5, 0.18], left: [0.82, 0.5] };

/** Centre de l'étiquette d'un point d'entrée (marqueurs d'entrée/sortie de l'écran de jeu). */
export const labelCenter = (from) => {
  const t = entryTarget(from);
  if (!t) return null;
  const [fx, fy] = LABEL_POS[parseEntry(from).side];
  return [t.x + t.w * fx, t.y + t.h * fy];
};

/** Grille, étiquettes et cibles (entrées `data-from`, cases `data-cell`). */
function gridSvg({ pickEntries = false, pickCells = false } = {}) {
  const lines = [];
  for (let i = 0; i <= COLS; i++) lines.push(el('line', { x1: PAD + i * 2 * UNIT, y1: PAD, x2: PAD + i * 2 * UNIT, y2: VIEW_H - PAD }));
  for (let j = 0; j <= ROWS; j++) lines.push(el('line', { x1: PAD, y1: PAD + j * 2 * UNIT, x2: VIEW_W - PAD, y2: PAD + j * 2 * UNIT }));
  const cells = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const a = { x: PAD + x * 2 * UNIT, y: PAD + y * 2 * UNIT, width: 2 * UNIT, height: 2 * UNIT, 'data-cell': cellName(x, y) };
      cells.push(el('rect', pickCells ? { ...a, class: 'ora-cell is-pickable', tabindex: 0, role: 'button' } : { ...a, class: 'ora-cell' }));
    }
  }
  const entries = ENTRIES.map((from) => {
    const t = entryTarget(from);
    const [fx, fy] = LABEL_POS[parseEntry(from).side];
    const text = el('text', { class: 'ora-entry-label', x: f(t.x + t.w * fx), y: f(t.y + t.h * fy), 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, esc(from));
    const a = { x: t.x, y: t.y, width: t.w, height: t.h, 'data-from': from };
    return el('g', { class: 'ora-entry' }, [el('rect', pickEntries ? { ...a, class: 'is-pickable', tabindex: 0, role: 'button' } : a), text]);
  });
  return `<g class="ora-grid">${el('rect', { class: 'ora-board-bg', x: PAD, y: PAD, width: WIDTH * UNIT, height: HEIGHT * UNIT })}`
    + `<g class="ora-grid-lines">${lines.join('')}</g><g class="ora-cells">${cells.join('')}</g><g class="ora-entries">${entries.join('')}</g></g>`;
}

/** Une gemme (solution révélée) : face, lignes de surface, contour. */
function gemSvg(gem) {
  const s = shapeOf(gem);
  if (!s) return '';
  const pts = gemVertices(gem).map((p) => toView(p).map(f).join(',')).join(' ');
  const lines = gemLines(gem).map(([a, b]) => {
    const [[ax, ay], [bx, by]] = [toView(a), toView(b)];
    return el('line', { x1: f(ax), y1: f(ay), x2: f(bx), y2: f(by) });
  }).join('');
  return el('g', { class: `ora-gem ora-gem-${gem.id}`, 'data-gem': gem.id, style: `--tone:${OUTLINE};--fill:${GEM_HEX[gem.id]}` }, [
    el('polygon', { class: 'ora-gem-face', points: pts }), `<g class="ora-gem-lines">${lines}</g>`,
  ]);
}

/** Rayon : polyligne du `path` (demi-unités), doublée d'un liseré sombre car « blanc » est peu visible, pointillés si transparent. Le rayon porte son `mask` (teinte). */
function raySvg(ray) {
  const points = ray.path.map((p) => toView(p).map(f).join(',')).join(' ');
  const transparent = ray.mask === 0;
  return el('g', { class: `ora-ray${transparent ? ' is-transparent' : ''}`, 'data-ray-from': ray.from, style: `--ray:${colorHex(ray.mask)}` }, [
    el('polyline', { class: 'ora-ray-casing', points }),
    el('polyline', { class: 'ora-ray-line', points, 'marker-end': 'url(#ora-arrow)' }),
  ]);
}

/**
 * Le plateau complet : `gems` (posées), `rays` (`{ from, exit, color, path }`), `extraSvg` (SVG brut au-dessus de la grille et
 * des gemmes : notes, anneaux des marqueurs de question), `topSvg` (SVG brut au-dessus de tout : numéros des marqueurs),
 * `pickEntries`/`pickCells` (cibles cliquables), `label` (nom accessible).
 */
export function boardSvg({ gems = [], rays = [], extraSvg = '', topSvg = '', pickEntries = false, pickCells = false, label = 'Plateau' } = {}) {
  const defs = '<defs><marker id="ora-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
    + `<path d="M0 0 L10 5 L0 10 z" fill="context-stroke"/></marker></defs>`;
  // ORA-09 : les notes passent au-dessus de la grille (fond opaque `.ora-board-bg`) et des gemmes, sinon elles sont recouvertes.
  const body = gridSvg({ pickEntries, pickCells }) + `<g class="ora-rays">${rays.map(raySvg).join('')}</g>`
    + `<g class="ora-gems">${gems.map(gemSvg).join('')}</g>` + extraSvg + topSvg;
  return svg({ w: VIEW_W, h: VIEW_H, class: 'ora-board-svg', role: 'img', 'aria-label': label }, defs + body);
}

/** Légende des 16 teintes de rayon avec leur nom (critère ORA-04). */
export const colorLegendHtml = () => `<ul class="ora-colors">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((m) => `<li><svg class="ora-swatch" viewBox="0 0 40 14" aria-hidden="true"><line x1="2" y1="7" x2="38" y2="7" class="${m === 0 ? 'is-transparent' : ''}" style="--ray:${colorHex(m)}"/></svg>${esc(COLOR_LABELS[m])}</li>`).join('')}</ul>`;
