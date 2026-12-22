// KAR-02 (DESIGN §3.5–§7.6) : rendu three.js en trois passes — ombres (MeshDepthMaterial, carte 1024²/512²), scène
// (roche + entrée) vers une cible HalfFloat quand `EXT_color_buffer_float` existe, post (ACES, vignette, dithering) vers le
// canvas. Aucun objet three.js n'est créé dans la boucle : tout est alloué à la création ou au changement de taille.
// KAR-03 (DESIGN §6.4) : plans d'eau des gours (un maillage transparent, un appel), ondulation animée par `time`.
// KAR-05 (DESIGN §6, §7.6) : spéléothèmes (un maillage fusionné, un appel, ombres comprises) remaillés dans un budget par frame ;
// humidité de la roche incrémentale (halos des points vivants) ; texture 2D de calcite calculée dans le worker.
import * as THREE from '../vendor/three/three.module.min.js';
import { createCaveGeometry, createSkyGeometry, createPostGeometry, createWaterGeometry, createHumidity } from './mesh.js';
import { CAVE_VERTEX, CAVE_FRAGMENT, caveUniforms } from './shaders/cave.js';
import { SKY_VERTEX, SKY_FRAGMENT, skyUniforms } from './shaders/sky.js';
import { WATER_VERTEX, WATER_FRAGMENT, waterUniforms } from './shaders/water.js';
import { POST_VERTEX, POST_FRAGMENT, postUniforms } from './shaders/post.js';
import { createDepthMaterial } from './shaders/depth.js';
import { SpeleothemMesh, REMESH_BUDGET_MS } from './speleothems.js';
import { cameraBasis, ORBIT } from './camera.js';
import { effectiveDpr } from './quality.js';
import { createRockTexture3D, createCalciteTexture2D } from './textures.js';

const SHADOW_FOV = 80, SHADOW_NEAR = 0.1, SHADOW_FAR = 40;
const BIAS_MATRIX = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const _shadowMatrix = new THREE.Matrix4();
const LAMP_OFFSET = new THREE.Vector3(0.15, -0.05, 0); // vers l'épaule droite, légèrement sous l'œil

const _size = new THREE.Vector2(), _right = new THREE.Vector3(), _up = new THREE.Vector3(), _forward = new THREE.Vector3();
const deviceDpr = () => globalThis.devicePixelRatio ?? 1;
const _lampPos = new THREE.Vector3(), _lampDir = new THREE.Vector3(), _look = new THREE.Vector3();

/** `createRenderer({ canvas, context, cave, sample, gours, reducedMotion, onContextLost, onContextRestored })`. */
export function createRenderer({ canvas, context, cave, reducedMotion = false, onContextLost = () => {}, onContextRestored = () => {} }) {
  const gl = context;
  const hdr = gl.getExtension('EXT_color_buffer_float') !== null;

  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: false, powerPreference: 'high-performance', alpha: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // l'OETF sRGB est faite dans la passe de post
  renderer.autoClear = true;
  renderer.info.autoReset = false;

  // Matériaux (GLSL3 : pas de `#version` ni de `gl_FragColor` dans nos chaînes).
  const caveUniformsMap = caveUniforms(), skyUniformsMap = skyUniforms(), waterUniformsMap = waterUniforms(), postUniformsMap = postUniforms(null);
  const caveMaterial = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: CAVE_VERTEX, fragmentShader: CAVE_FRAGMENT, uniforms: caveUniformsMap });
  const skyMaterial = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, uniforms: skyUniformsMap });
  const waterMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT, uniforms: waterUniformsMap,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const depthMaterial = createDepthMaterial();

  // Scène : roche + entrée + eau + spéléothèmes. Entrée et eau sont masquées pendant la passe d'ombres (elles n'ombrent rien).
  const scene = new THREE.Scene();
  const humidity = createHumidity(cave); // halos d'humidité incrémentaux (KAR-05, §6.3)
  const caveMesh = new THREE.Mesh(createCaveGeometry(cave, humidity.data), caveMaterial);
  humidity.attach(caveMesh.geometry.getAttribute('humide'));
  const skyMesh = new THREE.Mesh(createSkyGeometry(cave.skeleton), skyMaterial);
  const waterMesh = cave.skeleton.gours.length ? new THREE.Mesh(createWaterGeometry(cave.skeleton), waterMaterial) : null;
  scene.add(caveMesh, skyMesh);
  if (waterMesh) scene.add(waterMesh);
  // Spéléothèmes : uniformes de roche partagés (lampe, entrée, brouillard, gours, ombres, HDR) ; texture de calcite facultative.
  const speleothems = new SpeleothemMesh(cave, caveUniformsMap, { humidity });
  scene.add(speleothems.mesh);
  let calciteTexture = null;
  if (cave.calcite) {
    calciteTexture = createCalciteTexture2D(cave.calcite);
    speleothems.uniforms.uCalciteTex.value = calciteTexture;
    speleothems.uniforms.uCalciteOn.value = 1;
  }

  const camera = new THREE.PerspectiveCamera(ORBIT.fovDeg, 1, 0.05, 60);
  const shadowCamera = new THREE.PerspectiveCamera(SHADOW_FOV, 1, SHADOW_NEAR, SHADOW_FAR);

  // Passe de post : triangle plein écran, caméra vide.
  const postScene = new THREE.Scene();
  const postMesh = new THREE.Mesh(createPostGeometry(), new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: POST_VERTEX, fragmentShader: POST_FRAGMENT, uniforms: postUniformsMap, depthTest: false, depthWrite: false,
  }));
  postMesh.frustumCulled = false;
  postScene.add(postMesh);
  const postCamera = new THREE.Camera();

  // Cibles : scène (HalfFloat si dispo) et carte d'ombres (profondeur empaquetée).
  const targetOptions = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false, type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType };
  let mainTarget = new THREE.WebGLRenderTarget(1, 1, targetOptions);
  let shadowTarget = null, shadowSize = 0;
  postUniformsMap.tScene.value = mainTarget.texture;
  for (const u of [caveUniformsMap, skyUniformsMap, waterUniformsMap, postUniformsMap]) { u.uHdr.value = hdr ? 1 : 0; }

  // Uniformes fixes : ouverture et gours.
  const o = cave.skeleton.opening[0];
  caveUniformsMap.uEntryPos.value = new THREE.Vector3(o.x, o.y, o.z);
  // L'eau partage les valeurs (mêmes objets, jamais recréées) de lampe, d'entrée, de ciel et de brouillard de la roche.
  for (const k of ['uLampPos', 'uLampDir', 'uLampColor', 'uLampParams', 'uEntryPos', 'uEntryColor', 'uEntryRange', 'uSkyColor', 'uFogColor', 'uFogSigma']) waterUniformsMap[k].value = caveUniformsMap[k].value;
  const gours = [...cave.skeleton.gours].sort((a, b) => b.r - a.r).slice(0, 2);
  gours.forEach((g, i) => {
    caveUniformsMap.uGours.value.set([g.x, g.z, g.r, g.waterLevel], i * 4);
  });
  caveUniformsMap.uGourCount.value = gours.length;

  // Uniformes réutilisés (aucune allocation par frame) : lampe et matrice d'ombres pointent vers des rayures.
  caveUniformsMap.uLampPos.value = _lampPos;
  caveUniformsMap.uLampDir.value = _lampDir;
  caveUniformsMap.uShadowMatrix.value = _shadowMatrix;
  // (l'eau partage ces objets : le partage a lieu ici, une fois les lampe et matrice d'ombres créées)
  for (const k of ['uLampPos', 'uLampDir']) waterUniformsMap[k].value = caveUniformsMap[k].value;

  // Texture 3D de roche (facultative : sans elle, albédo uni).
  let rockTexture = null;
  if (cave.rock) {
    rockTexture = createRockTexture3D(cave.rock);
    caveUniformsMap.uRockTex.value = rockTexture;
    caveUniformsMap.uRockOn.value = 1;
  }

  let quality = { dpr: effectiveDpr(1.5, deviceDpr()), shadow: 1024 };
  let frame = 0, lost = false;

  canvas.addEventListener('webglcontextlost', (event) => { lost = true; onContextLost(event); });
  canvas.addEventListener('webglcontextrestored', (event) => { lost = false; onContextRestored(event); });

  function ensureShadowTarget(size) {
    if (size === shadowSize) return;
    if (shadowTarget) shadowTarget.dispose();
    shadowSize = size;
    shadowTarget = size ? new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, stencilBuffer: false }) : null;
    caveUniformsMap.uShadowMap.value = shadowTarget ? shadowTarget.texture : null;
    if (shadowTarget) caveUniformsMap.uShadowTexel.value = [1 / size, 1 / size];
    caveUniformsMap.uShadowOn.value = shadowTarget ? 1 : 0;
  }

  /** Applique un état du contrôleur de qualité (DPR, taille d'ombres). */
  function applyQuality(state) {
    quality = { dpr: effectiveDpr(state.dpr, deviceDpr()), shadow: state.shadow };
    renderer.setPixelRatio(quality.dpr);
    ensureShadowTarget(quality.shadow);
    resize();
  }

  /** Adapte la taille du canvas (buffer = CSS × DPR) et de la cible de scène. */
  function resize() {
    const w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
    renderer.getSize(_size);
    if (renderer.getPixelRatio() === quality.dpr && _size.x === w && _size.y === h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.getDrawingBufferSize(_size);
    mainTarget.setSize(_size.x, _size.y);
  }

  /** Positionne la caméra et la lampe depuis l'état d'orbite, remaille les spéléothems (`sim` : { state, climate }), puis rend
   *  les trois passes. `time` : secondes (ondulation). */
  function render(cam, time = 0, sim = null) {
    if (lost) return;
    renderer.info.reset();
    const basis = cameraBasis(cam, _right, _up);
    camera.position.copy(basis.pos);
    camera.lookAt(cam.target);
    camera.updateMatrixWorld();
    if (sim) {
      renderer.getDrawingBufferSize(_size);
      speleothems.update(sim.state, camera, { heightPx: _size.y, climate: sim.climate, budgetMs: REMESH_BUDGET_MS });
    }
    _forward.copy(basis.forward).addScaledVector(_up, -0.08).normalize();
    _lampPos.copy(camera.position).addScaledVector(_right, LAMP_OFFSET.x).addScaledVector(_up, LAMP_OFFSET.y);
    _lampDir.copy(_forward);

    if (shadowTarget) {
      shadowCamera.position.copy(_lampPos);
      shadowCamera.lookAt(_look.copy(_lampPos).add(_lampDir));
      shadowCamera.updateMatrixWorld();
      _shadowMatrix.copy(BIAS_MATRIX).multiply(shadowCamera.projectionMatrix).multiply(shadowCamera.matrixWorldInverse);
      skyMesh.visible = false;
      if (waterMesh) waterMesh.visible = false;
      scene.overrideMaterial = depthMaterial;
      renderer.setRenderTarget(shadowTarget);
      renderer.render(scene, shadowCamera);
      scene.overrideMaterial = null;
      skyMesh.visible = true;
      if (waterMesh) waterMesh.visible = true;
    }
    waterUniformsMap.uTime.value = reducedMotion ? 0 : time;

    renderer.setRenderTarget(mainTarget);
    renderer.render(scene, camera);

    postUniformsMap.uFrame.value = reducedMotion ? 0 : (frame & 1023);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCamera);
    frame += 1;
  }

  /** Statistiques de la dernière frame : appels de dessin, triangles, DPR, ombres, HDR, triangles de spéléothèmes. */
  function stats() {
    return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, dpr: quality.dpr, shadow: shadowSize, hdr, speleothems: speleothems.triangles };
  }

  applyQuality(quality);

  function dispose() {
    mainTarget.dispose();
    if (shadowTarget) shadowTarget.dispose();
    caveMesh.geometry.dispose(); skyMesh.geometry.dispose(); postMesh.geometry.dispose();
    if (waterMesh) waterMesh.geometry.dispose();
    speleothems.dispose();
    caveMaterial.dispose(); skyMaterial.dispose(); waterMaterial.dispose(); depthMaterial.dispose(); postMesh.material.dispose();
    if (rockTexture) rockTexture.dispose();
    if (calciteTexture) calciteTexture.dispose();
    renderer.dispose();
  }

  return { render, resize, applyQuality, stats, dispose, renderer, scene, camera, speleothems, get lost() { return lost; } };
}
