// GEO-02 : carte de devinette. Fond Google (`google.maps.Map`, js/ui/google-map.js) quand la Maps JavaScript API est chargée, sinon
// carte « slippy » maison (tuiles OpenStreetMap, zoom 1–12, pan, pin) : même API, mêmes marqueurs (js/ui/map-markers.js).
// Taille (réduite / agrandie) et bouton « Valider » : `.geo-map-slot` côté écran Partie (js/ui/map-toggle.js).
// OSM : attribution « © OpenStreetMap contributors » toujours visible. Clavier : flèches = pan, + / − = zoom, Entrée = pin au centre.
import { clampZoom, clampLat, fitCamera, fromViewport, linePoints, osmTileUrl, tiles, toViewport, worldSize } from './map-math.js';
import { anchorOf, anchorTransform, markerHtml, pinHtml, zoomControlsHtml } from './map-markers.js';
import { createGoogleMap, supportsGoogleMap } from './google-map.js';

export const initialCamera = () => ({ lat: 20, lng: 10, zoom: 1 });
export const defaultSeatColor = () => '#7950f2';

/** Fond Google si `maps` le permet (Maps JavaScript API chargée, avec `Map` et `OverlayView`), sinon tuiles OSM. */
export function createGuessMap(container, options = {}) {
  return supportsGoogleMap(options.maps) ? createGoogleMap(container, options.maps, options) : createOsmMap(container, options);
}

export function createOsmMap(container, { camera = initialCamera(), onSelect, tileUrl = osmTileUrl, seatColor = defaultSeatColor } = {}) {
  const doc = container.ownerDocument;
  let cam = { ...camera };
  let pin = null;
  let overlays = { markers: [], lines: [] };
  let editable = true;
  let w = 0;
  let h = 0;

  container.classList.add('geo-map');
  container.tabIndex = 0;
  container.setAttribute('role', 'application');
  container.setAttribute('aria-label', 'Carte. Flèches : déplacer la carte. Plus et moins : zoom. Entrée : planter l’épingle au centre.');
  container.innerHTML = '<div class="geo-map-tiles" aria-hidden="true"></div><canvas class="geo-map-lines" aria-hidden="true"></canvas>'
    + '<div class="geo-map-markers"></div>'
    + `<div class="geo-map-pin" data-geo="pin" hidden>${pinHtml()}</div>`
    + zoomControlsHtml()
    + '<div class="geo-map-error" data-geo="map-error" role="alert" hidden></div>'
    + '<a class="geo-map-attrib" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';
  const tilesEl = container.querySelector('.geo-map-tiles');
  const canvas = container.querySelector('.geo-map-lines');
  const markersEl = container.querySelector('.geo-map-markers');
  const pinEl = container.querySelector('[data-geo="pin"]');
  const errorEl = container.querySelector('[data-geo="map-error"]');
  const ctx2d = canvas.getContext('2d');

  // État de chargement des tuiles en vue (clé → 'ok' | 'error'). Une tuile en échec n'est pas retentée tant qu'elle reste en vue ;
  // si aucune tuile en vue n'a chargé, un message explicite remplace le fond muet (la carte reste utilisable).
  const tileStates = new Map();
  const TILE_ERROR = 'Fond de carte indisponible : aucune tuile n’a pu être chargée (hors ligne ou réseau bloqué). '
    + 'Vous pouvez quand même planter votre épingle sur le fond uni.';
  const refreshTileError = () => {
    const states = [...tileStates.values()];
    errorEl.textContent = TILE_ERROR;
    errorEl.hidden = !(states.includes('error') && !states.includes('ok'));
  };
  const renderTiles = () => {
    if (!w || !h) return;
    const wanted = tiles(cam, w, h);
    const keepSlots = new Set(wanted.map((t) => t.slot));
    const keepKeys = new Set(wanted.map((t) => t.key));
    for (const img of [...tilesEl.children]) if (!keepSlots.has(img.dataset.slot)) img.remove();
    for (const key of [...tileStates.keys()]) if (!keepKeys.has(key)) tileStates.delete(key);
    for (const t of wanted) {
      let img = tilesEl.querySelector(`[data-slot="${t.slot}"]`);
      if (!img) {
        img = doc.createElement('img');
        img.dataset.slot = t.slot;
        img.dataset.key = t.key;
        img.alt = '';
        img.draggable = false;
        img.onload = () => { tileStates.set(t.key, 'ok'); refreshTileError(); };
        img.onerror = () => { img.remove(); tileStates.set(t.key, 'error'); refreshTileError(); }; // hors ligne : tuile absente, carte toujours utilisable
        img.src = tileUrl(t, cam.zoom);
        tilesEl.append(img);
      }
      img.style.transform = `translate(${t.px}px, ${t.py}px)`;
    }
  };
  const renderOverlays = () => {
    if (!w || !h) return;
    canvas.width = w;
    canvas.height = h;
    ctx2d.clearRect(0, 0, w, h);
    ctx2d.lineWidth = 2.5;
    ctx2d.setLineDash([6, 5]);
    for (const line of overlays.lines) {
      const pts = linePoints(line.from, line.to);
      ctx2d.strokeStyle = line.color ?? '#3b1f8c';
      ctx2d.beginPath();
      let prev = null;
      for (const p of pts) {
        const v = toViewport(p.lat, p.lng, cam, w, h);
        if (prev && Math.abs(v.x - prev.x) > w / 2) ctx2d.moveTo(v.x, v.y); else if (prev) ctx2d.lineTo(v.x, v.y); else ctx2d.moveTo(v.x, v.y);
        prev = v;
      }
      ctx2d.stroke();
    }
    markersEl.innerHTML = overlays.markers.map((m) => markerHtml(m, seatColor)).join('');
    overlays.markers.forEach((m, i) => place(markersEl.children[i], m.lat, m.lng, anchorOf(m)));
  };
  const place = (node, lat, lng, anchor = 'bottom') => {
    const v = toViewport(lat, lng, cam, w, h);
    const size = worldSize(cam.zoom);
    const wrappedX = ((v.x % size) + size) % size;
    node.style.transform = anchorTransform(wrappedX, v.y, anchor);
    node.style.display = v.y < -20 || v.y > h + 20 ? 'none' : '';
  };
  const renderPin = () => {
    if (!pin) { pinEl.hidden = true; return; }
    pinEl.hidden = false;
    place(pinEl, pin.lat, pin.lng);
  };
  const render = () => { renderTiles(); renderOverlays(); renderPin(); };

  // Taille en px CSS (clientWidth), pas getBoundingClientRect : la scène est mise à l'échelle (transform: scale), et tuiles, pin
  // et marqueurs sont placés dans le repère non transformé de la carte. Les évènements pointeur convertissent via w / rect.width.
  const measure = () => {
    w = Math.max(1, container.clientWidth);
    h = Math.max(1, container.clientHeight);
  };
  const resize = () => { measure(); render(); };
  const observer = typeof doc.defaultView?.ResizeObserver === 'function' ? new doc.defaultView.ResizeObserver(resize) : null;
  observer?.observe(container);
  measure();

  const panBy = (dx, dy) => {
    const size = worldSize(cam.zoom);
    const center = fromViewport(w / 2, h / 2, cam, w, h);
    const c = toViewport(center.lat, center.lng, cam, w, h);
    const next = fromViewport(c.x + dx, c.y + dy, cam, w, h);
    cam = { lat: clampLat(next.lat), lng: next.lng, zoom: cam.zoom };
    render();
  };
  const zoomBy = (delta, focus = { x: w / 2, y: h / 2 }) => {
    const zoom = clampZoom(cam.zoom + delta);
    if (zoom === cam.zoom) return;
    const before = fromViewport(focus.x, focus.y, cam, w, h);
    cam = { lat: cam.lat, lng: cam.lng, zoom };
    const after = fromViewport(focus.x, focus.y, cam, w, h);
    cam = { lat: clampLat(cam.lat + before.lat - after.lat), lng: cam.lng + before.lng - after.lng, zoom };
    render();
  };
  const setPin = (latLng) => {
    pin = latLng ? { lat: clampLat(latLng.lat), lng: latLng.lng } : null;
    renderPin();
    if (latLng) onSelect?.(pin);
  };

  // Souris et tactile : drag = pan ; relâchement sans déplacement = pin.
  let drag = null;
  container.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, a')) return;
    drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
    container.setPointerCapture?.(e.pointerId);
  });
  container.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    panBy(-dx, -dy);
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  container.addEventListener('pointerup', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const wasDrag = drag.moved;
    drag = null;
    if (wasDrag || !editable) return;
    const rect = container.getBoundingClientRect();
    const scale = rect.width ? w / rect.width : 1;
    const local = { x: (e.clientX - rect.left) * scale, y: (e.clientY - rect.top) * scale };
    if (local.x < 0 || local.y < 0 || local.x > w || local.y > h) return;
    setPin(fromViewport(local.x, local.y, cam, w, h));
  });
  container.addEventListener('pointercancel', () => { drag = null; });
  container.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = container.getBoundingClientRect();
    const scale = rect.width ? w / rect.width : 1;
    zoomBy(e.deltaY < 0 ? 1 : -1, { x: (e.clientX - rect.left) * scale, y: (e.clientY - rect.top) * scale });
  }, { passive: false });
  container.addEventListener('keydown', (e) => {
    const step = 60;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) { e.preventDefault(); panBy(...moves[e.key]); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(-1); }
    else if (e.key === 'Enter' || e.key === ' ') {
      if (!editable) return;
      e.preventDefault();
      setPin(fromViewport(w / 2, h / 2, cam, w, h));
    }
  });
  container.addEventListener('click', (e) => {
    const act = e.target.closest('[data-geo]')?.dataset.geo;
    if (act === 'zoom-in') zoomBy(1);
    else if (act === 'zoom-out') zoomBy(-1);
  });

  render();
  return {
    kind: 'osm',
    get pin() { return pin; },
    /** Couleur du pin (siège au trait). */
    setPinColor(color) { pinEl.style.setProperty('--seat-color', color); },
    setPin,
    setEditable(value) { editable = value; container.classList.toggle('read-only', !value); },
    setView(next) {
      cam = { lat: clampLat(next.lat), lng: next.lng, zoom: clampZoom(next.zoom) };
      render();
    },
    /** Résultats : marqueurs (lieu, devinettes) et lignes devinette → lieu, caméra ajustée. */
    /** `padding` (px de la carte) : zones couvertes par l'interface (cartes, barre), laissées hors de l'ajustement. */
    showOverlays({ markers = [], lines = [], fit = true, padding = null } = {}) {
      overlays = { markers, lines };
      if (fit && markers.length) {
        measure();
        const p = { top: 0, right: 0, bottom: 0, left: 0, ...padding };
        const iw = Math.max(64, w - p.left - p.right);
        const ih = Math.max(64, h - p.top - p.bottom);
        const inner = fitCamera(markers, iw, ih);
        // Centre de la zone libre décalé de ((left − right) / 2, (top − bottom) / 2) : la caméra recule d'autant.
        const c = fromViewport(w / 2 - (p.left - p.right) / 2, h / 2 - (p.top - p.bottom) / 2, inner, w, h);
        cam = { lat: clampLat(c.lat), lng: c.lng, zoom: inner.zoom };
      }
      render();
    },
    clearOverlays() { overlays = { markers: [], lines: [] }; render(); },
    destroy() {
      observer?.disconnect();
      container.innerHTML = '';
      container.removeAttribute('role');
      container.removeAttribute('aria-label');
      container.classList.remove('geo-map', 'read-only');
      tileStates.clear();
    },
  };
}
