// Installation de la PWA depuis l'accueil (jeux qui l'activent : `game.ui.install`). Chrome, Edge et Samsung Internet (Android,
// ordinateur) proposent l'installation par l'événement `beforeinstallprompt` : le bouton ouvre leur fenêtre d'installation. Safari
// (iPhone, iPad) et Firefox n'ont pas cet événement : sur un appareil tactile, le bouton explique la manipulation à la main.
// Rien n'est affiché quand le jeu tourne déjà comme application installée. Aucun accès au DOM à l'import.

export const INSTALL_HELP = {
  ios: 'Sur iPhone ou iPad, ouvrez cette page dans Safari, touchez le bouton Partager (le carré avec une flèche), puis « Sur l’écran d’accueil ».',
  other: 'Ouvrez le menu du navigateur (⋮ ou ☰), puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».',
};

/** Le jeu tourne-t-il comme application installée (écran d'accueil, plein écran) ? */
export function isStandalone(win) {
  if (win?.navigator?.standalone === true) return true; // Safari iOS
  return ['standalone', 'fullscreen', 'minimal-ui'].some((m) => win?.matchMedia?.(`(display-mode: ${m})`)?.matches === true);
}

/** iPhone, iPad (iPadOS se présente comme un Mac tactile) ou iPod. */
export function isIos(win) {
  const nav = win?.navigator ?? {};
  return /iPhone|iPad|iPod/.test(nav.userAgent ?? '') || (/Macintosh/.test(nav.userAgent ?? '') && (nav.maxTouchPoints ?? 0) > 1);
}

/**
 * Suit la possibilité d'installer : `state` vaut 'prompt' (fenêtre du navigateur disponible), 'ios' ou 'manual' (explications,
 * appareils tactiles), ou null (rien à proposer). `onChange()` est appelé quand `state` change ; `install()` résout
 * 'accepted' | 'dismissed' | 'help' (explications à afficher : texte dans `help`) | null.
 */
export function createInstaller(win, onChange = () => {}) {
  let deferred = null;
  let installed = isStandalone(win);
  const touch = win?.matchMedia?.('(pointer: coarse)')?.matches === true;
  const onPrompt = (e) => { e.preventDefault?.(); deferred = e; onChange(); };
  const onInstalled = () => { deferred = null; installed = true; onChange(); };
  win?.addEventListener?.('beforeinstallprompt', onPrompt);
  win?.addEventListener?.('appinstalled', onInstalled);
  const api = {
    get state() {
      if (installed) return null;
      if (deferred) return 'prompt';
      if (isIos(win)) return 'ios';
      return touch ? 'manual' : null;
    },
    get help() { return isIos(win) ? INSTALL_HELP.ios : INSTALL_HELP.other; },
    async install() {
      const state = api.state;
      if (state === 'prompt') {
        const prompt = deferred;
        deferred = null; // la fenêtre ne s'ouvre qu'une fois par événement
        await prompt.prompt();
        const choice = await prompt.userChoice.catch(() => null);
        onChange();
        return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
      }
      return state ? 'help' : null;
    },
    dispose() {
      win?.removeEventListener?.('beforeinstallprompt', onPrompt);
      win?.removeEventListener?.('appinstalled', onInstalled);
    },
  };
  return api;
}
