// KAR-02 (DESIGN §7.4) : passe de profondeur vers la lampe. three.js `MeshDepthMaterial` avec empaquetage RGBA
// (DESIGN §7.4 : « MeshDepthMaterial en overrideMaterial, empaquetage RGBA »). Le fragment de la scène dépaquette.
// KAR-05 : le filtre PCF est partagé par la roche et les spéléothèmes (même carte, même biais).

import * as THREE from '../../vendor/three/three.module.min.js';

/** GLSL ES 3.00 : dépaquetage RGBA → profondeur de fragment [0, 1] (mêmes facteurs que three.js `packing.glsl.js`). */
export const DEPTH_UNPACK = /* glsl */`
const vec4 PackFactors = vec4(1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0);
const float UnpackDownscale = 255.0 / 256.0;
float unpackRGBAToDepth(vec4 v) {
  return dot(v, vec4(UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a));
}
`;

/** GLSL ES 3.00 : PCF 2 × 2 + trois taps de Poisson (un seul échantillon de profondeur par tap), biais selon la pente (§7.4).
 * Uniformes attendus : uShadowMap, uShadowTexel, uShadowOn. */
export const SHADOW_PCF = /* glsl */`
float shadowFactor(vec4 sc, float ndl) {
  if (uShadowOn < 0.5) return 1.0;
  vec3 p = sc.xyz / sc.w;
  if (any(lessThan(p, vec3(0.0))) || any(greaterThan(p, vec3(1.0)))) return 1.0;
  float bias = mix(0.0025, 0.0005, clamp(ndl, 0.0, 1.0));
  float z = p.z - bias;
  float s = 0.0;
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 2; j++) {
      s += step(z, unpackRGBAToDepth(texture(uShadowMap, p.xy + uShadowTexel * vec2(float(i), float(j)))));
    }
  }
  s += step(z, unpackRGBAToDepth(texture(uShadowMap, p.xy + uShadowTexel * vec2(-1.2, 0.6))));
  s += step(z, unpackRGBAToDepth(texture(uShadowMap, p.xy + uShadowTexel * vec2(0.7, -1.3))));
  s += step(z, unpackRGBAToDepth(texture(uShadowMap, p.xy + uShadowTexel * vec2(-0.5, -0.7))));
  return s / 7.0;
}
`;

/** Matériau d'ombre : profondeur empaquetée dans RGBA (le canal alpha porte les poids forts). */
export function createDepthMaterial() {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
}
