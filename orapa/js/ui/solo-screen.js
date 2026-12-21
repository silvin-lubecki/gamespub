// ORA-13 : écran du jeu solo v2 (DESIGN.md §10.2–10.5). Le descripteur `game` vit dans js/game.js (ORA-14).
// ORA-13 : écran du jeu solo v2 (DESIGN.md §10.2–10.5). Le descripteur `game` vit dans js/game.js (ORA-14).
// Un seul plateau : les cases notées montrent les traits des couleurs, les entrées et sorties portent la teinte des réponses,
// Un seul plateau : les cases notées montrent les traits des couleurs, les entrées et sorties portent la teinte des réponses,
// le journal est dépliable. Toucher une case ouvre la popup de notes (notes-popup.js) ; une entrée pose un rayon (gratuit),
// le journal est dépliable. Toucher une case ouvre la popup de notes (notes-popup.js) ; une entrée pose un rayon (gratuit),
// l'outil « Interroger une case » pose la question de case. Les questions ne sont pas des coups (H-ORA-11) : un coup = une note
// validée qui change (H-ORA-12). Le mode facile remplit les couleurs verrouillées (H-ORA-13, `lockedGems` de la vue moteur).
import { engine, parseAction } from '../engine/solo.js';

/** Au-dessus de cette largeur (px) : deux colonnes et journal latéral ; en dessous (téléphone, pliable replié) : onglets. */
export const WIDE_QUERY = '(min-width: 700px)';
/** Teinte d'une réponse, en masque : la vue et le journal portent l'identifiant (`'rouge'`, `'transparent'`), le SVG le masque. */
export const asMask = (color) => (typeof color === 'number' ? color : Math.max(0, COLORS.indexOf(color)));
const CELL_ANSWERS = { 'blanc-carre': 'le carré blanc', 'blanc-triangle': 'le triangle blanc', rouge: 'une gemme rouge', jaune: 'une gemme jaune', bleu: 'une gemme bleue' };
/** Réponse d'une question de case (H-ORA-7) : couleur de gemme ou « Rien ». */
export const cellAnswer = (color) => (color ? CELL_ANSWERS[color] ?? `une gemme ${color}` : 'Rien');
import { NOTE_COLORS, STROKES, STROKE_BITS, strokeSegment, parseSegmentKey, diff } from '../engine/outline.js';
import { COLORS, COLOR_LABELS, colorHex } from '../engine/colors.js';
import { esc, el } from '../../common/ui/svg.js';
import { boardSvg, toView, labelCenter, colorLegendHtml } from './board-svg.js';
import { NOTE_HEX, NOTE_LABELS, popupHtml, toggleStroke } from './notes-popup.js';

export const MODE_LABELS = { facile: 'Facile', normal: 'Normal' };
const ERRORS = { locked: 'Couleur verrouillée : ce contour est exact.', 'bad-action': 'Action refusée.' };
export const REVEAL_WARNING = 'Voir la solution ? La partie s’arrête et vos notes sont comparées à la mine.';
const noteLabel = (c) => NOTE_LABELS[c] ?? c;

const f = (n) => Number(n.toFixed(2));
const GEM_NOTE = { rouge: 'rouge', jaune: 'jaune', bleu: 'bleu', 'blanc-carre': 'blanc', 'blanc-triangle': 'blanc' };

const line = (seg, cls, style, extra = {}) => el('line', { x1: f(toView(seg[0])[0]), y1: f(toView(seg[0])[1]), x2: f(toView(seg[1])[0]), y2: f(toView(seg[1])[1]), class: cls, style, ...extra });

/** Traits des notes : un trait par (case, couleur, trait du masque), au-dessus des gemmes verrouillées. */
export function notesSvg(notes) {
  const segs = notes.flatMap((n) => STROKES.filter((s) => (n.mask & STROKE_BITS[s]) !== 0)
    .map((s) => ({ color: n.color, seg: strokeSegment(n.cell, s), id: `${n.cell} ${s}` }))).filter((x) => x.seg);
  const casing = segs.map((x) => line(x.seg, 'ora-solo-note-casing', `--note:${NOTE_HEX[x.color] ?? '#000'}`)).join('');
  const top = segs.map((x) => line(x.seg, 'ora-solo-note', `--note:${NOTE_HEX[x.color] ?? '#000'}`, { 'data-note': x.id })).join('');
  return `<g class="ora-solo-notes" aria-hidden="true">${casing}${top}</g>`;
}

/** Entrée et sortie de chaque rayon : teinte de la réponse (DESIGN.md §10.2, marqueurs simplifiés sans numéro). */
export function markersSvg(rays) {
  const disc = (from, r, opacity, color) => { const [x, y] = labelCenter(from); return el('circle', { cx: f(x), cy: f(y), r, class: 'ora-solo-mark', style: `--ray:${colorHex(asMask(color))};opacity:${opacity}` }); };
  return `<g class="ora-solo-marks" aria-hidden="true">${rays.map((r) => disc(r.from, 22, 0.45, r.color) + (r.exit ? disc(r.exit, 18, 0.85, r.color) : '')).join('')}</g>`;
}

/** Réponses des questions de case : pastille de la couleur, ✕ pour « Rien ». */
export function cellMarksSvg(cells) {
  const marks = cells.map((c) => {
    const m = /^([A-H])([1-9]|10)$/.exec(String(c.cell));
    if (!m) return '';
    const [cx, cy] = toView([2 * (7 - (m[1].charCodeAt(0) - 65)) + 1, 2 * (Number(m[2]) - 1) + 1]);
    if (!c.color) return el('path', { class: 'ora-note-x', d: `M${f(cx - 8)} ${f(cy - 8)} L${f(cx + 8)} ${f(cy + 8)} M${f(cx + 8)} ${f(cy - 8)} L${f(cx - 8)} ${f(cy + 8)}` });
    return el('circle', { cx: f(cx), cy: f(cy), r: 11, class: 'ora-solo-cellmark', style: `--note:${NOTE_HEX[GEM_NOTE[c.color]] ?? '#000'}` });
  });
  return `<g class="ora-solo-cells" aria-hidden="true">${marks.join('')}</g>`;
}

/** Journal (DESIGN.md §10.2) : rayons et questions de case, dans l'ordre du moteur. */
export function journalHtml(view) {
  const lines = view.log.map((e, i) => `<li${i === view.log.length - 1 ? ' data-last' : ''}>${i + 1}. ${e.type === 'ray'
    ? `Rayon depuis ${esc(e.from)} → sorti en ${esc(e.exit ?? '—')} : ${esc(COLOR_LABELS[asMask(e.color)] ?? 'inconnu')}`
    : `Case ${esc(e.cell)} : ${esc(cellAnswer(e.color))}`}</li>`);
  return `<details class="ora-journal" data-journal${view.log.length > 4 ? '' : ' open'}><summary>Journal (${view.log.length})</summary>${lines.length ? `<ul class="ora-log">${lines.join('')}</ul>` : '<p class="ora-journal-empty">Aucune question pour l’instant.</p>'}</details>`;
}

/** Bandeau : mode, coups, questions. */
export const bannerHtml = (view) => `<p class="ora-banner ora-solo-banner">Mode <b>${esc(MODE_LABELS[view.mode] ?? view.mode)}</b> · Coups <b data-moves>${view.moves}</b> · Questions <b data-questions>${view.questions}</b></p>`;

/** Palette des 4 couleurs : sélection, cadenas des verrouillées (H-ORA-13). */
export function paletteHtml(view, active) {
  const btn = (c) => `<button type="button" class="ora-swatch-btn" data-palette="${c}" style="--swatch:${NOTE_HEX[c]};--note:${NOTE_HEX[c]}" aria-pressed="${active === c}"${view.locked[c] ? ` data-locked="1" aria-label="${esc(noteLabel(c))}, verrouillée"` : ` title="${esc(noteLabel(c))}"`}>${view.locked[c] ? '<span class="ora-lock" aria-hidden="true">🔒</span>' : ''}</button>`;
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

/** Fin (DESIGN.md §10.5) : « Mes déductions » face à « La solution », l'écart marqué des deux côtés. */
export const renderSoloEnd = (view, _ctx = null, data = null) => {
  const d = data?.diff ?? null;
  const board = (gems, label, extra = '') => `<figure class="ora-end-board">${boardSvg({ gems, label, extraSvg: notesSvg(view.notes) + extra })}<figcaption>${esc(label)}</figcaption></figure>`;
  const solved = view.over?.reason === 'solved';
  const n = (k) => `${k} coup${k > 1 ? 's' : ''}`;
  const title = solved ? `Mine retrouvée en ${n(view.moves)} !` : 'Solution révélée';
  const sub = solved ? `${view.questions} question${view.questions > 1 ? 's' : ''} · mode ${esc(MODE_LABELS[view.mode] ?? view.mode)}` : `${n(view.moves)} noté${view.moves > 1 ? 's' : ''} avant de voir la solution.`;
  const legend = [['is-missing', 'trait manquant'], ['is-extra', 'trait en trop'], ['is-wrong', 'bonne place, fausse couleur']].map(([cls, text]) => `<li><svg class="ora-swatch" viewBox="0 0 40 14" aria-hidden="true"><line x1="4" y1="7" x2="36" y2="7" class="ora-diff-line ${cls}" style="--note:#4a4038"/></svg>${text}</li>`).join('');
  return `<div class="orapa"><section class="ora-end"><h2>${title}</h2><p>${sub}</p><div class="ora-end-boards">${board([], 'Mes déductions', diffSvg(d))}${board(view.board ?? [], 'La solution', diffSvg(d))}</div>
  <ul class="ora-end-legend">${legend}</ul><p class="ora-end-actions"><button type="button" class="btn secondary" data-act="quit">Quitter</button></p></section></div>`;
};

/** Règles à l'écran du solo (H-ORA-10 à 13). */
export const soloRulesHtml = () => `<h2>Règles du solo</h2>
<p>Une mine cache les <b>cinq gemmes</b> (rouge, jaune, bleu, carré blanc, triangle blanc) d’un plateau de 8 × 10. Vous ne voyez
que les réponses de vos questions : <b>posez des rayons</b> depuis un point d’entrée (ils ressortent teintés des couleurs des
gemmes touchées), <b>interrogez des cases</b>, puis <b>notez le contour</b> de chaque couleur case par case. La partie s’arrête
automatiquement quand les quatre contours sont exacts (<b>H-ORA-10</b>).</p>
<ul>
  <li>Rayons et questions de case sont <b>gratuits</b> (<b>H-ORA-11</b>) ; seules comptent les notes : un coup = une note validée qui change (<b>H-ORA-12</b>).</li>
  <li>En mode <b>Facile</b>, une couleur au contour exact se <b>verrouille</b> et se dessine remplie (<b>H-ORA-13</b>).</li>
  <li><b>Voir la solution</b> (confirmé) arrête la partie : vos déductions sont comparées à la mine, les écarts sont marqués.</li>
</ul>
<h3>Couleurs des rayons</h3>
${colorLegendHtml()}`;

export function mountSoloGame(el, controller, ctx) {
  const doc = el.ownerDocument;
  const media = doc.defaultView?.matchMedia?.(WIDE_QUERY) ?? null; // ≥ 700 px : plateau et journal en deux colonnes
  const root = doc.createElement('div');
  root.className = 'orapa ora-solo-root';
  el.append(root);
  let view = null;
  let ended = false;
  let active = 'rouge'; // couleur de la palette
  let tool = 'note'; // 'note' : toucher une case ouvre la popup ; 'cell' : toucher une case pose la question
  let popup = null; // brouillon : { cell, color, mask, initial, readonly }

  const playHtml = (v) => {
    const notesOnCell = popup ? v.notes.filter((n) => n.cell === popup.cell) : [];
    return `<div class="ora-play ora-solo${media?.matches ? ' is-wide' : ''}">${bannerHtml(v)}
    <div class="ora-solo-actions"><div class="ora-modes" role="group" aria-label="Action">${[['note', 'Noter'], ['cell', 'Interroger une case']].map(([t, label]) => `<button type="button" class="btn secondary ora-mode${tool === t ? ' is-on' : ''}" data-tool="${t}" aria-pressed="${tool === t}">${label}</button>`).join('')}</div>
    ${paletteHtml(v, active)}
    <div class="ora-solo-undo"><button type="button" class="btn secondary" data-act="undo"${v.moves > 0 ? '' : ' disabled'}>Annuler le coup</button><button type="button" class="btn secondary" data-act="reveal">Voir la solution</button></div></div>
    <div class="ora-solo-board">${boardSvg({ gems: v.lockedGems ?? [], label: 'Plateau : mes notes', extraSvg: markersSvg(v.rays) + cellMarksSvg(v.cells) + notesSvg(v.notes), pickEntries: true, pickCells: true })}</div>
    <div class="ora-solo-side">${journalHtml(v)}</div>${popup ? popupHtml({ ...popup, notesOnCell }) : ''}</div>`;
  };

  const render = (next) => {
    view = next;
    if (view.phase === 'over') { popup = null; root.innerHTML = ''; if (!ended) { ended = true; ctx.onEnd(view); } return; } // la coquille affiche l'écran de fin
    root.className = `orapa ora-solo-root${media?.matches ? ' ora-solo-wide' : ''}`;
    root.innerHTML = playHtml(view);
  };

  const send = async (action, warn) => {
    if (warn && !(await ctx.confirm(warn))) return 'cancelled';
    const r = await controller.act(action);
    if (r && r.ok === false) ctx.toast(ERRORS[r.error] ?? 'Action refusée.');
    return r;
  };

  const openPopup = (cell) => {
    const cur = view.notes.find((n) => n.cell === cell && n.color === active);
    popup = { cell, color: active, mask: cur?.mask ?? 0, initial: cur?.mask ?? 0, readonly: view.locked[active] === true };
    render(controller.getView());
  };
  const closePopup = () => { popup = null; render(controller.getView()); };

  /** Toucher une entrée (rayon) ou une case (question de case, ou popup de notes). */
  const onTarget = (target) => {
    if (view?.phase !== 'play' || target.getAttribute('role') !== 'button') return false;
    if (target.dataset.from) return send({ type: 'ray', from: target.dataset.from });
    if (target.dataset.cell) return tool === 'cell' ? send({ type: 'cell', cell: target.dataset.cell }) : openPopup(target.dataset.cell);
    return false;
  };

  /** Touche dans la popup : traits, configurations, autres couleurs, commandes. → true si géré. */
  const onPopup = (e) => {
    const p = popup;
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    if (act === 'popup-cancel' || (p.readonly && act === 'popup-ok')) { closePopup(); return true; }
    if (p.readonly) return true;
    const bit = e.target.closest?.('[data-bit]');
    const cfg = e.target.closest?.('[data-cfg]');
    const other = e.target.closest?.('[data-popup-color]');
    if (bit) p.mask = toggleStroke(p.mask, bit.dataset.bit);
    else if (cfg) p.mask = cfg.hasAttribute('data-cfg-taken') ? p.mask & ~Number(cfg.dataset.cfg) : p.mask | Number(cfg.dataset.cfg);
    else if (other) { active = other.dataset.popupColor; const cur = view.notes.find((n) => n.cell === p.cell && n.color === active); p.color = active; p.mask = cur?.mask ?? 0; p.initial = p.mask; p.readonly = false; }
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
    if (p.mask === p.initial) { render(controller.getView()); return Promise.resolve(); }
    return send({ type: 'note', cell: p.cell, color: p.color, mask: p.mask }).then((r) => { if (r && r.ok === false) ctx.toast(ERRORS[r.error] ?? 'Note refusée.'); render(controller.getView()); });
  };

  const onClick = async (e) => {
    if (popup) { onPopup(e); return; }
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    if (act === 'quit') return ctx.onQuit();
    if (act === 'reveal' && view?.phase === 'play') return send({ type: 'reveal' }, REVEAL_WARNING);
    if (act === 'undo' && view?.phase === 'play') return send({ type: 'undo' });
    const toolBtn = e.target.closest?.('[data-tool]');
    if (toolBtn) { tool = toolBtn.dataset.tool; render(controller.getView()); return; }
    const swatch = e.target.closest?.('[data-palette]');
    if (swatch) { active = swatch.dataset.palette; render(controller.getView()); return; }
    await onTarget(e.target.closest?.('[data-cell],[data-from]'));
  };

  const onKey = (e) => {
    if (popup) {
      if (e.key === 'Escape') { e.preventDefault(); closePopup(); }
      else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-bit]') && !popup.readonly) { e.preventDefault(); onPopup(e); } // un bouton-trait SVG n'émet pas de clic au clavier
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target.closest?.('[data-cell],[data-from]');
    if (t) { e.preventDefault(); onTarget(t); }
  };
  const onMedia = () => { if (view?.phase === 'play') render(controller.getView()); };

  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);
  media?.addEventListener?.('change', onMedia);
  const off = controller.onChange((v) => render(v));
  render(controller.getView());
  return {
    /** Écart notes / solution, transmis à l'écran de fin par la coquille avant le démontage. */
    endData: () => (view?.phase === 'over' && view.board ? { diff: diff(view.notes, view.board) } : {}),
    dispose() { off(); root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKey); media?.removeEventListener?.('change', onMedia); root.remove(); },
  };
}
