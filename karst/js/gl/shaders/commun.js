// KAR-02 (DESIGN §7.5) : fonctions GLSL ES 3.00 partagées (raccord ACES de Narkowicz, OETF sRGB, bruit).
// KAR-03 (DESIGN §6.3, §7.3) : bruit 3D procédural (flaques, ondulation de l'eau ; sans lecture de texture), GGX et Schlick.
// Concaténées en tête des fragments : aucune directive `#version` ici (THREE.GLSL3 l'ajoute).

export const COMMUN = /* glsl */`
precision highp sampler2D; // textures HalfFloat lues en pleine précision (fragments uniquement)

const float PI = 3.14159265;

// Raccord tonal ACES (Narkowicz 2015), appliqué en espace linéaire dans la passe de post-traitement (ou dans le
// fragment de la scène quand les cibles HalfFloat sont indispo).
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

// OETF sRGB (linéaire → sRGB), appliquée en toute dernière opération avant l'écran.
vec3 toSRGB(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

// Bruit de valeur 3D en [−1 ; 1], deux octaves, sans texture (flaques de la roche, ondulation des gours).
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z) * 2.0 - 1.0;
}
float fbm2o(vec3 p) {
  return 0.6667 * noise3(p) + 0.3333 * noise3(p * 2.03 + 17.1);
}

// Fresnel de Schlick et spéculaire GGX (monolongueur d'onde) : rugosité par matériau et humidité (§7.3).
float schlick(float cosTheta, float f0) {
  return f0 + (1.0 - f0) * pow(1.0 - cosTheta, 5.0);
}
float ggx(vec3 N, vec3 V, vec3 L, float roughness, float f0) {
  vec3 H = normalize(V + L);
  float ndh = max(dot(N, H), 0.0), ndv = max(dot(N, V), 1e-3), ndl = max(dot(N, L), 0.0);
  float vdh = max(dot(V, H), 0.0), a = roughness * roughness, a2 = a * a;
  float d = a2 / (PI * pow(ndh * ndh * (a2 - 1.0) + 1.0, 2.0));
  float k = (roughness + 1.0) * (roughness + 1.0) / 8.0;
  float g = (ndv / (ndv * (1.0 - k) + k)) * (ndl / (ndl * (1.0 - k) + k));
  return d * g * schlick(vdh, f0) / (4.0 * ndv * ndl + 1e-4);
}

// Bruit blanc en [0, 1] (dithering) : entier → float sans texture.
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;
