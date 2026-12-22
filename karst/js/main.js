// KAR-02 : amorçage — la génération (KAR-01) et le rendu three.js (KAR-02) se rejoignent ici. En navigateur seulement ;
// les tests Node importent les modules purs (`engine/`, `gl/`) directement.
import { startApp } from './ui/boot.js';
import { VERSION } from './version.js';

export { seedFromSearch, generate, generateSync, generateInWorker } from './ui/generate.js';
export { VERSION } from './version.js';

if (typeof document !== 'undefined') {
  const app = await startApp();
  if (new URLSearchParams(location.search).get('debug') === '1') window.karst = app;
}
