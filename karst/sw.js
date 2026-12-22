// COM-02 (DESIGN-plateforme §5.7, D10) : gabarit de service worker de common, adapté par KAR-01 (aucune ressource externe).
// Les trois lignes ci-dessous sont des marqueurs remplacés par `buildGame` (common/tools/build-game.mjs) : ne pas les reformater.
// En dev (non construit), PRECACHE est vide : le service worker n'est d'ailleurs pas enregistré sur localhost.
const CACHE_PREFIX = 'kar-';
const CACHE_VERSION = 'kar-0.1.0';
const PRECACHE = [
  './',
  './common/ai/turn-driver.js',
  './common/engine/rng.js',
  './common/game.js',
  './common/net/clock.js',
  './common/net/protocol.js',
  './common/net/session.js',
  './common/net/transport-local.js',
  './common/net/transport-memory.js',
  './common/net/transport-peer.js',
  './common/ui/dialogs.js',
  './common/ui/home.js',
  './common/ui/install.js',
  './common/ui/lobby.js',
  './common/ui/local-controller.js',
  './common/ui/net-bar.js',
  './common/ui/net-controller.js',
  './common/ui/player-name.js',
  './common/ui/shell.css',
  './common/ui/shell.js',
  './common/ui/solo-setup.js',
  './common/ui/stage.js',
  './common/ui/storage.js',
  './common/ui/svg.js',
  './common/ui/toast.js',
  './css/app.css',
  './icon-192.png',
  './icon-512.png',
  './icon.svg',
  './index.html',
  './js/engine/cave-worker.js',
  './js/engine/cave.js',
  './js/engine/climate.js',
  './js/engine/drips.js',
  './js/engine/growth.js',
  './js/engine/noise.js',
  './js/engine/rock-texture.js',
  './js/engine/sim.js',
  './js/gl/camera.js',
  './js/gl/mesh.js',
  './js/gl/quality.js',
  './js/gl/renderer.js',
  './js/gl/shaders/cave.js',
  './js/gl/shaders/commun.js',
  './js/gl/shaders/depth.js',
  './js/gl/shaders/post.js',
  './js/gl/shaders/sky.js',
  './js/gl/shaders/speleothem.js',
  './js/gl/shaders/water.js',
  './js/gl/speleothems.js',
  './js/gl/textures.js',
  './js/main.js',
  './js/ui/boot.js',
  './js/ui/cards.js',
  './js/ui/controls.js',
  './js/ui/generate.js',
  './js/ui/timebar.js',
  './js/vendor/three/three.LICENSE',
  './js/vendor/three/three.core.min.js',
  './js/vendor/three/three.module.min.js',
  './js/version.js',
  './manifest.json',
];

// Karst ne charge aucune ressource distante : tout est local, addAll suffit.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

// Ne purge que les caches de ce jeu (`<préfixe>-*`) : les jeux partagent l'origine (…/gamespub/).
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_VERSION).map((k) => caches.delete(k)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Hors origine : on n'intercepte rien (Karst n'a aucune ressource distante).
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match(req, { ignoreSearch: true })
        .then((hit) => hit || caches.match('./index.html'))
        .then((hit) => hit || fetch(req)),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    }),
  );
});
