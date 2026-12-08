// Écran Partie (GEO-02) : panorama Street View plein écran, carte de devinette (aperçu extensible), HUD (manche, chrono, scores),
// résultats de manche (lieu, devinettes, points, carte), fin (classement + carte récapitulative). Le DOM est construit une fois :
// le panorama et la carte survivent aux rendus, seuls les textes et les panneaux sont mis à jour.
// Chrono mesuré ici (H-GEO-4) : à son expiration l'UI envoie `timeout` pour le siège au trait.
// H-GEO-5 : pendant l'exploration d'un autre siège, le panorama est masqué par un panneau opaque.
import { esc } from '../../common/ui/svg.js';
import { createGuessMap } from './guess-map.js';
import { createPanorama, FATAL_ERRORS, isRequestError, loadGmaps, NO_LINKS, resolveKey, saveKey } from './panorama.js';

const SEAT_COLORS = ['#2c5aa0', '#c0392b', '#1e8449', '#8e44ad'];
const KEY_HELP = 'Créez une clé dans Google Cloud Console (API « Maps JavaScript API », restriction de référent https://silvin-lubecki.github.io/*), '
  + 'puis saisissez-la ici : elle reste dans ce navigateur (localStorage « geo:key ») et remplace celle du build.';

/** Historique des manches de la partie en cours, pour la carte récapitulative de l'écran Fin. */
let recap = [];
const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

const seatStyle = (seat) => `style="--seat-color:${SEAT_COLORS[seat % SEAT_COLORS.length]}"`;

function hud(view) {
  const scores = view.names.map((n, s) => `<span class="geo-score" ${seatStyle(s)}>${esc(n)} : ${view.scores[s]}</span>`).join('');
  const timer = view.phase === 'explore' && view.current === view.you && view.settings.timeout > 0
    ? ' · <span data-geo="left" aria-label="secondes restantes"></span> s' : '';
  return `<span data-geo="round">Manche ${view.round + 1} / ${view.totalRounds}</span>${timer} · ${scores}`;
}

function results(view) {
  const t = view.target;
  const rows = view.names.map((n, s) => {
    const g = view.guesses[s];
    const text = g ? `${view.distances[s]} km` : 'temps écoulé';
    return `<li ${seatStyle(s)}><span class="geo-dot" aria-hidden="true"></span>${esc(n)} : ${text} → <strong>${view.roundScores[s]}</strong> points</li>`;
  }).join('');
  const last = view.round + 1 >= view.totalRounds;
  const next = view.you === 0
    ? `<button type="button" class="btn" data-act="next">${last ? 'Voir le classement' : 'Manche suivante'}</button>`
    : `<p class="geo-wait">${esc(view.names[0])} lance la ${last ? 'fin' : 'manche suivante'}.</p>`;
  return `<h2 class="geo-target">C’était : <strong>${esc(t.label)}</strong> <small>(${esc(t.country)})</small></h2><ul class="geo-rows">${rows}</ul>${next}`;
}

function keyPanel() {
  return `<div class="geo-panel" data-geo="panel"><h2>Clé Google Maps manquante</h2><p>${esc(KEY_HELP)}</p>`
    + '<form class="geo-key" data-geo="key-form"><label>Clé API <input name="key" type="text" autocomplete="off" required placeholder="AIza…"></label>'
    + '<button type="submit" class="btn">Enregistrer</button></form>'
    + '<p class="hint">Sans clé, la partie reste jouable avec la carte : explorez moins, devinez quand même, ou déclarez forfait.</p></div>';
}

// Consigne affichée au-dessus de la carte pendant l'exploration du joueur uniquement (pas pendant le tour des autres, ni en résultats).
const HINT = 'Cliquez sur la carte pour placer votre devinette, puis validez.';
const HINT_PINNED = 'Devinette placée : « Valider ma devinette » en bas à gauche pour confirmer, ou cliquez ailleurs sur la carte pour la déplacer.';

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
const waitingPanel = (view) => `<div class="geo-panel" data-geo="panel"><h2>Au tour de ${esc(view.names[view.current])}</h2><p>Ne regardez pas pendant l’exploration des autres (H-GEO-5).</p></div>`;

export function mountGame(el, controller, ctx) {
  recap = [];
  el.innerHTML = '<div class="geo">'
    + '<div class="geo-pano" data-geo="pano" aria-label="Panorama Street View"></div>'
    + '<div class="geo-hud" data-geo="hud"></div>'
    + '<div class="geo-turn" data-geo="turn" aria-live="polite"></div>'
    + '<div class="geo-map-slot" data-geo="map-slot"><p class="geo-hint" data-geo="hint"></p><div class="geo-map-host" data-geo="map"></div></div>'
    + '<div class="geo-actions" data-geo="actions"></div>'
    + '<div class="geo-results" data-geo="results" hidden></div>'
    + '</div>';
  const q = (name) => el.querySelector(`[data-geo="${name}"]`);
  const panoEl = q('pano');
  const hudEl = q('hud');
  const turnEl = q('turn');
  const slot = q('map-slot');
  const hintEl = q('hint');
  const actions = q('actions');
  const resultsEl = q('results');

  let turnKey = null;
  let left = 0;
  let timer = null;
  let panoPosition = null; // position chargée dans le panorama
  let panoHandle = null;
  let panoRequest = 0;
  let panoState = 'idle'; // 'loading' | 'ready' | 'error' | 'missing'
  const clearTimer = () => { if (timer !== null) clearInterval(timer); timer = null; };

  const map = createGuessMap(q('map'), {
    onSelect: () => renderActions(controller.getView()),
  });

  const renderActions = (view) => {
    if (view.phase !== 'explore' || view.current !== view.you) { actions.innerHTML = ''; return; }
    const hasPin = map.pin !== null;
    hintEl.textContent = hasPin ? HINT_PINNED : HINT;
    actions.innerHTML = `<button type="button" class="btn" data-act="guess" ${hasPin ? '' : 'disabled'}>Valider ma devinette</button>`
      + '<button type="button" class="btn secondary" data-act="timeout" title="0 point">Je ne sais pas</button>'
      + '<button type="button" class="btn secondary" data-act="quit">Quitter</button>';
  };

  let panoNotice = '';
  let panoError = '';
  /** Erreur Google indépendante du lieu (REQUEST_DENIED, OVER_QUERY_LIMIT) : plus aucune requête n'est tentée. */
  let fatal = null;

  /** Contenu du panneau central selon l'état (H-GEO-5 : panorama masqué pendant l'exploration d'un autre siège). */
  const panelFor = (view) => {
    if (view.phase !== 'explore') return '';
    if (view.current !== view.you) return waitingPanel(view);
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

  /** Explore, siège au trait : montre le panorama du lieu (ou le panneau clé / chargement / erreur). */
  const showPanorama = async (view) => {
    if (view.phase !== 'explore' || view.current !== view.you || !view.target) return;
    const position = { lat: view.target.lat, lng: view.target.lng };
    if (panoPosition && panoPosition.lat === position.lat && panoPosition.lng === position.lng) { refreshTurn(view); return; }
    panoPosition = position;
    panoNotice = '';
    const key = resolveKey(storage());
    if (!key) { panoState = 'missing'; refreshTurn(view); return; }
    const request = ++panoRequest;
    panoState = 'loading';
    refreshTurn(view);
    if (fatal) { panoState = 'ready'; onPanoStatus(view, fatal.status, fatal, request); return; } // la clé ou le quota ne dépend pas du lieu : pas de nouvelle requête
    try {
      const maps = await loadGmaps(key);
      if (request !== panoRequest) return;
      panoState = 'ready';
      if (!panoHandle) panoHandle = createPanorama(panoEl, maps);
      panoHandle.setPosition(position, (status, detail) => onPanoStatus(view, status, detail, request));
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
      if (FATAL_ERRORS.includes(status)) fatal = { ...detail, status };
      panoNotice = panoErrorBanner(status, detail.message);
      refreshTurn(view);
      return;
    }
    // Sans panorama à cet endroit (lieu non couvert) : la devinette reste possible, sans image.
    const isolated = status === NO_LINKS;
    panoNotice = status === 'OK' ? ''
      : `<div class="geo-panel geo-warn" data-geo="panel" data-geo-status="${esc(status)}"><p role="status">${isolated ? 'Aucun panorama praticable ici' : 'Aucun panorama ici'} : devinez sans image ou déclarez forfait.</p></div>`;
    refreshTurn(view);
  };

  const render = (view) => {
    hudEl.innerHTML = hud(view);
    const mine = view.phase === 'explore' && view.current === view.you;
    const turn = `${view.phase}:${view.round}:${view.current}`;
    const newTurn = turn !== turnKey;
    if (view.phase === 'explore') {
      resultsEl.hidden = true;
      slot.hidden = !mine;
      hintEl.hidden = !mine;
      map.setEditable(mine);
      if (mine) {
        if (newTurn) { map.clearOverlays(); map.setPin(view.guesses[view.you] ?? null); }
        showPanorama(view);
      } else {
        panoRequest += 1; // un robot explore : le lieu reste masqué
        if (panoState === 'loading') { panoState = 'idle'; panoPosition = null; }
        refreshTurn(view);
      }
      renderActions(view);
    } else {
      // Résultats : lieu et devinettes sur la carte agrandie, lignes devinette → lieu.
      slot.hidden = false;
      hintEl.hidden = true;
      map.setEditable(false);
      map.showOverlays({
        markers: [{ ...view.target, kind: 'target', label: '★' }, ...view.guesses.map((g, s) => (g ? { ...g, kind: 'guess', label: String(s + 1), seat: s } : null)).filter(Boolean)],
        lines: view.guesses.map((g, s) => (g ? { from: g, to: view.target, color: SEAT_COLORS[s % SEAT_COLORS.length] } : null)).filter(Boolean),
      });
      resultsEl.innerHTML = results(view);
      resultsEl.hidden = false;
      actions.innerHTML = '<button type="button" class="btn secondary" data-act="quit">Quitter</button>';
      turnEl.innerHTML = '';
      recap[view.round] = { target: view.target, guesses: view.guesses.slice(), roundScores: view.roundScores.slice() };
    }
    if (newTurn) { turnKey = turn; arm(view); }
    else { const out = hudEl.querySelector('[data-geo="left"]'); if (out && view.settings.timeout > 0) out.textContent = String(left); }
  };

  // Chrono armé pour un tour donné ; silencieux pendant l'exploration des autres.
  const arm = (view) => {
    clearTimer();
    const mine = view.phase === 'explore' && view.current === view.you && view.settings.timeout > 0;
    if (!mine) return;
    left = view.settings.timeout;
    const tick = () => {
      const out = hudEl.querySelector('[data-geo="left"]');
      if (out) out.textContent = String(left);
      if (left === 0) { clearTimer(); turnKey = null; controller.act({ type: 'timeout' }); return; }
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
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'guess') {
      if (!map.pin) { ctx.toast('Placez votre devinette sur la carte.'); return; }
      controller.act({ type: 'guess', lat: map.pin.lat, lng: map.pin.lng });
    } else if (act === 'next' || act === 'timeout') controller.act({ type: act });
    else if (act === 'retry') { panoPosition = null; panoState = 'idle'; render(controller.getView()); }
    else if (act === 'quit') ctx.onQuit();
  };
  el.addEventListener('submit', onSubmit);
  el.addEventListener('click', onClick);
  const off = controller.onChange((view) => { render(view); if (view.phase === 'over') ctx.onEnd(view); });
  render(controller.getView());
  return {
    dispose() {
      clearTimer();
      off();
      panoRequest += 1;
      panoHandle?.destroy();
      panoHandle = null;
      map.destroy();
      el.removeEventListener('submit', onSubmit);
      el.removeEventListener('click', onClick);
      el.innerHTML = '';
    },
  };
}

export const renderEnd = (view) => {
  const rows = view.ranking.map((s, rank) => `<li ${seatStyle(s)}>${rank + 1}. ${esc(view.names[s])} : ${view.scores[s]} points</li>`).join('');
  const rounds = recap.map((r, i) => {
    if (!r) return '';
    const cells = r.guesses.map((g, s) => `<td ${seatStyle(s)}>${g ? `${r.roundScores[s]} pts` : 'forfait'}</td>`).join('');
    return `<tr><th>Manche ${i + 1}<br><small>${esc(r.target.label)} (${esc(r.target.country)})</small></th>${cells}</tr>`;
  }).join('');
  const head = view.names.map((n) => `<th>${esc(n)}</th>`).join('');
  // L'écran Fin est inséré par la coquille après ce retour : la carte récapitulative se monte au tour suivant.
  globalThis.setTimeout?.(() => mountRecap(), 0);
  return `<h2>Victoire de ${esc(view.names[view.ranking[0]])}</h2><ol class="geo-rows">${rows}</ol>`
    + `<div class="geo-recap" data-geo="recap"><div class="geo-map-host geo-recap-map" data-geo="recap-map"></div>`
    + (recap.length ? `<table class="geo-table"><thead><tr><th>Lieu</th>${head}</tr></thead><tbody>${rounds}</tbody></table>` : '') + '</div>';
};

/** Monte la carte récapitulative (tous les lieux, devinettes reliées) une fois l'écran Fin inséré dans le document. */
export function mountRecap(doc = globalThis.document) {
  const host = doc?.querySelector?.('[data-geo="recap-map"]');
  if (!host || !recap.length) return null;
  const target = recap.filter(Boolean);
  const map = createGuessMap(host);
  map.setEditable(false);
  map.showOverlays({
    markers: target.map((r, i) => ({ ...r.target, kind: 'target', label: String(i + 1) })),
    lines: target.flatMap((r, i) => r.guesses.map((g, s) => (g ? { from: g, to: r.target, color: SEAT_COLORS[s % SEAT_COLORS.length] } : null)).filter(Boolean)),
  });
  return map;
}

export const rulesHtml = () => '<h2>Règles</h2>'
  + '<p>Chaque manche vous dépose quelque part dans le monde, en panorama Street View. Explorez, puis placez votre devinette sur la carte : plus elle est proche du lieu, plus vous marquez de points (5000 au maximum). Le meilleur total après la dernière manche gagne.</p>'
  + '<ul><li>1 à 4 joueurs sur le même appareil ; en solo, les autres sièges sont des IA.</li>'
  + '<li>3, 5 ou 10 manches ; chrono optionnel par tour ; à son expiration, le tour vaut 0 point.</li>'
  + '<li>Points : 5000 × exp(−distance / 2000 km), arrondis ; 5000 si la devinette est à moins de 150 m.</li>'
  + '<li>Carte : la carte de devinette occupe le bas à droite de l’écran, avec sa consigne ; cliquez ou touchez pour placer le pin, glissez pour déplacer, + / − pour zoomer, « Agrandir » pour l’agrandir. Au clavier : flèches, +, −, Entrée.</li>'
  + '<li>Égalité au classement : départagée par l’ordre de devinette.</li>'
  + '<li>Clé Google Maps : fournie par l’hébergeur, ou saisie dans l’écran « clé manquante » (conservée dans ce navigateur).</li></ul>'
  + '<h3>Hypothèses</h3><ol>'
  + '<li>H-GEO-1 : barème 5000 × exp(−d / 2000 km), 5000 sous 150 m.</li>'
  + '<li>H-GEO-2 : lieux tirés d’un pool de plusieurs centaines de spots curés, sans tirage planétaire.</li>'
  + '<li>H-GEO-3 : les IA devinent la position réelle plus un bruit gaussien.</li>'
  + '<li>H-GEO-4 : le chrono est mesuré par l’interface ; expiration → action <code>timeout</code>.</li>'
  + '<li>H-GEO-5 : écran partagé, les devinettes des autres sont masquées hors résultats.</li>'
  + '<li>H-GEO-6 : égalité départagée par l’ordre de devinette.</li>'
  + '<li>H-GEO-7 : « GéoGuessr » est une marque ; usage privé assumé.</li></ol>'
  + '<p class="geo-notice">Clone non officiel de GéoGuessr, à usage privé et familial, sans aucune affiliation. Carte © OpenStreetMap contributors ; panoramas Google Street View.</p>';
