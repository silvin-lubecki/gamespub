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

/** Panorama Street View dans `el` : `setPosition({lat,lng})`, `setPov`, `destroy()` ; signale les lieux sans panorama. */
export function createPanorama(el, maps, { position, onStatus } = {}) {
  const pano = new maps.StreetViewPanorama(el, {
    position,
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
  const listener = maps.event?.addListener(pano, 'status_changed', () => onStatus?.(pano.getStatus?.() ?? 'OK'));
  return {
    setPosition(next) { pano.setPosition(next); },
    setPov(pov) { pano.setPov(pov); },
    destroy() { maps.event?.removeListener?.(listener); pano.unbindAll?.(); el.innerHTML = ''; },
  };
}
