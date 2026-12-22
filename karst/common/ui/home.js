// COM-02 (DESIGN-plateforme §5.6) : écran Accueil de la coquille, en chaîne HTML (testable sans DOM).
import { NAME_MAX } from './player-name.js';
import { esc } from './svg.js';

/** Libellé du mode solo (bouton de l'accueil, titre de l'écran Solo) : `game.ui.soloLabel`, sinon « Jouer contre l’IA ». */
export const soloLabel = (game) => game.ui?.soloLabel ?? 'Jouer contre l’IA';

export const NOTICE = 'Adaptation non officielle, ni affiliée ni approuvée par les éditeurs ou ayants droit des jeux et marques cités.';

/** `hasSolo` / `hasRoom` : une sauvegarde existe ; `dev` : `?dev=hotseat` (partie à plusieurs sur un écran).
 * Jeu strictement solo (`seats.max < 2`) : ni salle (« Créer une salle », reprise de salle), ni hotseat dev.
 * Facultatif, côté jeu : `game.ui.homeHero()` (HTML décoratif au-dessus du titre, de confiance : écrit par le jeu) et
 * `game.ui.tagline` (sous-titre, texte échappé) ; `game.ui.soloLabel` (libellé du mode solo) ; `game.ui.notice === false` : pas de
 * mention « Adaptation non officielle » (jeu sans nom ni visuel de marque). `install` : bouton « Installer l’application ». */
export function homeHtml({ game, name = '', hasSolo = false, hasRoom = false, dev = false, install = false }) {
  const hero = game.ui?.homeHero?.() ?? '';
  const multi = game.seats.max > 1; // a single-seat game has no room and no hotseat
  const tagline = game.ui?.tagline ? `<p class="tagline">${esc(game.ui.tagline)}</p>` : '';
  return '<div class="home-menu">'
    + (hero ? `<div class="home-hero" aria-hidden="true">${hero}</div>` : '')
    + `<h1 class="title">${esc(game.title)}</h1>${tagline}`
    + `<label class="name-field">Votre nom <input id="player-name" type="text" maxlength="${NAME_MAX}" placeholder="Joueur" value="${esc(name)}" autocomplete="nickname"></label>`
    + (hasSolo ? '<button type="button" class="btn" id="btn-resume" data-act="resume">Reprendre la partie solo</button>' : '')
    + `<button type="button" class="btn" id="btn-solo" data-act="solo">${esc(soloLabel(game))}</button>`
    + (multi ? '<button type="button" class="btn" id="btn-room" data-act="room">Créer une salle</button>' : '')
    + (multi && hasRoom ? '<button type="button" class="btn" id="btn-resume-room" data-act="resume-room">Reprendre la salle</button>' : '')
    + (multi && dev ? '<button type="button" class="btn" id="btn-hotseat" data-act="hotseat">Partie à plusieurs sur cet écran (dev)</button>' : '')
    + (install ? '<button type="button" class="btn secondary" id="btn-install" data-act="install">Installer l’application</button>' : '')
    + '<button type="button" class="btn secondary" data-act="rules">Règles</button>'
    + '<a class="all-games" href="../">← Tous les jeux</a>'
    + (game.ui?.notice === false ? '' : `<p class="notice">${esc(NOTICE)}</p>`) + '</div>';
}
