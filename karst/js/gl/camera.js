// KAR-02 (DESIGN §7.7) : caméra orbitale — état pur (THREE.Spherical), sans DOM ni boucle. Les gestes (ui/controls.js)
// appellent `orbit`/`pan`/`zoom`, la boucle appelle `stepOrbit` (inertie, glissement de cible) puis `resolveCollisions`.
import * as THREE from '../vendor/three/three.module.min.js';

export const ORBIT = Object.freeze({
  degPerPx: 0.3, // sensibilité de rotation
  minDistance: 0.3, maxDistance: 20, // cible ↔ caméra (m)
  maxPitchDeg: 88, // pas de retournement aux pôles
  inertia: 0.92, // facteur de friction par image à 60 Hz
  margin: 0.3, // marge au-delà de f = 0 : la caméra reste où f < −0,3 m
  slideSeconds: 0.8, // glissement de la cible après un double toucher
  fovDeg: 70,
  pushSteps: 12,
  raySteps: 64,
});

const Y_AXIS = new THREE.Vector3(0, 1, 0);
// Rayures réutilisées (aucune allocation dans la boucle de rendu).
const _sph = new THREE.Spherical(), _pos = new THREE.Vector3(), _forward = new THREE.Vector3(), _step = new THREE.Vector3(), _right = new THREE.Vector3(), _up2 = new THREE.Vector3();

/** État d'orbite : cible (m), angles (rad), distance (m), vitesses angulaires (rad/s), glissement en cours. */
export function createOrbit({ target = [0, 0, 0], yaw = 0, pitch = 0, distance = 4 } = {}) {
  return {
    target: new THREE.Vector3(target[0], target[1], target[2]),
    yaw, pitch, distance,
    vyaw: 0, vpitch: 0,
    slide: null,
  };
}

/** Rotation depuis un déplacement en pixels ; `dt` (s) sert à l'inertie. */
export function orbit(cam, dxPx, dyPx, dt = 1 / 60) {
  const k = ORBIT.degPerPx * Math.PI / 180;
  const dyaw = -dxPx * k, dpitch = dyPx * k;
  cam.yaw += dyaw;
  cam.pitch = THREE.MathUtils.clamp(cam.pitch + dpitch, -ORBIT.maxPitchDeg * Math.PI / 180, ORBIT.maxPitchDeg * Math.PI / 180);
  if (dt > 0) {
    cam.vyaw = 0.7 * cam.vyaw + 0.3 * (dyaw / dt);
    cam.vpitch = 0.7 * cam.vpitch + 0.3 * (dpitch / dt);
  }
}

/** Zoom (molette, pinch) : nouveau distance = distance × facteur (> 1 : on s'éloigne). */
export function zoom(cam, factor) {
  cam.distance = THREE.MathUtils.clamp(cam.distance * factor, ORBIT.minDistance, ORBIT.maxDistance);
}

/** Déplacement latéral de la cible ; `right`/`up` vecteurs unitaires monde de la caméra, `heightPx` hauteur CSS. */
export function pan(cam, dxPx, dyPx, { right, up, heightPx }) {
  const scale = 2 * cam.distance * Math.tan(ORBIT.fovDeg * Math.PI / 360) / Math.max(heightPx, 1);
  cam.target.addScaledVector(right, -dxPx * scale).addScaledVector(up, dyPx * scale);
  cam.slide = null;
}

/** Position monde de la caméra (sphère : yaw autour de y, pitch depuis l'horizontale). `out` est réutilisé. */
export function cameraPosition(cam, out = new THREE.Vector3()) {
  _sph.set(cam.distance, Math.PI / 2 - cam.pitch, cam.yaw);
  return out.setFromSpherical(_sph).add(cam.target);
}

/** Pousse `p` là où f(p) < −marge, le long du gradient ; `false` si aucune issue après `pushSteps` essais. */
export function pushOutAir(sample, p, margin = ORBIT.margin) {
  const step = _step;
  for (let i = 0; i < ORBIT.pushSteps; i++) {
    const f = sample(p.x, p.y, p.z);
    if (f < -margin) return true;
    const h = 0.1;
    step.set(
      sample(p.x + h, p.y, p.z) - sample(p.x - h, p.y, p.z),
      sample(p.x, p.y + h, p.z) - sample(p.x, p.y - h, p.z),
      sample(p.x, p.y, p.z + h) - sample(p.x, p.y, p.z - h),
    );
    const len = step.length() || 1;
    // Vers l'air (gradient décroissant) d'au moins (f + marge), borné pour ne pas traverser une paroi fine.
    step.multiplyScalar(-Math.min(f + margin + 0.02, 0.5) / len);
    if (step.lengthSq() < 1e-10) step.set(0, 0, -0.05);
    p.add(step);
  }
  return sample(p.x, p.y, p.z) < -margin;
}

/** Résout les collisions : cible puis caméra hors de la roche, distance recalée sur les deux points. */
export function resolveCollisions(cam, sample, fallback, pos = new THREE.Vector3()) {
  if (!pushOutAir(sample, cam.target)) cam.target.copy(fallback);
  cameraPosition(cam, pos);
  if (!pushOutAir(sample, pos)) {
    // Pas d'air du côté actuel : on rapproche la caméra de la cible jusqu'à trouver un point libre.
    for (let d = cam.distance * 0.7; d >= ORBIT.minDistance; d *= 0.7) {
      _sph.set(d, Math.PI / 2 - cam.pitch, cam.yaw);
      pos.setFromSpherical(_sph).add(cam.target);
      if (sample(pos.x, pos.y, pos.z) < -ORBIT.margin) break;
    }
    if (sample(pos.x, pos.y, pos.z) >= -ORBIT.margin) pos.copy(cam.target);
  }
  cam.distance = THREE.MathUtils.clamp(pos.distanceTo(cam.target), ORBIT.minDistance, ORBIT.maxDistance);
  return pos;
}

/** Démarre le glissement de la cible vers `to` (immédiat en mouvement réduit). */
export function startSlide(cam, to, { reducedMotion = false } = {}) {
  if (reducedMotion) { cam.target.set(to[0], to[1], to[2]); cam.slide = null; return; }
  cam.slide = { from: cam.target.clone(), to: new THREE.Vector3(to[0], to[1], to[2]), t: 0 };
}

/** Avance inertie et glissement de `dt` secondes. */
export function stepOrbit(cam, dt, { dragging = false, reducedMotion = false } = {}) {
  if (!dragging && !reducedMotion && (Math.abs(cam.vyaw) > 1e-3 || Math.abs(cam.vpitch) > 1e-3)) {
    cam.yaw += cam.vyaw * dt;
    cam.pitch = THREE.MathUtils.clamp(cam.pitch + cam.vpitch * dt, -ORBIT.maxPitchDeg * Math.PI / 180, ORBIT.maxPitchDeg * Math.PI / 180);
    const friction = Math.pow(ORBIT.inertia, dt * 60);
    cam.vyaw *= friction; cam.vpitch *= friction;
  }
  if (cam.slide) {
    cam.slide.t = Math.min(1, cam.slide.t + dt / ORBIT.slideSeconds);
    const k = cam.slide.t, e = k * k * (3 - 2 * k); // ease-in-out cubique
    cam.target.lerpVectors(cam.slide.from, cam.slide.to, e);
    if (k >= 1) cam.slide = null;
  }
}

/**
 * Point visé par un rayon (double toucher) : sphere-tracing dans le champ (≤ 64 pas), `null` si rien sous `maxDist`.
 * Le point rendu est reculé de `pull` mètres vers la caméra pour rester dans l'air.
 */
export function raycastField(sample, origin, dir, { maxDist = 40, pull = 0.35 } = {}) {
  const p = origin.clone(), d = dir.clone().normalize();
  for (let i = 0; i < ORBIT.raySteps; i++) {
    const f = sample(p.x, p.y, p.z);
    if (f >= 0) return p.addScaledVector(d, -pull);
    const travelled = p.distanceTo(origin);
    const step = Math.max(-f, 0.02);
    if (travelled + step > maxDist) return null;
    p.addScaledVector(d, step);
  }
  return null;
}

/** Vecteurs droite/haut monde de la caméra (sans allocation). */
export function cameraBasis(cam, right = new THREE.Vector3(), up = new THREE.Vector3()) {
  const pos = cameraPosition(cam, _pos);
  const forward = _forward.subVectors(cam.target, pos).normalize();
  right.crossVectors(forward, Y_AXIS).normalize();
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  up.crossVectors(right, forward).normalize();
  return { right, up, forward, pos };
}

/**
 * Rayon monde depuis un point de l'écran (NDC, y vers le haut) : `origin`/`dir` réutilisés. Caméra perspective à `fovDeg`
 * d'ouverture verticale, positionnée par `cameraPosition`.
 */
export function screenRay(cam, ndcX, ndcY, aspect, origin = new THREE.Vector3(), dir = new THREE.Vector3()) {
  const basis = cameraBasis(cam, _right, _up2);
  origin.copy(basis.pos);
  const tan = Math.tan(ORBIT.fovDeg * Math.PI / 360);
  dir.copy(basis.forward).addScaledVector(_right, ndcX * tan * aspect).addScaledVector(_up2, ndcY * tan).normalize();
  return { origin, dir };
}
