// ORA-04 : plateau SVG (DESIGN.md §8.1). Fonctions pures → chaînes SVG, testables sans DOM. Géométrie de la vue :
// une demi-unité du plateau vaut `UNIT` unités du `viewBox`, avec une marge d'une case (`PAD`) pour les étiquettes de bord.
// À 360 px de large, une case (2 demi-unités) fait 36 px et une entrée (PAD) aussi : cibles ≥ 24 px.
import { el, esc, svg } from '../../common/ui/svg.js';
import { COLS, ROWS, WIDTH, HEIGHT, ENTRIES, cellName, parseEntry } from '../engine/coords.js';
import { SHAPES, shapeOf, gemVertices, gemLines } from '../engine/gems.js';
import { COLOR_LABELS, colorHex, colorId } from '../engine/colors.js';

export const UNIT = 24;
export const PAD = 2 * UNIT;
export const VIEW_W = 2 * PAD + WIDTH * UNIT;
export const VIEW_H = 2 * PAD + HEIGHT * UNIT;
/** Décalage du fantôme vers le haut du doigt, en demi-unités (3 cases). */
export const LIFT = 6;
export const OK = '#1f8a4c';
export const BAD = '#d81f2a';
const OUTLINE = '#4a4038';
/** Couleur de remplissage des pièces (les deux blanches partagent la même teinte). */
export const GEM_HEX = { rouge: '#d81f2a', jaune: '#f6a81c', bleu: '#2b6cb8', 'blanc-carre': '#ffffff', 'blanc-triangle': '#ffffff' };
export const GEM_LABELS = { rouge: 'la gemme rouge', jaune: 'la gemme jaune', bleu: 'la gemme bleue', 'blanc-carre': 'le carré blanc', 'blanc-triangle': 'le triangle blanc' };
const f = (n) => String(Math.round(n * 100) / 100);

/** Demi-unités du plateau → point du `viewBox`. */
export const toView = ([X, Y]) => [PAD + X * UNIT, PAD + Y * UNIT];
/** Point du `viewBox` → demi-unités (flottants). */
export const fromView = (x, y) => [(x - PAD) / UNIT, (y - PAD) / UNIT];
/** Coordonnées clientes (pointer event) → demi-unités, à partir du rectangle rendu du `<svg>`. */
export function clientToBoard(clientX, clientY, rect) {
  // `<svg>` se dessine en « meet » : si la boîte rendue n'a pas le rapport du viewBox (hauteur `auto` résolue autrement par le navigateur,
  // Android selon la version), le dessin est centré et réduit à la plus petite dimension — on suit ce rendu, sinon le toucher est décalé (ORA-08).
  const s = Math.min(rect.width / VIEW_W, (rect.height > 0 ? rect.height : VIEW_H * rect.width / VIEW_W) / VIEW_H); // sans hauteur rendue (test), « meet » suit la largeur
  const h = rect.height > 0 ? rect.height : VIEW_H * s;
  return fromView((clientX - rect.left - (rect.width - VIEW_W * s) / 2) / s, (clientY - rect.top - (h - VIEW_H * s) / 2) / s); // px → viewBox → demi-unités
}
/** Position aimantée : la boîte de la gemme centrée sur `[X, Y]`, coins pairs, bornée au plateau. */
export function anchorAt(id, o, [X, Y]) {
  const s = SHAPES[id].orients[o];
  return { id, o, x: clampEven(X - s.w / 2, WIDTH - s.w), y: clampEven(Y - s.h / 2, HEIGHT - s.h) };
}
function clampEven(v, max) {
  return Math.min(max, Math.max(0, Math.round(v / 2) * 2));
}
/** Déplacement d'une gemme posée (flèches) : ±`dx`/`dy` demi-unités, borné au plateau. */
export function shifted(gem, dx, dy) {
  const s = SHAPES[gem.id].orients[gem.o];
  return { ...gem, x: Math.min(WIDTH - s.w, Math.max(0, gem.x + dx)), y: Math.min(HEIGHT - s.h, Math.max(0, gem.y + dy)) };
}
/** Orientation suivante (⟳, touche R) : rotation de la pièce, le centre de sa boîte reste au même endroit. */
export function turned(gem) {
  const orients = SHAPES[gem.id].orients;
  const o = (gem.o + 1) % orients.length;
  const s = orients[o];
  return { ...gem, o, x: clampEven(gem.x + (orients[gem.o].w - s.w) / 2, WIDTH - s.w), y: clampEven(gem.y + (orients[gem.o].h - s.h) / 2, HEIGHT - s.h) };
}
/** Point d'entrée `from` → `[x, y]` du centre de sa cible et taille `[w, h]` de la cible (unités du `viewBox`). */
export function entryTarget(from) {
  const e = parseEntry(from);
  if (!e) return null;
  const c = 2 * UNIT;
  if (e.side === 'top') return { x: PAD + (7 - e.index) * c, y: 0, w: c, h: PAD };
  if (e.side === 'bottom') return { x: PAD + (7 - e.index) * c, y: VIEW_H - PAD, w: c, h: PAD };
  if (e.side === 'right') return { x: VIEW_W - PAD, y: PAD + e.index * c, w: PAD, h: c };
  return { x: 0, y: PAD + e.index * c, w: PAD, h: c };
}
export const LABEL_POS = { top: [0.5, 0.55], right: [0.4, 0.5], bottom: [0.5, 0.5], left: [0.6, 0.5] };

/** Centre de l'étiquette d'un point d'entrée (marqueurs d'entrée/sortie de l'écran de jeu). */
export const labelCenter = (from) => {
  const t = entryTarget(from);
  if (!t) return null;
  const [fx, fy] = LABEL_POS[parseEntry(from).side];
  return [t.x + t.w * fx, t.y + t.h * fy];
};

/** Grille, étiquettes et cibles (entrées `data-from`, cases `data-cell`). */
export function gridSvg({ pickEntries = false, pickCells = false } = {}) {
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

/**
 * Une gemme : face, lignes de surface, contour. `state` : `null`, `'ok'` (pose valide : contour vert), `'bad'` (refusée :
 * contour rouge), `'ghost'` (fantôme en cours de glisser, `ok`/`bad` inclus). `gem.id` → `data-gem`.
 */
export function gemSvg(gem, state = null) {
  const s = shapeOf(gem);
  if (!s) return '';
  const pts = gemVertices(gem).map((p) => toView(p).map(f).join(',')).join(' ');
  const lines = gemLines(gem).map(([a, b]) => {
    const [[ax, ay], [bx, by]] = [toView(a), toView(b)];
    return el('line', { x1: f(ax), y1: f(ay), x2: f(bx), y2: f(by) });
  }).join('');
  const tone = state === 'ok' || state === 'ghost-ok' ? OK : state === 'bad' || state === 'ghost-bad' ? BAD : OUTLINE;
  return el('g', {
    class: `ora-gem ora-gem-${gem.id}${state ? ` is-${state}` : ''}`, 'data-gem': gem.id,
    style: `--tone:${tone};--fill:${GEM_HEX[gem.id]}`,
  }, [el('polygon', { class: 'ora-gem-face', points: pts }), `<g class="ora-gem-lines">${lines}</g>`]);
}

/** Rayon : polyligne du `path` (demi-unités), doublée d'un liseré sombre car « blanc » est peu visible, pointillés si transparent. Le rayon porte son `mask` (teinte). */
export function raySvg(ray) {
  const points = ray.path.map((p) => toView(p).map(f).join(',')).join(' ');
  const transparent = colorId(ray.mask) === 'transparent';
  return el('g', { class: `ora-ray${transparent ? ' is-transparent' : ''}`, 'data-ray-from': ray.from, style: `--ray:${colorHex(ray.mask)}` }, [
    el('polyline', { class: 'ora-ray-casing', points }),
    el('polyline', { class: 'ora-ray-line', points, 'marker-end': 'url(#ora-arrow)' }),
  ]);
}

/**
 * Le plateau complet : `gems` (posées), `rays` (`{ from, exit, color, path }`), `ghost` + `error` (éditeur : fantôme et
 * gemme en cause `{ code, gem }`), `marks` (`{ ok: Gem[], bad: Gem[] }` → contours), `pickEntries`/`pickCells` (cibles
 * cliquables, ORA-05), `extraSvg` (SVG brut au-dessus de la grille et des gemmes : notes, anneaux des marqueurs de question),
 * `topSvg` (SVG brut au-dessus de tout : numéros des marqueurs, ORA-06), `label` (nom accessible).
 */
export function boardSvg({ gems = [], rays = [], ghost = null, error = null, marks = null, pickEntries = false, pickCells = false, extraSvg = '', topSvg = '', label = 'Plateau' } = {}) {
  const bad = error?.gem ?? null;
  const culprits = new Set([bad, ...(marks?.bad ?? [])].filter(Boolean));
  const oks = new Set([...(marks?.ok ?? []), ...(error ? [] : gems)]);
  const stateOf = (g) => (culprits.has(g) ? 'bad' : oks.has(g) ? 'ok' : null);
  const defs = '<defs><marker id="ora-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
    + `<path d="M0 0 L10 5 L0 10 z" fill="context-stroke"/></marker></defs>`;
  // ORA-09 : les notes passent au-dessus de la grille (fond opaque `.ora-board-bg`) et des gemmes, sinon elles sont recouvertes.
  const body = gridSvg({ pickEntries, pickCells })
    + `<g class="ora-rays">${rays.map(raySvg).join('')}</g>`
    + `<g class="ora-gems">${gems.map((g) => gemSvg(g, stateOf(g))).join('')}`
    + (ghost ? gemSvg(ghost, error ? 'ghost-bad' : 'ghost-ok') : '') + '</g>' + extraSvg + topSvg;
  return svg({ w: VIEW_W, h: VIEW_H, class: 'ora-board-svg', role: 'img', 'aria-label': label }, defs + body);
}

/** Miniature d'une pièce pour la barre de l'éditeur (`placed` : contour gris). */
export function gemMiniSvg(id, { placed = false } = {}) {
  const o = SHAPES[id].orients[0];
  const gem = { id, o: 0, x: 0, y: 0 };
  const pad = 0.6;
  const pts = gemVertices(gem).map((p) => `${f(p[0] + pad)},${f(p[1] + pad)}`).join(' ');
  const lines = gemLines(gem).map(([a, b]) => el('line', { x1: f(a[0] + pad), y1: f(a[1] + pad), x2: f(b[0] + pad), y2: f(b[1] + pad) })).join('');
  return svg({ w: o.w + 2 * pad, h: o.h + 2 * pad, class: 'ora-gem-mini', style: `--fill:${GEM_HEX[id]};--tone:${placed ? '#9a9a9a' : OUTLINE}` }, [
    el('polygon', { class: 'ora-gem-face', points: pts }), `<g class="ora-gem-lines">${lines}</g>`,
  ]);
}

/** Légende des 16 teintes de rayon avec leur nom (critère ORA-04). */
export const colorLegendHtml = () => `<ul class="ora-colors">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((m) => `<li><svg class="ora-swatch" viewBox="0 0 40 14" aria-hidden="true"><line x1="2" y1="7" x2="38" y2="7" class="${m === 0 ? 'is-transparent' : ''}" style="--ray:${colorHex(m)}"/></svg>${esc(COLOR_LABELS[m])}</li>`).join('')}</ul>`;
