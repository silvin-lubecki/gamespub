// ORA-13 : écran du jeu solo v2 (DESIGN.md §10.2–10.5). Le descripteur `game` vit dans js/game.js (ORA-14).
// Un seul plateau : les cases notées montrent les traits des couleurs, les entrées et sorties des rayons portent la teinte de
// la réponse et le numéro du laser envoyé, le journal est toujours visible. Toucher une case ouvre la popup de notes
// (notes-popup.js) ; une entrée pose un rayon (gratuit). Historique (ORA-14) : la popup pousse une entrée (`ctx.pushState`), ses
// boutons de fermeture la consomment (`ctx.back`), `popstate` la rouvre ou la ferme (`openPanel` / `closePanel`). Les lasers envoyés ne sont pas des coups (H-ORA-11) : un coup = une note
// Meilleurs scores (ORA-17, highscores.js) : chrono tenu par l'écran (depuis son montage), partie gagnée qui qualifie → popup de
// nom (jamais `prompt()`), deux top 10 par mode sur l'écran de fin et panneau « Meilleurs scores » en jeu.
// validée qui change (H-ORA-12). Le mode facile remplit les couleurs verrouillées (H-ORA-13, `lockedGems` de la vue moteur).
import { engine, parseAction } from '../engine/solo.js';
import { SHAPES, gemColor } from '../engine/gems.js';

/** Au-dessus de cette largeur (px) : deux colonnes et journal latéral ; en dessous (téléphone) : journal sous le plateau. */
export const WIDE_QUERY = '(min-width: 700px)';
/** Teinte d'une réponse, en masque : la vue et le journal portent l'identifiant (`'rouge'`, `'transparent'`), le SVG le masque. */
export const asMask = (color) => (typeof color === 'number' ? color : Math.max(0, COLORS.indexOf(color)));
import { NOTE_COLORS, STROKES, STROKE_BITS, strokeSegment, segmentKey, parseSegmentKey, diff, mergeNotes } from '../engine/outline.js';
import { COLORS, COLOR_LABELS, colorHex } from '../engine/colors.js';
import { parseEntry } from '../engine/coords.js';
import { esc, el } from '../../common/ui/svg.js';
import { boardSvg, toView, entryTarget, VIEW_W, VIEW_H, colorLegendHtml } from './board-svg.js';
import { NOTE_HEX, NOTE_LABELS, popupHtml, toggleStroke } from './notes-popup.js';
import { createHighscores, formatTime, scoresHtml } from './highscores.js';
import { palettePiecesHtml, piecesHitSvg, previewSvg, snapPiece, rotateInPlace, grabOffset, dropAction, cellUnder, firstCell, clientToBoard, ghostHtml, ghostBox, DRAG_THRESHOLD, PIECE_LABELS } from './pieces.js';

export const MODE_LABELS = { facile: 'Facile', normal: 'Normal' };
const ERRORS = { locked: 'Couleur verrouillée : ce contour est exact.', 'bad-action': 'Action refusée.' };
export const REVEAL_WARNING = 'Voir la solution ? La partie s’arrête et vos notes sont comparées à la mine.';
const noteLabel = (c) => NOTE_LABELS[c] ?? c;
const pieceNotesOf = (v) => mergeNotes([], v.pieces ?? []); // ORA-18 : contours des formes seules

const f = (n) => Number(n.toFixed(2));

const line = (seg, cls, style, extra = {}) => el('line', { x1: f(toView(seg[0])[0]), y1: f(toView(seg[0])[1]), x2: f(toView(seg[1])[0]), y2: f(toView(seg[1])[1]), class: cls, style, ...extra });

/** Traits des notes : un trait par (case, couleur, trait du masque), au-dessus des gemmes verrouillées. */
export function notesSvg(notes) {
  const seen = new Set();
  const segs = notes.flatMap((n) => STROKES.filter((s) => (n.mask & STROKE_BITS[s]) !== 0)
    .map((s) => ({ color: n.color, seg: strokeSegment(n.cell, s), id: `${n.cell} ${s}` })))
    // arête partagée (ORA-16) : le même trait des deux côtés n'est dessiné qu'une fois, sous l'identifiant de la première note
    .filter((x) => { if (!x.seg) return false; const k = `${x.color} ${segmentKey(x.seg[0], x.seg[1])}`; if (seen.has(k)) return false; seen.add(k); return true; });
  // Les traits blancs se perdent sur une case blanche : contour sombre plus épais et trait plus fin (classe `is-blanc`).
  const white = (x) => (x.color === 'blanc' ? ' is-blanc' : '');
  const casing = segs.map((x) => line(x.seg, `ora-solo-note-casing${white(x)}`, `--note:${NOTE_HEX[x.color] ?? '#000'}`)).join('');
  const top = segs.map((x) => line(x.seg, `ora-solo-note${white(x)}`, `--note:${NOTE_HEX[x.color] ?? '#000'}`, { 'data-note': x.id })).join('');
  return `<g class="ora-solo-notes" aria-hidden="true">${casing}${top}</g>`;
}

/** Marqueurs d'entrée/sortie des rayons (ORA-16) : un seul style — un cercle plus large, placé en dehors de la grille
 * (marge extérieure, aligné sur l'étiquette), teinté du rayon, numéro du laser dedans, et des flèches pour la direction :
 * vers la grille = entrée, vers l'extérieur = sortie, deux flèches opposées si le point est les deux. Le label de destination
 * n'est plus redessiné dans le marqueur : l'étiquette de la grille (17, E…) reste lisible, rien ne la recouvre. */
export const MARKER_R = 20;
/** Direction (vecteur unitaire pointant vers la grille) selon le côté du point d'entrée. */
const SIDE_DIR = { top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0] };
/** Centre du marqueur d'un point d'entrée : côté extérieur de la marge, aligné sur l'étiquette de bord. */
export function markerCenter(from) {
  const t = entryTarget(from);
  const side = parseEntry(String(from))?.side;
  if (!t || !side) return null;
  if (side === 'top' || side === 'bottom') return [t.x + t.w / 2, side === 'top' ? MARKER_R + 2 : VIEW_H - MARKER_R - 2];
  return [side === 'left' ? MARKER_R + 2 : VIEW_W - MARKER_R - 2, t.y + t.h / 2];
}
/** Flèche vers `dir` dans le disque de rayon `r` : pointe près du bord, base vers le centre (ne mange pas le numéro). */
const arrowD = ([x, y], [dx, dy], r = MARKER_R) =>
  `M${f(x + dx * (r - 4))} ${f(y + dy * (r - 4))} L${f(x + dx * 8 + dy * 5.5)} ${f(y + dy * 8 - dx * 5.5)} L${f(x + dx * 8 - dy * 5.5)} ${f(y + dy * 8 + dx * 5.5)} Z`;
export function markersSvg(rays) {
  const byPoint = new Map(); // point d'entrée → { center, dir, ins, outs, color, nums }
  const add = (from, kind, color, n) => {
    const side = parseEntry(String(from))?.side;
    const center = markerCenter(from);
    if (!side || !center) return;
    const m = byPoint.get(from) ?? { center, dir: SIDE_DIR[side], ins: false, outs: false, color, nums: new Set() };
    m[kind] = true;
    if (kind === 'ins') m.color = color; // la teinte du rayon entrant prime
    m.nums.add(n);
    byPoint.set(from, m);
  };
  rays.forEach((r, i) => { add(r.from, 'ins', r.color, i + 1); if (r.exit) add(r.exit, 'outs', r.color, i + 1); });
  const marker = (m) => {
    const [x, y] = m.center;
    const [dx, dy] = m.dir;
    const both = m.ins && m.outs;
    const arrows = (m.ins ? el('path', { d: arrowD(m.center, m.dir), class: 'ora-solo-mark-arrow' }) : '')
      + (m.outs ? el('path', { d: arrowD(m.center, [-dx, -dy]), class: 'ora-solo-mark-arrow' }) : '');
    const off = both ? 0 : (m.ins ? -7 : 7); // le numéro se place à l'opposé de la flèche unique
    const num = el('text', { x: f(x + dx * off), y: f(y + dy * off), class: 'ora-solo-mark-num', 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, [...m.nums].sort((a, b) => a - b).join(' '));
    return el('circle', { cx: f(x), cy: f(y), r: MARKER_R, class: 'ora-solo-mark', style: `--ray:${colorHex(asMask(m.color))}` }) + arrows + num;
  };
  return `<g class="ora-solo-marks" aria-hidden="true">${[...byPoint.values()].map(marker).join('')}</g>`;
}

/** « n lasers envoyés » (compteur `questions` du moteur : rayons et questions de case). */
export const lasersSent = (n) => `${n} laser${n > 1 ? 's' : ''} envoyé${n > 1 ? 's' : ''}`;

/** Journal (DESIGN.md §10.2) : les lasers envoyés du plus récent au plus ancien (ORA-16), toujours visible (pas de pliage) ;
 * numéro = marqueur du plateau (ordre du moteur), `data-last` = dernier envoyé. */
export function journalHtml(view) {
  const rays = view.log.filter((e) => e.type === 'ray');
  const lines = rays // du plus récent au plus ancien, sans numéro de liste (ORA-16) ; « Laser n » = marqueur du plateau
  .map((e, i) => ({ e, i })).reverse()
    .map(({ e, i }) => `<li${i === rays.length - 1 ? ' data-last' : ''}>Laser ${i + 1} depuis ${esc(e.from)} → sorti en ${esc(e.exit ?? '—')} : ${esc(COLOR_LABELS[asMask(e.color)] ?? 'inconnu')}</li>`);
  return `<section class="ora-journal" data-journal aria-label="Lasers envoyés"><h3 class="ora-journal-title">Lasers envoyés (${rays.length})</h3>${lines.length ? `<ul class="ora-log">${lines.join('')}</ul>` : '<p class="ora-journal-empty">Aucun laser envoyé pour l’instant.</p>'}</section>`;
}

/** Bandeau : mode et nombre de lasers envoyés (les notes restent lisibles via `data-moves`). */
export const bannerHtml = (view) => `<p class="ora-banner ora-solo-banner">Mode <b>${esc(MODE_LABELS[view.mode] ?? view.mode)}</b> · Lasers envoyés <b data-questions>${view.questions}</b></p>`;

/** Palette des 4 couleurs : couleur courante marquée (`is-on`, coche ✓), cadenas des verrouillées (H-ORA-13). */
export function paletteHtml(view, active) {
  const btn = (c) => `<button type="button" class="ora-swatch-btn${active === c ? ' is-on' : ''}" data-palette="${c}" style="--swatch:${NOTE_HEX[c]};--note:${NOTE_HEX[c]}" aria-pressed="${active === c}"${view.locked[c] ? ` data-locked="1" aria-label="${esc(noteLabel(c))}, verrouillée"` : ` title="${esc(noteLabel(c))}"`}>${active === c ? '<span class="ora-check" aria-hidden="true">✓</span>' : ''}${view.locked[c] ? '<span class="ora-lock" aria-hidden="true">🔒</span>' : ''}</button>`;
  return `<div class="ora-solo-palette" role="group" aria-label="Couleur des notes">${NOTE_COLORS.map(btn).join('')}</div>`;
}

/** Écart notes / solution (DESIGN.md §2.8, §10.5) : manquant en pointillé, en trop barré, fausse couleur soulignée. */
export function diffSvg(d) {
  if (!d) return '';
  let out = '';
  for (const c of NOTE_COLORS) {
    for (const [kind, cls] of [['missing', 'is-missing'], ['extra', 'is-extra'], ['wrongColor', 'is-wrong']]) {
      for (const k of d[c]?.[kind] ?? []) { const e = parseSegmentKey(k); if (e) out += line(e, `ora-diff-line ${cls}`, `--note:${NOTE_HEX[c]}`); }
    }
  }
  return `<g class="ora-diff" aria-hidden="true">${out}</g>`;
}

/** Fin (DESIGN.md §10.5) : un seul plateau, la solution (gemmes, traits pleins) et les déductions du joueur (traits pointillés,
 * `.ora-end .ora-solo-note`) superposés, légende au-dessus ; l'écart (§2.8) reste marqué par `diffSvg`. */
export const renderSoloEnd = (view, _ctx = null, data = null) => {
  const d = data?.diff ?? null;
  const solved = view.over?.reason === 'solved';
  // Une seule mesure, un seul libellé : les lasers envoyés (ORA-16), jamais les coups.
  const mode = esc(MODE_LABELS[view.mode] ?? view.mode);
  const time = solved && Number.isFinite(data?.timeSec) ? `en ${formatTime(data.timeSec)}` : ''; // ORA-17
  const title = solved ? `Gemmes retrouvées en ${lasersSent(view.questions)} !` : 'Solution révélée';
  const sub = solved ? [time, `mode ${mode}`].filter(Boolean).join(' · ') : `${lasersSent(view.questions)} avant de voir la solution · mode ${mode}`;
  const scores = solved && data?.scores ? scoresHtml(view.mode, MODE_LABELS[view.mode] ?? view.mode, data.scores, data.ranks ?? {}) : ''; // ORA-17
  // Légende sous le résumé : rangées alignées, échantillon du trait à gauche, libellé court sur une ligne à droite.
  const swatch = (cls, text) => `<li><svg class="ora-swatch" viewBox="0 0 40 14" aria-hidden="true"><line x1="4" y1="7" x2="36" y2="7" class="${cls}" style="--note:#4a4038"/></svg><span>${text}</span></li>`;
  const legend = [swatch('ora-end-solution', 'trait plein : la solution'), swatch('ora-end-player', 'pointillés : mes déductions'),
    swatch('ora-diff-line is-missing', 'trait manquant'), swatch('ora-diff-line is-extra', 'trait en trop'), swatch('ora-diff-line is-wrong', 'bonne place, fausse couleur')].join('');
  const board = `<figure class="ora-end-board">${boardSvg({ gems: view.board ?? [], label: 'Plateau : la solution en traits pleins, mes déductions en pointillés', extraSvg: notesSvg(mergeNotes(view.notes ?? [], view.pieces ?? [])) + diffSvg(d) })}</figure>`;
  return `<div class="orapa"><section class="ora-end"><h2>${title}</h2><p>${sub}</p><ul class="ora-end-legend">${legend}</ul><div class="ora-end-boards">${board}</div>${scores}
  <p class="ora-end-actions"><button type="button" class="btn secondary" data-act="quit">Quitter</button></p></section></div>`;
};

/** Règles à l'écran du solo (H-ORA-10 à 13). */
export const soloRulesHtml = () => `<h2>Règles du solo</h2>
<p>Une mine cache les <b>cinq gemmes</b> (rouge, jaune, bleu, carré blanc, triangle blanc) d’un plateau de 8 × 10. Vous ne voyez
que les réponses de vos lasers envoyés : <b>posez des rayons</b> depuis un point d’entrée (ils ressortent teintés des couleurs des
gemmes touchées), puis <b>notez le contour</b> de chaque couleur case par case. La partie s’arrête
automatiquement quand les quatre contours sont exacts (<b>H-ORA-10</b>).</p>
<ul>
  <li>Les rayons sont <b>gratuits</b> (<b>H-ORA-11</b>) ; seules comptent les notes validées qui changent (<b>H-ORA-12</b>).</li>
  <li>En mode <b>Facile</b>, une couleur au contour exact se <b>verrouille</b> et se dessine remplie (<b>H-ORA-13</b>).</li>
  <li><b>Glissez les formes</b> de la palette sur le plateau pour les poser, touchez-les pour les tourner : leur contour compte
  comme des notes, un coup par case de contour changée (<b>H-ORA-14</b>).</li>
  <li><b>Voir la solution</b> (confirmé) arrête la partie : vos déductions sont comparées à la mine, les écarts sont marqués.</li>
</ul>
<h3>Couleurs des rayons</h3>
${colorLegendHtml()}`;

export function mountSoloGame(el, controller, ctx, opts = {}) {
  const doc = el.ownerDocument;
  const hs = createHighscores({ storage: opts.storage, now: opts.today }); // ORA-17 ; `opts` : injections des tests (`storage: false` : aucun stockage)
  const clock = opts.clock ?? (() => Date.now());
  const started = clock(); // chrono de la partie : depuis le montage de l'écran (une partie reprise repart à zéro)
  const media = doc.defaultView?.matchMedia?.(WIDE_QUERY) ?? null; // ≥ 700 px : plateau et journal en deux colonnes
  const root = doc.createElement('div');
  root.className = 'orapa ora-solo-root';
  el.append(root);
  let view = null;
  let ended = false;
  let active = 'rouge'; // couleur de la palette
  let popup = null; // brouillon : { cell, color, mask, initial, readonly }
  let scoreAsk = null; // ORA-17 : fin gagnée qui qualifie, demande de nom : { view, mode, result, kinds, name, ranks, done }
  let scoresOpen = false; // ORA-17 : panneau « Meilleurs scores » ouvert en jeu
  let orients = {}; // ORA-18 : orientation courante de chaque forme de la palette (tourner avant de poser)
  let drag = null; // ORA-18 : glissement en cours { pointerId, id, o, from, grab, startX, startY, moved, preview, overPalette, touch }
  let ghost = null; // fantôme de glissement, sur `body` (hors de root, réécrit à chaque rendu)
  let swallowClick = false; // le clic qui suit un geste de forme est avalé (remis à zéro au pointerdown suivant)
  const rectOf = opts.rectOf ?? ((e) => e.getBoundingClientRect()); // géométrie : injectée par les tests (DOM factice sans layout)
  const boardEl = () => root.querySelector('.ora-board-svg');
  const pointerBoard = (e) => { const b = boardEl(); const r = b ? rectOf(b) : null; return r ? clientToBoard(r, e.clientX, e.clientY) : null; };
  const overPalette = (e) => { const p = root.querySelector('.ora-pieces'); if (!p) return false; const r = rectOf(p); return !!r && e.clientX >= r.left && e.clientX <= r.left + r.width && e.clientY >= r.top && e.clientY <= r.top + r.height; };
  let result = null; // ORA-17 : { timeSec, lasers, ranks, name } de la partie gagnée, transmise à l'écran de fin

  const playHtml = (v) => {
    const merged = mergeNotes(v.notes, v.pieces ?? []); // ORA-18 : notes manuelles ⊕ contours des formes posées
    const notesOnCell = popup ? merged.filter((n) => n.cell === popup.cell) : [];
    const fixed = popup ? (mergeNotes([], v.pieces ?? []).find((n) => n.cell === popup.cell && n.color === popup.color)?.mask ?? 0) : 0;
    const preview = drag?.moved ? drag.preview : null;
    return `<div class="ora-play ora-solo${media?.matches ? ' is-wide' : ''}" data-moves="${v.moves}">${bannerHtml(v)}
    <div class="ora-solo-actions">
    ${paletteHtml(v, active)}
    <div class="ora-solo-undo"><button type="button" class="btn secondary" data-act="undo"${v.moves > 0 ? '' : ' disabled'}>Annuler</button><button type="button" class="btn secondary" data-act="reveal">Voir la solution</button><button type="button" class="btn secondary" data-act="scores">Meilleurs scores</button></div></div>
    ${palettePiecesHtml(v, orients, { removing: !!(drag?.moved && drag.overPalette) })}
    <div class="ora-solo-board">${boardSvg({ gems: v.lockedGems ?? [], label: 'Plateau : mes notes', extraSvg: markersSvg(v.rays) + piecesHitSvg(v.pieces, v.locked) + notesSvg(merged) + (preview ? previewSvg(preview) : ''), pickEntries: true, pickCells: true })}</div>
    <div class="ora-solo-side">${journalHtml(v)}</div>${popup ? popupHtml({ ...popup, notesOnCell, locked: v.locked, fixed }) : ''}${scoresOpen ? scoresPanelHtml(v) : ''}</div>`;
  };

  /** Panneau « Meilleurs scores » (ORA-17) : les deux top 10 du mode courant, sur le fond de la popup de notes. */
  const scoresPanelHtml = (v) => `<div class="ora-popup-backdrop"><div class="ora-popup" role="dialog" aria-modal="true" aria-label="Meilleurs scores" data-scores-panel>${scoresHtml(v.mode, MODE_LABELS[v.mode] ?? v.mode, { time: hs.board(v.mode, 'time'), lasers: hs.board(v.mode, 'lasers') })}
    <div class="dialog-actions"><button type="button" class="btn" data-act="scores-close">Fermer</button></div></div></div>`;

  /** Résultat d'une partie finie : temps écoulé (s) et lasers envoyés. */
  const outcome = (v) => ({ timeSec: Math.max(0, Math.round((clock() - started) / 1000)), lasers: v.questions });
  /** ORA-17 : partie gagnée dont le temps ou les lasers entrent dans un top 10 (stockage accessible) → la demande, sinon null. */
  const askScores = (v) => {
    if (v.over?.reason !== 'solved' || !hs.available) return null;
    const r = outcome(v);
    const kinds = ['time', 'lasers'].filter((k) => hs.qualifies(v.mode, k, r[k === 'time' ? 'timeSec' : 'lasers']));
    return kinds.length ? { view: v, mode: v.mode, result: r, kinds, name: hs.name.load(), ranks: null, done: false } : null;
  };
  /** Popup de nom : formulaire en ligne (papier / encre), nom prérempli avec le dernier utilisé ; « Ne pas enregistrer » passe. */
  const SCORE_KIND_LABELS = { time: 'temps', lasers: 'lasers envoyés' };
  const scoreAskHtml = (a) => `<div class="ora-popup-backdrop"><div class="ora-popup" role="dialog" aria-modal="true" aria-label="Meilleurs scores" data-scores-ask>
  <p class="ora-popup-title">Gemmes retrouvées en ${formatTime(a.result.timeSec)} · ${lasersSent(a.result.lasers)}</p>
  <p>Vous entrez dans le top 10 du mode ${esc(MODE_LABELS[a.mode] ?? a.mode)} : <b>${a.kinds.map((k) => SCORE_KIND_LABELS[k]).join(' · ')}</b>.</p>
  <form class="ora-score-form" data-score-form><label for="ora-score-name">Votre nom</label><input id="ora-score-name" name="name" type="text" maxlength="20" autocomplete="off" value="${esc(a.name)}" data-score-name>
  <div class="dialog-actions"><button type="button" class="btn secondary" data-act="score-skip">Ne pas enregistrer</button><button type="submit" class="btn" data-act="score-save">Enregistrer</button></div></form></div></div>`;

  /** Fermer la demande comme « Retour » : consomme son entrée d'historique quand elle existe, sinon `fn` directement. */
  const leaveScore = (fn) => (ctx.back ? ctx.back(fn) : fn());
  /** Fin réelle : écran de fin (`ranks` = rangs enregistrés, ou null si passé). */
  const finishScore = (a, ranks) => { if (!scoreAsk || a.done) return; a.done = true; scoreAsk = null; result = { ...a.result, ranks, name: a.name }; ended = true; root.innerHTML = ''; ctx.onEnd(a.view); };
  const skipScore = () => { if (scoreAsk) finishScore(scoreAsk, scoreAsk.ranks ?? null); }; // après « Enregistrer » : les rangs écrits
  const saveScore = () => {
    const a = scoreAsk;
    if (!a || a.done) return;
    a.name = root.querySelector('[data-score-name]')?.value ?? a.name;
    a.ranks = hs.record(a.mode, { name: a.name, ...a.result });
    leaveScore(skipScore);
  };
  const onScoreAsk = (e) => {
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    if (act === 'score-skip') leaveScore(skipScore);
    else if (act === 'score-save' || e.type === 'submit') { e.preventDefault?.(); saveScore(); }
    return true;
  };
  const openScores = () => { popup = null; scoresOpen = true; render(controller.getView()); ctx.pushState?.({ screen: 'game', panel: 'scores' }); };
  const closeScores = () => { scoresOpen = false; render(controller.getView()); };
  const dismissScores = () => (ctx.back ? ctx.back(closeScores) : closeScores());

  const render = (next) => {
    view = next;
    if (view.phase === 'over') {
      popup = null;
      if (!ended) {
        if (!scoreAsk && (scoreAsk = askScores(view))) ctx.pushState?.({ screen: 'game', panel: 'scores' }); // ORA-17 : nom demandé si la partie gagnée qualifie
        if (scoreAsk) { root.innerHTML = `<div class="ora-play ora-solo">${scoreAskHtml(scoreAsk)}</div>`; return; }
        result = outcome(view); ended = true;
        root.innerHTML = ''; ctx.onEnd(view); return; // la coquille affiche l'écran de fin
      }
      root.innerHTML = ''; return;
    }
    root.className = `orapa ora-solo-root${media?.matches ? ' ora-solo-wide' : ''}`;
    root.innerHTML = playHtml(view);
  };

  const send = async (action, warn) => {
    if (warn && !(await ctx.confirm(warn))) return 'cancelled';
    const r = await controller.act(action);
    if (r && r.ok === false) ctx.toast(ERRORS[r.error] ?? 'Action refusée.');
    return r;
  };

  /** Ouvrir la popup : une entrée d'historique (`ctx.pushState`, bouton Retour d'Android), sauf quand `popstate` la rouvre (`push = false`). */
  const openPopup = (cell, push = true) => {
    const cur = view.notes.find((n) => n.cell === cell && n.color === active);
    popup = { cell, color: active, mask: cur?.mask ?? 0, initial: cur?.mask ?? 0, readonly: view.locked[active] === true };
    render(controller.getView());
    if (push) ctx.pushState?.({ screen: 'game', panel: 'notes', cell, color: active });
  };
  const closePopup = () => { popup = null; render(controller.getView()); };
  /** Fermer comme « Retour » : consomme l'entrée de la popup quand l'historique est actif, sinon ferme directement. */
  const dismiss = () => (ctx.back ? ctx.back(closePopup) : closePopup());

  /** Toucher une entrée (rayon) ou une case (popup de notes). */
  const onTarget = (target) => {
    if (view?.phase !== 'play' || target.getAttribute('role') !== 'button') return false;
    if (target.dataset.from) return send({ type: 'ray', from: target.dataset.from });
    if (target.dataset.cell) return openPopup(target.dataset.cell);
    return false;
  };

  /** Touche dans la popup : traits, configurations, autres couleurs, commandes. → true si géré. */
  const onPopup = (e) => {
    const p = popup;
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    if (act === 'popup-cancel' || (p.readonly && act === 'popup-ok')) { dismiss(); return true; }
    // Palette de la popup (ORA-16) : changer de couleur sans fermer — le brouillon suit la nouvelle couleur, verrou inclus.
    const swatch = e.target.closest?.('[data-popup-swatch]');
    if (swatch) {
      active = swatch.dataset.popupSwatch;
      const cur = view.notes.find((n) => n.cell === p.cell && n.color === active);
      p.color = active; p.mask = cur?.mask ?? 0; p.initial = p.mask; p.readonly = view.locked[active] === true;
      render(controller.getView());
      return true;
    }
    if (p.readonly) return true;
    const bit = e.target.closest?.('[data-bit]');
    const cfg = e.target.closest?.('[data-cfg]');
    const other = e.target.closest?.('[data-popup-color]');
    if (bit) p.mask = toggleStroke(p.mask, bit.dataset.bit);
    else if (cfg) p.mask = cfg.hasAttribute('data-cfg-taken') ? p.mask & ~Number(cfg.dataset.cfg) : p.mask | Number(cfg.dataset.cfg);
    else if (other) { active = other.dataset.popupColor; const cur = view.notes.find((n) => n.cell === p.cell && n.color === active); p.color = active; p.mask = cur?.mask ?? 0; p.initial = p.mask; p.readonly = view.locked[active] === true; }
    else if (act === 'popup-clear') p.mask = 0;
    else if (act === 'popup-ok') { validate(); return true; }
    else return false;
    render(controller.getView());
    return true;
  };

  /** Valider : une note seulement si le masque a changé (H-ORA-12). */
  const validate = () => {
    const p = popup;
    if (!p) return Promise.resolve();
    popup = null;
    render(controller.getView());
    ctx.back?.(() => {}); // consomme l'entrée de la popup (déjà fermée : popstate ne ferme rien)
    if (p.mask === p.initial) return Promise.resolve();
    return send({ type: 'note', cell: p.cell, color: p.color, mask: p.mask }).then((r) => { if (r && r.ok === false) ctx.toast(ERRORS[r.error] ?? 'Note refusée.'); render(controller.getView()); });
  };

  // ORA-18 : formes — Pointer Events sur root (souris, doigt, stylet). Glisser = poser / déplacer / retirer, toucher = tourner
  // (palette) ou popup (forme posée). Le plateau est réécrit pendant le geste : la capture est sur `root`, jamais sur une cible.
  const endDrag = () => { drag = null; ghost?.remove(); ghost = null; };
  /** Toucher une forme (palette ou posée) : quart de tour (15 orientations, pas de miroir). */
  const rotate = (id) => {
    const placed = view.pieces.find((p) => p.id === id) ?? null;
    const n = SHAPES[id].orients.length;
    const next = placed ? rotateInPlace(placed) : { o: ((orients[id] ?? 0) + 1) % n };
    orients = { ...orients, [id]: next.o };
    if (!placed) { if (n === 1) ctx.toast(`Le ${PIECE_LABELS[id].toLowerCase()} est identique dans toutes ses orientations.`); else render(controller.getView()); return Promise.resolve(); }
    return send({ type: 'piece', id, o: next.o, x: next.x, y: next.y });
  };
  const onPointerDown = (e) => {
    swallowClick = false;
    if (drag || (e.button !== undefined && e.button !== 0) || view?.phase !== 'play' || popup || scoresOpen || scoreAsk) return;
    const t = e.target.closest?.('[data-piece-drag]');
    const id = t?.dataset.piece;
    if (!t || !SHAPES[id] || view.locked[gemColor({ id })] === true) return;
    const from = t.hasAttribute('data-piece-palette') ? null : view.pieces.find((p) => p.id === id) ?? null;
    const o = from ? from.o : (orients[id] ?? 0);
    const pt = pointerBoard(e);
    drag = { pointerId: e.pointerId, id, o, from, grab: grabOffset(id, o, from, pt?.[0], pt?.[1]), startX: e.clientX, startY: e.clientY, moved: false, preview: null, overPalette: false, touch: e.pointerType === 'touch' };
    try { root.setPointerCapture?.(e.pointerId); } catch { /* pas de capture : le geste suit quand même */ }
  };
  const dragUnit = () => (rectOf(boardEl()).width / VIEW_W) * UNIT; // px par demi-case du plateau rendu
  const onPointerMove = (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
      drag.moved = true;
      doc.body.insertAdjacentHTML?.('beforeend', ghostHtml(drag.id, drag.o, dragUnit()));
      ghost = doc.body.querySelector('[data-drag-ghost]');
    }
    if (ghost) Object.assign(ghost.style, ghostBox(drag, e.clientX, e.clientY, dragUnit(), drag.touch));
    const pt = pointerBoard(e);
    const preview = pt ? snapPiece(drag.id, drag.o, pt[0], pt[1], drag.grab) : null;
    const over = overPalette(e);
    if ((preview?.x ?? null) !== (drag.preview?.x ?? null) || (preview?.y ?? null) !== (drag.preview?.y ?? null) || over !== drag.overPalette) {
      drag.preview = preview; drag.overPalette = over; render(controller.getView());
    }
  };
  const onPointerUp = async (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    endDrag();
    swallowClick = true; // le clic de compatibilité qui suit ne doit rien faire
    if (!d.moved) { // toucher simple
      if (!d.from) return rotate(d.id);
      const c = cellUnder(...(pointerBoard(e) ?? [NaN, NaN]));
      if (c) openPopup(c);
      render(controller.getView());
      return;
    }
    const action = dropAction({ id: d.id, o: d.o, preview: d.preview, overPalette: d.overPalette });
    if (action?.type === 'piece') orients = { ...orients, [d.id]: d.o };
    if (action) await send(action);
    if (view.phase === 'play') render(controller.getView());
  };
  const onPointerCancel = (e) => { if (drag && e.pointerId === drag.pointerId) { endDrag(); render(controller.getView()); } };

  const onClick = async (e) => {
    if (scoreAsk) { onScoreAsk(e); return; }
    if (swallowClick) { swallowClick = false; return; } // ORA-18 : clic suivant un geste de forme
    if (view?.phase === 'play' && !popup && !scoresOpen) {
      const pieceBtn = e.target.closest?.('[data-piece-palette]');
      if (pieceBtn && !view.locked[gemColor({ id: pieceBtn.dataset.piecePalette })]) return rotate(pieceBtn.dataset.piecePalette); // clavier : Entrée sur le bouton
      const rm = e.target.closest?.('[data-piece-remove]');
      if (rm) return send({ type: 'piece-remove', id: rm.dataset.pieceRemove });
    }
    const hit = e.target.closest?.('[data-piece-drag]'); // ORA-18 : toucher une forme posée → popup
    if (hit && !hit.hasAttribute('data-piece-palette')) { const c = firstCell(view.pieces.find((p) => p.id === hit.dataset.piece)); if (c) return openPopup(c); }
    if (popup) { onPopup(e); return; }
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    if (act === 'scores' && view?.phase === 'play') return openScores(); // ORA-17
    if (act === 'scores-close') return dismissScores();
    if (scoresOpen) return;
    if (act === 'quit') return ctx.onQuit();
    if (act === 'reveal' && view?.phase === 'play') return send({ type: 'reveal' }, REVEAL_WARNING);
    if (act === 'undo' && view?.phase === 'play') return send({ type: 'undo' });
    const swatch = e.target.closest?.('[data-palette]');
    if (swatch) { active = swatch.dataset.palette; render(controller.getView()); return; }
    await onTarget(e.target.closest?.('[data-cell],[data-from]'));
  };

  const onKey = (e) => {
    if (scoreAsk) { if (e.key === 'Escape') { e.preventDefault(); leaveScore(skipScore); } else if (e.key === 'Enter' && e.target.matches?.('[data-score-name]')) { e.preventDefault(); saveScore(); } return; } // ORA-17
    if (scoresOpen) { if (e.key === 'Escape') { e.preventDefault(); dismissScores(); } return; }
    if (popup) {
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
      else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-bit]') && !popup.readonly) { e.preventDefault(); onPopup(e); } // un bouton-trait SVG n'émet pas de clic au clavier
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const piece = e.target.closest?.('[data-piece-drag]');
    if (piece && piece.hasAttribute('data-piece-palette')) { e.preventDefault(); rotate(e.target.dataset.piece); return; } // Entrée sur la palette : tourner
    if (piece) { e.preventDefault(); const c = firstCell(view.pieces.find((p) => p.id === piece.dataset.piece)); if (c) openPopup(c); return; } // ORA-18 : popup de sa première case
    const t = e.target.closest?.('[data-cell],[data-from]');
    if (t) { e.preventDefault(); onTarget(t); }
  };
  const onMedia = () => { if (view?.phase === 'play') render(controller.getView()); };

  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);
  for (const [t, fn] of [['pointerdown', onPointerDown], ['pointermove', onPointerMove], ['pointerup', onPointerUp], ['pointercancel', onPointerCancel]]) root.addEventListener(t, fn); // ORA-18
  root.addEventListener('submit', (e) => { if (scoreAsk) onScoreAsk(e); }); // ORA-17 : Entrée dans le champ de nom
  media?.addEventListener?.('change', onMedia);
  const off = controller.onChange((v) => render(v));
  render(controller.getView());
  return {
    /** Écart notes / solution, transmis à l'écran de fin par la coquille avant le démontage. */
    endData: () => (view?.phase === 'over' && view.board ? { diff: diff(mergeNotes(view.notes, view.pieces ?? []), view.board), ...(result ? { timeSec: result.timeSec, ranks: result.ranks ?? {}, scores: hs.available ? { time: hs.board(view.mode, 'time'), lasers: hs.board(view.mode, 'lasers') } : null } : {}) } : {}), // ORA-17
    /** Historique (ORA-14) : `popstate` renvoie l'intention du panneau ouvert, ou ferme la popup encore ouverte. */
    openPanel: (intent) => {
      if (intent?.panel === 'scores') { if (view?.phase === 'play' && !popup) { scoresOpen = true; render(controller.getView()); } return; } // ORA-17
      if (view?.phase !== 'play' || typeof intent?.cell !== 'string') return; active = intent.color ?? active; openPopup(intent.cell, false);
    },
    closePanel: () => { if (scoreAsk) skipScore(); else if (popup) closePopup(); else if (scoresOpen) closeScores(); },
    dispose() { endDrag(); off(); root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKey);
      for (const [t, fn] of [['pointerdown', onPointerDown], ['pointermove', onPointerMove], ['pointerup', onPointerUp], ['pointercancel', onPointerCancel]]) root.removeEventListener(t, fn); media?.removeEventListener?.('change', onMedia); root.remove(); },
  };
}
