// Écran Partie (GEO-02) : panorama Street View plein écran, mini carte (réduite dans le coin, agrandie d'un clic : js/ui/map-toggle.js)
// avec son bouton « Valider », HUD à la GeoGuessr (logo, chrono mm:ss, compteur de manches et total), boutons ronds (je ne sais pas, quitter),
// résultats de manche (lieu, devinettes, points, carte), fin (classement + carte récapitulative). Le DOM est construit une fois :
// le panorama et la carte survivent aux rendus, seuls les textes et les panneaux sont mis à jour.
// Chrono mesuré ici (H-GEO-4) : à son expiration l'UI envoie `timeout` pour le joueur. Manches simultanées (H-GEO-9) : chacun
// explore et devine de son côté, puis attend les autres ; l'hôte compte absent (`drop`) un invité déconnecté. Chrono réduit
// (H-GEO-10) : après la première devinette d'un autre joueur, il reste au plus SHRINK_SECONDS.
import { esc } from '../../common/ui/svg.js';
import { createGuessMap } from './guess-map.js';
import { supportsGoogleMap } from './google-map.js';
import { EXIT, FINISH, FLAG, GROW, HOME, LOGO, PIN_SOLID, PLAY, SHRINK, TROPHY, avatar, flagFor, formatClock, formatDistance, formatPoints } from './icons.js';
import { haversineKm } from '../engine/scoring.js';
import { SHRINK_SECONDS } from '../engine/index.js';
import { MAP_EVENT, guessButtonHtml, mapExpanded, mapToggleHtml, mapToggleLabel } from './map-toggle.js';
import { createPanorama, FATAL_ERRORS, isRequestError, loadGmaps, resolveKey, saveKey } from './panorama.js';
import { poolById, spotLabel } from '../spots.js';
import { recentLimit, recordRecent } from '../recent.js';

const SEAT_COLORS = ['#7950f2', '#f76707', '#2f9e44', '#1c7ed6', '#e64980', '#fab005', '#15aabf', '#82c91e'];
export const seatColor = (seat) => SEAT_COLORS[seat % SEAT_COLORS.length];
/** Résultats : zones de la carte plein écran couvertes par la carte Classement (gauche), le HUD (haut) et la barre (bas), en px de scène. */
const RESULTS_PADDING = { top: 70, right: 30, bottom: 80, left: 250 };

/** Clé refusée par la carte Google (`gm_authFailure`) : plus de fond Google jusqu'au rechargement de la page. */
let googleBroken = false;
const loadedGoogle = () => { const maps = globalThis.google?.maps; return !googleBroken && supportsGoogleMap(maps) ? maps : null; };
const KEY_HELP = 'Créez une clé dans Google Cloud Console (API « Maps JavaScript API », restriction de référent https://silvin-lubecki.github.io/*), '
  + 'puis saisissez-la ici : elle reste dans ce navigateur (localStorage « geo:key ») et remplace celle du build.';

/** Historique des manches de la partie en cours, pour la carte récapitulative de l'écran Fin. */
let recap = [];
/** Sièges IA de la partie en cours (avatars robot de l'écran Fin). */
let recapBots = [];

/** Le joueur explore encore la manche (pas encore deviné) ; vue sans `played` : siège au trait. */
const exploring = (view) => view.phase === 'explore' && (view.played ? !view.played[view.you] : view.current === view.you);
/** Joueurs qui n'ont pas encore joué la manche. */
const pendingSeats = (view) => view.names.map((_, s) => s).filter((s) => !(view.played?.[s] ?? s < view.current));
const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

const seatStyle = (seat) => `style="--seat-color:${seatColor(seat)}"`;

/** HUD : chrono au centre (tour du joueur avec chrono), compteur de manches à droite (pin numéroté, points de chaque manche jouée,
 * total), et scores de chaque joueur dessous quand ils sont plusieurs. */
function hud(view, { timed = false, off = () => false } = {}) {
  const timer = timed
    ? '<div class="geo-timer" data-geo="timer"><span data-geo="left" role="timer" aria-label="temps restant"></span></div>' : '';
  const cells = Array.from({ length: view.totalRounds }, (_, i) => {
    const played = recap[i];
    const state = i === view.round ? ' current' : played ? ' done' : '';
    const points = played ? `<span class="geo-round-pts">${formatPoints(played.roundScores[view.you] ?? 0)}</span>` : '';
    return `<li class="geo-round-cell${state}"><span class="geo-round-pin">${PIN_SOLID}<span>${i + 1}</span></span>${points}</li>`;
  }).join('');
  const rounds = `<div class="geo-rounds" data-geo="round"><span class="geo-sr">Manche ${view.round + 1} / ${view.totalRounds}</span>`
    + `<span class="geo-rounds-title" aria-hidden="true">Manche</span><ol aria-hidden="true">${cells}</ol>`
    + `<div class="geo-total"><span>Total</span><strong>${formatPoints(view.scores[view.you])}</strong></div></div>`;
  const players = view.names.length > 1
    ? `<ul class="geo-players">${view.names.map((n, s) => `<li class="geo-score${off(s) ? ' off' : ''}" ${seatStyle(s)}>${esc(n)} <strong>${formatPoints(view.scores[s])}</strong></li>`).join('')}</ul>` : '';
  return `${timer}<div class="geo-hud-right">${rounds}${players}</div>`;
}

/** Résultats de manche, à la GeoGuessr : carte plein écran (posée par `syncMap`), carte « Classement » de la manche en haut à
 * gauche, lieu en bas à gauche, barre violette en bas (drapeau du pays, temps, distance et points du joueur, Suivant). `bots[s]` :
 * siège IA (avatar robot) ; `time` : secondes mises par le joueur, ou null (inconnu). */
function results(view, { bots = [], time = null, off = () => false } = {}) {
  const t = view.target;
  const km = (s) => (view.guesses[s] ? haversineKm(view.guesses[s], t) : null);
  const order = view.names.map((_, s) => s).sort((a, b) => (view.roundScores[b] ?? 0) - (view.roundScores[a] ?? 0) || a - b);
  const rows = order.map((s, rank) => {
    const d = km(s);
    const absent = view.dropped?.[s];
    return `<li data-seat="${s}" ${seatStyle(s)}${absent || off(s) ? ' class="off"' : ''}><span class="geo-rank">${rank + 1}</span><span class="geo-avatar">${avatar(bots[s])}</span>`
      + `<span class="geo-name">${esc(view.names[s])}<small>${absent ? 'déconnecté' : d === null ? 'temps écoulé' : formatDistance(d)}</small></span>`
      + `<strong>${formatPoints(view.roundScores[s] ?? 0)}</strong></li>`;
  }).join('');
  const board = `<section class="geo-card geo-board" aria-label="Classement de la manche"><span class="geo-card-icon" aria-hidden="true">${TROPHY}</span>`
    + `<h2>Classement</h2><p class="geo-card-sub">Manche ${view.round + 1} / ${view.totalRounds} · ${esc(poolById(view.settings.pool).label)}${view.settings.noMove ? ' · sans déplacement' : ''}</p><ol class="geo-rows">${rows}</ol></section>`;
  const place = `<section class="geo-card geo-place"><span class="geo-card-icon" aria-hidden="true">${FINISH}</span>`
    + `<h2 class="geo-target">C’était : <strong>${esc(t.label)}</strong> <small>(${esc(t.country)})</small></h2></section>`;
  const stat = (label, value, cls = '') => `<div class="geo-stat${cls}"><span>${label}</span><strong>${value}</strong></div>`;
  const you = view.you;
  const d = km(you);
  const last = view.round + 1 >= view.totalRounds;
  const next = view.you === 0
    ? `<button type="button" class="geo-next" data-act="next">${PLAY}<span>${last ? 'Voir le classement' : 'Suivant'}</span></button>`
    : `<p class="geo-wait">${esc(view.names[0])} lance la ${last ? 'fin' : 'manche suivante'}.</p>`;
  const bar = '<div class="geo-bar" data-geo="bar">'
    + `<button type="button" class="geo-round-btn" data-act="quit" aria-label="Quitter" title="Quitter">${HOME}</button>`
    + `<span class="geo-bar-flag" title="${esc(t.country)}" aria-label="${esc(t.country)}">${flagFor(t.country)}</span>`
    + (time === null ? '' : stat('Temps', formatClock(time)))
    + stat('Distance', d === null ? '—' : formatDistance(d))
    + stat('Points', formatPoints(view.roundScores[you] ?? 0), ' gold')
    + `${next}</div>`;
  return board + place + bar;
}

function keyPanel() {
  return `<div class="geo-panel" data-geo="panel"><h2>Clé Google Maps manquante</h2><p>${esc(KEY_HELP)}</p>`
    + '<form class="geo-key" data-geo="key-form"><label>Clé API <input name="key" type="text" autocomplete="off" required placeholder="AIza…"></label>'
    + '<button type="submit" class="btn">Enregistrer</button></form>'
    + '<p class="hint">Sans clé, la partie reste jouable avec la carte : explorez moins, devinez quand même, ou déclarez forfait.</p></div>';
}


/** Bandeau quand la requête Street View elle-même a échoué (clé, quota, réseau…) : à distinguer d'un lieu sans panorama. `message` (texte exact de l'erreur Google) est affiché sous la raison quand il existe. */
const PANO_ERROR_REASONS = {
  REQUEST_DENIED: 'clé Google Maps refusée (elle doit activer « Street View Static API » ou « Maps JavaScript API » avec le droit Street View).',
  OVER_QUERY_LIMIT: 'quota Google Maps dépassé, réessayez plus tard.',
  INVALID_REQUEST: 'requête Street View invalide.',
  UNKNOWN_ERROR: 'erreur côté Google, réessayez.',
  NETWORK_ERROR: 'réseau indisponible ou API Google injoignable.',
};
const panoErrorBanner = (status, message) => `<div class="geo-panel geo-warn geo-error" data-geo="panel" data-geo-status="${esc(status)}" role="alert">`
  + `<p><strong>Panorama indisponible</strong> — ${esc(PANO_ERROR_REASONS[status] ?? 'erreur Street View.')} (code Google : ${esc(status)})</p>`
  + (message ? `<p class="geo-error-detail">Détail : ${esc(message)}</p>` : '') // texte exact de l'erreur Google, pour le diagnostic
  + `<p class="hint">Devinez sans image ou déclarez forfait.</p></div>`;

const loadingPanel = () => '<div class="geo-panel" data-geo="panel"><p class="geo-wait" role="status">Chargement du panorama…</p></div>';
const errorPanel = (message) => `<div class="geo-panel" data-geo="panel"><h2>Panorama indisponible</h2><p role="alert">${esc(message)}</p>`
  + '<p><button type="button" class="btn secondary" data-act="retry">Réessayer</button></p></div>';
/** Après sa devinette (H-GEO-9) : bandeau discret, le panorama reste visible ; les joueurs déconnectés sont grisés. */
const waitingPanel = (view, off) => {
  const names = pendingSeats(view).map((s) => `<span class="geo-pending${off(s) ? ' off' : ''}" ${seatStyle(s)}>${esc(view.names[s])}${off(s) ? ' (déconnecté)' : ''}</span>`).join(', ');
  return `<div class="geo-panel geo-waiting" data-geo="panel" role="status"><p><strong>Épingle plantée.</strong> En attente de ${names}…</p></div>`;
};

export function mountGame(el, controller, ctx) {
  recap = [];
  el.innerHTML = '<div class="geo">'
    + '<div class="geo-pano" data-geo="pano" aria-label="Panorama Street View"></div>'
    + `<div class="geo-logo" aria-hidden="true">${LOGO}</div>`
    + '<div class="geo-hud" data-geo="hud"></div>'
    + '<div class="geo-turn" data-geo="turn" aria-live="polite"></div>'
    + `<div class="geo-map-slot" data-geo="map-slot"><div class="geo-map-frame"><div class="geo-map-host" data-geo="map" id="geo-guess-map"></div>${mapToggleHtml(false)}</div>`
    + '<div class="geo-guess-bar" data-geo="guess-bar"></div></div>'
    + '<div class="geo-actions" data-geo="actions"></div>'
    + '<div class="geo-results" data-geo="results" hidden></div>'
    + '</div>';
  const q = (name) => el.querySelector(`[data-geo="${name}"]`);
  const panoEl = q('pano');
  const hudEl = q('hud');
  const turnEl = q('turn');
  const slot = q('map-slot');
  const mapHost = q('map');
  const guessBar = q('guess-bar');
  const mapToggle = q('map-slot').querySelector('[data-map="toggle"]');
  const actions = q('actions');
  const resultsEl = q('results');

  let turnKey = null;
  let left = 0;
  let shrunk = false; // chrono réduit déjà appliqué pour ce tour
  /** Joueur déconnecté (salle) : grisé dans le HUD, l'attente et les résultats. */
  const off = (s) => controller.seats?.[s]?.connected === false;
  let timer = null;
  let panoPosition = null; // position chargée dans le panorama
  let panoHandle = null;
  let panoRequest = 0;
  let panoState = 'idle'; // 'loading' | 'ready' | 'error' | 'missing'
  const clearTimer = () => { if (timer !== null) clearInterval(timer); timer = null; };

  const quitButton = `<button type="button" class="geo-round-btn" data-act="quit" aria-label="Quitter" title="Quitter">${EXIT}</button>`;
  const renderActions = (view) => {
    if (view.phase === 'explore' && !exploring(view)) { guessBar.innerHTML = ''; actions.innerHTML = quitButton; return; } // en attente des autres
    if (!exploring(view)) { guessBar.innerHTML = ''; actions.innerHTML = ''; return; } // résultats : Quitter est dans la barre
    const hasPin = Boolean(map?.pin);
    guessBar.innerHTML = guessButtonHtml(hasPin, expanded);
    actions.innerHTML = `<button type="button" class="geo-round-btn" data-act="timeout" aria-label="Je ne sais pas" title="Je ne sais pas (0 point)">${FLAG}</button>${quitButton}`;
  };

  // Carte réduite / agrandie (#103) : réduite, le bouton « Agrandir » couvre la carte (inerte pour le clavier et les lecteurs d'écran,
  // son nom porte l'état via aria-expanded) ; agrandie, il devient « Réduire » en haut à droite. Un pointeur enfoncé hors de la carte ou
  // Échap la ramènent. Résultats (`interactive` à faux) : pas de bouton, la carte plein écran redevient accessible.
  let expanded = false;
  const setExpanded = (open, interactive = true) => {
    expanded = open;
    slot.classList.toggle('expanded', open);
    guessBar.querySelector('[data-act="guess"]')?.setAttribute('data-size', open ? 'large' : 'compact'); // la barre suit, sans être recréée (focus conservé)
    mapToggle.innerHTML = open ? SHRINK : GROW;
    mapToggle.setAttribute('aria-expanded', String(open));
    const label = mapToggleLabel(open);
    mapToggle.setAttribute('aria-label', label);
    mapToggle.title = label;
    if (interactive) {
      if (open) mapHost.removeAttribute('inert'); else mapHost.setAttribute('inert', '');
    } else mapHost.removeAttribute('inert');
  };
  const onOutside = (e) => { if (expanded && !slot.contains(e.target)) setExpanded(mapExpanded(expanded, MAP_EVENT.OUTSIDE)); };
  const onKey = (e) => {
    if (e.key !== 'Escape' || !expanded) return;
    setExpanded(mapExpanded(expanded, MAP_EVENT.ESCAPE));
    mapToggle.focus();
  };

  // Carte : fond Google dès que la Maps JavaScript API est chargée (sinon, ou sans clé, ou clé refusée : tuiles OSM). Tant que l'API
  // charge, pas de carte (évite un fond OSM remplacé une seconde plus tard) ; le pin non validé survit à un changement de fond.
  let map = null;
  const isBot = (s) => Boolean(controller.seats?.[s]?.bot);
  // Temps mis par chaque humain pour deviner (barre de résultats) : « manche:siège » → secondes.
  const times = new Map();
  let turnStartedAt = 0;
  const recordTime = (view) => {
    if (exploring(view)) times.set(`${view.round}:${view.you}`, (Date.now() - turnStartedAt) / 1000);
  };
  const syncMap = (view, fresh) => {
    if (!map) return;
    const mine = exploring(view);
    if (view.phase === 'explore') {
      map.setEditable(mine);
      // Nouveau tour : vue de départ de la liste (Paris, France ou monde ; pas celle, zoomée, des résultats précédents), pin du siège.
      if (mine && fresh) { map.clearOverlays(); map.setView(poolById(view.settings.pool).camera); map.setPinColor(seatColor(view.you)); map.setPin(view.guesses[view.you] ?? null); }
      return;
    }
    // Résultats : lieu et devinettes sur la carte agrandie, lignes devinette → lieu.
    map.setEditable(false);
    map.showOverlays({
      markers: [{ ...view.target, kind: 'target', label: '★' }, ...view.guesses.map((g, s) => (g ? { ...g, kind: 'guess', label: String(s + 1), seat: s, bot: isBot(s) } : null)).filter(Boolean)],
      lines: view.guesses.map((g, s) => (g ? { from: g, to: view.target, color: seatColor(s) } : null)).filter(Boolean),
      padding: RESULTS_PADDING,
    });
  };
  const buildMap = (maps) => {
    const kind = maps ? 'google' : 'osm';
    if (map?.kind === kind) return;
    const pending = map?.pin ?? null;
    map?.destroy();
    map = createGuessMap(mapHost, { maps, seatColor, camera: poolById(controller.getView().settings.pool).camera, onSelect: () => renderActions(controller.getView()) });
    const view = controller.getView();
    syncMap(view, true);
    if (pending && exploring(view)) map.setPin(pending);
    renderActions(view);
  };
  const previousAuthFailure = globalThis.gm_authFailure;
  // Appelé par Google quand la clé est refusée pour la carte : retour aux tuiles OSM.
  globalThis.gm_authFailure = () => { googleBroken = true; if (map?.kind === 'google') buildMap(null); previousAuthFailure?.(); };
  const startKey = resolveKey(storage());
  if (loadedGoogle() || !startKey) buildMap(loadedGoogle());
  else loadGmaps(startKey).then((maps) => buildMap(loadedGoogle() ?? (supportsGoogleMap(maps) && !googleBroken ? maps : null)), () => buildMap(null));

  let panoNotice = '';
  let panoError = '';
  /** Erreur Google indépendante du lieu (REQUEST_DENIED, OVER_QUERY_LIMIT) : plus aucune requête n'est tentée. */
  let fatal = null;

  /** Contenu du panneau central selon l'état (attente des autres joueurs, clé, chargement, erreur). */
  const panelFor = (view) => {
    if (view.phase !== 'explore') return '';
    if (!exploring(view)) return waitingPanel(view, off);
    if (!view.target) return '';
    if (panoState === 'missing') return keyPanel();
    if (panoState === 'loading') return loadingPanel();
    if (panoState === 'error') return errorPanel(panoError);
    return panoNotice;
  };
  const refreshTurn = (view) => {
    const html = panelFor(view);
    if (turnEl.innerHTML !== html) turnEl.innerHTML = html;
  };

  /** Explore : montre le panorama du lieu (ou le panneau clé / chargement / erreur). */
  const showPanorama = async (view) => {
    if (!exploring(view) || !view.target) return;
    const position = { lat: view.target.lat, lng: view.target.lng };
    if (panoPosition && panoPosition.lat === position.lat && panoPosition.lng === position.lng) { refreshTurn(view); return; }
    panoPosition = position;
    panoNotice = '';
    panoHandle?.hide(); // plus rien du lieu précédent : le panorama ne réapparaît qu'au setPano du nouveau lieu
    const key = resolveKey(storage());
    if (!key) { panoState = 'missing'; refreshTurn(view); return; }
    const request = ++panoRequest;
    panoState = 'loading';
    refreshTurn(view);
    if (fatal) { panoState = 'ready'; onPanoStatus(view, fatal.status, fatal, request); return; } // la clé ou le quota ne dépend pas du lieu : pas de nouvelle requête
    try {
      const maps = await loadGmaps(key);
      if (map?.kind !== 'google' && supportsGoogleMap(maps) && !googleBroken) buildMap(maps); // clé saisie en cours de partie
      if (request !== panoRequest) return;
      panoState = 'ready';
      if (!panoHandle) panoHandle = createPanorama(panoEl, maps);
      // Le nom du lieu ne sert qu'aux avertissements de la console (jamais affiché avant les résultats, H-GEO-5).
      const label = spotLabel(position.lat, position.lng) ?? '';
      panoHandle.setPosition({ ...position, label, radii: poolById(view.settings.pool).radii, noMove: view.settings.noMove }, (status, detail) => onPanoStatus(view, status, detail, request));
    } catch (err) {
      if (request !== panoRequest) return;
      panoState = 'error';
      panoError = err.message;
    }
    refreshTurn(view);
  };
  const onPanoStatus = (view, status, detail = {}, request = panoRequest) => {
    if (request !== panoRequest || panoState === 'error') return;
    // La requête elle-même a échoué (clé refusée, quota, réseau…) : raison affichée, distincte d'un lieu sans panorama.
    if (isRequestError(status)) {
      if (FATAL_ERRORS.includes(status)) { fatal = { ...detail, status }; if (map?.kind === 'google') { googleBroken = true; buildMap(null); } }
      panoNotice = panoErrorBanner(status, detail.message);
      refreshTurn(view);
      return;
    }
    if (status === 'OK') { panoNotice = ''; refreshTurn(view); return; }
    // Aucun panorama à 200 m (avertissement déjà dans la console) : lieu suivant de la réserve (action `skip`). Sans réserve, ou
    // après une devinette de la manche, le moteur refuse : la devinette reste possible, sans image.
    Promise.resolve(controller.act({ type: 'skip' })).then((r) => {
      if (r?.ok || request !== panoRequest) return;
      panoNotice = `<div class="geo-panel geo-warn" data-geo="panel" data-geo-status="${esc(status)}"><p role="status">Aucun panorama ici : devinez sans image ou déclarez forfait.</p></div>`;
      refreshTurn(view);
    });
  };

  // Hôte (H-GEO-9) : un invité déconnecté qui n'a pas joué la manche est compté absent (0 point) ; la manche ne l'attend plus.
  const dropped = new Set();
  const dropAbsent = () => {
    const view = controller.getView();
    if (controller.role !== 'host' || !view || view.phase !== 'explore') return;
    for (const s of pendingSeats(view)) {
      const key = `${view.round}:${s}`;
      if (s === 0 || !off(s) || dropped.has(key)) continue;
      dropped.add(key);
      controller.act({ type: 'drop', seat: s });
    }
  };
  const offSeats = controller.onSeats?.(() => {
    const view = controller.getView();
    if (view) { refreshPlayers(view); dropAbsent(); }
  });
  /** Le chrono s'affiche : chrono réglé, ou chrono réduit déclenché. */
  const timed = (view) => exploring(view) && (view.settings.timeout > 0 || shrunk);
  const refreshPlayers = (view) => {
    hudEl.innerHTML = hud(view, { timed: timed(view), off });
    if (view.phase === 'explore') refreshTurn(view);
    showLeft();
  };
  const showLeft = () => {
    const out = hudEl.querySelector('[data-geo="left"]');
    if (out) out.textContent = formatClock(left);
    hudEl.querySelector('[data-geo="timer"]')?.classList.toggle('low', left <= 10);
  };

  const render = (view) => {
    const mine = exploring(view);
    // Le lieu fait partie du tour : après un `skip` (lieu remplacé), chrono et pin repartent de zéro. Le siège compte à l'écran
    // partagé (le joueur change) ; en salle, `you` est fixe et les devinettes des autres ne relancent rien.
    const turn = `${view.phase}:${view.round}:${view.you}:${view.target ? `${view.target.lat},${view.target.lng}` : ''}`;
    const newTurn = turn !== turnKey;
    if (newTurn) shrunk = false;
    hudEl.innerHTML = hud(view, { timed: timed(view), off });
    if (view.phase === 'explore') {
      resultsEl.hidden = true;
      slot.hidden = !mine;
      slot.classList.remove('results');
      if (newTurn) setExpanded(mapExpanded(expanded, MAP_EVENT.ENTER));
      syncMap(view, newTurn);
      if (mine) showPanorama(view);
      else refreshTurn(view); // épingle plantée : le panorama reste, bandeau d'attente
      renderActions(view);
    } else {
      slot.hidden = false;
      setExpanded(mapExpanded(expanded, MAP_EVENT.LEAVE), false);
      slot.classList.add('results'); // avant l'ajustement de la vue : la carte a déjà sa taille finale (sans transition)
      recapBots = view.names.map((_, s) => isBot(s));
      // Lieu vu (H-GEO-11) : mémorisé pour être tiré en dernier aux parties suivantes de cette liste.
      recordRecent(view.settings.pool, view.target, recentLimit(poolById(view.settings.pool).spots.length));
      recap[view.round] = { target: view.target, guesses: view.guesses.slice(), roundScores: view.roundScores.slice(), dropped: (view.dropped ?? []).slice() };
      hudEl.innerHTML = hud(view, { off }); // points de la manche dans le compteur
      syncMap(view, newTurn);
      resultsEl.innerHTML = results(view, { bots: view.names.map((_, s) => isBot(s)), time: times.get(`${view.round}:${view.you}`) ?? null, off });
      resultsEl.hidden = false;
      renderActions(view);
      turnEl.innerHTML = '';
    }
    if (newTurn) { turnKey = turn; turnStartedAt = Date.now(); arm(view); }
    else showLeft();
    shrink(view);
    dropAbsent();
  };

  // Chrono réduit (H-GEO-10) : dès qu'un autre joueur présent a deviné, il reste au plus SHRINK_SECONDS (même sans chrono).
  const shrink = (view) => {
    if (shrunk || !view.settings.shrink || !exploring(view)) return;
    if (!view.played?.some((p, s) => p && s !== view.you && !view.dropped?.[s])) return;
    shrunk = true;
    left = view.settings.timeout > 0 ? Math.min(left, SHRINK_SECONDS) : SHRINK_SECONDS;
    hudEl.innerHTML = hud(view, { timed: true, off });
    if (timer === null) start();
    showLeft();
  };

  // Chrono armé pour un tour donné ; silencieux pendant l'exploration des autres.
  const arm = (view) => {
    clearTimer();
    if (!exploring(view) || view.settings.timeout <= 0) return;
    left = view.settings.timeout;
    start();
  };
  const start = () => {
    const tick = () => {
      showLeft();
      if (left === 0) {
        clearTimer();
        const view = controller.getView();
        if (exploring(view)) { recordTime(view); controller.act({ type: 'timeout' }); }
        return;
      }
      left -= 1;
    };
    tick();
    timer = setInterval(tick, 1000);
  };

  const onSubmit = (e) => {
    const form = e.target.closest('[data-geo="key-form"]');
    if (!form) return;
    e.preventDefault();
    const key = form.querySelector('input[name="key"]').value.trim();
    if (!saveKey(storage(), key)) { ctx.toast('Stockage indisponible : clé non enregistrée.'); return; }
    ctx.toast('Clé enregistrée pour ce navigateur.');
    panoPosition = null;
    render(controller.getView());
  };
  const onClick = (e) => {
    if (e.target.closest('[data-map]')?.dataset.map === 'toggle') { setExpanded(mapExpanded(expanded, MAP_EVENT.TOGGLE)); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'guess') {
      if (!map?.pin) { ctx.toast('Placez votre épingle sur la carte.'); return; }
      recordTime(controller.getView());
      controller.act({ type: 'guess', lat: map.pin.lat, lng: map.pin.lng });
    } else if (act === 'next' || act === 'timeout') {
      if (act === 'timeout') recordTime(controller.getView());
      controller.act({ type: act });
    }
    else if (act === 'retry') { panoPosition = null; panoState = 'idle'; render(controller.getView()); }
    else if (act === 'quit') ctx.onQuit();
  };
  el.addEventListener('submit', onSubmit);
  el.addEventListener('click', onClick);
  const doc = el.ownerDocument;
  doc.addEventListener('pointerdown', onOutside, true); // capture : vaut même si un enfant (panorama, carte Google) coupe la propagation
  slot.addEventListener('keydown', onKey);
  const offChange = controller.onChange((view) => { render(view); if (view.phase === 'over') ctx.onEnd(view); });
  render(controller.getView());
  return {
    dispose() {
      clearTimer();
      offChange();
      offSeats?.();
      panoRequest += 1;
      panoHandle?.destroy();
      panoHandle = null;
      map?.destroy();
      map = null;
      globalThis.gm_authFailure = previousAuthFailure;
      el.removeEventListener('submit', onSubmit);
      el.removeEventListener('click', onClick);
      doc.removeEventListener('pointerdown', onOutside, true);
      slot.removeEventListener('keydown', onKey);
      el.innerHTML = '';
    },
  };
}

export const renderEnd = (view) => {
  const rows = view.ranking.map((s, rank) => `<li data-seat="${s}" ${seatStyle(s)}><span class="geo-rank">${rank + 1}</span>`
    + `<span class="geo-avatar">${avatar(recapBots[s])}</span><span class="geo-name">${esc(view.names[s])}</span>`
    + `<strong>${formatPoints(view.scores[s])}</strong></li>`).join('');
  const rounds = recap.map((r, i) => {
    if (!r) return '';
    const cells = r.guesses.map((g, s) => `<td ${seatStyle(s)}>${g ? formatPoints(r.roundScores[s]) : r.dropped?.[s] ? 'déconnecté' : 'forfait'}</td>`).join('');
    return `<tr><th><span class="geo-end-flag">${flagFor(r.target.country)}</span>Manche ${i + 1}<br><small>${esc(r.target.label)}</small></th>${cells}</tr>`;
  }).join('');
  const head = view.names.map((n, s) => `<th ${seatStyle(s)}>${esc(n)}</th>`).join('');
  // L'écran Fin est inséré par la coquille après ce retour : la carte récapitulative se monte au tour suivant.
  globalThis.setTimeout?.(() => mountRecap(), 0);
  return `<div class="geo-end"><header class="geo-end-head"><span class="geo-card-icon" aria-hidden="true">${TROPHY}</span>`
    + `<h2>Victoire de ${esc(view.names[view.ranking[0]])}</h2><p class="geo-card-sub">${esc(poolById(view.settings.pool).label)} · ${view.totalRounds} manches${view.settings.noMove ? ' · sans déplacement' : ''}</p></header><ol class="geo-rows">${rows}</ol>`
    + `<div class="geo-recap" data-geo="recap"><div class="geo-map-host geo-recap-map" data-geo="recap-map"></div>`
    + (recap.length ? `<table class="geo-table"><thead><tr><th>Lieu</th>${head}</tr></thead><tbody>${rounds}</tbody></table>` : '') + '</div></div>';
};

/** Monte la carte récapitulative (tous les lieux, devinettes reliées) une fois l'écran Fin inséré dans le document. */
export function mountRecap(doc = globalThis.document) {
  const host = doc?.querySelector?.('[data-geo="recap-map"]');
  if (!host || !recap.length) return null;
  const target = recap.filter(Boolean);
  const map = createGuessMap(host, { maps: loadedGoogle(), seatColor });
  map.setEditable(false);
  map.showOverlays({
    markers: target.map((r, i) => ({ ...r.target, kind: 'target', label: String(i + 1) })),
    lines: target.flatMap((r) => r.guesses.map((g, s) => (g ? { from: g, to: r.target, color: seatColor(s) } : null)).filter(Boolean)),
  });
  return map;
}

export const rulesHtml = () => '<h2>Règles</h2>'
  + '<p>Chaque manche vous dépose quelque part, en panorama Street View, selon la liste choisie au lancement : Paris, France, Europe, Monuments du monde, Merveilles naturelles, Villes du monde, Routes et paysages ou Coins perdus. Explorez (ou, avec l’option « Sans déplacement », tournez et zoomez sans quitter le point de départ), puis plantez votre épingle sur la carte : plus elle est proche du lieu, plus vous marquez de points (5000 au maximum).</p>'
  + '<ul><li>Solo : un seul joueur, qui cherche à battre son propre total.</li>'
  + '<li>Salle : l’hôte crée la salle et partage le lien ; les joueurs (8 au plus) qui l’ouvrent apparaissent dans le salon, puis l’hôte lance la partie. Tout le monde joue la même manche en même temps ; les résultats s’affichent quand chacun a planté son épingle, et l’hôte passe à la manche suivante. Un joueur déconnecté marque 0 point tant qu’il est absent.</li>'
  + '<li>Chrono réduit (option) : dès qu’un joueur a planté son épingle, les autres n’ont plus que 15 secondes.</li>'
  + '<li>3, 5 ou 10 manches ; chrono optionnel par tour ; à son expiration, le tour vaut 0 point.</li>'
  + '<li>Points : 5000 × exp(−distance / échelle), arrondis ; l’échelle suit la taille de la liste (Paris 3 km, France 200 km, Europe 500 km, monde 2000 km), et 5000 sous 25 m (Paris), 100 m (France, Europe) ou 150 m (monde).</li>'
  + '<li>Carte : la mini carte est réduite en bas à droite ; cliquez ou touchez-la pour l’agrandir (bouton « Réduire » ou clic ailleurs pour la ramener). Sur la carte agrandie, cliquez ou touchez pour planter l’épingle, glissez pour déplacer, + / − pour zoomer, puis « Valider ». Au clavier : Tab jusqu’à « Agrandir la carte », Entrée, puis flèches, +, −, Entrée pour l’épingle, Échap pour réduire.</li>'
  + '<li>Tirage : des pays tous différents quand la liste le permet, et les lieux joués récemment (dans ce navigateur) ne reviennent qu’en dernier.</li>'
  + '<li>Égalité au classement : départagée par l’ordre des épingles.</li>'
  + '<li>Clé Google Maps : fournie par l’hébergeur, ou saisie dans l’écran « clé manquante » (conservée dans ce navigateur).</li></ul>'
  + '<h3>Hypothèses</h3><ol>'
  + '<li>H-GEO-1 : barème 5000 × exp(−d / échelle de la liste), 5000 sous le rayon du score parfait de la liste.</li>'
  + '<li>H-GEO-2 : lieux tirés de la liste choisie (100 lieux par liste, saisis à la main ; Paris déborde sur la petite couronne), recalés sur le panorama Street View le plus proche (rayon de recherche de la liste, jusqu’à 20 km pour les coins perdus) ; un lieu sans panorama est remplacé par un autre.</li>'
  + '<li>H-GEO-3 : pas d’adversaire IA ; l’IA (position réelle plus un bruit gaussien) ne sert qu’au mode démo.</li>'
  + '<li>H-GEO-4 : le chrono est mesuré par l’interface ; expiration → action <code>timeout</code>.</li>'
  + '<li>H-GEO-5 : les épingles des autres sont masquées hors résultats.</li>'
  + '<li>H-GEO-6 : égalité départagée par l’ordre des épingles.</li>'
  + '<li>H-GEO-7 : jeu inspiré de GeoGuessr, sous son propre nom et avec ses propres visuels ; usage privé et familial.</li>'
  + '<li>H-GEO-8 : « Sans déplacement » retire les flèches, le clic pour avancer et les raccourcis clavier du panorama ; rotation et zoom restent permis.</li>'
  + '<li>H-GEO-9 : en salle, manches simultanées ; l’hôte compte absent (0 point, « déconnecté ») un invité déconnecté qui n’a pas encore planté son épingle, et la manche ne l’attend plus.</li>'
  + '<li>H-GEO-10 : « Chrono réduit » : après la première épingle d’un joueur présent, il reste au plus 15 s aux autres (même sans chrono) ; mesuré par chaque interface.</li>'
  + '<li>H-GEO-11 : tirage : pays distincts quand la liste le permet ; les 60 derniers lieux joués de la liste, mémorisés dans ce navigateur, sont tirés en dernier ; en salle, la mémoire de l’hôte fait foi.</li></ol>'
  + '<p class="geo-notice">Carte Google Maps (ou, sans clé, © OpenStreetMap contributors) ; panoramas Google Street View.</p>';
