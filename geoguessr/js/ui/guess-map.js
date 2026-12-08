// GEO-02 : carte de devinette « slippy » maison (tuiles OpenStreetMap, zoom 1–12, pan, pin). Taille et consigne : `.geo-map-slot` côté écran Partie.
// Attribution « © OpenStreetMap contributors » toujours visible. Clavier : flèches = pan, + / − = zoom, Entrée = pin au centre.
import { clampZoom, clampLat, fitCamera, fromViewport, linePoints, osmTileUrl, tiles, toViewport, worldSize } from './map-math.js';

const PIN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a6 6 0 0 0-6 6c0 4.5 6 12 6 12s6-7.5 6-12a6 6 0 0 0-6-6zm0 8.5A2.5 2.5 0 1 1 12 5.5a2.5 2.5 0 0 1 0 5z"/></svg>';

const initialCamera = () => ({ lat: 20, lng: 10, zoom: 1 });

export function createGuessMap(container, { camera = initialCamera(), onSelect, tileUrl = osmTileUrl } = {}) {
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
  container.setAttribute('aria-label', 'Carte de devinette. Flèches : déplacer la carte. Plus et moins : zoom. Entrée : placer la devinette au centre.');
  container.innerHTML = '<div class="geo-map-tiles" aria-hidden="true"></div><canvas class="geo-map-lines" aria-hidden="true"></canvas>'
    + '<div class="geo-map-markers"></div>'
    + `<div class="geo-map-pin" data-geo="pin" hidden>${PIN_SVG}</div>`
    + '<div class="geo-map-ctl"><button type="button" data-geo="zoom-out" aria-label="Zoom arrière">−</button>'
    + '<button type="button" data-geo="zoom-in" aria-label="Zoom avant">+</button>'
    + '<button type="button" class="geo-map-expand" data-geo="expand" aria-pressed="false" aria-label="Agrandir la carte">Agrandir</button></div>'
    + '<div class="geo-map-error" data-geo="map-error" role="alert" hidden></div>'
    + '<a class="geo-map-attrib" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';
  const tilesEl = container.querySelector('.geo-map-tiles');
  const canvas = container.querySelector('.geo-map-lines');
  const markersEl = container.querySelector('.geo-map-markers');
  const pinEl = container.querySelector('[data-geo="pin"]');
  const expandBtn = container.querySelector('[data-geo="expand"]');
  const errorEl = container.querySelector('[data-geo="map-error"]');
  const ctx2d = canvas.getContext('2d');

  // État de chargement des tuiles en vue (clé → 'ok' | 'error'). Une tuile en échec n'est pas retentée tant qu'elle reste en vue ;
  // si aucune tuile en vue n'a chargé, un message explicite remplace le fond muet (la carte reste utilisable).
  const tileStates = new Map();
  const TILE_ERROR = 'Fond de carte indisponible : aucune tuile n’a pu être chargée (hors ligne ou réseau bloqué). '
    + 'Vous pouvez quand même placer votre devinette sur le fond uni.';
  const refreshTileError = () => {
    const states = [...tileStates.values()];
    errorEl.textContent = TILE_ERROR;
    errorEl.hidden = !(states.includes('error') && !states.includes('ok'));
  };
  const renderTiles = () => {
    if (!w || !h) return;
    const wanted = tiles(cam, w, h);
    const keep = new Set(wanted.map((t) => t.key));
    for (const img of [...tilesEl.children]) if (!keep.has(img.dataset.key)) img.remove();
    for (const key of [...tileStates.keys()]) if (!keep.has(key)) tileStates.delete(key);
    for (const t of wanted) {
      let img = tilesEl.querySelector(`[data-key="${t.key}"]`);
      if (!img) {
        img = doc.createElement('img');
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
    ctx2d.lineWidth = 2;
    for (const line of overlays.lines) {
      const pts = linePoints(line.from, line.to);
      ctx2d.strokeStyle = line.color ?? '#1f2328';
      ctx2d.beginPath();
      let prev = null;
      for (const p of pts) {
        const v = toViewport(p.lat, p.lng, cam, w, h);
        if (prev && Math.abs(v.x - prev.x) > w / 2) ctx2d.moveTo(v.x, v.y); else if (prev) ctx2d.lineTo(v.x, v.y); else ctx2d.moveTo(v.x, v.y);
        prev = v;
      }
      ctx2d.stroke();
    }
    markersEl.innerHTML = overlays.markers.map((m, i) => `<div class="geo-map-marker ${m.kind}" style="--seat:${m.seat ?? 0}" data-geo="marker"><span>${m.label ?? ''}</span></div>`).join('');
    overlays.markers.forEach((m, i) => place(markersEl.children[i], m.lat, m.lng, m.kind === 'target' ? 12 : 14));
  };
  const place = (node, lat, lng) => {
    const v = toViewport(lat, lng, cam, w, h);
    const size = worldSize(cam.zoom);
    const wrappedX = ((v.x % size) + size) % size;
    node.style.transform = `translate(${wrappedX}px, ${v.y}px) translate(-50%, -100%)`;
    node.style.display = v.y < -20 || v.y > h + 20 ? 'none' : '';
  };
  const renderPin = () => {
    if (!pin) { pinEl.hidden = true; return; }
    pinEl.hidden = false;
    place(pinEl, pin.lat, pin.lng, 0);
  };
  const render = () => { renderTiles(); renderOverlays(); renderPin(); };

  const measure = () => {
    const rect = container.getBoundingClientRect();
    w = Math.max(1, Math.round(rect.width));
    h = Math.max(1, Math.round(rect.height));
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
  const toggleExpand = () => {
    const on = !container.classList.contains('expanded');
    container.classList.toggle('expanded', on);
    expandBtn.textContent = on ? 'Réduire' : 'Agrandir';
    expandBtn.setAttribute('aria-pressed', String(on));
    expandBtn.setAttribute('aria-label', on ? 'Réduire la carte' : 'Agrandir la carte');
    container.closest('[data-geo="map-slot"]')?.classList.toggle('expanded', on);
    resize();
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
    else if (act === 'expand') toggleExpand();
  });

  render();
  return {
    get pin() { return pin; },
    setPin,
    setEditable(value) { editable = value; container.classList.toggle('read-only', !value); },
    setView(next) {
      cam = { lat: clampLat(next.lat), lng: next.lng, zoom: clampZoom(next.zoom) };
      render();
    },
    /** Résultats : marqueurs (lieu, devinettes) et lignes devinette → lieu, caméra ajustée. */
    showOverlays({ markers = [], lines = [], fit = true } = {}) {
      overlays = { markers, lines };
      if (fit && markers.length) { measure(); cam = fitCamera(markers, w, h); }
      render();
    },
    clearOverlays() { overlays = { markers: [], lines: [] }; render(); },
    destroy() {
      observer?.disconnect();
      container.innerHTML = '';
      container.removeAttribute('role');
      container.removeAttribute('aria-label');
      container.classList.remove('geo-map', 'read-only', 'expanded');
      tileStates.clear();
    },
  };
}
