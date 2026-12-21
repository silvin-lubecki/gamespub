// ORA-06 : bloc-notes (DESIGN.md §8.5). État local à l'interface, par siège — jamais dans l'état du moteur ni le protocole.
// Aucun DOM : modèle pur immuable (segments, cases, marqueurs, pile annuler/rétablir) et rendu en chaînes SVG/HTML.
import { el, esc } from '../../common/ui/svg.js';
import { COLS, ROWS, WIDTH, HEIGHT, parseCell, cellName } from '../engine/coords.js';
import { GEMS, SHAPES, positions } from '../engine/gems.js';
import { checkPartial, validatePlacement, cellContents } from '../engine/placement.js';
import { shuffle } from '../../common/engine/rng.js';
import { UNIT, toView, labelCenter, GEM_HEX } from './board-svg.js';
import { asMask } from './play-logic.js';
import { colorHex } from '../engine/colors.js';

/** Palette : les 4 couleurs de gemme, puis « ✕ » (`null` : case vide, gomme pour les segments). */
export const PALETTE = ['rouge', 'jaune', 'bleu', 'blanc'];
export const TOOLS = [['segment', 'Segments'], ['cell', 'Cases']];
/** Hexadécimal des couleurs de note (la couleur « blanc » couvre les deux gemmes blanches). */
export const NOTE_HEX = { rouge: GEM_HEX.rouge, jaune: GEM_HEX.jaune, bleu: GEM_HEX.bleu, blanc: GEM_HEX['blanc-carre'] };
export const EMPTY = null;
const ASKED = '#f5c400'; // jaune : entrée demandée
const INK = '#1f1d1e';
const f = (n) => String(Math.round(n * 100) / 100);

export const createNotepad = () => ({ segments: [], cells: [], markers: [], hidden: [], strokes: [], halves: [], fills: [], past: [], future: [] });

const segKey = (s) => {
  const [a, b] = [[s.x1, s.y1], [s.x2, s.y2]].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  return `${a[0]},${a[1]},${b[0]},${b[1]}`;
};
const sameSeg = (a, b) => segKey(a) === segKey(b);

/** Nouvel état noté dans l'historique : `past` reçoit l'état courant, `future` est abandonné. */
const commit = (np, next) => ({ ...np, ...next, fills: closedFills({ ...np, ...next }), past: [...np.past, snapshot(np)], future: [] });
const snapshot = (np) => ({ segments: np.segments, cells: np.cells, markers: np.markers, hidden: np.hidden, strokes: np.strokes, halves: np.halves, fills: np.fills });
const restore = (s, np, past, future) => ({ ...np, ...s, segments: [...s.segments], cells: [...s.cells], markers: [...s.markers], hidden: [...s.hidden], strokes: [...(s.strokes ?? [])], halves: [...(s.halves ?? [])], fills: [...(s.fills ?? [])], past, future });

/** Case vide (`{ cell }` → `null`) → `''`, pour une clé de map. */
const cellKey = (c) => c ?? '';

/**
 * Segment (côté unitaire de la grille ou diagonale de case) : prend la couleur courante ; un second toucher de la même
 * couleur (ou la gomme ✕) l'efface. Renvoie le même état si rien ne change (rien à annuler).
 */
export function toggleSegment(np, seg, color) {
  const found = np.segments.find((s) => sameSeg(s, seg));
  if (found && (color === EMPTY || found.color === color)) return commit(np, { segments: np.segments.filter((s) => s !== found) });
  const next = { x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2, color };
  return commit(np, { segments: [...np.segments.filter((s) => s !== found), next] });
}

/** Case : pastille de couleur ou ✕ (rien) ; un second toucher de la même valeur efface. */
export function toggleCell(np, cell, color) {
  const c = typeof cell === 'string' ? parseCell(cell) : cell;
  if (!c) return np;
  const name = cellName(c.x, c.y);
  const found = np.cells.find((x) => x.cell === name);
  if (found && found.color === color) return commit(np, { cells: np.cells.filter((x) => x !== found) });
  return commit(np, { cells: [...np.cells.filter((x) => x !== found), { cell: name, color }] });
}

/** Marqueur de question noté à la main (corrige celui du journal pour cette entrée). */
export function setMarker(np, marker) {
  const m = { from: String(marker.from), ...(marker.exit === undefined ? {} : { exit: marker.exit }), ...(marker.color === undefined ? {} : { color: marker.color }) };
  return commit(np, { markers: [...np.markers.filter((x) => x.from !== m.from), m], hidden: np.hidden.filter((h) => h !== m.from) });
}

/** Efface le marqueur d'une entrée (toucher un marqueur en mode Notes). */
export function hideMarker(np, from) {
  if (np.hidden.includes(from)) return np;
  return commit(np, { markers: np.markers.filter((m) => m.from !== from), hidden: [...np.hidden, from] });
}

export const undo = (np) => (np.past.length ? restore(np.past[np.past.length - 1], np, np.past.slice(0, -1), [...np.future, snapshot(np)]) : np);
export const redo = (np) => (np.future.length ? restore(np.future[np.future.length - 1], np, [...np.past, snapshot(np)], np.future.slice(0, -1)) : np);
export const clearNotes = (np) => commit(np, { segments: [], cells: [], markers: [], hidden: [], strokes: [], halves: [], fills: [] });

/**
 * Marqueurs à afficher : les rayons demandés (`{ from, exit, color }`, dans l'ordre des questions) sont numérotés à partir
 * de 1, sauf ceux effacés (`hidden`) ; un marqueur noté à la main remplace celui de son entrée.
 * → `[{ n, from, exit?, color? }]`.
 */
export function markersOf(np, rays) {
  const manual = new Map(np.markers.map((m) => [m.from, m]));
  const out = [];
  let n = 0;
  rays.forEach((r, i) => {
    if (np.hidden.includes(r.from)) return;
    n += 1; // le numéro suit l'ordre des questions, même pour un marqueur effacé
    if (rays.indexOf(r) !== i) return; // même entrée demandée deux fois : un seul marqueur, le dernier
    const m = manual.get(r.from);
    out.push({ n, ...r, ...(m ? { exit: m.exit } : {}), ...(m && m.color !== undefined ? { color: m.color } : {}) });
  });
  for (const m of np.markers) if (!rays.some((r) => r.from === m.from) && !np.hidden.includes(m.from)) out.push({ n: ++n, ...m });
  return out;
}

/**
 * Segment le plus proche d'un point du plateau (demi-unités) : côté unitaire de la grille ou diagonale de case, dans la
 * tolérance `tol` ; null hors plateau ou trop loin. Géométrie pure de l'outil Segments (toucher → segment).
 */
export function segmentAt([X, Y], tol = 0.75) {
  if (!(X >= 0 && X <= WIDTH && Y >= 0 && Y <= HEIGHT)) return null;
  let best = null;
  let bestD = tol;
  const c = [Math.floor(X / 2) * 2, Math.floor(Y / 2) * 2]; // coin de grille en haut-gauche de la case touchée
  const consider = (a, b) => {
    const d = distSeg([X, Y], a, b);
    if (d < bestD) { bestD = d; best = { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }; }
  };
  if (c[0] < WIDTH && c[1] < HEIGHT) {
    consider([c[0], c[1]], [c[0] + 2, c[1]]); consider([c[0], c[1] + 2], [c[0] + 2, c[1] + 2]); // côtés horizontaux
    consider([c[0], c[1]], [c[0], c[1] + 2]); consider([c[0] + 2, c[1]], [c[0] + 2, c[1] + 2]); // côtés verticaux
    consider([c[0], c[1]], [c[0] + 2, c[1] + 2]); consider([c[0] + 2, c[1]], [c[0], c[1] + 2]); // diagonales
  } else if (c[0] === WIDTH && c[1] < HEIGHT) consider([c[0], c[1]], [c[0], c[1] + 2]);
  else if (c[1] === HEIGHT && c[0] < WIDTH) consider([c[0], c[1]], [c[0] + 2, c[1]]);
  return best;
}

/** Côté de grille (horizontal ou vertical, jamais une diagonale) le plus proche dans la tolérance : doigt près d'une ligne (ORA-08). */
export function sideAt([X, Y], tol = 0.5) {
  if (!(X >= 0 && X <= WIDTH && Y >= 0 && Y <= HEIGHT)) return null;
  let best = null; let bestD = tol;
  for (let y = 0; y <= ROWS; y += 1) for (let x = 0; x < COLS; x += 1) {
    const d = Math.abs(Y - 2 * y);
    if (d < bestD && X >= 2 * x && X <= 2 * x + 2) { bestD = d; best = { x1: 2 * x, y1: 2 * y, x2: 2 * x + 2, y2: 2 * y }; }
  }
  for (let x = 0; x <= COLS; x += 1) for (let y = 0; y < ROWS; y += 1) {
    const d = Math.abs(X - 2 * x);
    if (d < bestD && Y >= 2 * y && Y <= 2 * y + 2) { bestD = d; best = { x1: 2 * x, y1: 2 * y, x2: 2 * x, y2: 2 * y + 2 }; }
  }
  return best;
}

function distSeg(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Case contenant un point du plateau (demi-unités) → nom `'E4'` ; null hors plateau. */
export function cellAt([X, Y]) {
  if (!(X >= 0 && X < WIDTH && Y >= 0 && Y < HEIGHT)) return null;
  return cellName(Math.min(COLS - 1, Math.floor(X / 2)), Math.min(ROWS - 1, Math.floor(Y / 2)));
}

/** Notes (segments et cases) en SVG, dans le repère du plateau. */
export function notesSvg(np) {
  const segs = np.segments.map((s) => el('line', { x1: f(toView([s.x1, s.y1])[0]), y1: f(toView([s.x1, s.y1])[1]), x2: f(toView([s.x2, s.y2])[0]), y2: f(toView([s.x2, s.y2])[1]), class: 'ora-note-seg', 'data-seg': segKey(s), style: `--note:${NOTE_HEX[s.color] ?? INK}` }));
  const cells = np.cells.map(({ cell, color }) => {
    const c = parseCell(cell);
    const [cx, cy] = toView([2 * c.x + 1, 2 * c.y + 1]);
    return color === EMPTY
      ? el('path', { class: 'ora-note-x', d: `M${f(cx - 9)} ${f(cy - 9)} L${f(cx + 9)} ${f(cy + 9)} M${f(cx + 9)} ${f(cy - 9)} L${f(cx - 9)} ${f(cy + 9)}` })
      : el('circle', { cx: f(cx), cy: f(cy), r: 15, class: 'ora-note-cell', style: `--note:${NOTE_HEX[color] ?? INK}` });
  });
  const points = (poly) => poly.map((pt) => f(toView(pt)[0]) + ',' + f(toView(pt)[1])).join(' ');
  const fills = (np.fills ?? []).map(({ cell, color }) => { const c = parseCell(cell); const [x, y] = toView([2 * c.x, 2 * c.y]); return el('rect', { x: f(x + 2), y: f(y + 2), width: f(2 * UNIT - 4), height: f(2 * UNIT - 4), class: 'ora-note-fill', style: `--note:${NOTE_HEX[color] ?? INK}`, 'data-fill': cell }); });
  const halves = (np.halves ?? []).map((h) => { const g = strokeGeom(h.cell, (np.strokes ?? []).find((st) => st.cell === h.cell)?.kind ?? 'd1'); return g ? el('polygon', { points: points(h.part === 'A' ? g.halfA : g.halfB), class: 'ora-note-half', style: `--note:${NOTE_HEX[h.color] ?? INK}`, 'data-half': `${h.cell}${h.part}` }) : ''; });
  const strokes = (np.strokes ?? []).map((st) => { const g = strokeGeom(st.cell, st.kind); return g ? el('line', { x1: f(toView(g.a)[0]), y1: f(toView(g.a)[1]), x2: f(toView(g.b)[0]), y2: f(toView(g.b)[1]), class: 'ora-note-seg ora-note-stroke', style: `--note:${st.color ? (NOTE_HEX[st.color] ?? INK) : INK}`, 'data-stroke': `${st.cell} ${st.kind}` }) : ''; });
  return `<g class="ora-notes" aria-hidden="true">${fills.join('')}${halves.join('')}${segs.join('')}${strokes.join('')}${cells.join('')}</g>`;
}

/** Coin libre de la cible d'entrée (loin de l'étiquette, décalée vers le plateau) : le numéro s'y pose. */
function badgeCenter(from) {
  const [x, y] = labelCenter(from);
  const side = String(from);
  if (/^[A-H]$/.test(side)) return [x + 13, y - 15];
  if (/^(1[1-8])$/.test(side)) return [x + 13, y + 15];
  if (/^[I-R]$/.test(side)) return [x - 18, y - 15];
  return [x + 18, y - 15];
}

/**
 * Marqueurs de question : entrée demandée en jaune, sortie remplie de la couleur de la réponse, même numéro « n » sur les
 * deux. Anneaux et disques passent sous les étiquettes (`under`) ; les numéros, au-dessus, sont la cible du toucher
 * (`editable` : mode Notes → effacer le marqueur). → `{ under, top }`.
 */
export function markersSvg(markers, { editable = false } = {}) {
  const under = [];
  const top = [];
  for (const m of markers) {
    const ring = labelCenter(m.from);
    if (!ring) continue;
    const hex = m.color === undefined || m.color === null ? null : colorHex(asMask(m.color)); // teinte de réponse (16 couleurs de rayon)
    const u = el('circle', { cx: f(ring[0]), cy: f(ring[1]), r: 21, class: 'ora-mark-ring' });
    under.push(u);
    if (m.exit === undefined) { /* entrée notée sans sortie */ } else if (m.exit === m.from) under.push(el('circle', { cx: f(ring[0]), cy: f(ring[1]), r: 16, class: 'ora-mark-exit', style: hex ? `--mark:${hex}` : '' }));
    else {
      const out = labelCenter(m.exit);
      if (out) under.push(el('circle', { cx: f(out[0]), cy: f(out[1]), r: 21, class: 'ora-mark-exit', style: hex ? `--mark:${hex}` : '' }));
    }
    const badge = (at) => {
      const [bx, by] = badgeCenter(at);
      return el('circle', { cx: f(bx), cy: f(by), r: 10.5, class: 'ora-mark-badge' }) + el('text', { class: 'ora-mark-num', x: f(bx), y: f(by + 0.5) }, String(m.n));
    };
    const attrs = editable ? { class: 'ora-mark is-editable', role: 'button', tabindex: 0, 'data-mark-from': m.from, 'aria-label': `Effacer le marqueur ${m.n}` } : { class: 'ora-mark' };
    const hit = (at) => { const [bx, by] = badgeCenter(at); return el('circle', { cx: f(bx), cy: f(by), r: 22, class: 'ora-mark-hit' }); };
    const exits = m.exit !== undefined && m.exit !== m.from && labelCenter(m.exit) ? [m.exit] : [];
    top.push(el('g', attrs, hit(m.from) + badge(m.from) + exits.map((x) => hit(x) + badge(x)).join('')));
  }
  return { under: `<g class="ora-marks">${under.join('')}</g>`, top: `<g class="ora-marks-top">${top.join('')}</g>` };
}

/** Palette et outils : Segments / Cases, 4 couleurs + ✕, Annuler / Rétablir / Tout effacer. `ui` = `{ tool, color }`. */
export function notepadBarHtml(np, ui) {
  const swatch = (color) => {
    const none = color === EMPTY;
    return `<button type="button" class="ora-swatch-btn${ui.color === color ? ' is-on' : ''}" style="--swatch:${none ? 'var(--ora-paper)' : NOTE_HEX[color]}" data-note-color="${none ? 'none' : color}" aria-pressed="${ui.color === color}" aria-label="${none ? 'Rien (case vide, gomme)' : `Couleur ${color}`}">${none ? '<span class="ora-swatch-x" aria-hidden="true">✕</span>' : ''}</button>`;
  };
  return `<div class="ora-notepad" data-notepad><div class="ora-note-row" role="group" aria-label="Outil de note">${TOOLS.map(([t, label]) => `<button type="button" class="btn secondary ora-mode${ui.tool === t ? ' is-on' : ''}" data-tool="${t}" aria-pressed="${ui.tool === t}">${label}</button>`).join('')}</div>`
    + `<div class="ora-note-row" role="group" aria-label="Couleur de note">${PALETTE.map(swatch).join('')}${swatch(EMPTY)}</div>`
    + `<div class="ora-note-row"><button type="button" class="btn secondary" data-act="note-undo"${np.past.length ? '' : ' disabled'}>Annuler</button><button type="button" class="btn secondary" data-act="note-redo"${np.future.length ? '' : ' disabled'}>Rétablir</button><button type="button" class="btn secondary" data-act="note-clear"${notesCount(np) ? '' : ' disabled'}>Tout effacer</button></div></div>`;
}

export const notesCount = (np) => np.segments.length + np.cells.length + np.markers.length + np.hidden.length + (np.strokes?.length ?? 0) + (np.halves?.length ?? 0);

/**
 * Doigt (ORA-08), outil Segments : le trait d'une case tourne ╲ → horizontal → ╱ → vertical ; un 5e toucher efface la case
 * (comme l'outil effaçait déjà au second toucher). Chaque trait a la couleur choisie au moment où il a été posé/tourné.
 */
export const STROKE_KINDS = ['d1', 'h', 'd2', 'v'];
/** Extémités du trait dans le repère du plateau (demi-unités) : moitié A au-dessus / à gauche, B en dessous / à droite. */
export function strokeGeom(cell, kind) {
  const c = parseCell(cell);
  if (!c) return null;
  const x = 2 * c.x; const y = 2 * c.y;
  const lines = { d1: [[x, y], [x + 2, y + 2]], h: [[x, y + 1], [x + 2, y + 1]], d2: [[x, y + 2], [x + 2, y]], v: [[x + 1, y], [x + 1, y + 2]] };
  return { a: lines[kind][0], b: lines[kind][1], halfA: { d1: [[x + 2, y], [x + 2, y + 2], [x, y]], h: [[x, y], [x + 2, y], [x + 2, y + 1], [x, y + 1]], d2: [[x, y], [x + 2, y], [x, y + 2]], v: [[x, y], [x + 1, y], [x + 1, y + 2], [x, y + 2]] }[kind], halfB: { d1: [[x, y], [x + 2, y + 2], [x, y + 2]], h: [[x, y + 1], [x + 2, y + 1], [x + 2, y + 2], [x, y + 2]], d2: [[x + 2, y], [x + 2, y + 2], [x, y + 2]], v: [[x + 1, y], [x + 2, y], [x + 2, y + 2], [x + 1, y + 2]] }[kind] };
}

/** Boucle fermée : toute case dont les quatre côtés de grille sont notés dans une même couleur (hors ✕) est remplie. */
function closedFills(np) {
  const byKey = new Map(np.segments.map((sg) => [segKey(sg), sg.color]));
  const fills = [];
  for (let y = 0; y < ROWS; y += 1) for (let x = 0; x < COLS; x += 1) {
    const sides = [[2 * x, 2 * y, 2 * x + 2, 2 * y], [2 * x, 2 * y + 2, 2 * x + 2, 2 * y + 2], [2 * x, 2 * y, 2 * x, 2 * y + 2], [2 * x + 2, 2 * y, 2 * x + 2, 2 * y + 2]];
    const colors = sides.map((sd) => byKey.get(segKey({ x1: sd[0], y1: sd[1], x2: sd[2], y2: sd[3] })));
    const color = colors[0];
    if (color && colors.every((c) => c === color)) fills.push({ cell: cellName(x, y), color });
  }
  return fills;
}

/**
 * Toucher d'une case à la moitié près (doigt). `picking` : une couleur vient d'être choisie → le toucher remplit une moitié
 * (A, puis B) ; ✕ efface la case (moitiés et trait). Sinon le trait tourne, puis la case s'efface. Renvoie le même état si rien ne change.
 */
export function cellTap(np, cell, color, { picking = false } = {}) {
  const name = typeof cell === 'string' ? cell : (cell && cellName(cell.x, cell.y));
  if (!name || !parseCell(name)) return np;
  const strokes = np.strokes ?? []; const halves = np.halves ?? [];
  const i = strokes.findIndex((st) => st.cell === name);
  if (i < 0) return color === EMPTY ? np : commit(np, { strokes: [...strokes, { cell: name, kind: STROKE_KINDS[0], color }] });
  if (picking) {
    const mine = halves.filter((h) => h.cell === name);
    if (color === EMPTY) return commit(np, { halves: halves.filter((h) => h.cell !== name), strokes: strokes.filter((x) => x !== strokes[i]) }); // gomme : la case entière
    if (mine.length < 2) { // moitié A (au-dessus / à gauche du trait) puis B
      const part = mine.length === 0 ? 'A' : (mine[0].part === 'A' ? 'B' : 'A');
      return commit(np, { halves: [...halves.filter((h) => h.cell !== name), ...mine, { cell: name, part, color }] });
    } // deux moitiés pleines : le trait tourne, les moitiés partent
  }
  const st = strokes[i];
  const k = STROKE_KINDS.indexOf(st.kind);
  if (k === STROKE_KINDS.length - 1 || st.color === EMPTY) return commit(np, { strokes: strokes.filter((x) => x !== st), halves: halves.filter((h) => h.cell !== name) }); // 5e toucher : efface
  return commit(np, { strokes: strokes.map((x) => (x === st ? { ...st, kind: STROKE_KINDS[k + 1], color: color ?? st.color } : x)), halves: halves.filter((h) => h.cell !== name) }); // le trait tourne : les moitiés suivaient l'ancien trait
}



/**
 * « Remplir » : proposition pré-remplie à partir des notes — chaque case notée d'une couleur est couverte par une gemme de
 * cette couleur, aucune gemme ne couvre une case ✕ ; les gemmes non contraintes sont tirées par `rng`. Renvoie les cinq
 * gemmes `{ id, o, x, y }` d'une mine valide, ou null si les notes sont incompatibles avec une mine valide (l'appelant
 * tire alors au hasard). Les segments ne contraignent pas le tirage (ils servent au raisonnement, pas à la pose).
 */
export function fillFromNotes(np, rng) {
  const want = np.cells.map(({ cell, color }) => ({ cell, color: color === EMPTY ? null : color }));
  const ok = (placed, p) => {
    if (checkPartial([...placed, p])) return false;
    const own = GEMS.find((g) => g.id === p.id).color;
    for (const w of want) {
      const c = cellContents([p], w.cell);
      if (c === null) continue; // la gemme ne touche pas cette case notée
      if (w.color === null || own !== w.color) return false; // ✕ couvert, ou case d'une autre couleur couverte
    }
    return true;
  };
  const covered = (placed, w) => (w.color === null ? true : placed.some((p) => GEMS.find((g) => g.id === p.id).color === w.color && cellContents([p], w.cell) !== null));
  for (let attempt = 0; attempt < 60; attempt++) {
    const placed = [];
    for (const w of want) {
      if (w.color === null || covered(placed, w)) continue;
      const c = parseCell(w.cell);
      const [tx, ty] = [2 * c.x + 1, 2 * c.y + 1];
      let done = false;
      for (const id of shuffle(rng, GEMS.filter((g) => g.color === w.color && !placed.some((p) => p.id === g.id)).map((g) => g.id))) {
        // la gemme doit couvrir la case notée ; à qualité égale, on la pose au plus près du centre de la case
        const near = positions(id).map((p) => ({ p, d: Math.hypot(p.x + SHAPES_W[id][p.o] / 2 - tx, p.y + SHAPES_H[id][p.o] / 2 - ty) }))
          .filter(({ p }) => cellContents([p], w.cell) !== null && ok(placed, p)).sort((a, b) => a.d - b.d);
        if (near.length) { placed.push(near[0].p); done = true; }
      }
    }
    let fail = want.some((w) => !covered(placed, w));
    for (const id of shuffle(rng, GEMS.map((g) => g.id))) {
      if (placed.some((p) => p.id === id)) continue;
      const all = positions(id);
      let done = false;
      for (let tries = 0; tries < 80 && !done; tries++) {
        const p = all[Math.floor(rng() * all.length)];
        if (ok(placed, p)) { placed.push(p); done = true; }
      }
      if (!done) { fail = true; break; }
    }
    if (!fail && placed.length === 5 && validatePlacement(placed) === null) return GEMS.map((g) => placed.find((p) => p.id === g.id));
  }
  return null;
}
const SHAPES_W = Object.fromEntries(GEMS.map((g) => [g.id, SHAPES[g.id].orients.map((o) => o.w)]));
const SHAPES_H = Object.fromEntries(GEMS.map((g) => [g.id, SHAPES[g.id].orients.map((o) => o.h)]));
