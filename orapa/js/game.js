// Descripteur de jeu (common/README.md, DESIGN.md §9). Moteur : ORA-01 et ORA-02 ; IA : ORA-03 ; interface : ORA-04 à 06.
import { engine, parseAction } from './engine/index.js';
import { bots } from './ai/index.js';
import { mountGame, renderEnd, rulesHtml } from './ui/game-screen.js';

export const game = {
  id: 'orapa',
  title: 'Orapa Mine',
  protocolVersion: 2, // ORA-10 : action `abandon` et fin `abandon` (un ancien cache est refusé : « version »)
  seats: { min: 2, max: 2, counts: [2], default: 2, hotseat: 2 },
  levels: [{ id: 'facile', label: 'Facile' }],
  defaultLevel: 'facile',
  engine,
  parseAction,
  bots,
  ui: { mountGame, renderEnd, rulesHtml },
};
