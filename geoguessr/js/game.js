// Descripteur de jeu (common/README.md) : « Où suis-je ? » (dossier et identifiant historiques : geoguessr) en solo (un joueur), en salle (2 à 8 joueurs, places libres : chacun rejoint par
// le lien, l'hôte lance avec les présents), ou à plusieurs sur le même appareil (hotseat).
import { DEFAULT_SETTINGS, engine, normalizeSettings } from './engine/index.js';
import { bots } from './ai/index.js';
import { mountGame, renderEnd, rulesHtml, seatColor } from './ui/game-screen.js';
import { HERO, POOL_ICONS } from './ui/icons.js';
import { POOLS } from './spots.js';
import { loadRecent } from './recent.js';
import { esc } from '../common/ui/svg.js';

const option = (value, label, selected) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`;

export const game = {
  id: "geoguessr",
  title: 'Où suis-je ?',
  protocolVersion: 1,
  // Solo : un seul joueur, sans adversaire IA (l'IA ne sert qu'au mode démo `?autoplay`) ; salle à places libres (8 au plus,
  // sans IA) ; à plusieurs sur un écran (`?dev=hotseat`) : 2 joueurs.
  seats: { min: 1, max: 8, counts: [1], default: 1, hotseat: 2, open: true },
  levels: [{ id: 'easy', label: 'Facile' }, { id: 'normal', label: 'Normale' }],
  defaultLevel: 'normal',
  seatInfo: (seat) => ({ color: seatColor(seat), label: `Joueur ${seat + 1}` }), // couleurs du salon = pins de la carte
  // Tirage (H-GEO-11) : createGame n'est appelé que chez l'hôte (solo, salle, rejouer) ; il lui passe sa mémoire des lieux joués.
  engine: { ...engine, createGame: (opts) => engine.createGame({ ...opts, recent: loadRecent(normalizeSettings(opts.settings)?.pool) }) },
  parseAction: engine.parseAction,
  bots,
  settings: {
    defaults: { ...DEFAULT_SETTINGS },
    parse: normalizeSettings,
    html(settings, { editable = true } = {}) {
      const s = normalizeSettings(settings);
      const disabled = editable ? '' : ' disabled';
      const rounds = [3, 5, 10].map((n) => option(n, `${n} manches`, s.totalRounds)).join('');
      const timeouts = [[0, 'Sans chrono'], [60, '60 s'], [120, '120 s'], [300, '300 s']]
        .map(([value, label]) => option(value, label, s.timeout)).join('');
      // Listes de lieux en cartes cliquables (boutons radio, lus par la coquille : seul le bouton coché compte).
      const cards = POOLS.map((p) => `<label class="geo-pool-card${p.id === s.pool ? ' checked' : ''}" data-pool="${p.id}">`
        + `<input type="radio" name="pool" value="${p.id}"${p.id === s.pool ? ' checked' : ''}${disabled}>`
        + `<span class="geo-pool-icon" aria-hidden="true">${POOL_ICONS[p.id] ?? ''}</span>`
        + `<strong>${esc(p.label)}</strong><small>${esc(p.blurb)} · ${p.spots.length} lieux</small></label>`).join('');
      return `<fieldset class="geo-pools"><legend>Liste de lieux</legend>${cards}</fieldset>`
        + `<label>Manches <select name="totalRounds"${disabled}>${rounds}</select></label>`
        + `<label>Chrono par tour <select name="timeout"${disabled}>${timeouts}</select></label>`
        + `<label class="geo-check"><input type="checkbox" name="noMove"${s.noMove ? ' checked' : ''}${disabled}> Sans déplacement</label>`
        + `<label class="geo-check" title="Dès qu’un joueur a planté son épingle, les autres n’ont plus que 15 s"><input type="checkbox" name="shrink"${s.shrink ? ' checked' : ''}${disabled}> Chrono réduit après la 1ʳᵉ épingle</label>`;
    },
  },
  ui: { mountGame, renderEnd, rulesHtml, stage: 'landscape', soloLabel: 'Jouer', homeHero: () => HERO, tagline: 'Explorez le panorama, plantez votre épingle.',
    install: true, // bouton « Installer l’application » sur l'accueil
    fullscreen: false, // #105 : pas de plein écran demandé, les boutons système Android restent atteignables
    notice: false, // nom et visuels propres : pas de mention « Adaptation non officielle »
  },
};
