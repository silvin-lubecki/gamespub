// Descripteur de jeu (common/README.md) : GéoGuessr solo / hotseat, 1 à 4 joueurs sur le même appareil.
import { engine, normalizeSettings } from './engine/index.js';
import { bots } from './ai/index.js';
import { mountGame, renderEnd, rulesHtml } from './ui/game-screen.js';

const option = (value, label, selected) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`;

export const game = {
  id: "geoguessr",
  title: "GéoGuessr",
  protocolVersion: 1,
  seats: { min: 1, max: 4, counts: [1, 2, 3, 4], default: 2 },
  levels: [{ id: 'easy', label: 'Facile' }, { id: 'normal', label: 'Normale' }],
  defaultLevel: 'normal',
  engine,
  parseAction: engine.parseAction,
  bots,
  settings: {
    defaults: { totalRounds: 5, timeout: 120 },
    parse: normalizeSettings,
    html(settings, { editable = true } = {}) {
      const s = normalizeSettings(settings);
      const disabled = editable ? '' : ' disabled';
      const rounds = [3, 5, 10].map((n) => option(n, `${n} manches`, s.totalRounds)).join('');
      const timeouts = [[0, 'Sans chrono'], [60, '60 s'], [120, '120 s'], [300, '300 s']]
        .map(([value, label]) => option(value, label, s.timeout)).join('');
      return `<label>Manches <select name="totalRounds"${disabled}>${rounds}</select></label>` +
        `<label>Chrono par tour <select name="timeout"${disabled}>${timeouts}</select></label>`;
    },
  },
  ui: { mountGame, renderEnd, rulesHtml, stage: 'landscape' },
};
