// KAR-02 (DESIGN §7.1, §7.2) : matériau de la roche. Trois termes lumineux (lampe frontale spot avec ombres, lumière
// froide de l'entrée modulée par l'attribut `sky` cuit, ambiante basse), brouillard exponentiel plus dense près des gours.
// KAR-03 (DESIGN §6.3, D-KAR-8) : humidité — attribut `humide` cuit (halos, traînées, gours) et fbm lent des flaques ;
// albédo ×0,6, rugosité 0,9 → 0,2, GGX et Fresnel renforcé sur les zones mouillées ; traînées sombres sous les fissures.
// Lectures de texture par fragment : 5 sur la roche (hors 7 taps d'ombre PCF).
// GLSL ES 3.00 via THREE.GLSL3 : pas de `#version`, pas de `gl_FragColor` ; `position`/`normal` sont déclarés par three.js.
import { COMMUN } from './commun.js';
import { DEPTH_UNPACK, SHADOW_PCF } from './depth.js';

export const CAVE_VERTEX = /* glsl */`
in float ao;
in float sky;
in float fissure;
in float humide;

uniform mat4 uShadowMatrix;

out vec3 vObject;
out vec3 vWorld;
out vec3 vNormal;
out vec4 vAttr; // (ao, sky, fissure, humide)
out vec4 vShadow;

void main() {
  vObject = position;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normal;
  vAttr = vec4(ao, sky, fissure, humide);
  vShadow = uShadowMatrix * world;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const CAVE_FRAGMENT = /* glsl */`
${COMMUN}
uniform vec3 uLampPos;
uniform vec3 uLampDir;
uniform vec3 uLampColor;
uniform vec4 uLampParams; // cos(38°) bord, cos(25°) centre, intensité, rebond enveloppant
uniform float uRoughness;
uniform vec3 uEntryPos;
uniform vec3 uEntryColor;
uniform float uEntryRange;
uniform float uAmbient;
uniform vec3 uSkyColor;
uniform vec3 uFogColor;
uniform float uFogSigma;
uniform vec3 uAlbedo;
uniform sampler2D uShadowMap;
uniform highp sampler3D uRockTex;
uniform float uRockOn;
uniform vec2 uShadowTexel;
uniform float uShadowOn;
uniform vec4 uGours[2]; // (x, z, rayon, niveau d'eau) des deux plus grands gours
uniform float uGourCount;
uniform float uHdr;
uniform float uExposure;

${DEPTH_UNPACK}
${SHADOW_PCF}

in vec3 vObject;
in vec3 vWorld;
in vec3 vNormal;
in vec4 vAttr;
in vec4 vShadow;

out vec4 outColor;

// Albédo calcaire (DESIGN §6.1) : palette choisie par R (veines) et B (strates), cavités (A bas) assombries, oxyde par G
// (mouchetures), traînées sombres (G étiré verticalement) sous les fissures. Relief : normale perturbée par le gradient de A le long
// de deux tangentes (sans dFdx). streak : quantité de traînée en sortie (les parois seulement).
vec3 rockAlbedo(vec3 p, float ao, float fissure, float wall, out float streak, inout vec3 N) {
  vec4 t1 = texture(uRockTex, p / 8.0);
  vec4 t2 = texture(uRockTex, p / 1.6);
  float veines = t1.r * 2.0 - 0.5, strates = t1.b, grain = t2.g, hauteur = mix(t1.a, t2.a, 0.5);
  vec3 grisBleute = vec3(0.269, 0.227, 0.178), beige = vec3(0.392, 0.330, 0.242);
  vec3 grisSombre = vec3(0.159, 0.145, 0.122), ocre = vec3(0.323, 0.205, 0.09);
  vec3 c = mix(grisBleute, beige, smoothstep(-0.3, 0.3, veines));
  c = mix(c, grisSombre, smoothstep(0.2, 0.8, strates) * 0.6);
  c = mix(c, ocre, smoothstep(0.6, 0.8, grain) * 0.5);
  c *= 0.6 + 0.4 * smoothstep(0.2, 0.6, hauteur);
  c *= (1.0 - 0.35 * fissure) * (0.6 + 0.4 * ao);
  streak = wall * smoothstep(0.5, 0.8, texture(uRockTex, p * vec3(1.0, 0.15, 1.0) / 1.6).g) * (0.35 + 0.65 * fissure);
  c *= 1.0 - 0.45 * streak;
  vec3 T = normalize(abs(N.y) < 0.9 ? cross(N, vec3(0.0, 1.0, 0.0)) : cross(N, vec3(1.0, 0.0, 0.0)));
  vec3 B = cross(N, T);
  float e = 0.02;
  float a1 = texture(uRockTex, (p + T * e) / 8.0).a, a2 = texture(uRockTex, (p + B * e) / 8.0).a;
  N = normalize(N - (T * (a1 - t1.a) + B * (a2 - t1.a)) * (0.003 / e));
  return c;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  float ao = vAttr.x, sky = vAttr.y;
  float wall = 1.0 - smoothstep(0.3, 0.7, abs(N.y));
  float streak = 0.0;
  vec3 albedo = uAlbedo * (1.0 - 0.35 * vAttr.z);
  if (uRockOn > 0.5) albedo = rockAlbedo(vObject, ao, vAttr.z, wall, streak, N);

  // Humidité (D-KAR-8) : attribut cuit, flaques par fbm lent (surtout au sol), traînées ; albédo assombri.
  float puddle = smoothstep(0.45, 0.8, fbm2o(vObject * 0.9)) * (0.4 + 0.6 * smoothstep(-0.4, 0.3, N.y));
  float wet = clamp(max(vAttr.w, max(puddle, streak)), 0.0, 1.0);
  albedo *= 1.0 - 0.4 * wet;

  // Lampe frontale : spot, atténuation 1/d² adoucie de 0,3 à 3 m, diffus + rebond enveloppant, spéculaire sec.
  vec3 toLamp = uLampPos - vWorld;
  float dLamp = length(toLamp);
  vec3 L = toLamp / dLamp;
  float ndl = dot(N, L);
  float cone = smoothstep(uLampParams.x, uLampParams.y, dot(-L, uLampDir));
  float atten = uLampParams.z * cone * smoothstep(0.3, 3.0, dLamp) / (dLamp * dLamp);
  float lit = shadowFactor(vShadow, ndl);
  float wrap = max((ndl + 0.3) / 1.3, 0.0);
  vec3 direct = uLampColor * atten * (max(ndl, 0.0) * lit + uLampParams.w * wrap * (0.5 + 0.5 * lit));
  // Spéculaire GGX : rugosité 0,9 à sec, 0,2 mouillé, Fresnel renforcé par l'humidité (§7.3).
  float roughness = mix(uRoughness, 0.2, wet);
  vec3 spec = uLampColor * atten * lit * max(ndl, 0.0) * ggx(N, V, L, roughness, 0.04) * (1.0 + 2.0 * wet);

  // Entrée : lumière ponctuelle froide, visible selon l'attribut sky, avec son petit spéculaire.
  vec3 toEntry = uEntryPos - vWorld;
  float dEntry = length(toEntry);
  vec3 Le = toEntry / dEntry;
  float entryAtten = (1.0 - smoothstep(uEntryRange * 0.75, uEntryRange, dEntry)) / (1.0 + 0.05 * dEntry * dEntry);
  float visibility = 0.15 + 0.85 * sky;
  vec3 entryDiff = uEntryColor * entryAtten * visibility * (max(dot(N, Le), 0.0) + 0.15);
  vec3 entrySpec = uEntryColor * entryAtten * sky * max(dot(N, Le), 0.0) * ggx(N, V, Le, roughness, 0.04) * (0.3 + 0.7 * wet);

  // Ciel cuit (hémisphérique, teinte de l'entrée) + ambiante basse, tous deux modulés par l'occlusion ambiante.
  vec3 hemi = uSkyColor * sky * (0.5 + 0.5 * N.y) * 0.25 * ao;
  vec3 ambient = vec3(uAmbient) * ao;

  vec3 color = albedo * (direct + entryDiff + hemi + ambient) + spec + entrySpec;

  // Brouillard : 1 − exp(−(σ·d)²), ×1,5 sous 0,5 m au-dessus des gours, plus clair en regardant l'entrée.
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

/** Uniformes par défaut (les vecteurs et matrices sont réalloués par le rendu à chaque frame, sans création). */
export function caveUniforms() {
  return {
    uShadowMatrix: { value: null },
    uLampPos: { value: null }, uLampDir: { value: null }, uLampColor: { value: [1.0, 0.95, 0.85] },
    uLampParams: { value: [Math.cos(38 * Math.PI / 180), Math.cos(25 * Math.PI / 180), 10.0, 0.3] },
    uRoughness: { value: 0.9 }, // rugosité à sec (0,2 mouillé)
    uEntryPos: { value: null }, uEntryColor: { value: [0.72, 0.82, 1.0] }, uEntryRange: { value: 40 },
    uAmbient: { value: 0.02 }, uSkyColor: { value: [0.55, 0.7, 1.0] },
    uFogColor: { value: [0.02, 0.025, 0.035] }, uFogSigma: { value: 0.0116 }, uAlbedo: { value: [0.32, 0.3, 0.28] },
    uShadowMap: { value: null }, uRockTex: { value: null }, uRockOn: { value: 0 }, uShadowTexel: { value: [1 / 1024, 1 / 1024] }, uShadowOn: { value: 1 },
    uGours: { value: new Float32Array(8) }, uGourCount: { value: 0 },
    uHdr: { value: 1 }, uExposure: { value: 1.0 },
  };
}
