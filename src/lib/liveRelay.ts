import { auth } from './firebase';
import type { RemoteCameraCommand, RemoteLiveFeedDoc } from '../types/cad';

/**
 * High-Capacity Real-Time Station Relay & Lock-Screen Web Push Client
 *
 * Offloads high-frequency webcam frames (up to 520 KB), full un-decimated G-Code
 * (up to 1.2 MB), and 1Hz cutting telemetry from Firestore onto the Express SSE relay.
 * Cuts Firestore read/write quota usage by >95% while providing >8x larger payload capacity.
 */

export const MAX_RELAY_GCODE_CHARS = 1_100_000;
export const MAX_RELAY_FRAME_CHARS = 520_000;

let rateLimitCooldownUntilMs = 0;
let pushInFlight = false;
type LiveRelayPushInput = {
  stationId: string;
  stationName: string;
  cameraActive: boolean;
  frameDataUrl?: string | null;
  clearCameraCommand?: boolean;
  machineConnected: boolean;
  machineStatus: RemoteLiveFeedDoc['machineStatus'];
  laserPowerWatts: number;
  wposX: number;
  wposY: number;
  wposZ: number;
  liveSpindleS: number;
  jobRunning: boolean;
  jobPaused: boolean;
  jobLineCurrent: number;
  jobLineTotal: number;
  activeLineIndex?: number;
  activeLineText?: string;
  progressPct: number;
  projectName: string;
  materialName: string;
  machineName: string;
  sheetWidthMm: number;
  sheetHeightMm: number;
  simGcodeCompact?: string;
};
let pendingRelayPush: LiveRelayPushInput | null = null;

function triggerRateLimitCooldown(ms = 30_000) {
  rateLimitCooldownUntilMs = Math.max(rateLimitCooldownUntilMs, Date.now() + ms);
}

function isRateLimitedNow(): boolean {
  return Date.now() < rateLimitCooldownUntilMs;
}

async function getAuthHeaders(): Promise<Record<string, string> | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const token = await user.getIdToken();
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  } catch {
    return null;
  }
}

export async function pushStationLiveRelay(
  input: LiveRelayPushInput
): Promise<{ ok: boolean; remoteViewerCount?: number }> {
  if (isRateLimitedNow()) return { ok: false };
  if (pushInFlight) {
    // Coalesce latest state while preserving any non-empty frame, G-Code, or clearCameraCommand flag
    pendingRelayPush = {
      ...(pendingRelayPush ?? input),
      ...input,
      frameDataUrl:
        input.frameDataUrl !== undefined
          ? input.frameDataUrl
          : pendingRelayPush?.frameDataUrl,
      simGcodeCompact:
        input.simGcodeCompact !== undefined
          ? input.simGcodeCompact
          : pendingRelayPush?.simGcodeCompact,
      clearCameraCommand: Boolean(
        input.clearCameraCommand || pendingRelayPush?.clearCameraCommand
      ),
    };
    return { ok: false };
  }
  const headers = await getAuthHeaders();
  if (!headers) return { ok: false };
  pushInFlight = true;
  let result: { ok: boolean; remoteViewerCount?: number } = { ok: false };
  try {
    const res = await fetch(`/api/live/station/${encodeURIComponent(input.stationId)}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    });
    if (res.status === 429) {
      triggerRateLimitCooldown(30_000);
      return { ok: false };
    }
    if (!res.ok) return { ok: false };
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      remoteViewerCount?: number;
    };
    result = {
      ok: true,
      remoteViewerCount:
        typeof data.remoteViewerCount === 'number' ? data.remoteViewerCount : undefined,
    };
    return result;
  } catch {
    return { ok: false };
  } finally {
    pushInFlight = false;
    const next = pendingRelayPush;
    pendingRelayPush = null;
    if (next && !isRateLimitedNow()) {
      void pushStationLiveRelay(next);
    }
  }
}

export async function sendRelayCameraCommand(
  stationId: string,
  cameraCommand: RemoteCameraCommand
): Promise<boolean> {
  if (isRateLimitedNow()) return false;
  const headers = await getAuthHeaders();
  if (!headers) return false;
  try {
    const res = await fetch(`/api/live/station/${encodeURIComponent(stationId)}/command`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ cameraCommand }),
    });
    if (res.status === 429) {
      triggerRateLimitCooldown(30_000);
      return false;
    }
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteStationFromRelay(stationId: string): Promise<void> {
  if (isRateLimitedNow()) return;
  const headers = await getAuthHeaders();
  if (!headers) return;
  try {
    const res = await fetch(`/api/live/station/${encodeURIComponent(stationId)}`, {
      method: 'DELETE',
      headers,
    });
    if (res.status === 429) triggerRateLimitCooldown(30_000);
  } catch {
    // non-fatal
  }
}

export async function fetchStationLiveRelayList(): Promise<RemoteLiveFeedDoc[]> {
  if (isRateLimitedNow()) return [];
  const headers = await getAuthHeaders();
  if (!headers) return [];
  try {
    const res = await fetch('/api/live/stations', { headers });
    if (res.status === 429) {
      triggerRateLimitCooldown(30_000);
      return [];
    }
    if (!res.ok) return [];
    const data = (await res.json()) as { feeds?: RemoteLiveFeedDoc[] };
    return Array.isArray(data.feeds) ? data.feeds : [];
  } catch {
    return [];
  }
}

export interface LiveRelaySubscribeOptions {
  role?: 'desktop' | 'mobile';
  clientStationId?: string;
  onConnectionChange?: (connected: boolean) => void;
  onViewerCountChange?: (remoteViewerCount: number) => void;
}

/**
 * Subscribe to real-time SSE live station updates (webcam frames, G-Code, cutting progress, camera commands)
 * for the signed-in user with automatic ticket refresh, viewer-count awareness & rate-limit-safe backoff.
 */
export function subscribeLiveRelayFeeds(
  onFeeds: (feeds: RemoteLiveFeedDoc[]) => void,
  onConnectionChangeOrOpts?: ((connected: boolean) => void) | LiveRelaySubscribeOptions
): () => void {
  const opts: LiveRelaySubscribeOptions =
    typeof onConnectionChangeOrOpts === 'function'
      ? { onConnectionChange: onConnectionChangeOrOpts }
      : onConnectionChangeOrOpts ?? {};

  let closed = false;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let backoffMs = 3_000;

  const scheduleReconnect = (delayMs: number) => {
    if (closed) return;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, delayMs);
  };

  const connect = async () => {
    if (closed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      scheduleReconnect(10_000);
      return;
    }
    if (isRateLimitedNow()) {
      opts.onConnectionChange?.(false);
      scheduleReconnect(Math.max(15_000, rateLimitCooldownUntilMs - Date.now() + 1000));
      return;
    }

    const headers = await getAuthHeaders();
    if (!headers || closed) {
      opts.onConnectionChange?.(false);
      scheduleReconnect(5_000);
      return;
    }

    try {
      const ticketRes = await fetch('/api/live/ticket', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          role: opts.role ?? 'desktop',
          clientStationId: opts.clientStationId ?? '',
        }),
      });
      if (ticketRes.status === 429) {
        triggerRateLimitCooldown(30_000);
        opts.onConnectionChange?.(false);
        backoffMs = Math.min(60_000, Math.max(30_000, backoffMs * 2));
        scheduleReconnect(backoffMs);
        return;
      }
      if (!ticketRes.ok || closed) {
        throw new Error('ticket failed');
      }
      const { ticket } = (await ticketRes.json()) as { ticket?: string };
      if (!ticket || closed) throw new Error('missing ticket');

      es = new EventSource(`/api/live/stream?ticket=${encodeURIComponent(ticket)}`);

      es.onopen = () => {
        backoffMs = 3_000;
        opts.onConnectionChange?.(true);
      };

      es.addEventListener('feeds', (ev: MessageEvent) => {
        try {
          const parsed = JSON.parse(ev.data) as { feeds?: RemoteLiveFeedDoc[] };
          if (Array.isArray(parsed.feeds)) {
            onFeeds(parsed.feeds);
          }
        } catch {
          // ignore malformed payload
        }
      });

      es.addEventListener('viewers', (ev: MessageEvent) => {
        try {
          const parsed = JSON.parse(ev.data) as { remoteViewerCount?: number };
          if (typeof parsed.remoteViewerCount === 'number') {
            opts.onViewerCountChange?.(parsed.remoteViewerCount);
          }
        } catch {
          // ignore malformed payload
        }
      });

      es.onerror = () => {
        opts.onConnectionChange?.(false);
        es?.close();
        es = null;
        if (!closed) {
          scheduleReconnect(backoffMs);
          backoffMs = Math.min(60_000, Math.round(backoffMs * 2));
        }
      };
    } catch {
      opts.onConnectionChange?.(false);
      if (!closed) {
        scheduleReconnect(backoffMs);
        backoffMs = Math.min(60_000, Math.round(backoffMs * 2));
      }
    }
  };

  // Small initial jitter so SSE ticket doesn't compete with initial module boot burst
  scheduleReconnect(1200);

  return () => {
    closed = true;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    if (es) {
      es.close();
      es = null;
    }
    opts.onConnectionChange?.(false);
  };
}

/**
 * Merges high-frequency Express live relay feeds with Firestore fallback feeds,
 * always keeping the fresher timestamp (and preferring relay frame/G-Code & exact activeLineText when present).
 */
export function mergeLiveFeeds(
  firestoreFeeds: RemoteLiveFeedDoc[],
  relayFeeds: RemoteLiveFeedDoc[]
): RemoteLiveFeedDoc[] {
  const byId = new Map<string, RemoteLiveFeedDoc>();
  for (const f of firestoreFeeds) {
    byId.set(f.stationId, f);
  }
  for (const rf of relayFeeds) {
    const existing = byId.get(rf.stationId);
    if (!existing) {
      byId.set(rf.stationId, rf);
      continue;
    }
    const rfMs = Date.parse(rf.updatedAt || '');
    const exMs = Date.parse(existing.updatedAt || '');
    const relayNewer =
      (Number.isFinite(rfMs) ? rfMs : 0) >= (Number.isFinite(exMs) ? exMs : 0) - 1500;
    const pickFrame = (primary?: string | null, secondary?: string | null): string | undefined =>
      (primary && primary.length > 0 ? primary : undefined) ||
      (secondary && secondary.length > 0 ? secondary : undefined);
    const pickGcode = (primary?: string | null, secondary?: string | null): string | undefined => {
      const p = primary && primary.length > 0 ? primary : undefined;
      const s = secondary && secondary.length > 0 ? secondary : undefined;
      if (p && s) return s.length > p.length * 1.25 ? s : p;
      return p || s;
    };

    if (relayNewer) {
      byId.set(rf.stationId, {
        ...existing,
        ...rf,
        frameDataUrl: pickFrame(rf.frameDataUrl, existing.frameDataUrl),
        simGcodeCompact: pickGcode(rf.simGcodeCompact, existing.simGcodeCompact),
        activeLineText: rf.activeLineText ?? existing.activeLineText,
        activeLineIndex: rf.activeLineIndex ?? existing.activeLineIndex,
      });
    } else {
      byId.set(rf.stationId, {
        ...rf,
        ...existing,
        frameDataUrl: pickFrame(existing.frameDataUrl, rf.frameDataUrl),
        simGcodeCompact: pickGcode(existing.simGcodeCompact, rf.simGcodeCompact),
        activeLineText: existing.activeLineText ?? rf.activeLineText,
        activeLineIndex: existing.activeLineIndex ?? rf.activeLineIndex,
      });
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );
}

// ============================================================================
// True Lock-Screen Web Push Subscription & Trigger Helpers (iOS 16.4+ PWA & Android)
// ============================================================================

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

export interface WebPushSubscribeResult {
  ok: boolean;
  subscribedCount?: number;
  needsHomeScreenInstall?: boolean;
  reason?: string;
}

/**
 * Registers the current browser/PWA with the server's VAPID Web Push key so the
 * device receives OS notifications even when the screen is locked and Safari/PWA is suspended.
 */
export async function subscribeDeviceToWebPush(
  deviceLabel?: string
): Promise<WebPushSubscribeResult> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return { ok: false, reason: 'Service Worker não disponível neste navegador.' };
  }
  if (isIosDevice() && !isStandalonePwa()) {
    return {
      ok: false,
      needsHomeScreenInstall: true,
      reason:
        'No iPhone, para receber Push com a tela bloqueada, toque em Compartilhar → "Adicionar à Tela de Início" e abra o app pelo ícone instalado.',
    };
  }
  if (!('PushManager' in window)) {
    return {
      ok: false,
      reason: 'Web Push não suportado neste navegador.',
    };
  }

  const headers = await getAuthHeaders();
  if (!headers) {
    return { ok: false, reason: 'Faça login na sua conta para ativar o Push remoto.' };
  }

  try {
    const keyRes = await fetch('/api/push/public-key', { headers });
    if (!keyRes.ok) {
      return { ok: false, reason: 'Servidor de notificações indisponível no momento.' };
    }
    const { publicKey } = (await keyRes.json()) as { publicKey?: string };
    if (!publicKey) {
      return { ok: false, reason: 'Chave pública VAPID não recebida.' };
    }

    const reg = await navigator.serviceWorker.ready;
    if (!reg.pushManager) {
      return { ok: false, reason: 'PushManager indisponível no Service Worker.' };
    }

    let sub = await reg.pushManager.getSubscription();
    // If existing subscription uses a different applicationServerKey, renew it cleanly
    const expectedKey = urlBase64ToUint8Array(publicKey);
    if (sub && sub.options?.applicationServerKey) {
      const currentKey = new Uint8Array(sub.options.applicationServerKey);
      const mismatch =
        currentKey.length !== expectedKey.length ||
        currentKey.some((b, idx) => b !== expectedKey[idx]);
      if (mismatch) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
      }
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKey,
      });
    }

    const subJson = sub.toJSON();
    const saveRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        subscription: subJson,
        deviceLabel:
          deviceLabel ||
          (isIosDevice()
            ? 'iPhone PWA'
            : /Android/i.test(navigator.userAgent)
            ? 'Android PWA'
            : 'Computador'),
      }),
    });
    if (!saveRes.ok) {
      const errData = (await saveRes.json().catch(() => ({}))) as { error?: string };
      return { ok: false, reason: errData.error || 'Falha ao salvar inscrição Push.' };
    }
    const data = (await saveRes.json()) as { subscribedCount?: number };
    return { ok: true, subscribedCount: data.subscribedCount ?? 1 };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Erro ao registrar Web Push.',
    };
  }
}

export async function triggerServerWebPush(payload: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  type?: 'completed' | 'alarm' | 'cancelled' | 'test';
}): Promise<{ sent: number; total: number }> {
  const headers = await getAuthHeaders();
  if (!headers) return { sent: 0, total: 0 };
  try {
    const res = await fetch('/api/push/notify', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { sent: 0, total: 0 };
    const data = (await res.json()) as { sent?: number; total?: number };
    return { sent: data.sent ?? 0, total: data.total ?? 0 };
  } catch {
    return { sent: 0, total: 0 };
  }
}

export async function sendTestServerWebPush(): Promise<{
  ok: boolean;
  sent: number;
  total: number;
  error?: string;
}> {
  const headers = await getAuthHeaders();
  if (!headers) return { ok: false, sent: 0, total: 0, error: 'Não autenticado.' };
  try {
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      sent?: number;
      total?: number;
      error?: string;
    };
    return {
      ok: res.ok && Boolean(data.ok),
      sent: data.sent ?? 0,
      total: data.total ?? 0,
      error: data.error,
    };
  } catch {
    return { ok: false, sent: 0, total: 0, error: 'Falha de rede ao testar Push.' };
  }
}
