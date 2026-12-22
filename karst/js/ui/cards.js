// KAR-05 (DESIGN §7.2, §8.2) : fiche d'un spéléothème — HTML pur depuis `sim.describe(obj)` (`cardHtml`), montage DOM (`mountCards`).
// Toucher une stalactite, une stalagmite, une colonne ou une draperie montre sa fiche ; toucher ailleurs la referme.
const NNBSP = '\u202f';
const group = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, NNBSP);
const dec = (v, d = 1) => v.toFixed(d).replace('.', ',').replace(/,0$/, '');

const TITLES = Object.freeze({ stalactite: 'Stalactite', stalagmite: 'Stalagmite', colonne: 'Colonne', moignon: 'Moignon', germination: 'Germination', draperie: 'Draperie' });
const SHAPES = Object.freeze({ fistuleuse: 'fistuleuse (tube creux)', classique: 'classique', renflée: 'renflée' });

/** Longueur en mm → « 45 cm », « 1,2 m ». */
export function formatLength(mm) {
  return mm >= 1000 ? `${dec(mm / 1000)} m` : `${dec(mm / 10, 0)} cm`;
}

/** « une goutte toutes les 12 min », « toutes les 40 s ». */
export function formatCadence(minutes) {
  if (minutes < 1) return `une goutte toutes les ${Math.round(minutes * 60)} s`;
  return `une goutte toutes les ${group(minutes)} min`;
}

/**
 * Fiche (HTML) d'un objet décrit par `sim.describe` à l'année `year` : titre, âge, dimensions, forme, rythme des gouttes, calcite.
 * Les valeurs sont numériques ou choisies parmi des mots constants : aucun échappement nécessaire.
 */
export function cardHtml(desc, year) {
  const title = TITLES[desc.type] ?? desc.type;
  const age = year - desc.born;
  const lines = [];
  if (desc.type === 'draperie') {
    lines.push(`${desc.fossil ? 'Tarie' : 'Alimentée'} · apparue il y a ${group(age)} ans`);
    lines.push(`Rideau de ${dec(desc.long)} m de long, ${formatLength(desc.h)} de haut, ${dec(desc.thick, 0)} mm d'épaisseur en haut`);
    lines.push(`Bord descendant à ${dec(desc.v * 1000, 1)} mm par millénaire`); // v en mm/an
  } else {
    const dims = [];
    if (desc.L > 0) dims.push(`longueur ${formatLength(desc.L)}`);
    if (desc.H > 0) dims.push(`hauteur ${formatLength(desc.H)}`);
    lines.push(desc.dried === null ? `Alimentée · née il y a ${group(age)} ans` : `Tarie il y a ${group(year - desc.dried)} ans · née il y a ${group(age)} ans`);
    if (dims.length) lines.push(`${dims.join(' · ')} · volume ${dec(desc.V / 1000)} cm³`);
    if (desc.type !== 'germination') lines.push(`Forme ${SHAPES[desc.shape] ?? desc.shape}`);
    if (desc.terraces > 0) lines.push(`${group(desc.rings)} anneaux, ${desc.terraces} terrasses`);
    if (desc.breaks > 0) lines.push(`Brisée ${desc.breaks} fois`);
    lines.push(`${formatCadence(desc.tau)} · calcite ${dec(desc.dc, 2)} mmol/L${desc.eternal ? ' · source éternelle' : ''}`);
  }
  return `<article class="card" data-type="${desc.type}"><h3>${title}</h3><ul>${lines.map((l) => `<li>${l}</li>`).join('')}</ul></article>`;
}

/**
 * `mountCards(doc)` : conteneur `#cards` ; `show(desc, year)` affiche la fiche, `hide()` la referme. Bouton de fermeture stable
 * (`data-act="close-card"`). Retourne { el, show, hide, shown }.
 */
export function mountCards(doc) {
  const el = doc.getElementById('cards');
  let current = null, describe = null;
  const hide = () => { current = null; el.hidden = true; el.innerHTML = ''; };
  el.addEventListener('click', (e) => { if (e.target?.closest?.('[data-act="close-card"]')) hide(); });
  const render = (year) => {
    const d = describe ? describe(current) : current; // objet brut (→ `sim.describe`) ou description déjà prête
    el.innerHTML = `<button type="button" class="btn icon card-close" data-act="close-card" aria-label="Fermer la fiche">×</button>${cardHtml(d, year)}`;
    el.hidden = false;
  };
  return {
    el,
    hide,
    get shown() { return current !== null; },
    get current() { return current; },
    /** `obj` : point ou draperie de l'état ; `describe` : `sim.describe` (la fiche se rafraîchit avec l'année). */
    show(obj, { describe: d, year }) { current = obj; describe = d; render(year); },
    /** Réaffiche la fiche courante à l'année `year` (dimensions, âge, état alimenté/tarie). */
    refresh(year) { if (current) render(year); },
  };
}
