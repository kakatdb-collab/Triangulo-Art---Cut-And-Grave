import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const SW_RELOAD_GUARD_KEY = 'cag_sw_last_reload_ts';

// Register Service Worker on published/production hosts (single-icon iPhone PWA + Web Push + auto-update).
// On AI Studio dev preview hosts (ais-dev-*) or local dev mode, actively unregister any stale SW so
// preview reloads always receive fresh builds with zero extra precache requests or rate-limit bursts.
try {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const isDevPreviewHost =
      typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-');

    if (import.meta.env.PROD && !isDevPreviewHost) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let refreshingOnSwChange = false;

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || refreshingOnSwChange) return;
        try {
          const lastReload = Number(sessionStorage.getItem(SW_RELOAD_GUARD_KEY) || '0');
          if (Date.now() - lastReload < 15_000) return;
          sessionStorage.setItem(SW_RELOAD_GUARD_KEY, String(Date.now()));
        } catch {
          // ignore storage restrictions
        }
        refreshingOnSwChange = true;
        window.location.reload();
      });

      void import('virtual:pwa-register')
        .then(({ registerSW }) => {
          const updateSW = registerSW({
            immediate: true,
            onNeedRefresh() {
              void updateSW(true);
            },
            onRegisteredSW(_swUrl, registration) {
              if (!registration) return;
              const checkForUpdates = () => {
                if (document.visibilityState === 'hidden') return;
                void registration.update().catch(() => {});
              };

              window.setTimeout(checkForUpdates, 10_000);
              window.setInterval(checkForUpdates, 5 * 60 * 1000);
              document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') {
                  checkForUpdates();
                }
              });
            },
          });
        })
        .catch(() => {});
    } else {
      // Dev / AI Studio preview host: unregister any stale Service Worker & clear precache
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister().catch(() => false))))
        .catch(() => {});
      if (typeof caches !== 'undefined') {
        void caches
          .keys()
          .then((keys) =>
            Promise.all(
              keys
                .filter((k) => k.includes('workbox-precache'))
                .map((k) => caches.delete(k).catch(() => false))
            )
          )
          .catch(() => {});
      }
    }
  }
} catch {
  // Never block application boot if Service Worker APIs are restricted (e.g. strict iframe)
}

const rootEl = document.getElementById('root');
if (rootEl) {
  (window as unknown as { __cagAppMounted?: boolean }).__cagAppMounted = true;
  createRoot(rootEl).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}
