// KAR-02 (DESIGN §7.7) : gestes Pointer Events sur un élément — orbite à un doigt, pinch (deux pointeurs) pour zoomer,
// pan à deux doigts ou clic droit / Maj, molette, double toucher (ou double clic) pour désigner. Aucun accès au DOM à
// l'import ; les rappels reçoivent des pixels : `onOrbit(dx, dy)`, `onPan(dx, dy)`, `onZoom(facteur)`, `onTap(x, y)`,
// `onDoubleTap(x, y)`, `onDrag(active)`.

export const GESTURE = Object.freeze({
  tapMs: 300, tapPx: 8, // un toucher court et sans déplacement
  doubleTapMs: 350, doubleTapPx: 40, // deux touchers rapprochés
  wheelFactor: 1.1, // par cran de molette de 100
});

/**
 * `bindControls(el, handlers)` → `{ detach, dragging }`. `el` doit exposer addEventListener/removeEventListener et
 * clientWidth/clientHeight ; `setPointerCapture` est utilisé quand disponible.
 */
export function bindControls(el, handlers = {}) {
  const pointers = new Map();
  let pinch = null, lastTap = null, dragging = false, lastDoubleTap = -Infinity;
  const h = { onOrbit() {}, onPan() {}, onZoom() {}, onTap() {}, onDoubleTap() {}, onDrag() {}, ...handlers };

  const setDragging = (v) => { if (v !== dragging) { dragging = v; h.onDrag(v); } };
  const pinchState = () => {
    const [a, b] = [...pointers.values()];
    return { dist: Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  function down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp ?? 0, button: e.button ?? 0, shift: !!e.shiftKey, moved: false });
    el.setPointerCapture?.(e.pointerId);
    if (pointers.size === 2) pinch = pinchState();
    setDragging(true);
  }

  function move(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > GESTURE.tapPx) p.moved = true;
    if (pointers.size === 1) {
      if (p.button === 2 || p.shift || e.shiftKey) h.onPan(dx, dy);
      else h.onOrbit(dx, dy);
    } else if (pointers.size === 2 && pinch) {
      const now = pinchState();
      h.onZoom(pinch.dist / now.dist);
      h.onPan(now.x - pinch.x, now.y - pinch.y);
      pinch = now;
    }
  }

  function up(e) {
    const p = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size === 2) pinch = pinchState();
    else if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) setDragging(false);
    if (!p) return;
    const quick = (e.timeStamp ?? p.t) - p.t < GESTURE.tapMs && !p.moved;
    if (!quick || e.type === 'pointercancel') { return; }
    if (lastTap && p.t - lastTap.t < GESTURE.doubleTapMs && Math.hypot(p.sx - lastTap.x, p.sy - lastTap.y) < GESTURE.doubleTapPx) {
      lastTap = null;
      lastDoubleTap = p.t;
      h.onDoubleTap(p.sx, p.sy);
    } else {
      lastTap = { x: p.sx, y: p.sy, t: p.t };
      h.onTap(p.sx, p.sy);
    }
  }

  function wheel(e) {
    e.preventDefault?.();
    h.onZoom(Math.pow(GESTURE.wheelFactor, -(e.deltaY ?? 0) / 100)); // molette vers l'avant (deltaY < 0) = zoom avant
  }

    // Double clic souris ; un double toucher déjà vu par Pointer Events ne compte pas deux fois.
  function dblclick(e) { e.preventDefault?.(); if ((e.timeStamp ?? 0) - lastDoubleTap > GESTURE.doubleTapMs) h.onDoubleTap(e.clientX, e.clientY); }
  function contextmenu(e) { e.preventDefault?.(); }

  const listeners = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['wheel', wheel], ['dblclick', dblclick], ['contextmenu', contextmenu]];
  for (const [type, fn] of listeners) el.addEventListener(type, fn, { passive: false });
  if ('style' in el) el.style.touchAction = 'none';

  return {
    get dragging() { return dragging; },
    detach() { for (const [type, fn] of listeners) el.removeEventListener(type, fn); pointers.clear(); pinch = null; },
  };
}
