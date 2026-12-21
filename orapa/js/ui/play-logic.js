// ORA-05 : logique pure de l'écran de jeu (DESIGN.md §8.4, §8.6) — journal, bandeau, fin. Les marqueurs de question
// numérotés sont dans notepad.js (ORA-06).
// Aucun DOM : des chaînes HTML/SVG et des fonctions testées sous Node. Le montage est dans game-screen.js.
import { el, esc } from '../../common/ui/svg.js';
import { COLORS, colorLabel } from '../engine/colors.js';

/** Au-dessus de cette largeur (px) : deux colonnes et journal latéral ; en dessous (téléphone, pliable replié) : onglets. */
export const WIDE_QUERY = '(min-width: 700px)';

/** Teinte d'une réponse, en masque : la vue et le journal portent l'identifiant (`'rouge'`, `'transparent'`), le SVG le masque. */
export const asMask = (color) => (typeof color === 'number' ? color : Math.max(0, COLORS.indexOf(color)));

/** Réponses claires pour l'oreille : « une gemme rouge », « le carré blanc ». */
const CELL_ANSWERS = { 'blanc-carre': 'le carré blanc', 'blanc-triangle': 'le triangle blanc', rouge: 'une gemme rouge', jaune: 'une gemme jaune', bleu: 'une gemme bleue' };

/** Réponse d'une question de case (H-ORA-7) : couleur de gemme ou « Rien ». */
export const cellAnswer = (color) => (color ? CELL_ANSWERS[color] ?? `une gemme ${color}` : 'Rien');

/** Nom d'un siège dans le journal : « vous » pour le siège affiché, sinon son nom. */
export const actor = (view, seat) => (seat === view.you ? 'vous' : view.names[seat] ?? `Joueur ${seat + 1}`);

/**
 * Journal chronologique (H-ORA-9). Le moteur garde rayons et cases dans deux listes et les propositions à part ; les coups
 * de prospection alternent strictement depuis le premier joueur (une proposition termine la partie ou ouvre le rattrapage),
 * et les propositions viennent toujours en dernier : l'ordre se reconstruit sans toucher au moteur.
 * → `[{ n, by, kind: 'ray' | 'cell' | 'propose', ... }]`, `n` = numéro du tour.
 */
export function orderLog(view) {
  const asked = [0, 0]; // rayons déjà demandés par siège : numéro du marqueur (ORA-06)
  const props = view.log.filter((e) => 'correct' in e);
  const rays = view.log.filter((e) => 'from' in e);
  const cells = view.log.filter((e) => 'cell' in e);
  const out = [];
  let ri = 0;
  let ci = 0;
  let n = 1;
  let seat = view.first;
  while (ri < rays.length || ci < cells.length) {
    const useRay = ri < rays.length && (rays[ri].by === seat || ci >= cells.length);
    const useCell = !useRay && ci < cells.length && (cells[ci].by === seat || ri >= rays.length);
    if (!useRay && !useCell) break; // défense : journal incohérent, le reste est ignoré
    out.push({ n, by: seat, ...(useRay ? { kind: 'ray', q: (asked[seat] += 1), ...rays[ri++] } : { kind: 'cell', ...cells[ci++] }) });
    seat = 1 - seat;
    n += 1;
  }
  return [...out, ...props.map((p, i) => ({ n: n + i, by: p.by, kind: 'propose', correct: p.correct }))];
}

/** Fin par abandon (ORA-10) : une dernière ligne au journal, après les questions et propositions. */
export const abandonLine = (view) => (view.over?.reason === 'abandon' ? [{ n: orderLog(view).length + 1, by: 1 - view.winner, kind: 'abandon' }] : []);

/** Une ligne du journal : « Tour 5 — vous : rayon n° 3 depuis 15 → sorti en 8, violet clair » (n° = marqueur, §8.5). */
export function logLine(e, view) {
  const who = actor(view, e.by);
  if (e.kind === 'ray') return `Tour ${e.n} — ${who} : rayon n° ${e.q} depuis ${e.from} → sorti en ${e.exit}, ${esc(colorLabel(asMask(e.color)))}`;
  if (e.kind === 'abandon') return who === 'vous' ? `Tour ${e.n} — vous avez abandonné : la mine adverse est révélée.` : `Tour ${e.n} — ${who} a abandonné : la mine adverse est révélée.`;
  if (e.kind === 'cell') return `Tour ${e.n} — ${who} : qu’y a-t-il en ${e.cell} ? → ${cellAnswer(e.color)}`;
  return `Tour ${e.n} — ${who} : proposition ${e.correct ? 'juste' : 'fausse'}`;
}

/** Liste du journal ; la ligne la plus récente est en bas (déploiement : dernier coup visible). */
export function logHtml(view) {
  const log = [...orderLog(view), ...abandonLine(view)];
  if (!log.length) return '<p class="ora-hint ora-journal-empty">Aucune question pour l’instant. Un rayon ou une case, et la réponse s’inscrit ici.</p>';
  return `<ol class="ora-log">${log.map((e) => `<li${e.n === log.length ? ' data-last' : ''}>${logLine(e, view)}</li>`).join('')}</ol>`;
}

export const journalSummary = (view) => `Journal (${orderLog(view).length + abandonLine(view).length})`;

/** Bandeau : tour, à qui le tour, pastille « dernière chance » (H-ORA-8). */
export function bannerHtml(view) {
  if (view.phase === 'over') return '<p class="ora-banner" data-banner><b>Partie terminée.</b></p>';
  const mine = view.turn === view.you;
  const last = view.catchUp
    ? `<span class="ora-pill" data-catchup role="status">Dernière chance : proposez maintenant la mine adverse — une question fait gagner ${esc(view.names[view.first] ?? 'le premier joueur')}.</span>`
    : '';
  return `<p class="ora-banner" data-banner><b>Tour ${view.turnCount}</b> — ${mine ? '<b data-turn="you">À vous de jouer</b>' : `Au tour de ${esc(view.names[view.turn] ?? 'l’adversaire')}…`}</p>${last}`;
}

/** Cause de la fin, en français (DESIGN.md §8.6). `loser` = siège qui a perdu. */
export function endCause(view) {
  const n = (s) => (s === view.you ? 'vous' : (view.names[s] ?? `Joueur ${s + 1}`));
  const loser = view.winner === null ? null : 1 - view.winner;
  switch (view.over?.reason) {
    case 'proposal': return view.winner === view.you ? 'Vous avez trouvé la mine adverse.' : `${n(view.winner)} a trouvé votre mine.`;
    case 'wrong-proposal': return `Proposition fausse ${loser === view.you ? 'de vous' : `de ${n(loser)}`} : une proposition fausse fait perdre.`;
    case 'catch-up-question': return `${loser === view.you ? 'Vous avez posé' : `${n(loser)} a posé`} une question pendant le tour de rattrapage (H-ORA-8).`;
    case 'abandon': return loser === view.you ? 'Vous avez abandonné : la partie est perdue et la mine adverse est révélée.' : `${n(loser)} a abandonné : vous gagnez, les deux mines sont révélées.`;
    case 'draw': return 'Vous avez trouvé la mine adverse tous les deux : le tour de rattrapage a été converti.';
    default: return '';
  }
}

export function endTitle(view) {
  if (view.winner === null) return 'Égalité';
  return view.winner === view.you ? 'Victoire !' : 'Défaite';
}

/** Les deux mines révélées, la proposition gagnante encadrée ; `board(id)` rend un plateau. `compare` (ORA-10) : mes notes à côté de la solution. */
export function endHtml(view, board, compare = null) {
  const found = (seat) => view.over?.reason === 'draw' || (view.over?.reason === 'proposal' && seat === 1 - view.winner);
  const side = (seat, title) => `<figure class="ora-end-board${found(seat) ? ' is-found' : ''}" data-end-board="${seat}"><figcaption>${title}${found(seat) ? ' — trouvée' : ''}</figcaption>${board(seat)}</figure>`;
  return `<div class="ora-end"><h2>${endTitle(view)}</h2><p class="ora-end-cause">${esc(endCause(view))}</p>`
    + `<div class="ora-end-boards">${side(view.you, 'Votre mine')}${side(1 - view.you, `Mine de ${esc(view.names[1 - view.you] ?? 'l’adversaire')}`)}</div>`
    + (compare ? `<div class="ora-end-compare" data-end-compare><h3>Mes déductions face à la solution</h3><div class="ora-end-boards">`
      + `<figure class="ora-end-board" data-end-board="notes"><figcaption>Mes déductions</figcaption>${compare.notes}</figure>`
      + `<figure class="ora-end-board" data-end-board="solution"><figcaption>La solution — mine de ${esc(view.names[1 - view.you] ?? 'l’adversaire')}</figcaption>${compare.solution}</figure></div></div>` : '')
    + '</div>';
}

/** Texte de la proposition en cours (éditeur de la mine adverse). */
export const PROPOSE_WARNING = 'Une proposition fausse fait perdre la partie. Proposer cette mine ?';
export const ABANDON_WARNING = 'Abandonner ? La partie est perdue et la mine adverse est révélée.';
export const CATCHUP_WARNING = (name) => `Dernière chance : une question au lieu d’une proposition fait gagner ${name}. Poser quand même la question ?`;
