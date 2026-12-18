import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register Service Worker with autoUpdate so mobile PWAs always get the newest UI & Push handler
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (registration) {
      // Periodically check for PWA updates so installed iPhones never get stuck on old versions
      window.setInterval(() => {
        void registration.update().catch(() => {});
      }, 5 * 60 * 1000);
    }
  },
});

createRoot(document.getElementById('root')!).render(<App />);
