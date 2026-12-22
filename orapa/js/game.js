// Game descriptor (common/README.md, DESIGN.md §11.1): solo deduction puzzle (v2). Engine: ORA-12 (js/engine/solo.js) ;
// demo bot for `?autoplay=1`: js/ai/index.js ; interface: ORA-13 (js/ui/solo-screen.js). There is no AI opponent, no mine
// laying and no multiplayer: `seats.max = 1` makes the shell hide the room and hotseat entry points.
import { assertGame } from '../common/game.js';
import { createLocalController } from '../common/ui/local-controller.js';
import { esc } from '../common/ui/svg.js';
import { ENTRIES } from './engine/coords.js';
import { engine, parseAction } from './engine/solo.js';
import { bots } from './ai/index.js';
import { mountSoloGame, renderSoloEnd, soloRulesHtml, MODE_LABELS } from './ui/solo-screen.js';

// ORA-14: the mode (facile, normal) is a game setting chosen on the shell's Solo screen, handed to the screen by the
// controller. The "hard" mode (transparent and black gems) is out of v2 (DESIGN.md §1): not offered.
const MODE_HINTS = { facile: 'les couleurs justes se verrouillent', normal: 'recherche libre jusqu’à la solution' };

/** Normalizes `{ mode }`: default normal (DESIGN.md §15.4), anything else is refused. */
export const parseSettings = (raw) => (raw && typeof raw === 'object' && (raw.mode === undefined || raw.mode in MODE_LABELS) ? { mode: raw.mode ?? 'normal' } : null);

/** Solo screen settings: one radio button per mode (read back by `readSettingsRaw` of the shell). */
export const settingsHtml = (settings) => `<fieldset class="ora-settings"><legend>Mode</legend>${Object.entries(MODE_LABELS).map(([id, label]) => `<label><input type="radio" name="mode" value="${id}"${(settings?.mode ?? 'normal') === id ? ' checked' : ''}> ${esc(label)} <small>— ${esc(MODE_HINTS[id])}</small></label>`).join('')}</fieldset>`;

export const game = {
  id: 'orapa',
  title: 'Orapa Mine',
  protocolVersion: 3, // ORA-13: solo engine (state v2); a v1 duel cache is refused ("version")
  seats: { min: 1, max: 1, counts: [1], default: 1 }, // no room, no hotseat
  levels: [{ id: 'solo', label: 'Solo' }], // inert (no AI seat); assertGame requires a non-empty list
  defaultLevel: 'solo',
  settings: { defaults: { mode: 'normal' }, parse: parseSettings, html: settingsHtml },
  engine, parseAction,
  bots, // demo stub for `?autoplay=1`, never called in a human game
  // `backButton: true` (ORA-14) : le bouton Retour d'Android navigue dans l'app (historique de la coquille, common/ui/shell.js).
  ui: { mountGame: mountSoloGame, renderEnd: renderSoloEnd, rulesHtml: soloRulesHtml, soloLabel: 'Jouer', backButton: true },
};

assertGame(game);

/** Local solo game: `createSoloController({ seed, mode })` → `act`, `getView`, `onChange` (controller of `common/`). */
export const createSoloController = ({ seed, mode = 'normal' } = {}) => createLocalController(game, { seed, seatCount: 1, settings: { mode } });
