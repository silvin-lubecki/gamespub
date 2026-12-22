// ORA-17 : meilleurs scores locaux (DESIGN.md §10.6). Deux classements par mode (facile, normal), 10 entrées chacun, dans
// localStorage — jamais de serveur : « temps » (le plus rapide d'abord) et « lasers envoyés » (le moins d'abord ; H-ORA-11 : ce
// ne sont pas des coups). Module pur : aucun accès à localStorage à l'import (résolu à la demande, en try/catch), `storage` et
// `now` injectables. Une entrée = { name, value, date } ; `value` = secondes (temps) ou nombre de lasers. Stockage illisible,
// absent ou plein (navigation privée, quota) : classements vides, écriture sans effet, le jeu continue.
import { esc } from '../../common/ui/svg.js';

export const BOARD_SIZE = 10;
/** `lowerIsBetter` : true pour les deux classements ; `label` : intitulé à l'écran ; `unit(value)` : valeur affichée. */
export const KINDS = {
  time: { label: 'Temps', lowerIsBetter: true, unit: formatTime },
  lasers: { label: 'Lasers envoyés', lowerIsBetter: true, unit: (n) => `${n} laser${n > 1 ? 's' : ''} envoyé${n > 1 ? 's' : ''}` },
};
export const keyFor = (mode, kind) => `orapa:best:${mode}:${kind}`;
/** Dernier nom utilisé : la clé `name` du store commun (`<id>:name`, saisie à l'accueil), réutilisée pour préremplir. */
export const NAME_KEY = 'orapa:name';

/** `n` secondes → « 4:05 » ; `null`/invalide → '—'. */
export function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '—';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Date ISO → « 22/12/2026 » ; invalide → '—'. */
export function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

const isEntry = (e) => e !== null && typeof e === 'object' && typeof e.name === 'string' && e.name !== ''
  && typeof e.value === 'number' && Number.isFinite(e.value) && e.value >= 0 && typeof e.date === 'string';

/** Ordre d'un classement : valeur croissante, à valeur égale la plus ancienne d'abord (premier arrivé, premier servi). */
const compare = (a, b) => a.value - b.value || (new Date(a.date) - new Date(b.date) || 0);

/** Liste lue (peut être n'importe quoi) → entrées valides, triées, bornées à 10. */
export function sanitize(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(isEntry).sort(compare).slice(0, BOARD_SIZE);
}

/** La valeur entre-t-elle dans le classement (trié, ≤ 10) ? Sinon false. */
export function qualifies(list, value) {
  if (!Number.isFinite(value) || value < 0) return false;
  const sorted = sanitize(list);
  return sorted.length < BOARD_SIZE || value < sorted[sorted.length - 1].value;
}

/** Insère `entry` dans `list` → `{ list, rank }` : `rank` = index (0-based) dans le classement trié et borné, ou -1 si l'entrée
 *  ne qualifie pas (liste inchangée). Une entrée invalide ne qualifie jamais. */
export function insert(list, entry) {
  const sorted = sanitize(list);
  if (!isEntry(entry) || !qualifies(sorted, entry.value)) return { list: sorted, rank: -1 };
  const next = [...sorted, entry].sort(compare).slice(0, BOARD_SIZE);
  return { list: next, rank: next.indexOf(entry) };
}

const defaultStorage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** `createHighscores({ storage, now })` → `{ available, board, qualifies, submit, record, name }`. `storage === false` force
 *  l'absence de stockage (tests sans `globalThis.localStorage`). */
export function createHighscores({ storage = null, now = () => new Date() } = {}) {
  const st = () => { try { return storage === false ? null : (storage ?? defaultStorage()); } catch { return null; } };
  const read = (key) => { try { return JSON.parse(st()?.getItem(key) ?? 'null'); } catch { return null; } };
  const write = (key, value) => { try { st()?.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); } catch { /* sans persistance */ } };

  return {
    /** Un stockage est-il accessible en lecture ? (sinon : pas de demande de nom, écran de fin sans classement) */
    get available() { return st() !== null; },
    /** Classement `kind` du mode, lu et assaini à chaque appel (jamais d'état en mémoire). */
    board: (mode, kind) => (kind in KINDS ? sanitize(read(keyFor(mode, kind))) : []),
    qualifies(mode, kind, value) { return kind in KINDS && qualifies(this.board(mode, kind), value); },
    /** Ajoute `{ name, value }` (date ajoutée) → rang ou -1. Écrit seulement si l'entrée qualifie. */
    submit(mode, kind, { name, value } = {}) {
      const entry = { name: clean(name), value, date: iso(now()) };
      const { list, rank } = insert(this.board(mode, kind), entry);
      if (rank >= 0) write(keyFor(mode, kind), list);
      return this.available ? rank : -1; // sans stockage : rien d'enregistré
    },
    /** Partie gagnée : enregistre le temps et les lasers s'ils qualifient ; mémorise le nom. → `{ time, lasers }` (rang ou -1). */
    record(mode, { name, timeSec, lasers }) {
      const ranks = { time: this.submit(mode, 'time', { name, value: timeSec }), lasers: this.submit(mode, 'lasers', { name, value: lasers }) };
      if (ranks.time >= 0 || ranks.lasers >= 0) this.name.save(name);
      return ranks;
    },
    name: {
      load: () => { let v; try { v = st()?.getItem(NAME_KEY) ?? ''; } catch { v = ''; } return clean(v, ''); },
      save: (value) => write(NAME_KEY, clean(value)),
    },
  };
}

const clean = (raw, fallback = 'Joueur') => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 20).trim() || fallback;
const iso = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : new Date(0).toISOString());

/** Un classement : table `data-board="<kind>"` ; `highlight` = rang (0-based) de la nouvelle entrée (`is-new`), ou -1. */
export function boardHtml(kind, entries, { highlight = -1 } = {}) {
  const k = KINDS[kind];
  const rows = sanitize(entries);
  const body = rows.length ? rows.map((e, i) => `<tr${i === highlight ? ' class="is-new" data-new' : ''}><td>${i + 1}</td><td>${esc(e.name)}</td><td>${k.unit(e.value)}</td><td>${formatDate(e.date)}</td></tr>`).join('')
    : `<tr><td colspan="4" class="ora-score-empty">Aucun score</td></tr>`;
  return `<table class="ora-score" data-board="${kind}"><caption>${k.label}</caption><thead><tr><th scope="col">#</th><th scope="col">Nom</th><th scope="col">${k.label}</th><th scope="col">Date</th></tr></thead><tbody>${body}</tbody></table>`;
}

/** Les deux classements d'un mode. `ranks` = `{ time, lasers }` rangs des éventuelles nouvelles entrées. */
export const scoresHtml = (mode, modeLabel, boards, ranks = {}) => `<section class="ora-scores" data-scores data-mode="${esc(mode)}"><h3>Meilleurs scores — mode ${esc(modeLabel)}</h3>
<div class="ora-scores-boards">${['time', 'lasers'].map((kind) => boardHtml(kind, boards?.[kind] ?? [], { highlight: ranks[kind] ?? -1 })).join('')}</div></section>`;
