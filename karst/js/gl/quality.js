// KAR-02 (DESIGN §3.6) : contrôleur de qualité pur (sans DOM ni WebGL) — paliers de sacrifice, seuils et hystérésis du mode
// Auto. Le rendu applique `state` (DPR, taille de carte d'ombres) ; l'appelant fournit le temps de frame moyen mesuré.
// Niveaux manuels : « haute » (DPR 2, ombres 1024²) et « basse » (DPR 1, ombres 512²).

export const QUALITY_LEVELS = Object.freeze({
  haute: Object.freeze({ dpr: 2, shadow: 1024 }),
  basse: Object.freeze({ dpr: 1, shadow: 512 }),
});

// Paliers du mode Auto : on sacrifie d'abord la résolution par pas de ×0,85, puis les ombres (512²), puis encore la résolution.
export const AUTO_TIERS = Object.freeze([
  Object.freeze({ dpr: 1.75, shadow: 1024 }),
  Object.freeze({ dpr: 1.49, shadow: 1024 }),
  Object.freeze({ dpr: 1.25, shadow: 1024 }),
  Object.freeze({ dpr: 1.0, shadow: 512 }),
  Object.freeze({ dpr: 0.85, shadow: 512 }),
  Object.freeze({ dpr: 0.75, shadow: 0 }),
]);

export const AUTO_THRESHOLDS = Object.freeze({ slowMs: 20, fastMs: 12, windowSeconds: 2, minDpr: 0.75, settleWindows: 2 });

/** DPR effectif plafonné au DPR de l'écran et à 2 (DESIGN §7.6). */
export function effectiveDpr(dpr, devicePixelRatio = 1) {
  return Math.max(AUTO_THRESHOLDS.minDpr, Math.min(dpr, devicePixelRatio, 2));
}

/**
 * `createQualityController({ level, devicePixelRatio, onApply })` → { level, state, setLevel, observe }.
 * `observe(frameMs, dt)` accumule le temps de rendu moyen par fenêtre de 2 s (horloge `dt`) puis, en Auto, descend d'un palier au-delà de 20 ms,
 * remonte d'un palier sous 12 ms après deux fenêtres consécutives rapides (hystérésis). `onApply(state)` est appelé
 * à chaque changement (jamais dans la boucle de mesure).
 */
export function createQualityController({ level = 'auto', devicePixelRatio = 1, onApply = () => {} } = {}) {
  const ctrl = { level, state: null, setLevel, observe };
  let tier = 0, fastWindows = 0, acc = 0, frames = 0, elapsed = 0;

  function stateFor() {
    const base = level === 'auto' ? AUTO_TIERS[tier] : QUALITY_LEVELS[level];
    return { level, tier: level === 'auto' ? tier : null, dpr: effectiveDpr(base.dpr, devicePixelRatio), shadow: base.shadow };
  }
  function apply() { ctrl.state = stateFor(); onApply(ctrl.state); }
  function setLevel(next) {
    if (next === level) return;
    level = next; tier = 0; fastWindows = 0; acc = 0; frames = 0; elapsed = 0;
    apply();
  }
  function observe(frameMs, dt) {
    if (level !== 'auto') return;
    acc += frameMs; frames += 1; elapsed += dt;
    if (elapsed < AUTO_THRESHOLDS.windowSeconds) return; // fenêtre de 2 s d'horloge
    const mean = acc / Math.max(frames, 1);
    acc = 0; frames = 0; elapsed = 0;
    if (mean > AUTO_THRESHOLDS.slowMs && tier < AUTO_TIERS.length - 1) { tier += 1; fastWindows = 0; apply(); }
    else if (mean < AUTO_THRESHOLDS.fastMs && tier > 0) {
      fastWindows += 1;
      if (fastWindows >= AUTO_THRESHOLDS.settleWindows) { tier -= 1; fastWindows = 0; apply(); }
    } else fastWindows = 0;
  }
  apply();
  return ctrl;
}
