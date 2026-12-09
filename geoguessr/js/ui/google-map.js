// GEO-02 : carte de devinette sur fond Google (`google.maps.Map`), même API que la carte OSM maison (js/ui/guess-map.js).
// Contrôles Google masqués : zoom + / −, clavier (flèches, + / −, Entrée) et marqueurs sont les nôtres (js/ui/map-markers.js),
// posés dans un `OverlayView`. Lignes devinette → lieu : polylignes géodésiques en pointillés.
// Le calque `.geo-map-layer` compense la mise à l'échelle de la scène (comme `.geo-pano`) : Google dessine à la résolution de l'écran,
// et ses coordonnées d'évènements ne subissent aucune transformation.
import { anchorOf, anchorTransform, markerHtml, pinHtml, zoomControlsHtml } from './map-markers.js';

const MAP_ZOOM = { min: 1, max: 18, single: 12 };
// Ni lieux d'intérêt ni transports : on ne trahit pas un monument par son nom (H-GEO-5), et la carte reste lisible.
const STYLES = [
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];
const ARIA = 'Carte de devinette. Flèches : déplacer la carte. Plus et moins : zoom. Entrée : placer la devinette au centre.';

/** Vrai si la Maps JavaScript API chargée permet une carte (l'API factice des e2e n'a que le panorama : repli OSM). */
export const supportsGoogleMap = (maps) => typeof maps?.Map === 'function' && typeof maps?.OverlayView === 'function';

export function createGoogleMap(container, maps, { camera = { lat: 20, lng: 10, zoom: 1 }, onSelect, seatColor = () => '#7950f2' } = {}) {
  const doc = container.ownerDocument;
  let pin = null;
  let editable = true;
  let lines = [];

  container.classList.add('geo-map', 'geo-map-google');
  container.tabIndex = 0;
  container.setAttribute('role', 'application');
  container.setAttribute('aria-label', ARIA);
  container.innerHTML = '<div class="geo-map-layer" data-geo="map-layer"></div>' + zoomControlsHtml();
  const layer = container.querySelector('[data-geo="map-layer"]');
  const map = new maps.Map(layer, {
    center: { lat: camera.lat, lng: camera.lng },
    zoom: camera.zoom,
    minZoom: MAP_ZOOM.min,
    maxZoom: MAP_ZOOM.max,
    disableDefaultUI: true,
    keyboardShortcuts: false,
    clickableIcons: false,
    gestureHandling: 'greedy',
    draggableCursor: 'crosshair',
    draggingCursor: 'grabbing',
    backgroundColor: '#aadaff',
    styles: STYLES,
  });

  // Marqueurs HTML : un nœud par point, positionné à chaque `draw` (zoom, pan, redimensionnement).
  const root = doc.createElement('div');
  root.className = 'geo-gmap-overlay';
  const pinEl = doc.createElement('div');
  pinEl.className = 'geo-map-pin';
  pinEl.dataset.geo = 'pin';
  pinEl.dataset.anchor = 'bottom';
  pinEl.hidden = true;
  pinEl.innerHTML = pinHtml();
  const markersEl = doc.createElement('div');
  markersEl.className = 'geo-map-markers';
  root.append(markersEl, pinEl);

  class HtmlOverlay extends maps.OverlayView {
    onAdd() { this.getPanes().overlayLayer.append(root); }
    draw() {
      const projection = this.getProjection();
      if (!projection) return;
      for (const node of [pinEl, ...markersEl.children]) {
        if (node.dataset.lat === undefined) continue;
        const p = projection.fromLatLngToDivPixel(new maps.LatLng(Number(node.dataset.lat), Number(node.dataset.lng)));
        node.style.transform = anchorTransform(p.x, p.y, node.dataset.anchor);
      }
    }
    onRemove() { root.remove(); }
  }
  const overlay = new HtmlOverlay();
  overlay.setMap(map);
  const redraw = () => overlay.draw();

  const setPin = (latLng) => {
    pin = latLng ? { lat: latLng.lat, lng: latLng.lng } : null;
    pinEl.hidden = !pin;
    if (pin) { pinEl.dataset.lat = String(pin.lat); pinEl.dataset.lng = String(pin.lng); }
    redraw();
    if (latLng) onSelect?.(pin);
  };
  const center = () => { const c = map.getCenter(); return { lat: c.lat(), lng: c.lng() }; };
  const zoomBy = (delta) => map.setZoom(Math.max(MAP_ZOOM.min, Math.min(MAP_ZOOM.max, (map.getZoom() ?? 1) + delta)));

  const listeners = [map.addListener('click', (e) => {
    if (!editable || !e.latLng) return;
    setPin({ lat: e.latLng.lat(), lng: e.latLng.lng() });
  })];
  const onKey = (e) => {
    if (e.target.closest('button')) return;
    const step = 80;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) { e.preventDefault(); map.panBy(...moves[e.key]); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(-1); }
    else if ((e.key === 'Enter' || e.key === ' ') && editable) { e.preventDefault(); setPin(center()); }
  };
  const onClick = (e) => {
    const act = e.target.closest('[data-geo]')?.dataset.geo;
    if (act === 'zoom-in') zoomBy(1);
    else if (act === 'zoom-out') zoomBy(-1);
  };
  container.addEventListener('keydown', onKey);
  container.addEventListener('click', onClick);

  const clearLines = () => { for (const l of lines) l.setMap(null); lines = []; };
  const dashed = (color) => [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: color, strokeWeight: 3, scale: 2.5 }, offset: '0', repeat: '11px' }];

  return {
    kind: 'google',
    get pin() { return pin; },
    setPin,
    setPinColor(color) { pinEl.style.setProperty('--seat-color', color); },
    setEditable(value) {
      editable = value;
      container.classList.toggle('read-only', !value);
      map.setOptions({ draggableCursor: value ? 'crosshair' : 'grab' });
    },
    setView(next) { map.setCenter({ lat: next.lat, lng: next.lng }); map.setZoom(next.zoom); },
    /** Résultats : marqueurs (lieu, devinettes) et lignes devinette → lieu, vue ajustée sur l'ensemble. */
    showOverlays({ markers = [], lines: segments = [], fit = true, padding = null } = {}) {
      markersEl.innerHTML = markers.map((m) => markerHtml(m, seatColor)).join('');
      markers.forEach((m, i) => {
        const node = markersEl.children[i];
        node.dataset.lat = String(m.lat);
        node.dataset.lng = String(m.lng);
        node.dataset.anchor = anchorOf(m);
      });
      clearLines();
      lines = segments.map((s) => new maps.Polyline({
        map, path: [s.from, s.to], geodesic: true, clickable: false, strokeOpacity: 0, icons: dashed(s.color ?? '#3b1f8c'),
      }));
      if (fit && markers.length === 1) { map.setCenter({ lat: markers[0].lat, lng: markers[0].lng }); map.setZoom(MAP_ZOOM.single); }
      else if (fit && markers.length) {
        const bounds = new maps.LatLngBounds();
        for (const m of markers) bounds.extend({ lat: m.lat, lng: m.lng });
        // Marges en px de la carte, converties en px du calque (agrandi de --scale, voir l'en-tête).
        const ratio = layer.clientWidth / Math.max(1, container.clientWidth) || 1;
        const pad = (v) => Math.round((40 + (v ?? 0)) * ratio);
        map.fitBounds(bounds, { top: pad(padding?.top), right: pad(padding?.right), bottom: pad(padding?.bottom), left: pad(padding?.left) });
      }
      redraw();
    },
    clearOverlays() { markersEl.innerHTML = ''; clearLines(); redraw(); },
    destroy() {
      clearLines();
      for (const l of listeners) l.remove?.();
      overlay.setMap(null);
      maps.event?.clearInstanceListeners?.(map);
      container.removeEventListener('keydown', onKey);
      container.removeEventListener('click', onClick);
      container.innerHTML = '';
      container.removeAttribute('role');
      container.removeAttribute('aria-label');
      container.classList.remove('geo-map', 'geo-map-google', 'read-only');
    },
  };
}
