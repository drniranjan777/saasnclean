/**
 * The panel as an app: it can be installed on a computer or tablet and opens in a window of its own (public/sw.js,
 * public/manifest.webmanifest). Browsers offer it once per page load; the offer is kept for the Install button.
 */
let offer = null;
const listeners = new Set();
const tell = () => listeners.forEach((fn) => fn());

export const startPwa = () => {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; tell(); });
  window.addEventListener('appinstalled', () => { offer = null; tell(); });
  // Not on the development server: it would keep serving old files
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* works as a page */ }); });
  }
};

/** For useSyncExternalStore: can it be installed now? */
export const watchInstall = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const canInstall = () => !!offer;
export const install = async () => {
  if (!offer) return;
  const now = offer;
  offer = null; // an offer can be used once
  tell();
  await now.prompt();
};
