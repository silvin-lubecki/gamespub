// Écran Partie (DESIGN.md §8.3, §8.4, §8.5, §8.6) : pose (ORA-04) ; jeu, journal, proposition et fin (ORA-05) ; bloc-notes (ORA-06). Le jeu appelle
// ctx.onEnd(view) quand la partie est finie (la coquille affiche la fin et son bouton Rejouer).
import { esc } from '../../common/ui/svg.js';
import { colorLegendHtml, boardSvg, clientToBoard } from './board-svg.js';
import { createNotepad, toggleSegment, toggleCell, hideMarker, undo, redo, clearNotes, markersOf, markersSvg, notesSvg, notepadBarHtml, segmentAt, cellAt, fillFromNotes, notesCount, cellTap, sideAt } from './notepad.js';
import { mountSetup, ERRORS as SETUP_ERRORS } from './setup-screen.js';
import { createGemEditor, mountGemEditor } from './gem-editor.js';
import { mulberry32, randomSeed } from '../../common/engine/rng.js';
import { asMask, bannerHtml, logHtml, journalSummary, endHtml, PROPOSE_WARNING, CATCHUP_WARNING, ABANDON_WARNING, WIDE_QUERY } from './play-logic.js';

/** Messages de refus du moteur (codes de DESIGN.md §4.2) ; `offline` vient du réseau. */
export const ERRORS = Object.freeze({
  ...SETUP_ERRORS,
  'not-your-turn': 'Ce n’est pas votre tour.',
  'bad-entry': 'Point d’entrée non valide.',
  'bad-cell': 'Case non valide.',
  'no-exit': 'Ce rayon ne ressort pas.',
  offline: 'Hors ligne : reconnexion en cours…',
});

const MODES = [['ray', 'Rayon'], ['cell', 'Case'], ['notes', 'Notes'], ['propose', 'Proposer']];
const TABS = [['deduce', 'Déductions'], ['mine', 'Ma mine']];
const RANDOM_PROPOSAL_LABEL = 'Remplir';
const RANDOM_PROPOSAL_TITLE = 'Pré-remplit la proposition à partir de vos notes (cases colorées et ✕) ; le reste est tiré au hasard.';
const GESTURE_MAX_MS = 1500; // au-delà, un geste sans pointerup/cancel (cible détachée) est considéré terminé
const CLICK_AFTER_POINTER_MS = 700; // clic de compatibilité qui suit un pointerup

const nameOf = (view, seat) => view.names[seat] ?? `Joueur ${seat + 1}`;

export function mountGame(el, controller, ctx) {
  const doc = el.ownerDocument;
  const media = doc.defaultView?.matchMedia?.(WIDE_QUERY) ?? null; // ≥ 700 px : deux colonnes et journal latéral
  const root = doc.createElement('div');
  root.className = media?.matches ? 'orapa orapa-wide' : 'orapa';
  el.append(root);
  let setup = null;
  let ended = false;
  let mode = 'ray'; // question posée sur le plateau des déductions
  let tab = 'deduce'; // téléphone : onglet affiché
  let journalOpen = false;
  let editor = null; // proposition en cours (createGemEditor)
  let editorDom = null;
  let editorHost = null;
  let view = null;
  let seenRays = 0; // rayons adverses déjà montrés sur ma mine (animation du nouveau)
  let seenSeat = null;
  let notepads = new Map(); // bloc-notes par siège (§8.5) : jamais dans l'état du moteur
  const notesOf = (seat) => { if (!notepads.has(seat)) notepads.set(seat, createNotepad()); return notepads.get(seat); };
  const noteState = () => notesOf(view.you);
  const notesUi = { tool: 'segment', color: 'rouge', picking: false }; // picking : une couleur vient d'être choisie → le toucher remplit une moitié (ORA-08)
  const coarse = doc.defaultView?.matchMedia?.('(pointer: coarse)')?.matches ?? false; // téléphone : consigne et gestes du doigt // outil et couleur courants (communs aux sièges)
  let catchUpShown = false;
  let gesture = null; // toucher en cours sur le plateau des déductions (ORA-08) : un render pendant le geste remplace l'élément touché et avale le clic sur tactile
  let deferred = null; // vue reçue pendant un geste, à rendre à la fin de celui-ci
  let notedAt = 0; // note posée au pointerup : le clic qui suit aussitôt ne doit pas la retirer

  const mineBoard = (v) => {
  const marks = markersSvg(markersOf(createNotepad(), v.raysOnMine));
  return boardSvg({
    gems: v.mine ?? [], label: 'Ma mine',
    rays: v.raysOnMine.map((r) => ({ ...r, mask: asMask(r.color) })),
    extraSvg: marks.under, topSvg: marks.top,
  });
};
  const asked = (v) => v.log.filter((e) => e.by === v.you && 'from' in e);
  const deduceBoard = (v) => {
    const myTurn = v.phase === 'play' && v.turn === v.you;
    const notes = notesOf(v.you);
    const marks = markersSvg(markersOf(notes, asked(v)), { editable: mode === 'notes' });
    return boardSvg({
      label: 'Mes déductions : la mine adverse', extraSvg: marks.under + notesSvg(notes), topSvg: marks.top,
      pickEntries: myTurn && mode === 'ray', pickCells: (myTurn && mode === 'cell') || mode === 'notes',
    });
  };
  const modesHtml = (v) => {
    const myTurn = v.phase === 'play' && v.turn === v.you;
    return `<div class="ora-modes" role="group" aria-label="Action">${MODES.map(([m, label]) => `<button type="button" class="btn secondary ora-mode${mode === m ? ' is-on' : ''}" data-mode="${m}" aria-pressed="${mode === m}"${myTurn || m === 'notes' ? '' : ' disabled'}>${label}</button>`).join('')}</div>`; // Notes reste ouvert pendant le tour de l'adversaire
  };
  const hint = (v) => {
    if (v.phase !== 'play') return '';
    if (v.turn !== v.you && mode !== 'notes') return `<p class="ora-hint">${esc(nameOf(v, 1 - v.you))} réfléchit…</p>`;
    if (mode === 'ray') return '<p class="ora-hint">Touchez un point d’entrée (A–H, 1–18, I–R) pour tirer un rayon dans la mine adverse.</p>';
    if (mode === 'cell') return '<p class="ora-hint">Touchez une case pour demander « qu’y a-t-il là ? » (H-ORA-7).</p>';
    if (mode === 'notes' && notesUi.tool === 'segment' && coarse) return '<p class="ora-hint">Touchez une case : trait ╲. Près d’une ligne de grille : côté. Retouchez la case : le trait tourne (—, ╱, │), puis efface. Touchez une couleur puis la case : une moitié se remplit, puis l’autre. Une boucle fermée d’une même couleur remplit son intérieur.</p>';
    if (mode === 'notes') return `<p class="ora-hint">${notesUi.tool === 'segment' ? 'Touchez un côté de grille ou une diagonale de case : il prend la couleur choisie.' : 'Touchez une case : pastille de la couleur choisie, ou ✕ pour « vide ».'} Second toucher : efface. Touchez un numéro : efface son marqueur.</p>`;
    return '<p class="ora-hint">Disposez les cinq gemmes comme vous pensez que la mine adverse l’est, puis proposez.</p>';
  };
  const proposeBar = () => `<div class="ora-propose-actions"><button type="button" class="btn secondary" data-act="propose-random" title="${RANDOM_PROPOSAL_TITLE}">${RANDOM_PROPOSAL_LABEL}</button>`
    + '<button type="button" class="btn secondary" data-act="propose-cancel">Annuler</button>'
    + `<button type="button" class="btn" data-act="propose-send" data-focus="propose-send"${editor?.valid ? '' : ' disabled'}>Proposer</button></div>`;

  const paintPropose = () => { // sans tout re-rendre : état du bouton Proposer
    const b = root.querySelector('[data-act="propose-send"]');
    if (b) { if (editor.valid) b.removeAttribute('disabled'); else b.setAttribute('disabled', ''); }
  };
  const openEditor = () => {
    editor = createGemEditor();
    editorHost = root.querySelector('[data-deduce-board]');
    editorDom = mountGemEditor(editorHost, editor, { onChange: paintPropose });
    const slot = root.querySelector('[data-propose-bar]');
    slot.innerHTML = proposeBar();
  };

  const playHtml = (v) => `<div class="ora-play${media?.matches ? ' is-wide' : ''}">${bannerHtml(v)}`
    + (v.phase === 'play' ? '<p class="ora-abandon"><button type="button" class="btn secondary" data-act="abandon">Voir la solution</button></p>' : '') // ORA-10 : abandon, même hors de son tour
    + (media?.matches ? '' : `<div class="ora-tabs" role="tablist">${TABS.map(([t, label]) => `<button type="button" class="btn secondary ora-tab${tab === t ? ' is-on' : ''}" data-tab="${t}" role="tab" aria-selected="${tab === t}">${label}</button>`).join('')}</div>`)
    + `<section class="ora-zone ora-zone-deduce" data-zone="deduce"${tab === 'deduce' ? '' : ' hidden'}><h3>Mes déductions</h3>${modesHtml(v)}${hint(v)}`
    + (mode === 'propose' && v.phase === 'play' ? '<div data-deduce-board></div><div class="ora-propose-slot" data-propose-bar></div>' : `${mode === 'notes' ? `<div data-notepad-slot>${notepadBarHtml(notesOf(v.you), notesUi)}</div>` : ''}<div data-deduce-board>${deduceBoard(v)}</div>`) // téléphone : la barre du bloc-notes précède le plateau pour rester visible de celui-ci
    + `</section>`
    + `<details class="ora-journal" data-journal${journalOpen ? ' open' : ''}><summary>${journalSummary(v)}</summary>${logHtml(v)}</details>`
    + `<section class="ora-zone ora-zone-mine" data-zone="mine"${tab === 'mine' ? '' : ' hidden'}><h3>Ma mine</h3><div data-mine-board>${mineBoard(v)}</div></section>`
    + '</div>'
    + '<p><button type="button" class="btn secondary" data-act="quit">Quitter</button></p>';

  const render = (next) => {
    view = next;
    if (view.phase === 'setup') {
      if (!setup) {
        root.innerHTML = '<div data-setup></div><p><button type="button" class="btn secondary" data-act="quit">Quitter</button></p>';
        setup = mountSetup(root.querySelector('[data-setup]'), controller, ctx);
      }
      return;
    }
    setup?.dispose(); setup = null;
    editorDom?.dispose(); editorDom = null; editor = null;
    if (view.phase === 'over') {
      deferred = null; gesture = null; // la fin s'affiche sans attendre un geste
      root.innerHTML = playHtml(view);
      if (!ended) { ended = true; ctx.onEnd(view); }
      return;
    }
    if (seenSeat !== view.you) { seenSeat = view.you; seenRays = 0; mode = 'ray'; tab = 'deduce'; } // hotseat : écran propre à chaque siège
    if (!view.catchUp || view.turn !== view.you) catchUpShown = false;
    else if (!catchUpShown) { catchUpShown = true; mode = 'propose'; } // dernière chance : la proposition est l'action proposée d'office
    if (mode === 'propose' && view.turn !== view.you) mode = 'ray';
    if (gesture && Date.now() - gesture.t < GESTURE_MAX_MS) { deferred = next; return; } // jamais de re-render sous le doigt
    root.innerHTML = playHtml(view);
    if (mode === 'propose') openEditor();
    const rays = root.querySelectorAll('[data-mine-board] .ora-ray');
    if (rays.length > seenRays) rays[rays.length - 1]?.classList?.add('is-new'); // le nouveau rayon adverse se trace (mémoire ORA-05)
    seenRays = rays.length;
  };

  const send = async (action, warn) => {
    if (warn && !(await ctx.confirm(warn))) return 'cancelled';
    const r = await controller.act(action);
    if (r && r.ok === false) ctx.toast(ERRORS[r.error] ?? 'Action refusée.');
    return r;
  };
  const ask = (e, action) => {
    const target = e.target.closest?.('[data-from],[data-cell]');
    if (!target || target.getAttribute('role') !== 'button') return; // seules les cibles du mode actif sont cliquables
    if (view?.phase !== 'play' || view.turn !== view.you) return;
    e.preventDefault();
    send(action(target), view.catchUp ? CATCHUP_WARNING(nameOf(view, view.first)) : null);
  };
  const onClick = async (e) => {
    const act = e.target.closest?.('[data-act]')?.dataset.act;
    const tabBtn = e.target.closest?.('[data-tab]')?.dataset.tab;
    const modeBtn = e.target.closest?.('[data-mode]')?.dataset.mode;
    if (tabBtn) { tab = tabBtn; render(controller.getView()); }
    else if (modeBtn && !e.target.closest('[data-mode]').disabled) { mode = modeBtn; render(controller.getView()); }
    else if (act === 'quit') ctx.onQuit();
    else if (act === 'abandon' && view?.phase === 'play' && await ctx.confirm(ABANDON_WARNING)) send({ type: 'abandon' }); // ORA-10 : confirmation tactile, puis abandon
    else if (act === 'propose-cancel') { mode = 'ray'; render(controller.getView()); }
    else if (act === 'propose-random' && editor) { // « Remplir » : d'après les notes, sinon tirage au hasard (ORA-06)
      const rng = mulberry32(randomSeed());
      const filled = fillFromNotes(notesOf(view.you), rng);
      if (filled) editor.load(filled); else editor.randomize(rng);
      editorDom.render(); paintPropose();
    }
    else if (act === 'note-undo') { notepads.set(view.you, undo(noteState())); render(controller.getView()); }
    else if (act === 'note-redo') { notepads.set(view.you, redo(noteState())); render(controller.getView()); }
    else if (act === 'note-clear' && await ctx.confirm('Effacer toutes vos notes ?')) { notepads.set(view.you, clearNotes(noteState())); render(controller.getView()); } // « Tout effacer » demande confirmation
    else if (act === 'propose-send' && editor?.valid) send({ type: 'propose', gems: editor.all().map(({ id, o, x, y }) => ({ id, o, x, y })) }, PROPOSE_WARNING);
    else if (e.target.closest?.('[data-tool]')) { notesUi.tool = e.target.closest('[data-tool]').dataset.tool; notesUi.picking = false; render(controller.getView()); }
    else if (e.target.closest?.('[data-note-color]')) { const c = e.target.closest('[data-note-color]').dataset.noteColor; notesUi.color = c === 'none' ? null : c; notesUi.picking = true; render(controller.getView()); }
    else if (e.target.closest?.('[data-mark-from]') && mode === 'notes') { notepads.set(view.you, hideMarker(noteState(), e.target.closest('[data-mark-from]').dataset.markFrom)); render(controller.getView()); }
    else if (mode === 'notes' && view?.phase === 'play') {
      if (Date.now() - notedAt < CLICK_AFTER_POINTER_MS) notedAt = 0; // déjà notée au pointerup (ORA-08)
      else if (note(e)) render(controller.getView());
    }
    else if (e.target.closest?.('[data-from]')) ask(e, (t) => ({ type: 'ray', from: t.dataset.from }));
    else if (e.target.closest?.('[data-cell]')) ask(e, (t) => ({ type: 'cell', cell: t.dataset.cell }));
  };
  /** Mode Notes : le toucher (coordonnées du plateau) → segment ou case. Renvoie `true` si une note a changé. */
  const note = (e) => {
    const svg = e.target.closest?.('[data-zone="deduce"] .ora-board-svg');
    if (!svg || typeof e.clientX !== 'number' || typeof e.clientY !== 'number') return false;
    if (e.detail === 0 && !e.clientX && !e.clientY) return false; // clic clavier (sans coordonnées) : passage par onKeyDown ; un toucher a toujours des coordonnées
    const rect = svg.getBoundingClientRect?.();
    if (!rect) return false;
    const p = clientToBoard(e.clientX, e.clientY, rect);
    const np = noteState();
    // Doigt, outil Segments (ORA-08) : trait de case qui tourne, moitiés, boucles fermées remplies ; souris et clavier : côtés et diagonales comme avant
    const side = notesUi.tool === 'segment' && e.pointerType === 'touch' ? sideAt(p) : null; // près d'une ligne de grille : côté (boucles) ; sinon : trait de case
    const next = side ? toggleSegment(np, side, notesUi.color)
      : notesUi.tool === 'segment' && e.pointerType === 'touch' ? cellTap(np, cellAt(p), notesUi.color, notesUi)
      : notesUi.tool === 'segment' ? (segmentAt(p) ? toggleSegment(np, segmentAt(p), notesUi.color) : np) : toggleCell(np, cellAt(p), notesUi.color);
    if (!next || next === np) return false;
    notepads.set(view.you, next);
    return true;
  };
  const noteKey = (e, cell, diagonal) => { // clavier : Entrée ou Espace sur une case notée
    const np = noteState();
    const c = cell.split(/(\d+)/);
    const x = 2 * (7 - (c[0].charCodeAt(0) - 65)); const y = 2 * (Number(c[1]) - 1);
    const next = diagonal ? toggleSegment(np, { x1: x, y1: y, x2: x + 2, y2: y + 2 }, notesUi.color) : toggleCell(np, cell, notesUi.color);
    if (next === np) return;
    notepads.set(view.you, next); render(controller.getView());
  };
  /** ORA-08 : sur tactile, le clic peut être avalé (re-render sous le doigt, léger glissement) : la note est posée au pointerup, qui marque la fin d'un toucher sans défilement. */
  const deduceBoardOf = (e) => (mode === 'notes' && view?.phase === 'play' ? e.target.closest?.('[data-zone="deduce"] .ora-board-svg') : null);
  const onPointerDown = (e) => { if ((e.button ?? 0) === 0 && deduceBoardOf(e)) gesture = { t: Date.now() }; };
  const onPointerEnd = (e) => {
    if (!gesture) return;
    gesture = null;
    const placed = e.type === 'pointerup' && deduceBoardOf(e) && !e.target.closest('[data-mark-from]') && note(e); // un marqueur reste un bouton (clic)
    notedAt = placed ? Date.now() : 0;
    const next = deferred;
    deferred = null;
    if (placed || next) render(next ?? controller.getView());
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target.closest?.('[data-from],[data-cell],[data-mark-from]');
    if (t?.getAttribute('role') !== 'button') return; // clavier : Entrée ou Espace sur une cible
    e.preventDefault();
    if (mode === 'notes') {
      if (t.dataset.markFrom) { notepads.set(view.you, hideMarker(noteState(), t.dataset.markFrom)); render(controller.getView()); }
      else noteKey(e, t.dataset.cell, notesUi.tool === 'segment');
      return;
    }
    ask(e, (x) => (x.dataset.from ? { type: 'ray', from: x.dataset.from } : { type: 'cell', cell: x.dataset.cell }));
  };
  const onToggle = (e) => { if (e.target.closest?.('[data-journal]')) journalOpen = e.target.open; };
  const onMedia = () => { // ORA-09 : pliable qui s'ouvre, rotation, redimensionnement → la disposition est réévaluée
    root.className = media?.matches ? 'orapa orapa-wide' : 'orapa';
    if (view?.phase && view.phase !== 'setup') render(controller.getView());
  };
  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointerup', onPointerEnd);
  root.addEventListener('pointercancel', onPointerEnd);
  root.addEventListener('keydown', onKeyDown);
  root.addEventListener('toggle', onToggle);
  media?.addEventListener?.('change', onMedia);
  doc.defaultView?.addEventListener?.('resize', onMedia);
  const off = controller.onChange((v) => render(v));
  render(controller.getView());
  return {
    /** ORA-10 : mes notes, transmises à l'écran de fin par la coquille avant le démontage (elles ne vivent que dans cette clôture). */
    endData: () => (view?.phase === 'over' ? { notes: notepads.get(view.you) ?? createNotepad() } : {}), // sans notes ouvertes : bloc-notes vide (les numéros de rayons se comparent quand même)
    dispose() { off(); setup?.dispose(); editorDom?.dispose(); root.removeEventListener('click', onClick); root.removeEventListener('pointerdown', onPointerDown); root.removeEventListener('pointerup', onPointerEnd); root.removeEventListener('pointercancel', onPointerEnd); root.removeEventListener('keydown', onKeyDown); root.removeEventListener('toggle', onToggle); media?.removeEventListener?.('change', onMedia); root.remove(); },
  };
}

/** Fin (DESIGN.md §8.6) : les deux mines révélées, la proposition gagnante encadrée, vainqueur et cause ; ORA-10 : avec mes notes
 * (`endData` du montage, 3ᵉ argument), « Mes déductions » face à « La solution », mêmes numéros de rayons des deux côtés. */
export const renderEnd = (view, _ctx = null, data = null) => {
  const board = (seat) => boardSvg({ gems: seat === view.you ? view.mine ?? [] : view.opponent ?? [], label: seat === view.you ? 'Votre mine' : 'Mine adverse' });
  const notes = data?.notes;
  if (!notes) return endHtml(view, board); // sans notes (fin directe, ou notes jamais ouvertes) : les deux mines seules
  const asked = view.log.filter((e) => e.by === view.you && 'from' in e);
  const withMarks = (gems, label, np) => {
    const marks = markersSvg(markersOf(np, asked));
    return boardSvg({ gems, label, extraSvg: marks.under + notesSvg(np), topSvg: marks.top });
  };
  return endHtml(view, board, { notes: withMarks([], 'Mes déductions', notes), solution: withMarks(view.opponent ?? [], 'La solution', createNotepad()) });
};

/** Règles à l'écran : reprennent §2 (abandon ORA-10 inclus) et citent les hypothèses H-ORA-1 à 9 (DESIGN.md §8.6). */
export const rulesHtml = () => `<h2>Règles</h2>
<p>Deux prospecteurs. Chacun dispose ses <b>cinq gemmes</b> dans sa mine (plateau de 8 colonnes × 10 rangées), puis, à tour de rôle,
interroge la <b>mine adverse</b> sans jamais la voir : la couleur des rayons et le journal des questions sont ses seuls indices.</p>
<h3>La pose</h3>
<ul>
  <li>Les gemmes se posent coins sur les coins de la grille, lignes sur la grille ; elles peuvent toucher le bord du plateau, jamais le dépasser.</li>
  <li>Deux gemmes ne partagent jamais un côté : elles ne peuvent se toucher que par un coin (<b>H-ORA-4</b>).</li>
  <li>Aucune gemme ne doit être entièrement cachée derrière une autre quand on regarde depuis un bord (<b>H-ORA-5</b>).</li>
  <li>Une pose dont un rayon ne ressortirait pas est refusée (<b>H-ORA-6</b>, garde-fou).</li>
</ul>
<h3>Le tour</h3>
<p>À son tour, le prospecteur fait <b>une</b> action :</p>
<ul>
  <li><b>Un rayon</b> depuis l’un des 36 points d’entrée (lettres et nombres sur les bords). Il va tout droit de centre de case en centre de case
    jusqu’à la première gemme, se réfléchit sur son bord, et continue jusqu’à ressortir. Sa couleur est l’ensemble des couleurs des gemmes touchées.</li>
  <li><b>Une question de case</b> (« Qu’y a-t-il en E4 ? ») : la réponse est la couleur de la gemme qui occupe une partie de la case, ou rien
    (<b>H-ORA-7</b>). Le journal des questions et réponses reste visible des deux joueurs (<b>H-ORA-9</b>).</li>
  <li><b>Une proposition</b> de la mine adverse : juste et vous gagnez, fausse et vous perdez. Si le joueur qui a commencé propose juste, son adversaire
    dispose d’un dernier tour : proposition juste → égalité, fausse ou simple question → victoire du premier joueur (<b>H-ORA-8</b>).</li>
  <li><b>Abandonner</b> (« Voir la solution », même hors de son tour) : la partie est perdue ; les deux mines sont révélées et vos notes restent
    affichées à côté de la solution pour comparer.</li>
</ul>
<h3>Les 16 couleurs de rayon</h3>
${colorLegendHtml()}
<h3>Hypothèses de cette adaptation</h3>
<ul>
  <li><b>H-ORA-1</b> Bord à 45° : le rayon tourne d’un quart de tour ; bord horizontal face au rayon : demi-tour.</li>
  <li><b>H-ORA-2</b> Une gemme n’a que les orientations atteignables par rotation de la pièce (le parallélogramme rouge en a deux, son miroir est interdit) ;
    le carré blanc se place en losange.</li>
  <li><b>H-ORA-3</b> Repérage : colonnes A–H de droite à gauche, rangées 1–10 de haut en bas (I–R sur le bord gauche) ; une case se nomme « E4 ».</li>
  <li><b>H-ORA-4</b> à <b>H-ORA-6</b> : voir « La pose ».</li>
  <li><b>H-ORA-7</b>, <b>H-ORA-9</b> : voir « Le tour ». <b>H-ORA-8</b> : pendant le tour de rattrapage, une question fait gagner le premier joueur.</li>
</ul>`;
