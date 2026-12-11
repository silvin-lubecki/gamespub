// GEO-02 : clé Google Maps et chargement dynamique de la Maps JavaScript API (panorama Street View).
// Priorité : override localStorage « geo:key » (saisi dans l'écran « clé manquante »), sinon clé injectée au build (js/config.js).
// Écart assumé : le script de Google est injecté sans SRI (son contenu varie), documenté dans le README.
import { GMAPS_KEY } from '../config.js';

export const KEY_STORAGE = 'geo:key';
const KEY_SHAPE = /^[A-Za-z0-9_-]{10,100}$/;

/** Clé utilisable ? (le marqueur `__GMAPS_KEY__` d'un build sans clé n'en est pas une). */
export const isValidKey = (key) => key !== '__GMAPS_KEY__' && KEY_SHAPE.test(key ?? '');

export function resolveKey(storage) {
  try {
    const saved = storage?.getItem(KEY_STORAGE);
    if (isValidKey(saved)) return saved;
  } catch { /* stockage refusé */ }
  return isValidKey(GMAPS_KEY) ? GMAPS_KEY : '';
}

export function saveKey(storage, key) {
  if (!storage) return false;
  try {
    if (isValidKey(key)) storage.setItem(KEY_STORAGE, key);
    else storage.removeItem(KEY_STORAGE);
    return true;
  } catch {
    return false;
  }
}

let loading = null; // Promise partagée : un seul chargement par page

/** Charge la Maps JavaScript API et résout `google.maps` ; rejette sur erreur réseau, clé refusée ou délai dépassé. */
export function loadGmaps(key, { doc = globalThis.document, win = globalThis.window, timeoutMs = 15000 } = {}) {
  if (win?.google?.maps?.StreetViewPanorama) return Promise.resolve(win.google.maps);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    if (!win || !doc) { reject(new Error('navigateur requis')); return; }
    win.__geoGmapsReady = () => {
      if (win.google?.maps?.StreetViewPanorama) resolve(win.google.maps);
      else reject(new Error('Maps JavaScript API indisponible (clé refusée ?)'));
    };
    const script = doc.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&language=fr&callback=__geoGmapsReady`;
    script.async = true;
    script.onerror = () => reject(new Error('Maps JavaScript API injoignable'));
    doc.head.append(script);
    win.setTimeout(() => reject(new Error('Maps JavaScript API : délai dépassé')), timeoutMs);
  }).catch((err) => { loading = null; throw err; });
  return loading;
}

/** Statuts où la requête elle-même a échoué (et non « pas de panorama à cet endroit »). */
export const REQUEST_ERRORS = ['INVALID_REQUEST', 'OVER_QUERY_LIMIT', 'REQUEST_DENIED', 'UNKNOWN_ERROR', 'NETWORK_ERROR'];
/** Erreurs qui ne dépendent pas du lieu : inutile d'interroger Google pour les lieux suivants. */
export const FATAL_ERRORS = ['OVER_QUERY_LIMIT', 'REQUEST_DENIED'];
export const isRequestError = (status) => REQUEST_ERRORS.includes(status);
/** Statuts Google qu'une réponse ou un rejet peut porter explicitement ; tout autre valeur n'est pas un verdict et donne lieu au repli. */
const KNOWN_STATUSES = [...REQUEST_ERRORS, 'ZERO_RESULTS', 'NOT_FOUND'];

/** Texte exact d'un rejet, pour le diagnostic : `code` (numérique) puis `message` (ou `String(err)`) ; le statut est déjà affiché à part. */
export function describeError(err) {
  if (typeof err === 'string') return '';
  const code = typeof err?.code === 'number' ? String(err.code) : '';
  const text = typeof err?.message === 'string' && err.message ? err.message : err instanceof Error ? String(err) : '';
  return [code, text].filter(Boolean).join(' — ');
}

/** Raison d'un échec de `getPanorama` (rejet, délai dépassé, ou réponse sans statut exploitable). */
export function failureFrom(err) {
  const code = typeof err === 'string' && REQUEST_ERRORS.includes(err) ? err : err?.status;
  return { status: REQUEST_ERRORS.includes(code) ? code : 'NETWORK_ERROR', message: describeError(err) };
}

/** Délai du contrôle `getPanorama` : au-delà, affichage direct du lieu (le panorama lui-même décide). */
export const CHECK_TIMEOUT_MS = 8000;

/** Interroge `StreetViewService.getPanorama` et résout sa réponse, ou rejette (statut Google de la forme à rappel, ou erreur reçue).
 * Forme à rappel documentée par Google (`getPanorama(request, (data, status) => …)`) ; la valeur de retour n'est utilisée que si le
 * service n'appelle pas le rappel et renvoie une promesse. Délai dépassé → rejet `CHECK_TIMEOUT` : jamais de blocage. */
export function fetchPanorama(maps, request, { timeoutMs = CHECK_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let finished = false;
    let timer = null;
    const end = (ok, value) => { if (finished) return; finished = true; clearTimeout(timer); (ok ? resolve : reject)(value); };
    timer = setTimeout(() => end(false, { message: `getPanorama : délai dépassé (${timeoutMs} ms)` }), timeoutMs);
    try {
      const Service = maps.StreetViewService;
      const service = typeof Service?.getPanorama === 'function' ? Service : new Service();
      const returned = service.getPanorama(request, (data, status) => {
        if (status === 'OK') end(true, data);
        else end(false, { status, message: typeof data?.error_message === 'string' ? data.error_message : '' });
      });
      if (typeof returned?.then === 'function') returned.then((data) => end(true, data), (err) => end(false, err));
    } catch (err) { end(false, err); }
  });
}

/** Rayons de recherche successifs (m) pour recaler un lieu sur le panorama extérieur le plus proche. */
export const SNAP_RADII = Object.freeze([50, 200]);
/** Statuts Google « aucun panorama dans ce rayon » : on élargit, puis on abandonne le lieu. */
const NO_PANORAMA = ['ZERO_RESULTS', 'NOT_FOUND'];

/** Sources du recalage : panoramas extérieurs **de Google** (`OUTDOOR` seul admet encore les photosphères d'utilisateurs). */
export const snapSources = (maps) => [maps.StreetViewSource.GOOGLE, maps.StreetViewSource.OUTDOOR];

/** Recale `location` sur le panorama Street View extérieur le plus proche : `getPanorama({ location, radius, sources: [GOOGLE,
 * OUTDOOR] })` pour chaque rayon de `radii` (50 m, puis 200 m). Résout `{ status: 'OK', pano, latLng }` (identifiant et position du panorama
 * trouvé), `{ status: 'ZERO_RESULTS' }` si aucun rayon ne donne de panorama (avertissement nommant le lieu), ou l'échec de la
 * requête elle-même `{ status, message }` (REQUEST_DENIED, réseau…), sans élargir. */
export async function snapToPanorama(maps, location, { label = '', radii = SNAP_RADII, timeoutMs = CHECK_TIMEOUT_MS, warn = console.warn } = {}) {
  const name = label || `${location.lat}, ${location.lng}`;
  const sources = snapSources(maps);
  for (const [i, radius] of radii.entries()) {
    let data;
    try {
      const reply = await fetchPanorama(maps, { location, radius, preference: maps.StreetViewPreference?.NEAREST, sources }, { timeoutMs });
      data = reply?.data ?? reply; // la forme promesse résout `{ data }`, le rappel la donnée elle-même
    } catch (err) {
      data = { status: err?.status ?? (typeof err?.code === 'string' ? err.code : undefined), message: describeError(err) };
      if (!KNOWN_STATUSES.includes(data.status)) return failureFrom(err);
    }
    const found = data?.location;
    if (found?.pano || found?.latLng) return { status: 'OK', pano: found.pano ?? null, latLng: found.latLng ?? null };
    if (data?.status && data.status !== 'OK' && !NO_PANORAMA.includes(data.status)) {
      return { status: KNOWN_STATUSES.includes(data.status) ? data.status : 'UNKNOWN_ERROR', message: data.message ?? '' };
    }
    const next = radii[i + 1];
    warn(next ? `[geoguessr] Aucun panorama Street View à moins de ${radius} m de « ${name} » : nouvel essai à ${next} m.`
      : `[geoguessr] Aucun panorama Street View à moins de ${radius} m de « ${name} » : lieu ignoré, passage au suivant.`);
  }
  return { status: 'ZERO_RESULTS' };
}

/** Options Google du déplacement : sans déplacement (H-GEO-8), ni flèches, ni clic pour avancer, ni raccourcis clavier (les flèches
 * haut / bas avancent) ; on peut toujours tourner (glisser) et zoomer. */
export const movementOptions = (noMove) => ({ linksControl: !noMove, clickToGo: !noMove, keyboardShortcuts: !noMove });

/** Panorama Street View dans `el` : `setPosition({lat, lng, label?, radii?, noMove?}, onStatus)`, `hide()`, `setPov`, `destroy()`.
 * Chaque lieu est recalé sur le panorama extérieur le plus proche (`snapToPanorama` : 50 m, puis 200 m), affiché par son
 * identifiant (`setPano`). Le panorama est masqué (`setVisible(false)`) dès qu'un lieu est demandé et n'est rendu visible qu'au
 * `setPano` (ou au repli `setPosition`) de ce lieu, puis de nouveau masqué si `status_changed` n'est pas `OK` : jamais l'image
 * du lieu précédent pendant le recalage, ni sans panorama. `onStatus(status, detail)` reçoit le statut du panorama
 * (`status_changed`), ou un statut Google :
 * `ZERO_RESULTS` (aucun panorama à 200 m : à l'appelant de passer au lieu suivant), `REQUEST_DENIED` / `OVER_QUERY_LIMIT` (rien
 * n'est affiché) ; `detail.message` porte le message d'erreur exact, s'il existe. Tout autre échec de la requête (réseau, erreur
 * inconnue, délai) n'est pas concluant : repli sur l'affichage direct du lieu, et `status_changed` décide. */
export function createPanorama(el, maps, { timeoutMs = CHECK_TIMEOUT_MS, warn } = {}) {
  const pano = new maps.StreetViewPanorama(el, {
    pov: { heading: Math.floor(Math.random() * 360), pitch: 0 },
    addressControl: false,
    fullscreenControl: false,
    zoomControl: false,
    mapTypeControl: false,
    linksControl: true,
    panControl: false, // la boussole Google tomberait sous la mini carte ; rotation au glisser et au clavier
    enableCloseButton: false,
    clickToGo: true,
    motionTracking: false,
    motionTrackingControl: false,
    showRoadLabels: false,
    visible: false,
  });
  // #104 : le panorama est créé une seule fois pour toute la partie ; sans zoom donné, Google part de son zoom par défaut, qu'on relit
  // ici pour y revenir à chaque lieu. Un `setPosition` / `setPano` conserve sinon le point de vue (rotation et zoom) du lieu précédent.
  const initialZoom = pano.getZoom?.() ?? 1;
  /** Affiche le lieu demandé, `setPano` (identifiant recalé) ou `setPosition` (latLng, repli), dans la même tâche que `setVisible(true)` :
   * le `status_changed` qui suit peut encore le masquer. */
  const show = (place) => {
    pano.setVisible(true);
    if (typeof place === 'string') pano.setPano(place); else pano.setPosition(place);
    refresh(); // panorama réaffiché après avoir été masqué (résultats) : taille relue
  };
  let onStatus = null;
  let request = 0;
  let checkFailure = ''; // message d'une requête non concluante, joint au bandeau si le panorama lui-même échoue ensuite
  // Le rendu Google ne suit pas toujours un changement de taille d'affichage (zoom au pincement, plein écran, autre écran) : le
  // panorama reste projeté pour l'ancienne taille (image en « dôme ») jusqu'à la prochaine interaction. On le force à se redessiner.
  const win = el.ownerDocument?.defaultView;
  let refreshTimer = null;
  const refresh = () => {
    win?.clearTimeout(refreshTimer);
    refreshTimer = win?.setTimeout(() => {
      maps.event?.trigger?.(pano, 'resize');
      const pov = pano.getPov?.();
      if (pov) pano.setPov({ ...pov });
    }, 120);
  };
  const resizeObserver = typeof win?.ResizeObserver === 'function' ? new win.ResizeObserver(refresh) : null;
  resizeObserver?.observe(el);
  win?.visualViewport?.addEventListener('resize', refresh);
  const listener = maps.event?.addListener(pano, 'status_changed', () => {
    const status = pano.getStatus?.() ?? 'OK';
    if (status !== 'OK') pano.setVisible(false); // le lieu lui-même n'a pas de panorama (repli) : rien à montrer
    onStatus?.(status, { message: isRequestError(status) ? checkFailure : '' });
  });
  return {
    setPosition(next, notify) {
      onStatus = notify ?? null;
      const current = ++request;
      checkFailure = '';
      pano.setVisible(false); // plus rien du lieu précédent pendant le recalage
      // Nouveau lieu (donc nouvelle manche) : zoom de départ rétabli, orientation remise comme au premier lieu (#104).
      pano.setZoom?.(initialZoom);
      pano.setPov?.({ heading: Math.floor(Math.random() * 360), pitch: 0 });
      pano.setOptions?.(movementOptions(Boolean(next.noMove)));
      const location = { lat: next.lat, lng: next.lng };
      snapToPanorama(maps, location, { label: next.label, radii: next.radii ?? SNAP_RADII, timeoutMs, warn }).then((snap) => {
        if (current !== request) return; // un autre lieu a été demandé entre-temps
        if (snap.status === 'OK') show(snap.pano || snap.latLng);
        else if (isRequestError(snap.status) && !FATAL_ERRORS.includes(snap.status)) {
          checkFailure = snap.message ?? '';
          show(location); // requête non concluante : le panorama décide
        } else onStatus?.(snap.status, { message: snap.message ?? '' }); // aucun panorama, clé refusée, quota : reste masqué
      });
    },
    /** Masque le panorama sans nouvelle requête (lieu suivant après une erreur fatale) ; toute réponse en cours est ignorée. */
    hide() { request += 1; pano.setVisible(false); },
    setPov(pov) { pano.setPov(pov); },
    destroy() {
      request += 1;
      onStatus = null;
      win?.clearTimeout(refreshTimer);
      resizeObserver?.disconnect();
      win?.visualViewport?.removeEventListener('resize', refresh);
      maps.event?.removeListener?.(listener);
      pano.unbindAll?.();
      el.innerHTML = '';
    },
  };
}
