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

/** Verdict d'une réponse de `StreetViewService.getPanorama` : `OK` (praticable), `NO_LINKS` (photosphère isolée), sinon le statut Google. */
export const NO_LINKS = 'NO_LINKS';
export function classifyPanorama(data) {
  if (data?.status && data.status !== 'OK') return data.status;
  if (!data?.location) return 'ZERO_RESULTS';
  return Array.isArray(data.links) && data.links.length > 0 ? 'OK' : NO_LINKS;
}

/** Panorama Street View dans `el` : `setPosition({lat,lng}, onStatus)`, `setPov`, `destroy()`.
 * Avant d'afficher un lieu, `StreetViewService.getPanorama` (source OUTDOOR, le plus proche) trouve le panorama extérieur le plus
 * proche ; un panorama sans aucun lien (photosphère contribuée, intérieur d'atelier…) est refusé (`NO_LINKS`) au lieu d'être affiché.
 * `onStatus(status)` reçoit `OK` une fois la position posée, `NO_LINKS`, ou le statut Google (`ZERO_RESULTS`…). */
export function createPanorama(el, maps) {
  const pano = new maps.StreetViewPanorama(el, {
    pov: { heading: Math.floor(Math.random() * 360), pitch: 0 },
    addressControl: false,
    fullscreenControl: false,
    zoomControl: false,
    mapTypeControl: false,
    linksControl: true,
    panControl: true,
    enableCloseButton: false,
    clickToGo: true,
    motionTracking: false,
    motionTrackingControl: false,
    showRoadLabels: false,
    source: maps.StreetViewSource?.OUTDOOR,
  });
  let onStatus = null;
  let request = 0;
  const listener = maps.event?.addListener(pano, 'status_changed', () => onStatus?.(pano.getStatus?.() ?? 'OK'));
  return {
    setPosition(next, notify) {
      onStatus = notify ?? null;
      const current = ++request;
      const settle = (data) => {
        if (current !== request) return; // un autre lieu a été demandé entre-temps
        const status = classifyPanorama(data);
        if (status === 'OK') pano.setPosition({ lat: data.location.lat, lng: data.location.lng }); // status_changed suit
        else onStatus?.(status);
      };
      const location = { lat: next.lat, lng: next.lng };
      Promise.resolve()
        .then(() => maps.StreetViewService.getPanorama({ location, preference: maps.StreetViewPreference?.NEAREST, source: maps.StreetViewSource?.OUTDOOR }))
        .then(settle, () => settle({ status: 'UNKNOWN_ERROR' })); // réseau, quota… : traité comme « aucun panorama »
    },
    setPov(pov) { pano.setPov(pov); },
    destroy() { request += 1; onStatus = null; maps.event?.removeListener?.(listener); pano.unbindAll?.(); el.innerHTML = ''; },
  };
}
