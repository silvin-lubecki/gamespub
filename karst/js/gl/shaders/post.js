// KAR-02 (DESIGN §7.5) : passe unique de post-traitement — triangle plein écran, raccord ACES, vignette 0,25, dithering
// triangulaire ± 0,4/255, OETF sRGB. RawShaderMaterial GLSL3 : précision déclarée ici, `#version` ajouté par three.js.
import { COMMUN } from './commun.js';

export const POST_VERTEX = /* glsl */`
precision highp float;
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const POST_FRAGMENT = /* glsl */`
precision highp float;
${COMMUN}

uniform sampler2D tScene;
uniform float uHdr; // 1 : la cible est linéaire (ACES ici) ; 0 : ACES déjà appliqué dans la scène
uniform float uExposure;
uniform float uVignette;
uniform float uFrame; // compteur de frames (dithering temporel), 0 en mouvement réduit

in vec2 vUv;
out vec4 outColor;

void main() {
  vec3 color = texture(tScene, vUv).rgb;
  if (uHdr > 0.5) color = aces(color * uExposure);
  vec2 c = vUv - 0.5;
  color *= 1.0 - uVignette * dot(c, c) * 2.0;
  // Dithering triangulaire : deux bruits uniformes additionnés, centrés, ± 0,4/255.
  float n = hash12(gl_FragCoord.xy + uFrame * 17.0) + hash12(gl_FragCoord.xy * 1.37 + uFrame * 7.0 + 0.5) - 1.0;
  color += n * (0.4 / 255.0);
  outColor = vec4(toSRGB(clamp(color, 0.0, 1.0)), 1.0);
}
`;

export function postUniforms(sceneTexture) {
  return { tScene: { value: sceneTexture }, uHdr: { value: 1 }, uExposure: { value: 1.0 }, uVignette: { value: 0.25 }, uFrame: { value: 0 } };
}
