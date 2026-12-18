const INSTANCE_ID_KEY = 'cag_tab_instance_id';
const COMPUTER_NAME_STORAGE_KEY = 'cag_computer_name_v1';
const LEGACY_SESSION_LABEL_KEY = 'cag_tab_instance_label';

function randomShortTag(): string {
  const bytes = new Uint8Array(2);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

/**
 * Derives a clear, human-readable computer name from the current machine's OS / LAN hostname.
 * Persists in localStorage so this physical computer always keeps the same name across sessions
 * and lets the user rename it freely at any time.
 */
export function detectDefaultComputerName(): string {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return `Computador-${randomShortTag()}`;
  }

  // 1. If accessed on a real LAN/local computer hostname (e.g., oficina-pc.local or desktop-laser), use it directly!
  const host = (window.location.hostname || '').trim();
  const isGenericCloudOrIp =
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.endsWith('.run.app') ||
    host.endsWith('.web.app') ||
    host.endsWith('.firebaseapp.com') ||
    host.endsWith('.vercel.app') ||
    host.endsWith('.netlify.app');

  if (!isGenericCloudOrIp) {
    const cleanHost = host.replace(/\.local$/i, '').split('.')[0];
    if (cleanHost && cleanHost.length >= 2) {
      return cleanHost.slice(0, 40);
    }
  }

  // 2. Otherwise identify the computer model / OS cleanly (MacBook, PC Windows, Linux, iPhone, iPad)
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; mobile?: boolean; brands?: Array<{ brand: string }> };
  };
  const ua = navigator.userAgent || '';
  const platform = (nav.userAgentData?.platform || navigator.platform || '').toLowerCase();

  let base = 'Computador';
  if (/iphone/i.test(ua)) {
    base = 'iPhone';
  } else if (/ipad/i.test(ua) || (platform.includes('mac') && navigator.maxTouchPoints > 1)) {
    base = 'iPad';
  } else if (/android/i.test(ua)) {
    base = 'Android';
  } else if (platform.includes('mac') || /macintosh|mac os x/i.test(ua)) {
    base = 'Mac · macOS';
  } else if (platform.includes('win') || /windows nt/i.test(ua)) {
    const isWin10Plus = /windows nt 10/i.test(ua);
    base = isWin10Plus ? 'PC Windows' : 'PC Windows';
  } else if (platform.includes('linux') || /linux/i.test(ua)) {
    base = 'PC Linux';
  } else if (/cros/i.test(ua)) {
    base = 'Chromebook';
  }

  return `${base} (${randomShortTag()})`;
}

export function getInstanceId(): string {
  // Persist station ID in localStorage so the same physical PC keeps its station identity across reloads,
  // while still isolating multiple open tabs if needed via sessionStorage mirror.
  let id = sessionStorage.getItem(INSTANCE_ID_KEY);
  if (!id) {
    try {
      const saved = localStorage.getItem(INSTANCE_ID_KEY);
      if (saved) id = saved;
    } catch {
      // ignore
    }
  }
  if (!id) {
    const raw =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `inst-${Date.now()}-${randomShortTag()}`;
    id = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    try {
      localStorage.setItem(INSTANCE_ID_KEY, id);
    } catch {
      // ignore
    }
  }
  sessionStorage.setItem(INSTANCE_ID_KEY, id);
  return id;
}

export function getInstanceLabel(): string {
  try {
    const persisted = localStorage.getItem(COMPUTER_NAME_STORAGE_KEY);
    if (persisted && persisted.trim().length > 0) {
      sessionStorage.setItem(LEGACY_SESSION_LABEL_KEY, persisted.trim());
      return persisted.trim();
    }
  } catch {
    // ignore storage errors
  }

  const sessionLegacy = sessionStorage.getItem(LEGACY_SESSION_LABEL_KEY);
  if (sessionLegacy && !sessionLegacy.startsWith('Estação #')) {
    try {
      localStorage.setItem(COMPUTER_NAME_STORAGE_KEY, sessionLegacy);
    } catch {
      // ignore
    }
    return sessionLegacy;
  }

  const detected = detectDefaultComputerName();
  try {
    localStorage.setItem(COMPUTER_NAME_STORAGE_KEY, detected);
  } catch {
    // ignore
  }
  sessionStorage.setItem(LEGACY_SESSION_LABEL_KEY, detected);
  return detected;
}

export function setInstanceLabel(next: string): string {
  const clean = next.trim().slice(0, 50) || getInstanceLabel();
  try {
    localStorage.setItem(COMPUTER_NAME_STORAGE_KEY, clean);
  } catch {
    // ignore
  }
  sessionStorage.setItem(LEGACY_SESSION_LABEL_KEY, clean);
  return clean;
}
