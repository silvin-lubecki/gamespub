// Carte de devinette (#103) : deux états seulement. Réduite, elle tient dans le coin bas droit et un clic/tap (ou `Entrée` sur son bouton)
// l'agrandit ; un clic/tap hors de la carte, la touche Échap ou son bouton « Réduire » la ramène. Plus de survol, de punaise ni de
// tailles intermédiaires. Fonctions pures (sans DOM), utilisées par `game-screen.js` et testées dans `test/map-toggle.test.js`.

/** Évènements qui peuvent changer l'état de la carte. */
export const MAP_EVENT = Object.freeze({
  TOGGLE: 'toggle', // clic/tap sur le bouton Agrandir / Réduire
  OUTSIDE: 'outside', // pointer enfoncé hors de la carte
  ESCAPE: 'escape', // touche Échap dans la carte
  LEAVE: 'leave', // résultats, ou tour d'un autre joueur : la carte n'est plus à deviner
  ENTER: 'enter', // nouveau tour du joueur : on repart réduite
});

/** État « agrandie » après un évènement : seul un clic sur le bouton agrandit ; tout le reste ramène la carte réduite. */
export function mapExpanded(expanded, event) {
  return event === MAP_EVENT.TOGGLE ? !expanded : false;
}

// Bouton sous la carte : grisé tant que l'épingle n'est pas posée, puis « Valider ». Toujours présent, réduit comme agrandi (un joueur
// n'est jamais bloqué) ; `size` : « large » sur la carte agrandie (grande barre), « compact » sur la réduite.
export const GUESS_IDLE = 'Placez votre épingle sur la carte';
export const GUESS_READY = 'Valider';

export function guessButton(hasPin, expanded) {
  return { text: hasPin ? GUESS_READY : GUESS_IDLE, disabled: !hasPin, size: expanded ? 'large' : 'compact' };
}

/** Markup du bouton « Valider » (`data-act="guess"`). */
export function guessButtonHtml(hasPin, expanded) {
  const { text, disabled, size } = guessButton(hasPin, expanded);
  return `<button type="button" class="geo-guess${hasPin ? ' ready' : ''}" data-act="guess" data-size="${size}" ${disabled ? 'disabled' : ''}>${text}</button>`;
}

/** Nom accessible du bouton Agrandir / Réduire. */
export const mapToggleLabel = (expanded) => (expanded ? 'Réduire la carte' : 'Agrandir la carte');

/** Markup du bouton Agrandir / Réduire : réduit, il couvre toute la carte (le clic l'agrandit au lieu de planter l'épingle). */
export function mapToggleHtml(expanded) {
  const label = mapToggleLabel(expanded);
  return `<button type="button" class="geo-map-toggle" data-map="toggle" aria-expanded="${expanded}" aria-controls="geo-guess-map" aria-label="${label}" title="${label}"></button>`;
}
