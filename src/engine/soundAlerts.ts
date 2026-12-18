// Web Audio API synthesizer for Cut And Grave machine connection, disconnection & completion chimes.
// Works offline with zero external audio files and respects browser autoplay policies.

const SOUND_MUTED_KEY = 'cutandgrave_sound_alerts_muted_v1';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function isSoundMuted(): boolean {
  try {
    return localStorage.getItem(SOUND_MUTED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(SOUND_MUTED_KEY, muted ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
}

export function unlockAudioEngine(): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return true;
}

function playToneSequence(
  notes: Array<{ freq: number; startOffset: number; duration: number; type?: OscillatorType; gain?: number }>
): void {
  if (isSoundMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.015;
  for (const n of notes) {
    try {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = n.type ?? 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.startOffset);

      const peak = n.gain ?? 0.16;
      amp.gain.setValueAtTime(0.0001, now + n.startOffset);
      amp.gain.exponentialRampToValueAtTime(peak, now + n.startOffset + 0.02);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + n.startOffset + n.duration);

      osc.connect(amp);
      amp.connect(ctx.destination);
      osc.start(now + n.startOffset);
      osc.stop(now + n.startOffset + n.duration + 0.02);
    } catch {
      // ignore oscillator scheduling errors if context is blocked
    }
  }
}

/** Pleasant ascending 3-note chime when a cutting machine connects */
export function playMachineConnectSound(): void {
  playToneSequence([
    { freq: 523.25, startOffset: 0, duration: 0.13, type: 'triangle', gain: 0.16 }, // C5
    { freq: 659.25, startOffset: 0.09, duration: 0.15, type: 'triangle', gain: 0.18 }, // E5
    { freq: 783.99, startOffset: 0.18, duration: 0.24, type: 'sine', gain: 0.2 }, // G5
  ]);
}

/** Distinct descending 2-note chime when a cutting machine disconnects */
export function playMachineDisconnectSound(): void {
  playToneSequence([
    { freq: 587.33, startOffset: 0, duration: 0.16, type: 'triangle', gain: 0.16 }, // D5
    { freq: 392.0, startOffset: 0.14, duration: 0.28, type: 'sine', gain: 0.18 }, // G4
  ]);
}

/** Celebratory crisp chord chime when a laser cutting job finishes */
export function playJobCompletedSound(): void {
  playToneSequence([
    { freq: 587.33, startOffset: 0, duration: 0.14, type: 'triangle', gain: 0.18 }, // D5
    { freq: 783.99, startOffset: 0.11, duration: 0.15, type: 'triangle', gain: 0.18 }, // G5
    { freq: 987.77, startOffset: 0.22, duration: 0.18, type: 'sine', gain: 0.18 }, // B5
    { freq: 1174.66, startOffset: 0.34, duration: 0.42, type: 'sine', gain: 0.22 }, // D6
  ]);
}

/** Urgent double-beep when a machine enters Alarm / emergency stop */
export function playJobAlarmSound(): void {
  playToneSequence([
    { freq: 880, startOffset: 0, duration: 0.16, type: 'sawtooth', gain: 0.12 },
    { freq: 660, startOffset: 0.2, duration: 0.22, type: 'sawtooth', gain: 0.12 },
  ]);
}

export function getPushNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestPushNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/**
 * Dispatches an OS / PWA Push Notification (via active Service Worker registration when available,
 * falling back to window.Notification). Works on desktop Chrome/Edge/Safari and iOS Home Screen PWAs.
 */
export async function sendCutPushNotification(options: {
  title: string;
  body: string;
  tag: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const payload: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: options.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: options.tag,
    requireInteraction: false,
    vibrate: [220, 100, 220, 100, 320],
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(options.title, payload);
        return true;
      }
    }
  } catch {
    // fall through to window.Notification
  }

  try {
    new Notification(options.title, {
      body: options.body,
      icon: '/pwa-192x192.png',
      tag: options.tag,
    });
    return true;
  } catch {
    return false;
  }
}

