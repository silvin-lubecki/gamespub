// KAR-05 (DESIGN §6.2, §6.3, §7.1–§7.3) : matériau calcite des spéléothèmes (stalactites, stalagmites, colonnes, draperies).
// Lamines annuelles par âge : chaque anneau porte sa date de formation (attribut `naissance`, interpolée par fragment) ;
// `fract(naissance)` donne la paire claire/sombre de l'année, atténuée sous le pixel (`fwidth`), plus sombre les années
// humides (`mat.z` = climat m à la formation). Translucidité `exp(−épaisseur / 4 mm)` (`mat.x`, rayon local) et contre-jour
// miel-orangé quand la lampe éclaire la face opposée ; pointe creuse des fistuleuses assombrie (`fistuleuse`). Texture 2D de
// calcite (KAR-03 : traînées, impuretés, translucidité, grain). Humidité (`mat.y`) : vivants mouillés (rugosité 0,15),
// fossiles 0,35 (0,5 à sec). Éclairage, ombres PCF, entrée et brouillard identiques à la roche (uniformes partagés).
// GLSL ES 3.00 via THREE.GLSL3 : pas de `#version`, pas de `gl_FragColor` ; `position`/`normal`/`uv` sont déclarés par three.js.
import { COMMUN } from './commun.js';
import { DEPTH_UNPACK, SHADOW_PCF } from './depth.js';

export const SPELEOTHEM_VERTEX = /* glsl */`
in float naissance; // année de formation de l'anneau, relative à la naissance de l'objet
in vec4 mat; // (rayon local en mm, humide ∈ [0 ; 1], climat m à la formation, visibilité du ciel)
in float fistuleuse; // 1 : pointe creuse (orifice sombre)

uniform mat4 uShadowMatrix;

out vec3 vWorld;
out vec3 vNormal;
out vec4 vShadow;
out vec2 vUv;
out float vNaissance;
out vec4 vMat;
out float vFistuleuse;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normal;
  vUv = uv;
  vNaissance = naissance;
  vMat = mat;
  vFistuleuse = fistuleuse;
  vShadow = uShadowMatrix * world;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const SPELEOTHEM_FRAGMENT = /* glsl */`
${COMMUN}
uniform vec3 uLampPos;
uniform vec3 uLampDir;
uniform vec3 uLampColor;
uniform vec4 uLampParams; // cos(38°) bord, cos(25°) centre, intensité, rebond enveloppant
uniform vec3 uEntryPos;
uniform vec3 uEntryColor;
uniform float uEntryRange;
uniform float uAmbient;
uniform vec3 uSkyColor;
uniform vec3 uFogColor;
uniform float uFogSigma;
uniform sampler2D uShadowMap;
uniform vec2 uShadowTexel;
uniform float uShadowOn;
uniform vec4 uGours[2];
uniform float uGourCount;
uniform float uHdr;
uniform float uExposure;

${DEPTH_UNPACK}
${SHADOW_PCF}
uniform sampler2D uCalciteTex;
uniform float uCalciteOn;

in vec3 vWorld;
in vec3 vNormal;
in vec4 vShadow;
in vec2 vUv;
in float vNaissance;
in vec4 vMat;
in float vFistuleuse;

out vec4 outColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  float wet = vMat.y, sky = vMat.w;

  // Calcite (§6.2) : R traînées d'écoulement, G impuretés (argile, oxydes), B translucidité, A grain ; sans texture : albédo uni.
  vec4 t = vec4(0.5, 0.15, 0.7, 0.5);
  if (uCalciteOn > 0.5) t = texture(uCalciteTex, vUv);
  vec3 albedo = vec3(0.86, 0.80, 0.70) * (0.84 + 0.32 * t.r);
  albedo = mix(albedo, vec3(0.62, 0.52, 0.40), smoothstep(0.55, 0.9, t.g) * 0.6);
  albedo *= 0.92 + 0.16 * t.a;

  // Lamines annuelles : paire claire/sombre de l'année de formation ; atténuée sous le pixel ; années humides plus sombres.
  float phase = fract(vNaissance);
  float band = smoothstep(0.0, 0.18, phase) * (1.0 - smoothstep(0.82, 1.0, phase));
  float fade = 1.0 - smoothstep(0.25, 1.0, fwidth(vNaissance));
  float humidYear = smoothstep(1.3, 1.7, vMat.z);
  float lamine = fade * (1.0 - band) * mix(0.08, 0.28, humidYear);
  albedo = mix(albedo, albedo * vec3(0.72, 0.58, 0.42), lamine);
  albedo *= 1.0 - 0.25 * wet;
  albedo *= 1.0 - 0.85 * vFistuleuse;

  // Lampe frontale (§7.1) : spot, atténuation 1/d² adoucie, diffus enveloppant (wrap 0,4 pour la calcite), ombre PCF.
  vec3 toLamp = uLampPos - vWorld;
  float dLamp = length(toLamp);
  vec3 L = toLamp / dLamp;
  float ndl = dot(N, L);
  float cone = smoothstep(uLampParams.x, uLampParams.y, dot(-L, uLampDir));
  float atten = uLampParams.z * cone * smoothstep(0.3, 3.0, dLamp) / (dLamp * dLamp);
  float lit = shadowFactor(vShadow, ndl);
  float wrap = max((ndl + 0.4) / 1.4, 0.0);
  vec3 direct = uLampColor * atten * (max(ndl, 0.0) * lit + 0.25 * wrap * (0.5 + 0.5 * lit));
  // Spéculaire GGX (§7.3) : calcite sèche 0,5, mouillée 0,15, Fresnel renforcé par l'humidité.
  float roughness = mix(0.5, 0.15, wet);
  vec3 spec = uLampColor * atten * lit * max(ndl, 0.0) * ggx(N, V, L, roughness, 0.04) * (1.0 + wet);

  // Translucidité (§6.2) : exp(−épaisseur / 4 mm), modulée par la texture ; contre-jour miel-orangé sur la face opposée.
  float trans = exp(-vMat.x / 4.0) * (0.35 + 0.65 * t.b);
  vec3 back = uLampColor * atten * pow(max(dot(-N, L), 0.0), 2.0) * trans * vec3(1.0, 0.55, 0.22) * 0.8;

  // Entrée (§7.1) : lumière froide pondérée par la visibilité du ciel (échantillonnée sur la paroi la plus proche).
  vec3 toEntry = uEntryPos - vWorld;
  float dEntry = length(toEntry);
  vec3 Le = toEntry / dEntry;
  float entryAtten = (1.0 - smoothstep(uEntryRange * 0.75, uEntryRange, dEntry)) / (1.0 + 0.05 * dEntry * dEntry);
  vec3 entryDiff = uEntryColor * entryAtten * (0.15 + 0.85 * sky) * (max(dot(N, Le), 0.0) + 0.15);
  vec3 entrySpec = uEntryColor * entryAtten * sky * max(dot(N, Le), 0.0) * ggx(N, V, Le, roughness, 0.04) * (0.3 + 0.7 * wet);
  vec3 hemi = uSkyColor * sky * (0.5 + 0.5 * N.y) * 0.25;
  vec3 ambient = vec3(uAmbient);

  vec3 color = albedo * (direct + entryDiff + hemi + ambient) + spec + entrySpec + back;

  // Brouillard (§7.2) : 1 − exp(−(σ·d)²), ×1,5 sous 0,5 m au-dessus des gours, plus clair en regardant l'entrée.
  float dist = length(cameraPosition - vWorld);
  float gour = 1.0;
  for (int i = 0; i < 2; i++) {
    if (float(i) < uGourCount) {
      vec4 g = uGours[i];
      float inside = 1.0 - step(g.z, length(vWorld.xz - g.xy));
      float low = 1.0 - smoothstep(0.0, 0.5, vWorld.y - g.w);
      gour = max(gour, 1.0 + 0.5 * inside * low);
    }
  }
  float sigma = uFogSigma * gour;
  float fog = 1.0 - exp(-sigma * sigma * dist * dist);
  vec3 viewDir = (vWorld - cameraPosition) / dist;
  float facing = pow(max(dot(viewDir, normalize(uEntryPos - cameraPosition)), 0.0), 8.0);
  vec3 fogColor = mix(uFogColor, uSkyColor * 0.6, facing * sky);
  color = mix(color, fogColor, fog);

  if (uHdr < 0.5) color = aces(color * uExposure);
  outColor = vec4(max(color, vec3(0.0)), 1.0);
}
`;

/** Uniformes par défaut ; le rendu partage avec la roche les objets de lampe, d'entrée, de brouillard, de gours et d'ombre. */
export function speleothemUniforms() {
  return {
    uShadowMatrix: { value: null },
    uLampPos: { value: null }, uLampDir: { value: null }, uLampColor: { value: [1.0, 0.95, 0.85] },
    uLampParams: { value: [Math.cos(38 * Math.PI / 180), Math.cos(25 * Math.PI / 180), 10.0, 0.3] },
    uEntryPos: { value: null }, uEntryColor: { value: [0.72, 0.82, 1.0] }, uEntryRange: { value: 40 },
    uAmbient: { value: 0.02 }, uSkyColor: { value: [0.55, 0.7, 1.0] },
    uFogColor: { value: [0.02, 0.025, 0.035] }, uFogSigma: { value: 0.0116 },
    uShadowMap: { value: null }, uShadowTexel: { value: [1 / 1024, 1 / 1024] }, uShadowOn: { value: 1 },
    uGours: { value: new Float32Array(8) }, uGourCount: { value: 0 },
    uHdr: { value: 1 }, uExposure: { value: 1.0 },
    uCalciteTex: { value: null }, uCalciteOn: { value: 0 },
  };
}

/** Clés des uniformes partagées avec la roche (mêmes objets, jamais recréées). */
export const SHARED_WITH_CAVE = Object.freeze([
  'uLampPos', 'uLampDir', 'uLampColor', 'uLampParams', 'uEntryPos', 'uEntryColor', 'uEntryRange', 'uAmbient', 'uSkyColor',
  'uFogColor', 'uFogSigma', 'uShadowMatrix', 'uShadowMap', 'uShadowTexel', 'uShadowOn', 'uGours', 'uGourCount', 'uHdr', 'uExposure',
]);
