// ORA-02 : les 16 couleurs de rayon (DESIGN.md §2.4, §3.3). Couleur = ensemble des couleurs des gemmes touchées.
export const COLOR_BITS = { rouge: 1, jaune: 2, bleu: 4, blanc: 8 };

/** `COLORS[mask]` : identifiant stable (moteur, protocole, journal). */
export const COLORS = [
  'transparent', 'rouge', 'jaune', 'orange', 'bleu', 'violet', 'vert', 'noir',
  'blanc', 'rose', 'jaune-clair', 'orange-clair', 'bleu-clair', 'violet-clair', 'vert-clair', 'gris',
];

/** Libellés français affichés. */
export const COLOR_LABELS = [
  'transparent', 'rouge', 'jaune', 'orange', 'bleu', 'violet', 'vert', 'noir',
  'blanc', 'rose', 'jaune clair', 'orange clair', 'bleu clair', 'violet clair', 'vert clair', 'gris',
];

/** Teintes proposées pour l'interface (ORA-04 peut les ajuster) ; le nom reste toujours affiché. Jaune et jaune clair :
 * un jaune franc, distinct de l'orange et du jaune clair (ORA-16, test `colors.test.js` : ΔE2000 ≥ 10 deux à deux). */
export const COLOR_HEX = [
  '#cfcfcf', '#d81f2a', '#f2d21b', '#f0731f', '#2b6cb8', '#7a2e8f', '#37a34a', '#1f1d1e',
  '#f7f4ec', '#ef5f8a', '#d9e66f', '#f5a56b', '#66b2e8', '#a97cc7', '#86cf95', '#8a8a8a',
];

/** Identifiant de la couleur d'un masque, `'inconnu'` hors catalogue. */
export const colorId = (mask) => COLORS[mask] ?? 'inconnu';
export const colorLabel = (mask) => COLOR_LABELS[mask] ?? 'inconnu';
export const colorHex = (mask) => COLOR_HEX[mask] ?? '#000000';

/** Masque d'une liste de couleurs de gemme (`'rouge'`, … ; une couleur inconnue est ignorée). */
export function maskOf(colors) {
  let m = 0;
  for (const c of colors) m |= COLOR_BITS[c] ?? 0;
  return m;
}

/** Les couleurs de gemme d'un masque, dans l'ordre du tableau §3.3. */
export function colorsOf(mask) {
  return Object.keys(COLOR_BITS).filter((c) => (mask & COLOR_BITS[c]) !== 0);
}
