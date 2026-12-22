import type { RemoteCutStation, RemoteLiveFeedDoc } from '../types/cad';

/**
 * Freshness threshold (ms) for considering a logged-in computer/station online.
 * Desktop stations publish Firestore heartbeats every 3 minutes (and Express Relay keepalives every 45s).
 */
export const STATION_ONLINE_TTL_MS = 360_000;

export function isTimestampFresh(iso?: string | null, nowMs: number = Date.now()): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts < STATION_ONLINE_TTL_MS;
}

export type StationAvailabilityState = 'cutting' | 'paused' | 'laser_ready' | 'pc_online' | 'offline';

export function getStationAvailability(
  station: RemoteCutStation,
  nowMs: number = Date.now()
): StationAvailabilityState {
  const fresh = isTimestampFresh(station.updatedAt, nowMs);
  if (!fresh) return 'offline';
  if (station.machineStatus === 'Run') return 'cutting';
  if (station.machineStatus === 'Hold') return 'paused';
  if (station.connected) return 'laser_ready';
  return 'pc_online';
}

export function isStationCurrentlyCutting(
  station: RemoteCutStation,
  nowMs: number = Date.now()
): boolean {
  const state = getStationAvailability(station, nowMs);
  return state === 'cutting' || state === 'paused';
}

export function isStationPcOnline(
  station: RemoteCutStation,
  nowMs: number = Date.now()
): boolean {
  return getStationAvailability(station, nowMs) !== 'offline';
}

/**
 * Merges Firestore `remoteStations` with real-time Express Live Relay `RemoteLiveFeedDoc[]`
 * so EVERY computer signed into the same account appears immediately on both Desktop and Mobile,
 * with live cutting progress and active machine status prioritized at the top.
 */
export function mergeStationsWithLiveFeeds(
  firestoreStations: RemoteCutStation[],
  liveFeeds: RemoteLiveFeedDoc[],
  nowMs: number = Date.now()
): RemoteCutStation[] {
  const byId = new Map<string, RemoteCutStation>();

  for (const st of firestoreStations) {
    byId.set(st.id, st);
  }

  for (const feed of liveFeeds) {
    const existing = byId.get(feed.stationId);
    const feedMs = Date.parse(feed.updatedAt || '') || 0;
    const existingMs = Date.parse(existing?.updatedAt || '') || 0;
    const feedIsNewer = !existing || feedMs >= existingMs - 1500;
    const feedFresh = isTimestampFresh(feed.updatedAt, nowMs);

    const derivedStatus: RemoteCutStation['machineStatus'] = feed.jobRunning
      ? 'Run'
      : feed.jobPaused
        ? 'Hold'
        : feed.machineStatus;

    if (!existing) {
      byId.set(feed.stationId, {
        id: feed.stationId,
        ownerId: feed.ownerId,
        stationName: feed.stationName || 'Estação Laser',
        machineName: feed.machineName || 'Laser GRBL',
        portLabel: feed.machineConnected ? 'USB Conectado' : 'Sem Laser USB',
        laserPowerWatts: feed.laserPowerWatts || 20,
        bedWidthMm: feed.sheetWidthMm,
        bedHeightMm: feed.sheetHeightMm,
        materialName: feed.materialName,
        connected: Boolean(feed.machineConnected && feedFresh),
        acceptingRemoteJobs: Boolean(feed.machineConnected && feedFresh),
        machineStatus: feedFresh ? derivedStatus : 'Offline',
        activeProjectName: feed.projectName || undefined,
        progressPct: feed.jobRunning || feed.jobPaused ? Math.round(feed.progressPct || 0) : 0,
        createdAt: feed.createdAt || feed.updatedAt,
        updatedAt: feed.updatedAt,
      });
      continue;
    }

    byId.set(feed.stationId, {
      ...existing,
      stationName: feedIsNewer && feed.stationName ? feed.stationName : existing.stationName,
      machineName: feedIsNewer && feed.machineName ? feed.machineName : existing.machineName,
      laserPowerWatts: feed.laserPowerWatts || existing.laserPowerWatts,
      materialName: feed.materialName || existing.materialName,
      connected: feedIsNewer ? Boolean(feed.machineConnected) : existing.connected,
      acceptingRemoteJobs: feedIsNewer
        ? existing.acceptingRemoteJobs || Boolean(feed.machineConnected)
        : existing.acceptingRemoteJobs,
      machineStatus: feedIsNewer ? derivedStatus : existing.machineStatus,
      activeProjectName:
        feedIsNewer && feed.projectName ? feed.projectName : existing.activeProjectName,
      progressPct:
        feedIsNewer && (feed.jobRunning || feed.jobPaused)
          ? Math.round(feed.progressPct || 0)
          : existing.progressPct,
      updatedAt: feedMs >= existingMs ? feed.updatedAt : existing.updatedAt,
    });
  }

  return Array.from(byId.values()).sort((a, b) => {
    const rank = (s: RemoteCutStation) => {
      const state = getStationAvailability(s, nowMs);
      if (state === 'cutting') return 4;
      if (state === 'paused') return 3;
      if (state === 'laser_ready') return 2;
      if (state === 'pc_online') return 1;
      return 0;
    };
    const rDiff = rank(b) - rank(a);
    if (rDiff !== 0) return rDiff;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

/**
 * Determines whether the app should boot into the Mobile Companion View.
 * Ensures a single stable PWA icon works forever across all updates and computers,
 * and properly honors ?iphone=1, ?mobile=1, ?mode=iphone, standalone phone PWAs,
 * and mobile browsers while still allowing explicit "CAD" desktop override.
 */
export function resolveInitialMobileMode(input: {
  search: string;
  innerWidth: number;
  isStandalone: boolean;
  hasCoarsePointer: boolean;
  userAgent: string;
  storedPreference: string | null;
}): boolean {
  const params = new URLSearchParams(input.search);
  const explicitMobile =
    params.get('iphone') === '1' ||
    params.get('mobile') === '1' ||
    params.get('mode') === 'iphone' ||
    params.get('mode') === 'mobile';
  if (explicitMobile) return true;

  const explicitDesktop =
    params.get('desktop') === '1' || params.get('mode') === 'desktop';
  if (explicitDesktop) return false;

  const isMobileUA = /iPhone|iPod|Android.*Mobile|Windows Phone/i.test(input.userAgent);
  const isPhoneViewport = input.innerWidth < 900 && (input.hasCoarsePointer || isMobileUA);

  if (input.storedPreference === 'desktop') return false;
  if (input.storedPreference === 'mobile' && (input.isStandalone || isPhoneViewport || isMobileUA)) {
    return true;
  }

  if (input.isStandalone && (isPhoneViewport || isMobileUA || input.innerWidth < 768)) {
    return true;
  }

  if (isMobileUA && input.innerWidth < 768) {
    return true;
  }

  return false;
}
