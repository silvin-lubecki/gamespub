// ORA-04 : écran de pose (DESIGN.md §8.3). « Ma mine » en éditeur plein écran : Placer au hasard (tirage local
// `randomPlacement`, modifiable) et Valider (actif quand les 5 gemmes sont posées et valides) → action `setup`, puis
// « En attente de l'adversaire ». Le plateau adverse n'apparaît jamais.
import { esc } from '../../common/ui/svg.js';
import { mulberry32, randomSeed } from '../../common/engine/rng.js';
import { createGemEditor, mountGemEditor, messageText } from './gem-editor.js';
/** Refus du moteur pour l'action `setup` (DESIGN.md §4.2). */
export const ERRORS = Object.freeze({
  over: 'La partie est terminée.', 'wrong-phase': 'La pose est terminée.', 'already-ready': 'Votre mine est déjà validée.',
  'invalid-placement': 'Mine refusée : modifiez la pose.', 'bad-action': 'Pose non valide.',
});

export const RANDOM_LABEL = 'Placer au hasard';
export const VALIDATE_LABEL = 'Valider ma mine';

/** Bandeau de l'écran : titre, motif de refus, boutons. `model` : éditeur (`valid` active Valider). */
export function setupBarHtml(model) {
  const err = messageText(model);
  return `<div class="ora-setup-bar"><p class="ora-setup-title"><b>Ma mine</b> — posez vos cinq gemmes, puis validez.</p>`
    + `<p class="ora-status${err ? ' is-error' : ''}" data-status>${esc(err || (model.valid ? 'Mine valide.' : `${model.placed.length} / 5 gemmes posées.`))}</p>`
    + `<div class="ora-setup-actions"><button type="button" class="btn secondary" data-act="random" data-focus="random">${RANDOM_LABEL}</button>`
    + `<button type="button" class="btn" data-act="validate" data-focus="validate"${model.valid ? '' : ' disabled'}>${VALIDATE_LABEL}</button></div></div>`;
}

export const waitingHtml = () => '<div class="ora-waiting"><p><b>Ma mine</b> est validée.</p><p class="ora-status">En attente de l’adversaire…</p></div>';

/**
 * Monte l'écran de pose dans `host`. Se remonte quand le siège affiché change (hotseat) ; rend l'attente une fois le
 * siège prêt. Retourne `{ dispose }`.
 */
export function mountSetup(host, controller, ctx) {
  let view = controller.getView();
  let editor = null; // modèle (createGemEditor)
  let editorDom = null; // montage DOM (mountGemEditor)
  const doc = host.ownerDocument;
  const top = doc.createElement('div');
  top.className = 'ora-setup';
  host.append(top);
  const keyOf = (v) => `${v.you}:${v.ready[v.you]}`;
  let key = null;
  let focusKey = null;
  let board = null;

  let bar = null; // zone du bandeau (re-rendue), le plateau vit à côté et n'est pas touché
  const paint = () => {
    bar.innerHTML = setupBarHtml(editor);
    if (focusKey) { bar.querySelector(`[data-focus="${focusKey}"]`)?.focus?.(); focusKey = null; }
  };
  const openEditor = () => {
    editorDom?.dispose();
    editorDom = null;
    top.innerHTML = '<div class="ora-setup-board"></div><div class="ora-setup-bar-slot"></div>';
    board = top.querySelector('.ora-setup-board');
    bar = top.querySelector('.ora-setup-bar-slot');
    editor = createGemEditor();
    editorDom = mountGemEditor(board, editor, { onChange: paint });
    paint();
  };
  const send = (action) => {
    Promise.resolve(controller.act(action)).then((r) => {
      if (r && r.ok === false) ctx.toast(ERRORS[r.error] ?? 'Pose refusée.');
    });
  };
  const onClick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'random') { editor.randomize(mulberry32(randomSeed())); editorDom.render(); focusKey = 'random'; paint(); }
    else if (act === 'validate' && editor.valid) send({ type: 'setup', gems: editor.all().map(({ id, o, x, y }) => ({ id, o, x, y })) });
  };
  top.addEventListener('click', onClick);
  const off = controller.onChange((v) => { view = v; sync(); });
  const sync = () => {
    const k = keyOf(view);
    if (k === key) return;
    key = k;
    if (view.phase !== 'setup') return; // game-screen re-rend l'écran de jeu
    if (view.ready[view.you]) { editorDom?.dispose(); editorDom = null; editor = null; bar = null; board = null; top.innerHTML = waitingHtml(); }
    else openEditor();
  };
  sync();
  return { dispose() { off(); top.removeEventListener('click', onClick); editorDom?.dispose(); top.remove(); } };
}
