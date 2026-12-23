// ORA-13 : popup de configuration des notes (DESIGN.md §4, §10.3). Fonctions pures : le montage est dans solo-screen.js.
// Une configuration = masque de traits (§4) d'une gemme de cette couleur autour d'une case ; la popup n'y limite pas les notes (§4.1).
import { STROKES, STROKE_BITS, NOTE_COLORS, gemOutline, sharedEdge } from '../engine/outline.js';
import { SHAPES, GEMS, gemColor } from '../engine/gems.js';
import { COLS, ROWS, parseCell } from '../engine/coords.js';
import { GEM_HEX } from './board-svg.js';
import { esc, el } from '../../common/ui/svg.js';

export const NOTE_HEX = Object.fromEntries(NOTE_COLORS.map((c) => [c, c === 'blanc' ? GEM_HEX['blanc-carre'] : GEM_HEX[c]]));
export const NOTE_LABELS = { rouge: 'rouge', jaune: 'jaune', bleu: 'bleu', blanc: 'blanc' };
export const STROKE_LABELS = { t: 'haut', r: 'droite', b: 'bas', l: 'gauche', d1: 'diagonale \\', d2: 'diagonale /' };

const OPPOSITE_LABEL = { t: 'bas', r: 'droite', b: 'bas', l: 'droite' }; // côté canonique d'une arête partagée : `b`/`r` de la case d'en haut / de gauche

/** Nom du trait `stroke` de la case `cell`, tel que le joueur le lit : une arête partagée (ORA-16) porte le même nom depuis
 * ses deux cases — « bas » de la case du dessus, « droite » de la case de gauche ; bords du plateau et diagonales : côté propre. */
export function strokeLabel(cell, stroke) {
  return sharedEdge(cell, stroke) ? OPPOSITE_LABEL[stroke] : STROKE_LABELS[stroke];
}

const labelsOf = (cell, strokes) => strokes.map((s) => strokeLabel(cell, s)).join(' + ');

/** Les traits d'un masque, dans l'ordre t r b l d1 d2. */
export const strokesOf = (mask) => STROKES.filter((s) => (mask & STROKE_BITS[s]) !== 0);

/** Une gemme posée sur la case (0, 0) : `{ dx, dy, w, h, mask }` — décalage de sa case d'origine, taille en demi-unités, traits. */
const PLACED = NOTE_COLORS.flatMap((color) => GEMS.filter((g) => gemColor(g) === color).flatMap((g) =>
  SHAPES[g.id].orients.map((s, o) => gemOutline({ id: g.id, o, x: 0, y: 0 }).map(({ cell, stroke }) => ({ color, dx: parseCell(cell).x, dy: parseCell(cell).y, w: s.w, h: s.h, mask: STROKE_BITS[stroke] })))))
  .flatMap((parts) => {
    const byCell = new Map();
    for (const p of parts) { const k = `${p.dx},${p.dy}`; byCell.set(k, byCell.has(k) ? { ...p, mask: byCell.get(k).mask | p.mask } : p); }
    return [...byCell.values()];
  });

const CONFIGS = new Map(); // couleur → configurations (sans doublon de masque)
/** Configurations de traits d'une couleur, toutes cases et orientations confondues : `[{ mask, strokes }]`. */
export function configurations(color) {
  if (!CONFIGS.has(color)) {
    const masks = [...new Set(PLACED.filter((p) => p.color === color).map((p) => p.mask))].sort((a, b) => a - b);
    CONFIGS.set(color, masks.map((mask) => ({ mask, strokes: strokesOf(mask) })));
  }
  return CONFIGS.get(color);
}

/** Configurations théoriquement possibles pour cette couleur sur cette case (la gemme tient sur le plateau) : masques triés. */
export function possibleConfigs(color, cell) {
  const c = parseCell(cell);
  if (!c) return [];
  return [...new Set(PLACED.filter((p) => p.color === color
    && c.x - p.dx >= 0 && c.x - p.dx + p.w / 2 <= COLS && c.y - p.dy >= 0 && c.y - p.dy + p.h / 2 <= ROWS)
    .map((p) => p.mask))].sort((a, b) => a - b);
}

/** `cfg` déjà entièrement dans le masque. */
export const contains = (mask, cfg) => (mask & cfg) === cfg;

/** Ajoute ou retire un trait. */
export const toggleStroke = (mask, stroke) => mask ^ (STROKE_BITS[stroke] ?? 0);

/** Configurations entièrement dans le masque, maximales (une configuration incluse dans une autre n'est pas répétée). */
export const configsIn = (mask, all) => all.filter((cfg) => contains(mask, cfg.mask) && !all.some((o) => o.mask !== cfg.mask && contains(cfg.mask, o.mask)));

/** Petit dessin d'un masque (côtés pleins, diagonales) : `size` = côté du carré en unités du viewBox. Chaque trait est
 * doublé d'un liseré d'encre (ORA-16) : jamais de blanc pur posé sur fond clair, la couleur reste lisible sur le fond crème. */
export function maskSvg(mask, color, { size = 48, cls = '' } = {}) {
  const d = { t: [0, 0, size, 0], r: [size, 0, size, size], b: [0, size, size, size], l: [0, 0, 0, size], d1: [0, 0, size, size], d2: [size, 0, 0, size] };
  const strokes = STROKES.filter((k) => (mask & STROKE_BITS[k]) !== 0).flatMap((k) => [el('path', { d: `M${d[k][0]} ${d[k][1]} L${d[k][2]} ${d[k][3]}`, class: 'ora-mask-casing' }), el('path', { d: `M${d[k][0]} ${d[k][1]} L${d[k][2]} ${d[k][3]}`, class: 'ora-mask-stroke' })]).join('');
  return el('svg', { viewBox: `0 0 ${size} ${size}`, class: `ora-mask ${cls}`, 'aria-hidden': 'true', style: `--note:${NOTE_HEX[color] ?? '#000'}` },
    el('rect', { x: 1, y: 1, width: size - 2, height: size - 2, class: 'ora-mask-cell' }) + strokes);
}

/** Tracé d'un trait dans un carré de côté `size` (même orientation que `strokeSegment` de l\'engine : haut, droite, bas, gauche, \\ puis /). */
export const strokeD = (k, size) => {
  const d = { t: `M0 0 L${size} 0`, r: `M${size} 0 L${size} ${size}`, b: `M0 ${size} L${size} ${size}`, l: `M0 0 L0 ${size}`, d1: `M0 0 L${size} ${size}`, d2: `M${size} 0 L0 ${size}` };
  return d[k] ?? '';
};

/**
 * Zone de touche de chaque trait dans le carré `[0, size]²` : un polygone, découpage exact « au plus près » (les points plus
 * proches d'un trait que de tout autre), sans chevauchement. Les bandes de largeur fixe se recouvraient aux coins : une touche
 * sur la fin d'un côté (bord périphérique de la case, Android) tombait sur une diagonale dessinée après lui.
 */
const f = (n) => String(Math.round(n * 100) / 100);
export function hitPolygons(size) {
  const k = size * (Math.SQRT2 - 1) / 2, h = size / 2;
  return {
    t: [[[0, 0], [size, 0], [h, k]]],
    r: [[[size, 0], [size, size], [size - k, h]]],
    b: [[[0, size], [size, size], [h, size - k]]],
    l: [[[0, 0], [0, size], [k, h]]],
    // les diagonales s'arrêtent l'une sur l'autre : deux lobes qui ne se rejoignent qu'au centre
    d1: [[[0, 0], [h, k], [h, h], [k, h]], [[h, h], [size - k, h], [size, size], [h, size - k]]],
    d2: [[[size, 0], [h, k], [h, h], [size - k, h]], [[h, h], [k, h], [0, size], [h, size - k]]],
  };
}
const polyD = (rings) => rings.map((pts) => `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')} Z`).join('');
/** La grande case de la popup : 6 boutons-traits (cibles larges), `aria-pressed` selon le brouillon. Chaque trait dessiné
 * (posé ou verrouillé) est doublé d'un liseré d'encre sous la couleur (ORA-16) : jamais de trait blanc posé sur fond clair. */
export function bigCellHtml(mask, color, { readonly = false, cell = 'A1', fixed = 0 } = {}) {
  const size = 180, h = size / 2;
  const hit = hitPolygons(size);
  // `aria-pressed` en clair : `el()` sérialise les booléens nus.
  // ORA-18 : `fixed` = traits posés par une forme sur cette case — enfoncés, non actionnables (retirer la forme les enlève).
  const isFixed = (k) => (fixed & STROKE_BITS[k]) !== 0;
  const btn = (k) => `<g class="ora-bit${isFixed(k) ? ' is-fixed' : ''}" role="button"${readonly || isFixed(k) ? '' : ' tabindex="0"'}${isFixed(k) ? '' : ` data-bit="${k}"`} aria-pressed="${isFixed(k) || (mask & STROKE_BITS[k]) !== 0}" aria-label="Trait ${strokeLabel(cell, k)}${isFixed(k) ? ' posé par une forme' : ''}"${isFixed(k) ? ' aria-disabled="true"' : ''}><path d="${polyD(hit[k])}" class="ora-bit-hit"></path><path d="${strokeD(k, size)}" class="ora-bit-casing"></path><path d="${strokeD(k, size)}" class="ora-bit-stroke"></path></g>`;
  return `<svg viewBox="-20 -20 ${size + 40} ${size + 40}" class="ora-big-cell${readonly ? ' is-locked' : ''}" style="--note:${NOTE_HEX[color] ?? '#000'}" role="group" aria-label="Traits notés sur la case"><rect x="0" y="0" width="${size}" height="${size}" class="ora-bit-cell"></rect>${STROKES.map(btn).join('')}<circle cx="${h}" cy="${h}" r="4" class="ora-bit-dot" aria-hidden="true"></circle></svg>`;
}

const chip = (cfg, color, attrs) => `<button type="button" class="ora-cfg" data-cfg="${cfg.mask}" ${attrs}>${maskSvg(cfg.mask, color)}<span class="sr-only">${cfg.label}</span></button>`;

/**
 * Markup de la popup (DESIGN.md §10.3) : grande case à 6 boutons, configurations possibles pas encore prises (touche = ajoute),
 * configurations déjà dans la note (touche = retire), autres couleurs notées sur la case, Effacer / Annuler / Valider.
 * `readonly` : couleur verrouillée (H-ORA-13), rien ne se modifie.
 */
export function popupHtml({ cell, color, mask, initial, readonly = false, notesOnCell = [], locked = {}, fixed = 0 }) {
  const all = configurations(color);
  const withLabel = (cfg) => ({ ...cfg, label: labelsOf(cell, cfg.strokes) });
  const free = readonly ? [] : possibleConfigs(color, cell).map((m) => ({ mask: m, strokes: strokesOf(m) })).filter((cfg) => !contains(mask, cfg.mask)).map(withLabel);
  const taken = configsIn(mask, all).map(withLabel);
  const others = NOTE_COLORS.filter((c) => c !== color && notesOnCell.some((n) => n.color === c));
  const name = NOTE_LABELS[color] ?? color;
  // Palette dans la popup (ORA-16) : la couleur active se change ici, sans fermer ni annuler ; une couleur verrouillée
  // (mode facile) s'ouvre en lecture seule. `data-locked` garde l'aspect cadenas de la palette de l'écran solo.
  const swatch = (c) => `<button type="button" class="ora-swatch-btn${c === color ? ' is-on' : ''}" data-popup-swatch="${c}" style="--swatch:${NOTE_HEX[c]};--note:${NOTE_HEX[c]}" aria-pressed="${c === color}"${locked[c] ? ` data-locked="1" aria-label="${esc(NOTE_LABELS[c] ?? c)}, verrouillée"` : ` title="${esc(NOTE_LABELS[c] ?? c)}"`}>${c === color ? '<span class="ora-check" aria-hidden="true">✓</span>' : ''}${locked[c] ? '<span class="ora-lock" aria-hidden="true">🔒</span>' : ''}</button>`;
  const palette = `<div class="ora-popup-palette" role="group" aria-label="Couleur des notes">${NOTE_COLORS.map(swatch).join('')}</div>`;
  const chips = (list, attrs) => list.map((cfg) => chip(cfg, color, attrs(cfg))).join('');
  const hint = (text) => (text ? `<p class="ora-popup-hint">${text}</p>` : '');
  return `<div class="ora-popup-backdrop"><div class="ora-popup" role="dialog" aria-modal="true" aria-label="Notes ${esc(name)} en ${esc(cell)}" data-popup="${esc(cell)} ${esc(color)}">
  <p class="ora-popup-title">Notes <b class="ora-popup-color" style="--note:${NOTE_HEX[color]}">${esc(name)}</b> en ${esc(cell)}${readonly ? ' <span class="ora-lock">🔒 verrouillée</span>' : ''}</p>
  ${palette}
  ${bigCellHtml(mask, color, { readonly, cell, fixed })}
  ${fixed ? `<p class="ora-popup-hint">Traits posés par une forme : retirez-la dans la palette pour les enlever.</p>` : ''}
  <div class="ora-popup-chips" data-chips="possible">${readonly ? '' : hint(free.length ? 'Configurations possibles pas encore notées — touchez pour ajouter :' : 'Toutes les configurations possibles sont notées.')}
    ${chips(free, (c) => `style="--note:${NOTE_HEX[color]}" aria-pressed="false" title="Ajouter ${c.label}"`)}</div>
  <div class="ora-popup-chips" data-chips="taken">${hint(taken.length ? (readonly ? 'Configurations notées :' : 'Configurations dans la note — touchez pour retirer :') : '')}
    ${chips(taken, (c) => (readonly ? 'disabled' : `data-cfg-taken="1" aria-pressed="true" title="Retirer ${c.label}"`))}</div>
  <div class="ora-popup-chips" data-chips="others">${hint(others.length ? 'Autres couleurs sur cette case :' : '')}
    ${others.map((c) => `<button type="button" class="ora-chip" data-popup-color="${c}" style="--note:${NOTE_HEX[c]}">${esc(NOTE_LABELS[c])}</button>`).join('')}</div>
  <div class="dialog-actions">
    <button type="button" class="btn secondary" data-act="popup-clear" ${readonly || mask === 0 ? 'disabled' : ''}>Effacer cette couleur</button>
    <button type="button" class="btn secondary" data-act="popup-cancel">Annuler</button>
    <button type="button" class="btn" data-act="popup-ok" ${readonly ? '' : mask === initial ? 'disabled' : ''}>${readonly ? 'Fermer' : 'Valider'}</button>
  </div>
</div></div>`;
}
