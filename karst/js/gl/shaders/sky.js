// KAR-02 (DESIGN §7.1) : quad émissif de l'entrée — dégradé vertical bleu froid, bord assombri, plus clair que la roche
// (pour l'ACES et le futur bloom). GLSL ES 3.00 via THREE.GLSL3 ; `position` et `uv` sont déclarés par three.js.
import { COMMUN } from './commun.js';

export const SKY_VERTEX = /* glsl */`
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const SKY_FRAGMENT = /* glsl */`
${COMMUN}

uniform vec3 uSkyLow;
uniform vec3 uSkyHigh;
uniform float uIntensity;
uniform float uHdr;
uniform float uExposure;

in vec2 vUv;
out vec4 outColor;

void main() {
  vec3 color = mix(uSkyLow, uSkyHigh, vUv.y) * uIntensity;
  float edge = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x) * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
  color *= mix(0.15, 1.0, edge);
  if (uHdr < 0.5) color = aces(color * uExposure);
  outColor = vec4(color, 1.0);
}
`;

export function skyUniforms() {
  return {
    uSkyLow: { value: [0.55, 0.72, 1.0] }, uSkyHigh: { value: [0.85, 0.92, 1.0] }, uIntensity: { value: 6.0 },
    uHdr: { value: 1 }, uExposure: { value: 1.0 },
  };
}
