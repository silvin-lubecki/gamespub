// ORA-13 : écran du jeu solo v2 (DESIGN.md §10.2–10.5). Le descripteur `game` vit dans js/game.js (ORA-14).
// Un seul plateau : les cases notées montrent les traits des couleurs, les entrées et sorties des rayons portent la teinte de
// la réponse et le numéro du laser envoyé, le journal est toujours visible. Toucher une case ouvre la popup de notes
// (notes-popup.js) ; une entrée pose un rayon (gratuit). Historique (ORA-14) : la popup pousse une entrée (`ctx.pushState`), ses
// boutons de fermeture la consomment (`ctx.back`), `popstate` la rouvre ou la ferme (`openPanel` / `closePanel`). Les lasers envoyés ne sont pas des coups (H-ORA-11) : un coup = une note
// validée qui change (H-ORA-12). Le mode facile remplit les couleurs verrouillées (H-ORA-13, `lockedGems` de la vue moteur).
import { engine, parseAction } from '../engine/solo.js';

/** Au-dessus de cette largeur (px) : deux colonnes et journal latéral ; en dessous (téléphone) : journal sous le plateau. */
export const WIDE_QUERY = '(min-width: 700px)';
/** Teinte d'une réponse, en masque : la vue et le journal portent l'identifiant (`'rouge'`, `'transparent'`), le SVG le masque. */
export const asMask = (color) => (typeof color === 'number' ? color : Math.max(0, COLORS.indexOf(color)));
import { NOTE_COLORS, STROKES, STROKE_BITS, strokeSegment, parseSegmentKey, diff } from '../engine/outline.js';
import { COLORS, COLOR_LABELS, colorHex } from '../engine/colors.js';
import { parseEntry } from '../engine/coords.js';
import { esc, el } from '../../common/ui/svg.js';
import { boardSvg, toView, labelCenter, colorLegendHtml } from './board-svg.js';
import { NOTE_HEX, NOTE_LABELS, popupHtml, toggleStroke } from './notes-popup.js';

export const MODE_LABELS = { facile: 'Facile', normal: 'Normal' };
const ERRORS = { locked: 'Couleur verrouillée : ce contour est exact.', 'bad-action': 'Action refusée.' };
export const REVEAL_WARNING = 'Voir la solution ? La partie s’arrête et vos notes sont comparées à la mine.';
const noteLabel = (c) => NOTE_LABELS[c] ?? c;

const f = (n) => Number(n.toFixed(2));

const line = (seg, cls, style, extra = {}) => el('line', { x1: f(toView(seg[0])[0]), y1: f(toView(seg[0])[1]), x2: f(toView(seg[1])[0]), y2: f(toView(seg[1])[1]), class: cls, style, ...extra });

/** Traits des notes : un trait par (case, couleur, trait du masque), au-dessus des gemmes verrouillées. */
export function notesSvg(notes) {
  const segs = notes.flatMap((n) => STROKES.filter((s) => (n.mask & STROKE_BITS[s]) !== 0)
    .map((s) => ({ color: n.color, seg: strokeSegment(n.cell, s), id: `${n.cell} ${s}` }))).filter((x) => x.seg);
  // Les traits blancs se perdent sur une case blanche : contour sombre plus épais et trait plus fin (classe `is-blanc`).
  const white = (x) => (x.color === 'blanc' ? ' is-blanc' : '');
  const casing = segs.map((x) => line(x.seg, `ora-solo-note-casing${white(x)}`, `--note:${NOTE_HEX[x.color] ?? '#000'}`)).join('');
  const top = segs.map((x) => line(x.seg, `ora-solo-note${white(x)}`, `--note:${NOTE_HEX[x.color] ?? '#000'}`, { 'data-note': x.id })).join('');
  return `<g class="ora-solo-notes" aria-hidden="true">${casing}${top}</g>`;
}

/** Entrée et sortie de chaque rayon : teinte de la réponse, styles distincts (entrée au contour noir plein, sortie au contour
 * noir en pointillés) et numéro du laser en petit, à côté du disque (DESIGN.md §10.2). Numéro = ordre du journal.
 * L'anneau recouvre l'étiquette de destination du plateau : la lettre/le chiffre est redessiné au centre du marqueur
 * (`.ora-solo-mark-label`, encre sur liseré papier), toujours lisible. */
export function markersSvg(rays) {
  /** Petit numéro dans la marge, à côté du disque : à droite (haut et bas), en dessous (gauche et droite). */
  const num = (from, r, n) => {
    const side = parseEntry(String(from))?.side;
    if (!side) return '';
    const [x, y] = labelCenter(from);
    const vertical = side === 'left' || side === 'right';
    return el('text', { x: f(x + (vertical ? 0 : r + 8)), y: f(y + (vertical ? r + 9 : 0)), class: 'ora-solo-mark-num', 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, String(n));
  };
  const disc = (from, r, cls, color, n) => {
    const center = labelCenter(from);
    if (!center) return '';
    const [x, y] = center;
    const label = el('text', { x: f(x), y: f(y), class: `ora-solo-mark-label ${cls}`, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, esc(from));
    return el('circle', { cx: f(x), cy: f(y), r, class: `ora-solo-mark ${cls}`, style: `--ray:${colorHex(asMask(color))}` }) + label + num(from, r, n);
  };
  return `<g class="ora-solo-marks" aria-hidden="true">${rays.map((r, i) => disc(r.from, 16, 'is-entry', r.color, i + 1) + (r.exit ? disc(r.exit, 14, 'is-exit', r.color, i + 1) : '')).join('')}</g>`;
}

/** « n lasers envoyés » (compteur `questions` du moteur : rayons et questions de case). */
export const lasersSent = (n) => `${n} laser${n > 1 ? 's' : ''} envoyé${n > 1 ? 's' : ''}`;

/** Journal (DESIGN.md §10.2) : les lasers envoyés dans l'ordre du moteur, toujours visible (pas de pliage) ; numéro = marqueur du plateau. */
export function journalHtml(view) {
  const rays = view.log.filter((e) => e.type === 'ray');
  const lines = rays.map((e, i) => `<li${i === rays.length - 1 ? ' data-last' : ''}>Laser ${i + 1} depuis ${esc(e.from)} → sorti en ${esc(e.exit ?? '—')} : ${esc(COLOR_LABELS[asMask(e.color)] ?? 'inconnu')}</li>`);
  return `<section class="ora-journal" data-journal aria-label="Lasers envoyés"><h3 class="ora-journal-title">Lasers envoyés (${rays.length})</h3>${lines.length ? `<ol class="ora-log">${lines.join('')}</ol>` : '<p class="ora-journal-empty">Aucun laser envoyé pour l’instant.</p>'}</section>`;
}

/** Bandeau : mode et nombre de lasers envoyés (les coups restent lisibles via `data-moves`, affichés à la fin). */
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
  const n = (k) => `${k} coup${k > 1 ? 's' : ''}`;
  const title = solved ? `Mine retrouvée en ${n(view.moves)} !` : 'Solution révélée';
  const sub = solved ? `${lasersSent(view.questions)} · mode ${esc(MODE_LABELS[view.mode] ?? view.mode)}` : `${n(view.moves)} noté${view.moves > 1 ? 's' : ''} avant de voir la solution.`;
  const swatch = (cls, text) => `<li><svg class="ora-swatch" viewBox="0 0 40 14" aria-hidden="true"><line x1="4" y1="7" x2="36" y2="7" class="${cls}" style="--note:#4a4038"/></svg>${text}</li>`;
  const legend = [swatch('ora-end-solution', 'trait plein : la solution'), swatch('ora-end-player', 'trait pointillé : mes déductions'),
    swatch('ora-diff-line is-missing', 'trait manquant'), swatch('ora-diff-line is-extra', 'trait en trop'), swatch('ora-diff-line is-wrong', 'bonne place, fausse couleur')].join('');
  const board = `<figure class="ora-end-board">${boardSvg({ gems: view.board ?? [], label: 'Plateau : la solution en traits pleins, mes déductions en pointillés', extraSvg: notesSvg(view.notes) + diffSvg(d) })}</figure>`;
  return `<div class="orapa"><section class="ora-end"><h2>${title}</h2><p>${sub}</p><ul class="ora-end-legend">${legend}</ul><div class="ora-end-boards">${board}</div>
  <p class="ora-end-actions"><button type="button" class="btn secondary" data-act="quit">Quitter</button></p></section></div>`;
};

/** Règles à l'écran du solo (H-ORA-10 à 13). */
export const soloRulesHtml = () => `<h2>Règles du solo</h2>
<p>Une mine cache les <b>cinq gemmes</b> (rouge, jaune, bleu, carré blanc, triangle blanc) d’un plateau de 8 × 10. Vous ne voyez
que les réponses de vos lasers envoyés : <b>posez des rayons</b> depuis un point d’entrée (ils ressortent teintés des couleurs des
gemmes touchées), puis <b>notez le contour</b> de chaque couleur case par case. La partie s’arrête
automatiquement quand les quatre contours sont exacts (<b>H-ORA-10</b>).</p>
<ul>
  <li>Les rayons sont <b>gratuits</b> (<b>H-ORA-11</b>) ; seules comptent les notes : un coup = une note validée qui change (<b>H-ORA-12</b>).</li>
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
  let popup = null; // brouillon : { cell, color, mask, initial, readonly }

  const playHtml = (v) => {
    const notesOnCell = popup ? v.notes.filter((n) => n.cell === popup.cell) : [];
    return `<div class="ora-play ora-solo${media?.matches ? ' is-wide' : ''}" data-moves="${v.moves}">${bannerHtml(v)}
    <div class="ora-solo-actions">
    ${paletteHtml(v, active)}
    <div class="ora-solo-undo"><button type="button" class="btn secondary" data-act="undo"${v.moves > 0 ? '' : ' disabled'}>Annuler le coup</button><button type="button" class="btn secondary" data-act="reveal">Voir la solution</button></div></div>
    <div class="ora-solo-board">${boardSvg({ gems: v.lockedGems ?? [], label: 'Plateau : mes notes', extraSvg: markersSvg(v.rays) + notesSvg(v.notes), pickEntries: true, pickCells: true })}</div>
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
    render(controller.getView());
    ctx.back?.(() => {}); // consomme l'entrée de la popup (déjà fermée : popstate ne ferme rien)
    if (p.mask === p.initial) return Promise.resolve();
    return send({ type: 'note', cell: p.cell, color: p.color, mask: p.mask }).then((r) => { if (r && r.ok === false) ctx.toast(ERRORS[r.error] ?? 'Note refusée.'); render(controller.getView()); });
  };

  const onClick = async (e) => {
    if (popup) { onPopup(e); return; }
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    if (act === 'quit') return ctx.onQuit();
    if (act === 'reveal' && view?.phase === 'play') return send({ type: 'reveal' }, REVEAL_WARNING);
    if (act === 'undo' && view?.phase === 'play') return send({ type: 'undo' });
    const swatch = e.target.closest?.('[data-palette]');
    if (swatch) { active = swatch.dataset.palette; render(controller.getView()); return; }
    await onTarget(e.target.closest?.('[data-cell],[data-from]'));
  };

  const onKey = (e) => {
    if (popup) {
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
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
    /** Historique (ORA-14) : `popstate` renvoie l'intention du panneau ouvert, ou ferme la popup encore ouverte. */
    openPanel: (intent) => { if (view?.phase !== 'play' || typeof intent?.cell !== 'string') return; active = intent.color ?? active; openPopup(intent.cell, false); },
    closePanel: () => { if (popup) closePopup(); },
    dispose() { off(); root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKey); media?.removeEventListener?.('change', onMedia); root.remove(); },
  };
}
