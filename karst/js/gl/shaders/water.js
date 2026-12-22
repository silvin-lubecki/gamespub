// KAR-03 (DESIGN §6.4, D-KAR-9) : eau des gours — surface horizontale, Fresnel de Schlick (F₀ = 0,02), spéculaire GGX de la lampe
// (rugosité 0,05), ondulation par deux échantillons de bruit animés, lueur spéculaire de l'entrée, corps turquoise translucide,
// brouillard de la scène. Pas de reflet planaire (KAR-07). GLSL ES 3.00 via THREE.GLSL3 ; `position`/`normal` déclarés par three.js.
import { COMMUN } from './commun.js';

export const WATER_F0 = 0.02, WATER_ROUGHNESS = 0.05;

export const WATER_VERTEX = /* glsl */`
out vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const WATER_FRAGMENT = /* glsl */`
${COMMUN}

uniform vec3 uLampPos;
uniform vec3 uLampDir;
uniform vec3 uLampColor;
uniform vec4 uLampParams; // cos(38°) bord, cos(25°) centre, intensité, rebond enveloppant
uniform vec3 uEntryPos;
uniform vec3 uEntryColor;
uniform float uEntryRange;
uniform vec3 uSkyColor;
uniform vec3 uFogColor;
uniform float uFogSigma;
uniform float uTime; // secondes (0 si mouvement réduit)
uniform float uF0;
uniform float uRoughness;
uniform float uHdr;
uniform float uExposure;

in vec3 vWorld;
out vec4 outColor;

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;

  // Ondulation : deux échantillons de bruit animés → pente de la surface ( normale ), amplitude 0,08.
  float n1 = noise3(vec3(vWorld.xz * 1.4, uTime * 0.06));
  float n2 = noise3(vec3(vWorld.xz * 3.1 + 7.3, 3.1 - uTime * 0.09));
  vec3 N = normalize(vec3(0.08 * (n1 + 0.5 * n2), 1.0, 0.08 * (n2 - 0.5 * n1)));
  if (!gl_FrontFacing) N = -N; // vu de dessous

  // Fresnel de Schlick, F₀ = 0,02 : la surface est translucide à la verticale, réfléchissante au ras.
  float fresnel = schlick(max(dot(N, V), 0.0), uF0);

  // Lampe frontale : GGX rugosité 0,05 (reflet serré de la lampe), atténuation et cône identiques à la roche.
  vec3 toLamp = uLampPos - vWorld;
  float dLamp = length(toLamp);
  vec3 L = toLamp / dLamp;
  float ndl = max(dot(N, L), 0.0);
  float atten = uLampParams.z * smoothstep(uLampParams.x, uLampParams.y, dot(-L, uLampDir)) * smoothstep(0.3, 3.0, dLamp) / (dLamp * dLamp);
  vec3 spec = uLampColor * atten * ndl * min(ggx(N, V, L, uRoughness, uF0), 60.0);

  // Entrée : lueur spéculaire dans la direction de réflexion (pas de reflet planaire).
  vec3 toEntry = uEntryPos - vWorld;
  float dEntry = length(toEntry);
  vec3 Le = toEntry / dEntry;
  float entryAtten = (1.0 - smoothstep(uEntryRange * 0.75, uEntryRange, dEntry)) / (1.0 + 0.05 * dEntry * dEntry);
  float rdot = max(dot(reflect(-V, N), Le), 0.0);
  vec3 entrySpec = uEntryColor * entryAtten * (min(ggx(N, V, Le, uRoughness, uF0), 40.0) * ndl * 6.0 + pow(rdot, 8.0) * 0.25);

  // Corps : turquoise sombre, peu diffusant ; ciel cuit de l'entrée comme faible éclairage.
  vec3 body = vec3(0.02, 0.09, 0.10) * (uLampColor * atten * 0.25 + uSkyColor * 0.08 + 0.05);
  vec3 color = body + spec + entrySpec;

  // Brouillard de la scène (même formule que la roche, facteur gours ×1,5 sous 0,5 m au-dessus de l'eau).
  float sigma = uFogSigma * 1.5;
  float fog = 1.0 - exp(-sigma * sigma * dist * dist);
  vec3 viewDir = -V;
  float facing = pow(max(dot(viewDir, normalize(uEntryPos - cameraPosition)), 0.0), 8.0);
  color = mix(color, mix(uFogColor, uSkyColor * 0.6, facing), fog);

  if (uHdr < 0.5) color = aces(color * uExposure);
  outColor = vec4(max(color, vec3(0.0)), mix(0.55, 1.0, fresnel));
}
`;

/** Uniformes par défaut (lampe, entrée et brouillard recopiés par le rendu depuis ceux de la roche). */
export function waterUniforms() {
  return {
    uLampPos: { value: null }, uLampDir: { value: null }, uLampColor: { value: [1.0, 0.95, 0.85] },
    uLampParams: { value: [Math.cos(38 * Math.PI / 180), Math.cos(25 * Math.PI / 180), 10.0, 0.3] },
    uEntryPos: { value: null }, uEntryColor: { value: [0.72, 0.82, 1.0] }, uEntryRange: { value: 40 },
    uSkyColor: { value: [0.55, 0.7, 1.0] }, uFogColor: { value: [0.02, 0.025, 0.035] }, uFogSigma: { value: 0.0116 },
    uTime: { value: 0 }, uF0: { value: WATER_F0 }, uRoughness: { value: WATER_ROUGHNESS },
    uHdr: { value: 1 }, uExposure: { value: 1.0 },
  };
}
