import type { RemoteCameraCommand, RemoteLiveFeedDoc } from '../types/cad';

/**
 * Browser-Local Companion Bridge & Remote Process Inspection Frame Renderer
 *
 * Enables same-browser desktop <-> mobile companion (?iphone=1) live cut simulation
 * and frame inspection without weakening Firebase Auth or Firestore rules.
 */

const LOCAL_FEED_STORAGE_KEY = 'cag_local_companion_feed_v1';
const LOCAL_CAM_CMD_KEY = 'cag_local_companion_cam_cmd_v1';
const LOCAL_JOB_CMD_KEY = 'cag_local_companion_job_cmd_v1';
const CHANNEL_NAME = 'cutandgrave_local_companion_v1';
const LOCAL_FEED_MAX_AGE_MS = 10 * 60 * 1000;

export interface LocalCameraCommandEvent {
  stationId: string;
  command: RemoteCameraCommand;
  ts: number;
}

export interface LocalJobCommandEvent {
  stationId: string;
  command: 'pause' | 'resume' | 'cancel';
  ts: number;
}

type BridgeMessage =
  | { kind: 'feed'; payload: RemoteLiveFeedDoc }
  | { kind: 'cam-cmd'; payload: LocalCameraCommandEvent }
  | { kind: 'job-cmd'; payload: LocalJobCommandEvent };

let sharedChannel: BroadcastChannel | null = null;
function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

export function publishLocalCompanionFeed(feed: RemoteLiveFeedDoc): void {
  if (typeof window === 'undefined') return;
  try {
    // Keep localStorage copy compact so quota is never exceeded by huge base64 frames
    const storageCopy: RemoteLiveFeedDoc = {
      ...feed,
      frameDataUrl:
        feed.frameDataUrl && feed.frameDataUrl.length <= 220_000 ? feed.frameDataUrl : undefined,
      simGcodeCompact:
        feed.simGcodeCompact && feed.simGcodeCompact.length <= 320_000
          ? feed.simGcodeCompact
          : feed.simGcodeCompact?.slice(0, 320_000),
    };
    window.localStorage.setItem(LOCAL_FEED_STORAGE_KEY, JSON.stringify(storageCopy));
  } catch {
    // Fallback without frameDataUrl if storage quota is tight
    try {
      const leanCopy: RemoteLiveFeedDoc = {
        ...feed,
        frameDataUrl: undefined,
        simGcodeCompact: feed.simGcodeCompact?.slice(0, 120_000),
      };
      window.localStorage.setItem(LOCAL_FEED_STORAGE_KEY, JSON.stringify(leanCopy));
    } catch {
      // ignore storage errors
    }
  }

  try {
    const ch = getBroadcastChannel();
    ch?.postMessage({ kind: 'feed', payload: feed } satisfies BridgeMessage);
  } catch {
    // ignore BroadcastChannel failures
  }
}

export function readLatestLocalCompanionFeed(): RemoteLiveFeedDoc | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_FEED_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RemoteLiveFeedDoc;
    if (!parsed || typeof parsed !== 'object' || !parsed.stationId) return null;
    const updatedMs = Date.parse(parsed.updatedAt || '');
    if (!Number.isFinite(updatedMs) || Date.now() - updatedMs > LOCAL_FEED_MAX_AGE_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function subscribeLocalCompanionFeed(
  onFeed: (feed: RemoteLiveFeedDoc) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const initial = readLatestLocalCompanionFeed();
  if (initial) onFeed(initial);

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== LOCAL_FEED_STORAGE_KEY || !ev.newValue) return;
    try {
      const parsed = JSON.parse(ev.newValue) as RemoteLiveFeedDoc;
      if (parsed && parsed.stationId) onFeed(parsed);
    } catch {
      // ignore malformed payload
    }
  };

  const ch = getBroadcastChannel();
  const onMsg = (ev: MessageEvent<BridgeMessage>) => {
    if (ev.data?.kind === 'feed' && ev.data.payload?.stationId) {
      onFeed(ev.data.payload);
    }
  };

  window.addEventListener('storage', onStorage);
  ch?.addEventListener('message', onMsg);
  return () => {
    window.removeEventListener('storage', onStorage);
    ch?.removeEventListener('message', onMsg);
  };
}

export function sendLocalCompanionCameraCommand(
  stationId: string,
  command: RemoteCameraCommand
): void {
  if (typeof window === 'undefined') return;
  const payload: LocalCameraCommandEvent = { stationId, command, ts: Date.now() };
  try {
    window.localStorage.setItem(LOCAL_CAM_CMD_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
  try {
    getBroadcastChannel()?.postMessage({ kind: 'cam-cmd', payload } satisfies BridgeMessage);
  } catch {
    // ignore
  }
}

export function subscribeLocalCompanionCameraCommands(
  onCmd: (payload: LocalCameraCommandEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== LOCAL_CAM_CMD_KEY || !ev.newValue) return;
    try {
      const parsed = JSON.parse(ev.newValue) as LocalCameraCommandEvent;
      if (parsed && parsed.command && parsed.ts) onCmd(parsed);
    } catch {
      // ignore
    }
  };

  const ch = getBroadcastChannel();
  const onMsg = (ev: MessageEvent<BridgeMessage>) => {
    if (ev.data?.kind === 'cam-cmd' && ev.data.payload?.command) {
      onCmd(ev.data.payload);
    }
  };

  window.addEventListener('storage', onStorage);
  ch?.addEventListener('message', onMsg);
  return () => {
    window.removeEventListener('storage', onStorage);
    ch?.removeEventListener('message', onMsg);
  };
}

export function sendLocalCompanionJobCommand(
  stationId: string,
  command: 'pause' | 'resume' | 'cancel'
): void {
  if (typeof window === 'undefined') return;
  const payload: LocalJobCommandEvent = { stationId, command, ts: Date.now() };
  try {
    window.localStorage.setItem(LOCAL_JOB_CMD_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
  try {
    getBroadcastChannel()?.postMessage({ kind: 'job-cmd', payload } satisfies BridgeMessage);
  } catch {
    // ignore
  }
}

export function subscribeLocalCompanionJobCommands(
  onCmd: (payload: LocalJobCommandEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== LOCAL_JOB_CMD_KEY || !ev.newValue) return;
    try {
      const parsed = JSON.parse(ev.newValue) as LocalJobCommandEvent;
      if (parsed && parsed.command && parsed.ts) onCmd(parsed);
    } catch {
      // ignore
    }
  };

  const ch = getBroadcastChannel();
  const onMsg = (ev: MessageEvent<BridgeMessage>) => {
    if (ev.data?.kind === 'job-cmd' && ev.data.payload?.command) {
      onCmd(ev.data.payload);
    }
  };

  window.addEventListener('storage', onStorage);
  ch?.addEventListener('message', onMsg);
  return () => {
    window.removeEventListener('storage', onStorage);
    ch?.removeEventListener('message', onMsg);
  };
}

// ============================================================================
// Pure HUD Summary & Process Inspection Frame Renderer
// ============================================================================

export function buildProcessFrameHudSummary(meta: {
  stationName: string;
  projectName: string;
  materialName: string;
  status: string;
  progressPct: number;
  jobLineCurrent: number;
  jobLineTotal: number;
  wposX: number;
  wposY: number;
  sourceLabel: string;
  capturedAtIso?: string;
}): {
  topBadge: string;
  bottomLeft: string;
  bottomRight: string;
  timestampLabel: string;
} {
  const dateObj = meta.capturedAtIso ? new Date(meta.capturedAtIso) : new Date();
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  const ss = String(dateObj.getSeconds()).padStart(2, '0');
  const timestampLabel = `${hh}:${mm}:${ss}`;

  const pct = Math.max(0, Math.min(100, Number.isFinite(meta.progressPct) ? meta.progressPct : 0));
  const curLine = Math.max(0, Math.round(meta.jobLineCurrent || 0));
  const totLine = Math.max(0, Math.round(meta.jobLineTotal || 0));
  const safeX = Number.isFinite(meta.wposX) ? meta.wposX : 0;
  const safeY = Number.isFinite(meta.wposY) ? meta.wposY : 0;

  return {
    topBadge: `${meta.sourceLabel} · ${meta.stationName} · ${timestampLabel}`,
    bottomLeft: `${meta.projectName} · ${meta.materialName} · ${meta.status}`,
    bottomRight: `${pct.toFixed(0)}% · L${curLine}/${totLine} · X:${safeX.toFixed(1)} Y:${safeY.toFixed(1)}mm`,
    timestampLabel,
  };
}

interface ParsedToolpathSeg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  isRapid: boolean;
  isCut: boolean;
  execLine: number;
}

function parseLinesForFrame(gcodeLines: string[]): {
  segs: ParsedToolpathSeg[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  totalExec: number;
} {
  const segs: ParsedToolpathSeg[] = [];
  let x = 0;
  let y = 0;
  let abs = true;
  let mode: 0 | 1 = 0;
  let armed = false;
  let s = 0;
  let exec = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const touch = (px: number, py: number) => {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  };

  for (let i = 0; i < gcodeLines.length; i++) {
    const clean = gcodeLines[i].split(';')[0].replace(/\(.*?\)/g, '').trim();
    if (!clean) continue;
    exec++;
    const up = clean.toUpperCase();
    if (/\bG90\b/.test(up)) abs = true;
    if (/\bG91\b/.test(up)) abs = false;
    if (/\bM0?[34]\b/.test(up)) armed = true;
    if (/\bM0?5\b/.test(up)) {
      armed = false;
      s = 0;
    }
    if (/\bG0?0\b/.test(up)) mode = 0;
    else if (/\bG0?1\b/.test(up)) mode = 1;
    const sm = up.match(/S(\d+(?:\.\d+)?)/);
    if (sm) s = Number(sm[1]);
    const xm = up.match(/X(-?\d+(?:\.\d+)?)/);
    const ym = up.match(/Y(-?\d+(?:\.\d+)?)/);
    if (xm || ym) {
      const nx = xm ? (abs ? Number(xm[1]) : x + Number(xm[1])) : x;
      const ny = ym ? (abs ? Number(ym[1]) : y + Number(ym[1])) : y;
      if (Number.isFinite(nx) && Number.isFinite(ny) && (nx !== x || ny !== y)) {
        const firing = mode === 1 && (armed || s > 0) && s > 0;
        segs.push({
          x0: x,
          y0: y,
          x1: nx,
          y1: ny,
          isRapid: !firing,
          isCut: firing && s >= 450,
          execLine: exec,
        });
        touch(x, y);
        touch(nx, ny);
      }
      if (Number.isFinite(nx)) x = nx;
      if (Number.isFinite(ny)) y = ny;
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 200;
    minY = 0;
    maxY = 150;
  }
  return { segs, minX, maxX, minY, maxY, totalExec: Math.max(1, exec) };
}

export interface ProcessInspectionFrameOptions {
  videoEl?: HTMLVideoElement | null;
  webcamActive?: boolean;
  urlImgEl?: HTMLImageElement | null;
  snapshotImgEl?: HTMLImageElement | null;
  snapshotDataUrl?: string | null;
  cadPngBase64?: string | null;
  gcodeLines?: string[];
  sheetWidthMm: number;
  sheetHeightMm: number;
  wposX: number;
  wposY: number;
  liveSpindleS: number;
  jobRunning: boolean;
  jobPaused: boolean;
  status: string;
  progressPct: number;
  jobLineCurrent: number;
  jobLineTotal: number;
  stationName: string;
  projectName: string;
  materialName: string;
  maxW?: number;
  quality?: number;
  maxBytes?: number;
  canvas?: HTMLCanvasElement | null;
}

function drawHudOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  hud: ReturnType<typeof buildProcessFrameHudSummary>,
  isLiveCam: boolean
) {
  // Top-left source badge
  ctx.save();
  ctx.font = 'bold 11px monospace';
  const badgeW = Math.min(w - 20, ctx.measureText(hud.topBadge).width + 26);
  ctx.fillStyle = 'rgba(7, 11, 18, 0.78)';
  ctx.fillRect(10, 10, badgeW, 22);
  ctx.strokeStyle = isLiveCam ? 'rgba(239, 68, 68, 0.65)' : 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(10, 10, badgeW, 22);

  ctx.fillStyle = isLiveCam ? '#ef4444' : '#38bdf8';
  ctx.beginPath();
  ctx.arc(20, 21, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f1f5f9';
  ctx.fillText(hud.topBadge, 29, 25);

  // Bottom bar
  ctx.fillStyle = 'rgba(7, 11, 18, 0.84)';
  ctx.fillRect(0, h - 28, w, 28);
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
  ctx.beginPath();
  ctx.moveTo(0, h - 28);
  ctx.lineTo(w, h - 28);
  ctx.stroke();

  ctx.font = '11px monospace';
  ctx.fillStyle = '#cbd5e1';
  const maxLeftW = Math.max(120, w * 0.48);
  let leftTxt = hud.bottomLeft;
  while (leftTxt.length > 8 && ctx.measureText(leftTxt).width > maxLeftW) {
    leftTxt = `${leftTxt.slice(0, -4)}...`;
  }
  ctx.fillText(leftTxt, 10, h - 10);

  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 11px monospace';
  const rightW = ctx.measureText(hud.bottomRight).width;
  ctx.fillText(hud.bottomRight, Math.max(10, w - rightW - 10), h - 10);
  ctx.restore();
}

function drawLaserCrosshair(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  firing: boolean
) {
  ctx.save();
  if (firing) {
    const glow = ctx.createRadialGradient(sx, sy, 1, sx, sy, 24);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.95)');
    glow.addColorStop(0.4, 'rgba(249, 115, 22, 0.5)');
    glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx, sy, 24, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = firing ? '#fb923c' : '#94a3b8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, 9, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(sx - 15, sy);
  ctx.lineTo(sx - 6, sy);
  ctx.moveTo(sx + 6, sy);
  ctx.lineTo(sx + 15, sy);
  ctx.moveTo(sx, sy - 15);
  ctx.lineTo(sx, sy - 6);
  ctx.moveTo(sx, sy + 6);
  ctx.lineTo(sx, sy + 15);
  ctx.stroke();

  ctx.fillStyle = firing ? '#38bdf8' : '#e2e8f0';
  ctx.beginPath();
  ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function encodeCanvasJpeg(
  canvas: HTMLCanvasElement,
  quality: number,
  maxBytes: number
): string | undefined {
  try {
    const jpg = canvas.toDataURL('image/jpeg', quality);
    if (jpg.length <= maxBytes) return jpg;
    return canvas.toDataURL('image/jpeg', Math.max(0.28, quality - 0.18));
  } catch {
    return undefined;
  }
}

/**
 * Synchronous frame generator used inside host PC telemetry push loop:
 * Priority: USB Webcam -> IP Camera -> Cached Bed Photo + Crosshair -> Virtual Laser Bed Toolpath Canvas.
 */
export function renderProcessInspectionFrameSync(
  opts: ProcessInspectionFrameOptions,
  allowVirtualFallback = true
): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const maxW = opts.maxW ?? 640;
  const quality = opts.quality ?? 0.62;
  const maxBytes = opts.maxBytes ?? 160_000;
  const canvas = opts.canvas ?? document.createElement('canvas');

  const vid = opts.videoEl;
  const useVid = Boolean(vid && opts.webcamActive && vid.readyState >= 2 && vid.videoWidth > 0);
  const urlImg = opts.urlImgEl;
  const useUrl = Boolean(!useVid && urlImg && urlImg.complete && urlImg.naturalWidth > 0);
  const snapImg = opts.snapshotImgEl;
  const useSnap = Boolean(!useVid && !useUrl && snapImg && snapImg.complete && snapImg.naturalWidth > 0);

  if (useVid || useUrl || useSnap) {
    const media = useVid ? vid! : useUrl ? urlImg! : snapImg!;
    const srcW = useVid ? vid!.videoWidth : (media as HTMLImageElement).naturalWidth;
    const srcH = useVid ? vid!.videoHeight : (media as HTMLImageElement).naturalHeight;
    const scale = Math.min(1, maxW / Math.max(1, srcW));
    const w = Math.max(240, Math.round(srcW * scale));
    const h = Math.max(150, Math.round(srcH * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    try {
      ctx.drawImage(media, 0, 0, w, h);
      if (useSnap) {
        const bedW = Math.max(10, opts.sheetWidthMm || 400);
        const bedH = Math.max(10, opts.sheetHeightMm || 400);
        const sx = Math.max(0, Math.min(w, (opts.wposX / bedW) * w));
        const sy = Math.max(0, Math.min(h, (1 - opts.wposY / bedH) * h));
        drawLaserCrosshair(ctx, sx, sy, opts.liveSpindleS > 0 || opts.jobRunning);
      }
      const hud = buildProcessFrameHudSummary({
        stationName: opts.stationName,
        projectName: opts.projectName,
        materialName: opts.materialName,
        status: opts.status,
        progressPct: opts.progressPct,
        jobLineCurrent: opts.jobLineCurrent,
        jobLineTotal: opts.jobLineTotal,
        wposX: opts.wposX,
        wposY: opts.wposY,
        sourceLabel: useVid
          ? 'WEBCAM USB AO VIVO'
          : useUrl
            ? 'CÂMERA IP AO VIVO'
            : 'FOTO DA MESA + LASER',
      });
      drawHudOverlay(ctx, w, h, hud, useVid || useUrl);
      return encodeCanvasJpeg(canvas, quality, maxBytes);
    } catch {
      // fall through to virtual bed frame if tainted cross-origin image
    }
  }

  if (!allowVirtualFallback) return undefined;

  // Priority 4: High-contrast virtual workshop bed inspection frame (wood bed + live G-Code burn progress)
  const w = Math.max(480, Math.min(640, maxW));
  const h = Math.round((w * 9) / 16);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  // Warm dark workshop enclosure background
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, w * 0.65);
  bg.addColorStop(0, '#1e2430');
  bg.addColorStop(1, '#090d14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle honeycomb bed mesh
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < w; gx += 28) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = 0; gy < h; gy += 28) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Draw wood-toned material sheet centered on bed
  const parsed = parseLinesForFrame(opts.gcodeLines ?? []);
  const padTop = 44;
  const padBot = 38;
  const padSide = 36;
  const availW = w - padSide * 2;
  const availH = h - padTop - padBot;

  const spanX = Math.max(20, opts.sheetWidthMm || parsed.maxX - parsed.minX);
  const spanY = Math.max(20, opts.sheetHeightMm || parsed.maxY - parsed.minY);
  const drawScale = Math.min(availW / spanX, availH / spanY);
  const sheetPxW = spanX * drawScale;
  const sheetPxH = spanY * drawScale;
  const ox = (w - sheetPxW) / 2;
  const oy = padTop + (availH - sheetPxH) / 2;

  const woodGrad = ctx.createLinearGradient(ox, oy, ox + sheetPxW, oy + sheetPxH);
  woodGrad.addColorStop(0, '#c79d70');
  woodGrad.addColorStop(0.5, '#b88b5b');
  woodGrad.addColorStop(1, '#a97b4d');
  ctx.fillStyle = woodGrad;
  ctx.fillRect(ox, oy, sheetPxW, sheetPxH);

  // Subtle wood grain lines
  ctx.strokeStyle = 'rgba(92, 55, 22, 0.14)';
  ctx.lineWidth = 1;
  for (let gy = oy + 6; gy < oy + sheetPxH - 4; gy += 7) {
    ctx.beginPath();
    ctx.moveTo(ox, gy);
    ctx.lineTo(ox + sheetPxW, gy + Math.sin(gy * 0.08) * 1.5);
    ctx.stroke();
  }

  // Sheet border & ruler ticks
  ctx.strokeStyle = '#6b4523';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ox, oy, sheetPxW, sheetPxH);

  // Compute mapping from G-Code mm -> canvas px
  const fitUseGcodeBounds =
    parsed.maxX > spanX || parsed.maxY > spanY || parsed.minX < 0 || parsed.minY < 0;
  const gxMin = fitUseGcodeBounds ? parsed.minX : 0;
  const gyMin = fitUseGcodeBounds ? parsed.minY : 0;
  const gScale = fitUseGcodeBounds
    ? Math.min(
        (sheetPxW - 12) / Math.max(10, parsed.maxX - parsed.minX),
        (sheetPxH - 12) / Math.max(10, parsed.maxY - parsed.minY)
      )
    : drawScale;
  const mapX = (mx: number) => ox + (fitUseGcodeBounds ? 6 : 0) + (mx - gxMin) * gScale;
  const mapY = (my: number) => oy + sheetPxH - (fitUseGcodeBounds ? 6 : 0) - (my - gyMin) * gScale;

  // Draw G-Code burn & cut progress
  const ratio = Math.max(
    0,
    Math.min(
      1,
      opts.jobLineTotal > 0
        ? opts.jobLineCurrent / opts.jobLineTotal
        : opts.progressPct / 100
    )
  );
  const doneCutIdx = Math.round(ratio * parsed.segs.length);

  // Pending preview (faint pencil guide)
  ctx.beginPath();
  for (let i = doneCutIdx; i < parsed.segs.length; i++) {
    const s = parsed.segs[i];
    if (s.isRapid) continue;
    ctx.moveTo(mapX(s.x0), mapY(s.y0));
    ctx.lineTo(mapX(s.x1), mapY(s.y1));
  }
  ctx.strokeStyle = 'rgba(65, 38, 16, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Burned engraving paths
  ctx.beginPath();
  for (let i = 0; i < doneCutIdx && i < parsed.segs.length; i++) {
    const s = parsed.segs[i];
    if (s.isRapid || s.isCut) continue;
    ctx.moveTo(mapX(s.x0), mapY(s.y0));
    ctx.lineTo(mapX(s.x1), mapY(s.y1));
  }
  ctx.strokeStyle = '#3b210e';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Cut-through paths
  ctx.beginPath();
  for (let i = 0; i < doneCutIdx && i < parsed.segs.length; i++) {
    const s = parsed.segs[i];
    if (!s.isCut) continue;
    ctx.moveTo(mapX(s.x0), mapY(s.y0));
    ctx.lineTo(mapX(s.x1), mapY(s.y1));
  }
  ctx.strokeStyle = '#1f1006';
  ctx.lineWidth = 2.1;
  ctx.stroke();

  // Active laser gantry head & glowing spot
  const activeSeg =
    parsed.segs.length > 0
      ? parsed.segs[Math.min(Math.max(0, doneCutIdx), parsed.segs.length - 1)]
      : null;
  const headMmX = activeSeg ? activeSeg.x1 : opts.wposX;
  const headMmY = activeSeg ? activeSeg.y1 : opts.wposY;
  const hx = Math.max(ox, Math.min(ox + sheetPxW, mapX(headMmX)));
  const hy = Math.max(oy, Math.min(oy + sheetPxH, mapY(headMmY)));

  // Gantry rail shadow
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(ox - 14, hy);
  ctx.lineTo(ox + sheetPxW + 14, hy);
  ctx.stroke();

  drawLaserCrosshair(
    ctx,
    hx,
    hy,
    Boolean(opts.jobRunning && (opts.liveSpindleS > 0 || (activeSeg && !activeSeg.isRapid)))
  );

  // Subtle watermark explaining no physical USB webcam is connected
  ctx.font = '10px sans-serif';
  ctx.fillStyle = 'rgba(248, 250, 252, 0.55)';
  ctx.fillText('Simulação visual da mesa (conecte webcam USB no PC p/ vídeo real)', ox, oy - 6);

  const hud = buildProcessFrameHudSummary({
    stationName: opts.stationName,
    projectName: opts.projectName,
    materialName: opts.materialName,
    status: opts.status,
    progressPct: opts.progressPct,
    jobLineCurrent: opts.jobLineCurrent,
    jobLineTotal: opts.jobLineTotal,
    wposX: opts.wposX,
    wposY: opts.wposY,
    sourceLabel: 'QUADRO DE INSPEÇÃO DO PROCESSO',
  });
  drawHudOverlay(ctx, w, h, hud, false);

  return encodeCanvasJpeg(canvas, quality, maxBytes);
}

/**
 * Async wrapper that also decodes snapshotDataUrl if no cached HTMLImageElement was passed.
 */
export async function renderProcessInspectionFrameDataUrl(
  opts: ProcessInspectionFrameOptions
): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  let snapImg = opts.snapshotImgEl ?? null;
  if (!snapImg && opts.snapshotDataUrl) {
    snapImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = opts.snapshotDataUrl!;
    });
  }
  return renderProcessInspectionFrameSync({ ...opts, snapshotImgEl: snapImg }, true);
}

// ============================================================================
// Standalone Interactive Demo Ticker (for ?iphone=1 testing without login)
// ============================================================================

const DEMO_GCODE_LINES_CACHE: string[] = (() => {
  const lines: string[] = [
    'G21',
    'G90',
    'M5',
    '; @PART:Medalhão Madeira | Gravação Foto',
    'G0 X20.000 Y25.000',
    'M4 S0',
  ];
  // 28 realistic photo raster scanlines across a circular wood medallion
  for (let row = 0; row < 28; row++) {
    const y = 25 + row * 2.5;
    const dy = (row - 13.5) / 14;
    const halfSpan = Math.sqrt(Math.max(0.08, 1 - dy * dy)) * 34;
    const xL = 60 - halfSpan;
    const xR = 60 + halfSpan;
    const dir = row % 2 === 0 ? 1 : -1;
    const startX = dir === 1 ? xL : xR;
    const endX = dir === 1 ? xR : xL;
    lines.push(`G0 X${(startX - dir * 2).toFixed(3)} Y${y.toFixed(3)}`);
    lines.push('M4 S0');
    lines.push(`G1 X${startX.toFixed(3)} Y${y.toFixed(3)} F3600 S0`);
    const mid1 = startX + (endX - startX) * 0.35;
    const mid2 = startX + (endX - startX) * 0.65;
    lines.push(`G1 X${mid1.toFixed(3)} Y${y.toFixed(3)} F3600 S340`);
    lines.push(`G1 X${mid2.toFixed(3)} Y${y.toFixed(3)} F3600 S0`);
    lines.push(`G1 X${endX.toFixed(3)} Y${y.toFixed(3)} F3600 S360`);
    lines.push(`G1 X${(endX + dir * 2).toFixed(3)} Y${y.toFixed(3)} F3600 S0`);
    lines.push('M5');
  }
  // Outer rounded wood coaster cut loop
  lines.push('; @PART:Base Porta-Copo | Corte Externo');
  lines.push('G0 X12.000 Y12.000');
  lines.push('M4 S850');
  lines.push('G1 X108.000 Y12.000 F420 S850');
  lines.push('G1 X108.000 Y108.000 F420 S850');
  lines.push('G1 X12.000 Y108.000 F420 S850');
  lines.push('G1 X12.000 Y12.000 F420 S850');
  lines.push('M5');
  lines.push('G0 X0.000 Y0.000');
  return lines;
})();

const DEMO_EXEC_POINTS: Array<{ lineNum: number; x: number; y: number; s: number; text: string }> =
  (() => {
    const out: Array<{ lineNum: number; x: number; y: number; s: number; text: string }> = [];
    let exec = 0;
    let cx = 0;
    let cy = 0;
    let cs = 0;
    for (const raw of DEMO_GCODE_LINES_CACHE) {
      const clean = raw.split(';')[0].trim();
      if (!clean) continue;
      exec++;
      const sm = clean.match(/S(\d+)/);
      if (sm) cs = Number(sm[1]);
      if (/^M5$/i.test(clean)) cs = 0;
      const xm = clean.match(/X(-?\d+(?:\.\d+)?)/);
      const ym = clean.match(/Y(-?\d+(?:\.\d+)?)/);
      if (xm) cx = Number(xm[1]);
      if (ym) cy = Number(ym[1]);
      out.push({ lineNum: exec, x: cx, y: cy, s: cs, text: clean });
    }
    return out;
  })();

export function createDemoLiveCutFeed(
  tick: number,
  cameraActive = false,
  options?: { includeRenderedFrame?: boolean; paused?: boolean; startedAtMs?: number }
): RemoteLiveFeedDoc {
  const totalLines = DEMO_EXEC_POINTS.length;
  const stepIdx = Math.max(0, tick % totalLines);
  const pt = DEMO_EXEC_POINTS[stepIdx];
  const progressPct = Number((((stepIdx + 1) / totalLines) * 100).toFixed(1));
  const paused = Boolean(options?.paused);
  const nowIso = new Date().toISOString();
  const startedAtMs = options?.startedAtMs ?? Date.now() - Math.max(5, stepIdx * 2) * 1000;

  const metaHeader = `; @META:${JSON.stringify({
    sheetIndex: 0,
    sheetCount: 1,
    sheets: [{ index: 0, label: 'Chapa 1', status: 'cutting', progressPct }],
    startedAtMs,
    elapsedSeconds: Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)),
    estimatedSeconds: 185,
    execLineTotal: totalLines,
    activePartLabel: pt.s >= 450 ? 'Base Porta-Copo' : 'Medalhão Madeira',
    activeLayerName: pt.s >= 450 ? 'Corte Externo' : 'Gravação Foto',
  })}`;

  const simGcodeCompact = `${metaHeader}\n${DEMO_GCODE_LINES_CACHE.join('\n')}`;

  const shouldRenderFrame = options?.includeRenderedFrame ?? cameraActive;
  const frameDataUrl =
    shouldRenderFrame && typeof document !== 'undefined'
      ? renderProcessInspectionFrameSync(
          {
            gcodeLines: DEMO_GCODE_LINES_CACHE,
            sheetWidthMm: 120,
            sheetHeightMm: 120,
            wposX: pt.x,
            wposY: pt.y,
            liveSpindleS: pt.s,
            jobRunning: !paused,
            jobPaused: paused,
            status: paused ? 'Hold' : 'Run',
            progressPct,
            jobLineCurrent: pt.lineNum,
            jobLineTotal: totalLines,
            stationName: 'Oficina Demo (Simulação)',
            projectName: 'Medalhão Madeira + Foto',
            materialName: 'MDF 3mm Cru',
            maxW: 560,
            quality: 0.65,
          },
          true
        )
      : undefined;

  return {
    stationId: 'demo-local-station',
    ownerId: 'local-demo',
    stationName: 'Oficina Demo (Simulação)',
    cameraActive,
    frameDataUrl,
    cameraCommand: 'none',
    machineConnected: true,
    machineStatus: paused ? 'Hold' : 'Run',
    laserPowerWatts: 20,
    wposX: pt.x,
    wposY: pt.y,
    wposZ: 0,
    liveSpindleS: pt.s,
    jobRunning: !paused,
    jobPaused: paused,
    jobLineCurrent: pt.lineNum,
    jobLineTotal: totalLines,
    activeLineIndex: stepIdx,
    activeLineText: pt.text,
    progressPct,
    projectName: 'Medalhão Madeira + Foto',
    materialName: 'MDF 3mm Cru',
    machineName: 'TwoTrees TC20 (Demo)',
    sheetWidthMm: 120,
    sheetHeightMm: 120,
    simGcodeCompact,
    createdAt: new Date(startedAtMs).toISOString(),
    updatedAt: nowIso,
  };
}
