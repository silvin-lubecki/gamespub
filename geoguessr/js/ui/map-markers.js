// GEO-02 : marqueurs HTML communs aux deux fonds de carte (Google, tuiles OSM maison) : pin du joueur, lieu à trouver, devinettes.
import { esc } from '../../common/ui/svg.js';
import { FACE, FINISH, avatar } from './icons.js';

/** Pin « avatar » du joueur au trait (pointe en bas = position). Couleur : `--seat-color` posée sur l'élément. */
export const pinHtml = () => `<span class="geo-avatar-pin">${FACE}</span>`;

/** Ancre d'un marqueur : la pointe d'un pin (bas, centre) ou le centre d'un rond. */
export const anchorOf = (m) => (m.kind === 'target' ? 'center' : 'bottom');

/** Lieu (drapeau à damier, numéro de manche facultatif) ou devinette (avatar du siège). */
export function markerHtml(m, seatColor) {
  if (m.kind === 'target') {
    const label = m.label && m.label !== '★' ? `<span class="geo-marker-label">${esc(m.label)}</span>` : '';
    return `<div class="geo-map-marker target" data-geo="marker">${FINISH}${label}</div>`;
  }
  return `<div class="geo-map-marker guess" data-geo="marker" style="--seat-color:${seatColor(m.seat ?? 0)}">`
    + `<span class="geo-avatar-pin">${avatar(m.bot)}</span></div>`;
}

/** Translation CSS d'un marqueur placé au pixel (x, y), selon son ancre. */
export const anchorTransform = (x, y, anchor) => `translate(${x}px, ${y}px) translate(-50%, ${anchor === 'center' ? '-50%' : '-100%'})`;

/** Contrôles de zoom (en haut à gauche, petits, comme GeoGuessr). */
export const zoomControlsHtml = () => '<div class="geo-map-ctl">'
  + '<button type="button" data-geo="zoom-in" aria-label="Zoom avant">+</button>'
  + '<button type="button" data-geo="zoom-out" aria-label="Zoom arrière">−</button></div>';
