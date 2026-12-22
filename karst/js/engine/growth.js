// KAR-04 (DESIGN §5.1–§5.7, H-KAR-1…H-KAR-8) : lois de croissance des concrétions, pures et indépendantes du temps.
// Toutes les intégrales d'un pas [y0, y1) sont exactes pour un climat constant par pas de 10 ans : elles ne dépendent que des
// sommes fournies par `climate.summarize` (T, sumM, sumQ, S2 et préfixes triés), jamais d'une boucle par année.
import { mulberry32 } from '../../common/engine/rng.js';

// Constantes physiques (§5.1, §5.4).
export const K = 2.96e-3; // mm/an par (gouttes/an · mmol/L) — vitesse d'un disque de 1 mm² (H-KAR-1)
export const V_D = 30; // mmol/L · m/s, vitesse de dépôt (H-KAR-2)
export const DROP_DELAY = 0.8; // s, latence entre l'impact et le dégazage (H-KAR-3)
export const TIP_AREA = 21.2; // mm², section de la pointe (r = 2,6 mm)
export const TIP_PHI = 0.08; // part du flux retenue par la pointe (r ≤ 2,5 mm)
export const TIP_VMAX = 1.0; // mm/an, vitesse maximale de la pointe (cinétique ; max mesuré 0,92)
export const R_TIP = 2.6; // mm
export const RING_HEIGHT = 2; // mm, un anneau tous les 2 mm (§5.6)
export const RING_FACTOR = 0.055; // mm·an/gouttes : r_s = 0,055·u·√(N_i·m)
export const STAL_VMAX = 0.15; // mm/an, cinétique du plancher (§5.9)
export const YEAR_SECONDS = 31_536_000;
export const HIST_STEP = 100; // ans, échantillonnage de L (§5.4)

/** Danger de tarissement (§5.8, calibré dans drips.js) : λ = λ0·3^[m<0.5]·(1 + V/V_seuil). */
export const DEFAULT_HAZARD = Object.freeze({ lambda0: 1 / 6000, vSeuil: 3e7 });
/** Détachement (§5.7) : λ_b = (1/2000)·((2L/L_seuil)² − 1) au-delà de L_seuil/2. */
export const BREAK_RATE = 1 / 2000;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Intervalle entre gouttes τ (s) à partir du débit q (L/min) : τ = 1/(60 q). */
export function tauFromFlow(litresPerMinute) {
  return 1 / (60 * litresPerMinute);
}

/** Φ_t (mm³/an) : flux tombant sur la pointe, Φ_t = 0,5·K·N_i·Δc_i·q (q = m (0,5 + 0,5 m)). */
export function tipFlux(tau, deltaC, m = 1) {
  return 0.5 * K * (YEAR_SECONDS / tau) * deltaC * m * (0.5 + 0.5 * m);
}

/** Vitesse de la pointe (mm/an) : Φ_t/A_tip × φ, plafonnée à 0,15 (le trop plein alimente le flanc). */
export function tipSpeed(tau, deltaC, m = 1) {
  return Math.min(TIP_VMAX, (TIP_PHI * tipFlux(tau, deltaC, m)) / TIP_AREA);
}

/** Rayon d'équilibre du plancher (mm) : r_s = 0,055·u·√(N_i·m) (§5.6, H-KAR-6). */
export function equilibriumRadius(tau, u, m = 1) {
  return RING_FACTOR * u * Math.sqrt((YEAR_SECONDS / tau) * m);
}

/** Vitesse du plancher (mm/an) : min(0,15·Δc, Φ_m/(π r_s²)) — table §5.9 : 0,033 / 0,065 / 0,109. */
export function stalagmiteSpeed(tau, deltaC, u = 1, m = 1) {
  const flux = 0.35 * K * (YEAR_SECONDS / tau) * deltaC * m * (0.5 + 0.5 * m);
  const r = equilibriumRadius(tau, u, m);
  return Math.min(STAL_VMAX * deltaC, flux / (Math.PI * r * r));
}

/** k du profil en power law (§5.4) : k = √(11 V_f / (3π L^(11/3))) — le bilan V = (3π/11)·k²·L^(11/3) = V_f.
 * (Correctif : cbrt donnait k 10× trop grand — rayons 10× trop épais et bilan de volume faux.) */
export function flankK(L, Vf) {
  if (!(L > 0) || !(Vf > 0)) return 0;
  return Math.sqrt((11 * Vf) / (3 * Math.PI * Math.pow(L, 11 / 3)));
}

/** Rayon du profil au niveau z ∈ [0 ; L] (0 = pointe) : max(r_tip, k·z^(4/3))·(1 + β·smoothstep(0,5 L, L, z)). */
export function profileRadius(z, L, Vf, beta) {
  if (!(L > 0)) return R_TIP;
  const base = Math.max(R_TIP, flankK(L, Vf) * Math.pow(Math.min(z, L), 4 / 3));
  return base * (1 + beta * smoothstep(0.5 * L, L, z));
}

/** Volume du profil (mm³) entre z0 et z1 (0 = pointe, L = plafond), Simpson composé à 64 intervalles.
 * (Correctif : la quadrature de Chebyshev–Gauss était fausse — facteur ≈ 0,6, nœuds mal répartis et largeur h au lieu de 2h.) */
export function profileVolume(L, Vf, beta, z0 = 0, z1 = L) {
  if (!(L > 0) || !(z1 > z0)) return 0;
  const n = 64;
  const h = (z1 - z0) / n;
  let v = profileRadius(z0, L, Vf, beta) ** 2 + profileRadius(z1, L, Vf, beta) ** 2;
  for (let i = 1; i < n; i++) v += (i % 2 ? 4 : 2) * profileRadius(z0 + i * h, L, Vf, beta) ** 2;
  return (v * h * Math.PI) / 3;
}

/** Point « vierge » à partir des attributs tirés (drips.js) : aucun dépôt, aucune histoire. */
export function createDrip(attrs) {
  return {
    id: attrs.id, born: attrs.born, form: 0, dried: -1, columnYear: -1,
    x: attrs.x, y: attrs.y, z: attrs.z, fx: attrs.fx, floorY: attrs.floorY,
    drop: Math.round((attrs.y - attrs.floorY) * 1000),
    tau: attrs.tau, dc: attrs.dc, u: attrs.u, theta: attrs.theta, azim: attrs.azim, beta: attrs.beta,
    lSeuil: attrs.lSeuil ?? 0, eternal: attrs.eternal ?? 0,
    L: 0, H: 0, V: 0, Vf: 0, breaks: 0,
    eDry: attrs.eDry ?? 1e9, eBreak: attrs.eBreak ?? 1e9, haz: 0, hazB: 0,
    rings: new Uint16Array(64), ringCount: 0, hist: new Uint16Array(32), histCount: 0,
  };
}

function growUint(a, n) {
  const b = new Uint16Array(n);
  b.set(a);
  return b;
}

/** Fossile : décimation ×10 de l'histoire et des anneaux (§5.4). */
export function fossilize(p) {
  if (p.ringCount > 10) {
    const n = Math.ceil(p.ringCount / 10);
    for (let i = 0; i < n; i++) p.rings[i] = p.rings[Math.min(p.ringCount - 1, i * 10)];
    p.ringCount = n;
  }
  if (p.histCount > 10) {
    const n = Math.ceil(p.histCount / 10);
    for (let i = 0; i < n; i++) p.hist[i] = p.hist[Math.min(p.histCount - 1, i * 10)];
    p.histCount = n;
  }
}

/**
 * Avance un point sur [y0, y1). `S` = summarize(y0, y1) ; `ctx` = { climate, hazard, draw(id, breaks, k) → U ∈ [0 ; 1[, debris }.
 * Exact pour m constant par pas : croissance, volumes, anneaux (année inversée dans le pas), soudure, tarissement (danger cumulé),
 * détachement (L linéaire sur le pas). Ne gère ni les naissances ni la capacité d'accueil.
 */
export function advancePoint(p, S, y0, y1, ctx) {
  if (p.dried >= 0) return;
  const fluxC = (YEAR_SECONDS / p.tau) * p.dc;
  const fluxT = 0.5 * K * fluxC; // × ∫ q
  const fluxM = 0.35 * K * fluxC;
  const dV = (fluxT + fluxM) * S.sumQ;
  if (p.columnYear >= 0) { p.V += dV; return; }
  const T = S.T;
  const n = S.n;
  // --- Stalactite : pointe plafonnée, trop plein vers le flanc. q* = q au-delà duquel la pointe est plafonnée. ---
  const qStar = (TIP_VMAX * TIP_AREA) / (TIP_PHI * fluxT);
  const uncapped = (TIP_PHI * fluxT * S.sumQ) / TIP_AREA;
  let dL = uncapped;
  const mLast = n > 0 ? S.m[n - 1] : 1;
  if (qStar < mLast * (0.5 + 0.5 * mLast)) { // même l'échantillon le plus sec plafonne la pointe
    let lo = 0, hi = n; // premier indice dont q ≤ q*
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const mv = S.m[mid];
      if (mv * (0.5 + 0.5 * mv) > qStar) lo = mid + 1; else hi = mid;
    }
    dL -= ((TIP_PHI * fluxT) / TIP_AREA) * (S.pq[lo] - qStar * S.pw[lo]);
  }
  dL = Math.max(0, dL);
  const dVf = fluxT * S.sumQ - TIP_AREA * dL;
  // --- Stalagmite : g = Δc·min(0,15·a, 0,109·a²/u²), a = 0,5 + 0,5 m (cinétique si a > 1,376·u²) ---
  // m triés décroissants : la tête (humide) passe en cinétique 0,15·a, la queue reste diffusive 0,109·a²/u².
  let dH = p.dc * (0.109 / (p.u * p.u)) * S.pa2[n];
  const aKin = (STAL_VMAX * p.u * p.u) / 0.109; // a > aKin ⇒ cinétique
  if (n > 0 && 0.5 + 0.5 * S.m[0] > aKin) {
    const mThresh = 2 * aKin - 1;
    let lo = 0, hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (S.m[mid] > mThresh) lo = mid + 1; else hi = mid;
    }
    dH += p.dc * (STAL_VMAX * S.pa[lo] - (0.109 / (p.u * p.u)) * S.pa2[lo]);
  }
  dH = Math.max(0, dH);
  const L0 = p.L, H0 = p.H;
  let L1 = L0 + dL, H1 = H0 + dH;
  p.Vf += dVf;
  p.V += dV;
  // --- Soudure en colonne (§5.7) : L + H = distance plafond→sol, année interpolée dans le pas ---
  if (L1 + H1 >= p.drop) {
    const f = dL + dH > 0 ? Math.min(1, Math.max(0, (p.drop - L0 - H0) / (dL + dH))) : 1;
    p.columnYear = y0 + f * T;
    L1 = L0 + f * dL;
    H1 = p.drop - L1;
  }
  // --- Anneaux : tous les 2 mm, rayon à l'année (inversée dans le pas) où le plancher atteint 2k mm ---
  const Ni = YEAR_SECONDS / p.tau;
  const ringTarget = Math.floor(H1 / RING_HEIGHT);
  while (p.ringCount < ringTarget) {
    const f = dH > 0 ? Math.min(1, Math.max(0, ((p.ringCount + 1) * RING_HEIGHT - H0) / dH)) : 1;
    const r = RING_FACTOR * p.u * Math.sqrt(Ni * ctx.climate.m(y0 + f * T));
    if (p.ringCount >= p.rings.length) p.rings = growUint(p.rings, p.rings.length * 2);
    p.rings[p.ringCount++] = Math.min(65535, Math.round(r * 10)); // dixièmes de mm
  }
  p.L = L1; p.H = H1;
  // --- Histoire : L tous les 100 ans depuis la naissance (Uint16) ---
  const histTarget = Math.min(6000, Math.floor((y1 - p.born) / HIST_STEP) + 1);
  while (p.histCount < histTarget) {
    const yh = p.born + p.histCount * HIST_STEP; // année de l'échantillon
    const Lh = yh >= y1 ? L1 : L0 + (dL * (yh - y0)) / T; // interpolé dans le pas
    if (p.histCount >= p.hist.length) p.hist = growUint(p.hist, p.hist.length * 2);
    p.hist[p.histCount++] = Math.min(65535, Math.round(Math.max(0, yh < y0 ? L0 : Lh)));
  }
  // --- Danger de tarissement (§5.8) ---
  const { lambda0, vSeuil } = ctx.hazard;
  const intV = (p.V - dV) * T + (fluxT + fluxM) * S.S2; // ∫ V dy, V exact
  const intVg = (p.V - dV) * S.gT + (fluxT + fluxM) * S.gS2;
  const dh = lambda0 * (p.eternal ? 0.1 : 1) * ((T + 2 * S.gT) + (intV + 2 * intVg) / vSeuil);
  const haz0 = p.haz;
  p.haz += dh;
  if (p.haz >= p.eDry) {
    const f = dh > 0 ? Math.min(1, Math.max(0, (p.eDry - haz0) / dh)) : 1;
    fossilize(p);
    p.dried = y0 + f * T;
    return;
  }
  // --- Danger de détachement (§5.7) : nul sous L_seuil/2, L linéaire sur le pas ---
  if (p.lSeuil > 0 && L1 > p.lSeuil / 2) {
    const half = p.lSeuil / 2;
    const from = L0 < half ? (dL > 0 ? Math.min(1, (half - L0) / dL) : 1) : 0;
    const r = 1 - from; // fraction du pas au-delà du seuil
    const Lc = L0 + dL * from; // L à l'entrée dans la zone de danger
    const Tw = r * T;
    const intL2 = Tw * (Lc * Lc + Lc * dL * r + (dL * dL * r * r) / 3); // ∫ L² dy
    const dhB = BREAK_RATE * ((4 * intL2) / (p.lSeuil * p.lSeuil) - Tw);
    const hazB0 = p.hazB;
    const yBreak = y0 + (dhB > 0 ? Math.min(1, Math.max(0, (p.eBreak - hazB0) / dhB)) : 0) * T;
    p.hazB += dhB;
    if (p.hazB >= p.eBreak) {
      const fallen = 0.3 + 0.4 * ctx.draw(p.id, p.breaks, 0); // part tombée
      const stub = Math.max(R_TIP, L1 * (1 - fallen));
      const vBefore = profileVolume(L1, p.Vf, p.beta);
      const vStub = profileVolume(L1, p.Vf, p.beta, L1 - stub, L1); // portion conservée près du plafond
      p.L = stub; p.H = H1; p.Vf = vStub; p.breaks++;
      p.hazB = 0; p.eBreak = -Math.log(1 - ctx.draw(p.id, p.breaks, 1));
      ctx.onBreak?.(p, Math.max(0, vBefore - vStub), yBreak);
      // Le moignon reprend sa croissance sur son nouveau profil (écart : profil power law recalculé sur Vf du moignon).
    }
  }
}

// ─── Draperies (§5.5, H-KAR-5) ─────────────────────────────────────────────────────────────────────────────

/** Draperie : polyligne `pts` (cx, cy, cz, floorY)×n le long de la crête ; h = hauteur du bas (mm) ; alimentation finie. */
export function createDrapery(attrs) {
  return { id: attrs.id, born: attrs.born, end: attrs.end, v: attrs.v, thick: attrs.thick, pts: attrs.pts, h: 0, stopped: 0 };
}

/** Épaisseur (mm) à la profondeur h (mm) sous la crête : `thick` en haut, 0 au bord inférieur. */
export function draperyThickness(h, total, thick) {
  if (!(total > 0)) return 0;
  return thick * Math.max(0, 1 - h / total);
}

/** Avance une draperie sur [y0, y1) tant que l'alimentation dure ; h borné par la distance au sol minimale. */
export function advanceDrapery(d, S, y0, y1) {
  if (d.stopped || y0 >= d.end) return;
  const yEnd = Math.min(y1, d.end);
  const sumM = yEnd === y1 ? S.sumM : S.sumM * ((yEnd - y0) / S.T);
  let cap = Infinity;
  for (let i = 1; i < d.pts.length; i += 4) cap = Math.min(cap, (d.pts[i] - d.pts[i + 2]) * 1000);
  d.h += d.v * sumM;
  if (d.h >= cap) { d.h = cap; d.stopped = 1; }
}
