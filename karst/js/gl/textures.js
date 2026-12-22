// KAR-02 (DESIGN §6.1) : texture 3D de roche (`engine/rock-texture.js`, RGBA8) chargée en `THREE.Data3DTexture` répétable,
// filtrage trilinéaire. Échantillonnée en espace objet à deux échelles dans le shader de la roche : aucune coordonnée de texture.
// KAR-03 (DESIGN §6.2) : texture 2D de calcite (`createCalciteTexture`) en `THREE.DataTexture`, répétable, pour les spéléothèmes (KAR-05).
import * as THREE from '../vendor/three/three.module.min.js';

/** `createRockTexture3D(data, size)` → THREE.Data3DTexture ; `data` : Uint8Array(size³ × 4). */
export function createRockTexture3D(data, size = 64) {
  const texture = new THREE.Data3DTexture(data, size, size, size);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** `createCalciteTexture2D(data, size = 256)` → THREE.DataTexture ; `data` : Uint8Array(size² × 4), répétable en u et v. */
export function createCalciteTexture2D(data, size = 256) {
  if (data.length !== size * size * 4) throw new Error(`calcite : ${data.length} octets, attendu ${size * size * 4}`);
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace; // données (traînées, impuretés), pas une couleur
  texture.needsUpdate = true;
  return texture;
}
