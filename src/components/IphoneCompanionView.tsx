import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Flame,
  Gauge,
  Laptop,
  Layers,
  LayoutList,
  Link2,
  LogIn,
  LogOut,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Share,
  Smartphone,
  Square,
  Timer,
  Trash2,
  Usb,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  LiveCutSheetSummary,
  RemoteCameraCommand,
  RemoteCutJob,
  RemoteCutStation,
  RemoteJobStatus,
  RemoteLiveFeedDoc,
  RemoteMonitorSession,
} from '../types/cad';
import {
  cancelAndRemoveRemoteCutJob,
  deleteRemoteCutStation,
  parseLiveCutMetaFromGcode,
  sendRemoteCameraCommand,
  sendRemoteJobControlCommand,
  signInWithEmail,
  signInWithGoogle,
  signOutGoogle,
  subscribeAuth,
  subscribeMyActiveMonitorSessions,
  subscribeMyRemoteJobs,
  subscribeMyRemoteLiveFeeds,
  subscribeMyRemoteStations,
} from '../lib/firebase';
import {
  deleteStationFromRelay,
  fetchStationLiveRelayList,
  mergeLiveFeeds,
  sendRelayCameraCommand,
  sendTestServerWebPush,
  subscribeDeviceToWebPush,
  subscribeLiveRelayFeeds,
} from '../lib/liveRelay';
import { isTimestampFresh } from '../lib/remoteStationMerge';
import {
  createDemoLiveCutFeed,
  sendLocalCompanionCameraCommand,
  sendLocalCompanionJobCommand,
  subscribeLocalCompanionFeed,
} from '../lib/localCompanionBridge';
import { IphoneLiveCutSim } from './IphoneLiveCutSim';
import { IphoneWebcamFeed } from './IphoneWebcamFeed';
import {
  isSoundMuted,
  playJobAlarmSound,
  playJobCompletedSound,
  requestPushNotificationPermission,
  sendCutPushNotification,
  setSoundMuted,
  unlockAudioEngine,
} from '../engine/soundAlerts';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface IphoneCompanionViewProps {
  onOpenDesktopStudio: () => void;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(rem).padStart(2, '0')}s`;
  return `${rem}s`;
}

function formatTimeShort(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function isStationFresh(updatedAt: string): boolean {
  return isTimestampFresh(updatedAt);
}

export const IphoneCompanionView: React.FC<IphoneCompanionViewProps> = ({
  onOpenDesktopStudio,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [localCompanionMode, setLocalCompanionMode] = useState<
    'off' | 'local-station' | 'demo-sim'
  >('off');
  const [localBridgeFeed, setLocalBridgeFeed] = useState<RemoteLiveFeedDoc | null>(null);
  const [demoTick, setDemoTick] = useState(12);
  const [demoPaused, setDemoPaused] = useState(false);
  const [demoCamActive, setDemoCamActive] = useState(false);
  const [demoSnapFrameUrl, setDemoSnapFrameUrl] = useState<string | undefined>(undefined);
  const demoStartedAtRef = useRef<number>(Date.now() - 24_000);

  const [stations, setStations] = useState<RemoteCutStation[]>([]);
  const [jobs, setJobs] = useState<RemoteCutJob[]>([]);
  const [monitorSessions, setMonitorSessions] = useState<RemoteMonitorSession[]>([]);
  const [firestoreLiveFeeds, setFirestoreLiveFeeds] = useState<RemoteLiveFeedDoc[]>([]);
  const [relayLiveFeeds, setRelayLiveFeeds] = useState<RemoteLiveFeedDoc[]>([]);
  const [heroView, setHeroView] = useState<'gauge' | 'sim' | 'webcam'>('sim');
  const [layoutMode, setLayoutMode] = useState<'swipe' | 'stacked'>(() => {
    try {
      return localStorage.getItem('cag_mobile_layout_mode') === 'stacked' ? 'stacked' : 'swipe';
    } catch {
      return 'swipe';
    }
  });
  const [previewJobId, setPreviewJobId] = useState<string | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string>(() => {
    try {
      return localStorage.getItem('cag_mobile_selected_station_id') || '';
    } catch {
      return '';
    }
  });
  const [machinePickerOpen, setMachinePickerOpen] = useState(true);
  const [refreshingMachines, setRefreshingMachines] = useState(false);
  const [relayConnected, setRelayConnected] = useState(false);
  const [muted, setMuted] = useState(() => isSoundMuted());
  const [alertsArmed, setAlertsArmed] = useState(false);
  const [webPushActive, setWebPushActive] = useState(false);
  const [pushStatusHint, setPushStatusHint] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [completionBanner, setCompletionBanner] = useState<{
    jobName: string;
    stationName: string;
    outcome: 'completed' | 'failed' | 'cancelled';
  } | null>(null);
  const [cmdBusyId, setCmdBusyId] = useState<string | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const swipeTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  const prevJobStatusesRef = useRef<Map<string, RemoteJobStatus>>(new Map());
  const prevFeedRunningRef = useRef<Map<string, boolean>>(new Map());
  const notifiedEventsRef = useRef<Set<string>>(new Set());
  const initialJobsLoadedRef = useRef(false);
  const initialFeedsLoadedRef = useRef(false);
  const { isInstalled, isIOS, canInstallNatively, promptInstall } = usePWAInstall();

  // Always listen for same-browser desktop station updates (zero-latency companion bridge)
  useEffect(() => {
    return subscribeLocalCompanionFeed((feed) => {
      setLocalBridgeFeed(feed);
    });
  }, []);

  // Interactive Demo Ticker when user chooses "Simular Corte + Câmera Remota (Demo ao Vivo)"
  useEffect(() => {
    if (localCompanionMode !== 'demo-sim' || demoPaused) return;
    const id = window.setInterval(() => {
      setDemoTick((t) => t + 1);
    }, 900);
    return () => window.clearInterval(id);
  }, [localCompanionMode, demoPaused]);

  const demoFeed = useMemo<RemoteLiveFeedDoc | null>(() => {
    if (localCompanionMode !== 'demo-sim') return null;
    const generated = createDemoLiveCutFeed(demoTick, demoCamActive, {
      includeRenderedFrame: demoCamActive,
      paused: demoPaused,
      startedAtMs: demoStartedAtRef.current,
    });
    if (!demoCamActive && demoSnapFrameUrl) {
      return { ...generated, frameDataUrl: demoSnapFrameUrl };
    }
    return generated;
  }, [localCompanionMode, demoTick, demoCamActive, demoPaused, demoSnapFrameUrl]);

  const liveFeeds = useMemo(() => {
    if (localCompanionMode === 'demo-sim' && demoFeed) {
      return [demoFeed];
    }
    if (!user && localCompanionMode === 'local-station') {
      return localBridgeFeed ? [localBridgeFeed] : [];
    }
    const cloudMerged = mergeLiveFeeds(firestoreLiveFeeds, relayLiveFeeds);
    if (localBridgeFeed) {
      return mergeLiveFeeds(cloudMerged, [localBridgeFeed]);
    }
    return cloudMerged;
  }, [
    localCompanionMode,
    demoFeed,
    user,
    localBridgeFeed,
    firestoreLiveFeeds,
    relayLiveFeeds,
  ]);

  const handleToggleLayoutMode = () => {
    setLayoutMode((prev) => {
      const next = prev === 'swipe' ? 'stacked' : 'swipe';
      try {
        localStorage.setItem('cag_mobile_layout_mode', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const SLIDE_ORDER: Array<'gauge' | 'sim' | 'webcam'> = ['gauge', 'sim', 'webcam'];

  const handleHeroSwipeStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (layoutMode !== 'swipe' || e.touches.length !== 1) return;
    swipeTouchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleHeroSwipeEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (layoutMode !== 'swipe' || !swipeTouchStartRef.current || e.changedTouches.length !== 1) {
      swipeTouchStartRef.current = null;
      return;
    }
    const dx = e.changedTouches[0].clientX - swipeTouchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - swipeTouchStartRef.current.y;
    swipeTouchStartRef.current = null;
    if (Math.abs(dx) < 42 || Math.abs(dx) < Math.abs(dy) * 1.15) return;
    setHeroView((cur) => {
      const idx = SLIDE_ORDER.indexOf(cur);
      if (dx < 0) {
        return SLIDE_ORDER[(idx + 1) % SLIDE_ORDER.length];
      }
      return SLIDE_ORDER[(idx - 1 + SLIDE_ORDER.length) % SLIDE_ORDER.length];
    });
  };

  const triggerMobileCompletionAlert = (opts: {
    eventKey: string;
    jobName: string;
    stationName: string;
    sheetNumber?: number;
    outcome: 'completed' | 'failed' | 'cancelled';
    errorMessage?: string;
  }) => {
    if (notifiedEventsRef.current.has(opts.eventKey)) return;
    notifiedEventsRef.current.add(opts.eventKey);

    const sheetSuffix = typeof opts.sheetNumber === 'number' ? ` (Chapa ${opts.sheetNumber})` : '';
    if (opts.outcome === 'completed') {
      playJobCompletedSound();
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate?.([220, 100, 220, 100, 320]);
      }
      setCompletionBanner({
        jobName: `${opts.jobName}${sheetSuffix}`,
        stationName: opts.stationName,
        outcome: 'completed',
      });
      void sendCutPushNotification({
        title: 'Corte Finalizado · Cut And Grave',
        body: `"${opts.jobName}"${sheetSuffix} terminou na estação ${opts.stationName} (100%).`,
        tag: opts.eventKey,
      });
    } else {
      playJobAlarmSound();
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate?.([350, 150, 350]);
      }
      setCompletionBanner({
        jobName: `${opts.jobName}${sheetSuffix}`,
        stationName: opts.stationName,
        outcome: opts.outcome,
      });
      void sendCutPushNotification({
        title: opts.outcome === 'failed' ? 'Alerta de Corte · Cut And Grave' : 'Corte Cancelado',
        body: `"${opts.jobName}"${sheetSuffix} em ${opts.stationName}: ${
          opts.errorMessage || (opts.outcome === 'failed' ? 'Interrompido por alarme' : 'Cancelado')
        }`,
        tag: opts.eventKey,
      });
    }
  };

  useEffect(() => {
    return subscribeAuth((u) => {
      setUser(u);
      setAuthReady(true);
    });
  }, []);

  useEffect(() => {
    if (!user) {
      setStations([]);
      setJobs([]);
      setMonitorSessions([]);
      setFirestoreLiveFeeds([]);
      setRelayLiveFeeds([]);
      setWebPushActive(false);
      prevJobStatusesRef.current.clear();
      prevFeedRunningRef.current.clear();
      notifiedEventsRef.current.clear();
      initialJobsLoadedRef.current = false;
      initialFeedsLoadedRef.current = false;
      return;
    }

    // Auto-sync Web Push lock-screen subscription if notification permission is already granted
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      void subscribeDeviceToWebPush(isIOS ? 'iPhone PWA' : 'Celular Cut And Grave').then((r) => {
        if (r.ok) setWebPushActive(true);
      });
    }

    const processIncomingFeeds = (nextFeeds: RemoteLiveFeedDoc[]) => {
      if (!initialFeedsLoadedRef.current) {
        for (const f of nextFeeds) {
          prevFeedRunningRef.current.set(f.stationId, Boolean(f.jobRunning));
          const meta = parseLiveCutMetaFromGcode(f.simGcodeCompact);
          if (meta?.completedEventId) {
            notifiedEventsRef.current.add(meta.completedEventId);
          }
        }
        initialFeedsLoadedRef.current = true;
        return;
      }

      // Detect completion of ANY cut (even locally started USB cuts on the laser PC!)
      for (const f of nextFeeds) {
        const wasRunning = prevFeedRunningRef.current.get(f.stationId) ?? false;
        prevFeedRunningRef.current.set(f.stationId, Boolean(f.jobRunning));
        const meta = parseLiveCutMetaFromGcode(f.simGcodeCompact);

        if (meta?.completedEventId && !notifiedEventsRef.current.has(meta.completedEventId)) {
          triggerMobileCompletionAlert({
            eventKey: meta.completedEventId,
            jobName: meta.completedProjectName || f.projectName || 'Projeto Laser',
            stationName: f.stationName,
            sheetNumber: (meta.completedSheetIndex ?? meta.sheetIndex ?? 0) + 1,
            outcome: meta.completedOutcome ?? 'completed',
          });
        } else if (wasRunning && !f.jobRunning && !f.jobPaused && f.progressPct >= 98) {
          triggerMobileCompletionAlert({
            eventKey: `feed_done_${f.stationId}_${f.updatedAt}`,
            jobName: f.projectName || 'Projeto Laser',
            stationName: f.stationName,
            sheetNumber: meta ? meta.sheetIndex + 1 : undefined,
            outcome: 'completed',
          });
        }
      }
    };

    const unsubStations = subscribeMyRemoteStations(user.uid, setStations);
    const unsubMonitors = subscribeMyActiveMonitorSessions(user.uid, setMonitorSessions);
    // Fetch an immediate relay snapshot on login so mobile never waits for the next SSE push
    void fetchStationLiveRelayList().then((initialFeeds) => {
      if (initialFeeds.length > 0) {
        setRelayLiveFeeds(initialFeeds);
        processIncomingFeeds(initialFeeds);
      }
    });
    const unsubRelay = subscribeLiveRelayFeeds(
      (nextRelayFeeds) => {
        setRelayLiveFeeds(nextRelayFeeds);
        processIncomingFeeds(nextRelayFeeds);
      },
      {
        role: 'mobile',
        onConnectionChange: setRelayConnected,
      }
    );
    const unsubLiveFeeds = subscribeMyRemoteLiveFeeds(user.uid, (nextFeeds) => {
      setFirestoreLiveFeeds(nextFeeds);
      processIncomingFeeds(nextFeeds);
    });
    const unsubJobs = subscribeMyRemoteJobs(user.uid, (nextJobs) => {
      setJobs(nextJobs);

      if (!initialJobsLoadedRef.current) {
        for (const j of nextJobs) {
          prevJobStatusesRef.current.set(j.id, j.status);
        }
        initialJobsLoadedRef.current = true;
        return;
      }

      for (const j of nextJobs) {
        const prev = prevJobStatusesRef.current.get(j.id);
        prevJobStatusesRef.current.set(j.id, j.status);

        const wasActive = prev === 'queued' || prev === 'running' || prev === 'paused';
        if (wasActive && (j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled')) {
          triggerMobileCompletionAlert({
            eventKey: `rjob_${j.id}_${j.status}`,
            jobName: j.projectName,
            stationName: j.targetStationName,
            outcome: j.status,
            errorMessage: j.errorMessage,
          });
        }
      }
    });

    return () => {
      unsubStations();
      unsubMonitors();
      unsubRelay();
      unsubLiveFeeds();
      unsubJobs();
    };
  }, [user, isIOS]);

  // Mobile Webcam Safety Net: while user is looking at the webcam view, poll Express Relay every 2.5s
  // so iPhone Safari/PWA receives fresh frames even if iOS suspends or drops the SSE EventSource connection.
  useEffect(() => {
    if (!user) return;
    const watchingCam = layoutMode === 'stacked' || heroView === 'webcam';
    if (!watchingCam) return;
    const pull = () => {
      if (document.visibilityState === 'hidden') return;
      void fetchStationLiveRelayList().then((latest) => {
        if (latest.length > 0) {
          setRelayLiveFeeds(latest);
        }
      });
    };
    pull();
    const id = window.setInterval(pull, 2500);
    return () => window.clearInterval(id);
  }, [user, layoutMode, heroView]);

  const handleRefreshMachines = async () => {
    if (!user || refreshingMachines) return;
    setRefreshingMachines(true);
    try {
      const latest = await fetchStationLiveRelayList();
      if (latest.length > 0) {
        setRelayLiveFeeds(latest);
      }
    } finally {
      setRefreshingMachines(false);
    }
  };

  const handleSelectMachine = (stationId: string) => {
    setSelectedStationId(stationId);
    setPreviewJobId(null);
    setMachinePickerOpen(false);
    try {
      if (stationId) localStorage.setItem('cag_mobile_selected_station_id', stationId);
      else localStorage.removeItem('cag_mobile_selected_station_id');
    } catch {
      // ignore storage errors
    }
    void handleRefreshMachines();
  };

  // Unified list of ALL computers/stations signed into the same account (combining Express Relay + Firestore)
  const accountMachines = useMemo(() => {
    const map = new Map<
      string,
      {
        stationId: string;
        stationName: string;
        machineName: string;
        laserPowerWatts: number;
        projectName: string;
        materialName: string;
        machineStatus: RemoteLiveFeedDoc['machineStatus'];
        isFresh: boolean;
        laserConnected: boolean;
        isCutting: boolean;
        isPaused: boolean;
        cameraActive: boolean;
        progressPct: number;
        updatedAt: string;
        feed: RemoteLiveFeedDoc | null;
        station: RemoteCutStation | null;
      }
    >();

    for (const st of stations) {
      const fresh = isStationFresh(st.updatedAt);
      const isCutting = Boolean(
        fresh && (st.machineStatus === 'Run' || st.machineStatus === 'Hold')
      );
      map.set(st.id, {
        stationId: st.id,
        stationName: st.stationName,
        machineName: st.machineName,
        laserPowerWatts: st.laserPowerWatts,
        projectName: st.activeProjectName || '',
        materialName: st.materialName || '',
        machineStatus: fresh ? st.machineStatus : 'Offline',
        isFresh: fresh,
        laserConnected: Boolean(st.connected && fresh),
        isCutting,
        isPaused: Boolean(fresh && st.machineStatus === 'Hold'),
        cameraActive: false,
        progressPct: st.progressPct ?? 0,
        updatedAt: st.updatedAt,
        feed: null,
        station: st,
      });
    }

    for (const f of liveFeeds) {
      const prev = map.get(f.stationId);
      const feedFresh = isStationFresh(f.updatedAt);
      const isFresh = feedFresh || Boolean(prev?.isFresh);
      const feedUpdatedMs = Date.parse(f.updatedAt || '') || 0;
      const prevUpdatedMs = Date.parse(prev?.updatedAt || '') || 0;
      const preferFeed = feedUpdatedMs >= prevUpdatedMs - 1500;

      const laserConnected = Boolean(
        (f.machineConnected && feedFresh) || (prev?.laserConnected ?? false)
      );
      const isCutting = Boolean(
        (feedFresh && (f.jobRunning || f.jobPaused || f.machineStatus === 'Run' || f.machineStatus === 'Hold')) ||
          prev?.isCutting
      );
      const isPaused = Boolean(
        (feedFresh && (f.jobPaused || f.machineStatus === 'Hold')) || prev?.isPaused
      );

      map.set(f.stationId, {
        stationId: f.stationId,
        stationName: preferFeed ? f.stationName : prev?.stationName || f.stationName,
        machineName: preferFeed ? f.machineName : prev?.machineName || f.machineName,
        laserPowerWatts: f.laserPowerWatts || prev?.laserPowerWatts || 20,
        projectName:
          (preferFeed ? f.projectName : prev?.projectName || f.projectName) ||
          prev?.projectName ||
          '',
        materialName:
          (preferFeed ? f.materialName : prev?.materialName || f.materialName) ||
          prev?.materialName ||
          '',
        machineStatus: isFresh
          ? preferFeed
            ? f.machineStatus
            : prev?.machineStatus || f.machineStatus
          : 'Offline',
        isFresh,
        laserConnected,
        isCutting,
        isPaused,
        cameraActive: Boolean(f.cameraActive && feedFresh),
        progressPct: preferFeed ? f.progressPct : prev?.progressPct ?? f.progressPct,
        updatedAt: feedUpdatedMs >= prevUpdatedMs ? f.updatedAt : prev?.updatedAt || f.updatedAt,
        feed: f,
        station: prev?.station ?? null,
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.isCutting !== b.isCutting) return a.isCutting ? -1 : 1;
      if (a.laserConnected !== b.laserConnected) return a.laserConnected ? -1 : 1;
      if (a.isFresh !== b.isFresh) return a.isFresh ? -1 : 1;
      if (a.cameraActive !== b.cameraActive) return a.cameraActive ? -1 : 1;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  }, [stations, liveFeeds]);

  // Keep selectedStationId locked to the user's explicit choice; auto-select top active machine only when none is chosen or the old one disappeared
  useEffect(() => {
    if (accountMachines.length === 0) return;
    const stillExists = selectedStationId
      ? accountMachines.some((m) => m.stationId === selectedStationId)
      : false;
    if (!stillExists) {
      const best =
        accountMachines.find((m) => m.isCutting) ??
        accountMachines.find((m) => m.laserConnected) ??
        accountMachines.find((m) => m.isFresh) ??
        accountMachines[0];
      if (best) {
        setSelectedStationId(best.stationId);
      }
    }
  }, [accountMachines, selectedStationId]);

  const connectedMachine = useMemo(
    () =>
      accountMachines.find((m) => m.stationId === selectedStationId) ??
      accountMachines[0] ??
      null,
    [accountMachines, selectedStationId]
  );

  const onlineStationIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of accountMachines) {
      if (m.laserConnected || m.isFresh) ids.add(m.stationId);
    }
    return ids;
  }, [accountMachines]);

  // Scope jobs strictly to the connected machine when one is selected (never hijack with another PC's stale job!)
  const runningOrPausedJobs = useMemo(
    () =>
      jobs.filter(
        (j) =>
          (j.status === 'running' || j.status === 'paused') &&
          (!connectedMachine || j.targetStationId === connectedMachine.stationId)
      ),
    [jobs, connectedMachine]
  );
  const onlineQueuedJobs = useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.status === 'queued' &&
          onlineStationIds.has(j.targetStationId) &&
          (!connectedMachine || j.targetStationId === connectedMachine.stationId)
      ),
    [jobs, onlineStationIds, connectedMachine]
  );
  const staleOfflineQueuedJobs = useMemo(
    () => jobs.filter((j) => j.status === 'queued' && !onlineStationIds.has(j.targetStationId)),
    [jobs, onlineStationIds]
  );

  const heroJob = runningOrPausedJobs[0] ?? onlineQueuedJobs[0] ?? null;
  const recentJobs = useMemo(
    () =>
      jobs
        .filter((j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled')
        .slice(0, 12),
    [jobs]
  );

  // Strict lock: primaryLiveFeed ALWAYS comes from the chosen machine (never swaps behind the user's back!)
  const primaryLiveFeed = connectedMachine?.feed ?? null;

  const primaryLiveCutMeta = useMemo(
    () => parseLiveCutMetaFromGcode(primaryLiveFeed?.simGcodeCompact),
    [primaryLiveFeed?.simGcodeCompact]
  );

  // Build real-time job object strictly from the connected machine's live feed (covers local USB cuts + real open project!)
  const liveFeedSimJob = useMemo<RemoteCutJob | null>(() => {
    if (!primaryLiveFeed) return null;
    const isActivelyCutting =
      primaryLiveFeed.jobRunning ||
      primaryLiveFeed.jobPaused ||
      primaryLiveFeed.machineStatus === 'Run' ||
      primaryLiveFeed.machineStatus === 'Hold';
    if (!primaryLiveFeed.simGcodeCompact && !isActivelyCutting) return null;
    const lineCount = Math.max(
      1,
      primaryLiveFeed.jobLineTotal ||
        primaryLiveCutMeta?.execLineTotal ||
        (primaryLiveFeed.simGcodeCompact ? primaryLiveFeed.simGcodeCompact.split(/\r?\n/).length : 100)
    );
    const status: RemoteJobStatus =
      primaryLiveFeed.jobPaused || primaryLiveFeed.machineStatus === 'Hold'
        ? 'paused'
        : primaryLiveFeed.jobRunning || primaryLiveFeed.machineStatus === 'Run'
          ? 'running'
          : 'completed';
    return {
      id: `livefeed_${primaryLiveFeed.stationId}`,
      ownerId: primaryLiveFeed.ownerId,
      targetStationId: primaryLiveFeed.stationId,
      targetStationName: primaryLiveFeed.stationName,
      senderInstanceLabel: primaryLiveFeed.stationName,
      projectName: primaryLiveFeed.projectName,
      materialName: primaryLiveFeed.materialName,
      machineName: primaryLiveFeed.machineName,
      gcodeText: primaryLiveFeed.simGcodeCompact || '',
      totalLines: lineCount,
      currentLine: isActivelyCutting ? primaryLiveFeed.jobLineCurrent : 0,
      progressPct: isActivelyCutting ? primaryLiveFeed.progressPct : 0,
      estimatedSeconds: primaryLiveCutMeta?.estimatedSeconds ?? 0,
      status,
      controlCommand: 'none',
      createdAt: primaryLiveFeed.createdAt,
      updatedAt: primaryLiveFeed.updatedAt,
    };
  }, [primaryLiveFeed, primaryLiveCutMeta]);

  const effectiveLiveCutJob = useMemo(() => {
    // PRIORITY 1: Connected machine is actively cutting RIGHT NOW via live feed
    if (liveFeedSimJob && (liveFeedSimJob.status === 'running' || liveFeedSimJob.status === 'paused')) {
      const matchingJob = runningOrPausedJobs.find(
        (j) => j.targetStationId === liveFeedSimJob.targetStationId
      );
      if (matchingJob) {
        return {
          ...matchingJob,
          status: liveFeedSimJob.status,
          currentLine: Math.max(matchingJob.currentLine, liveFeedSimJob.currentLine),
          totalLines: liveFeedSimJob.totalLines || matchingJob.totalLines,
          progressPct: Math.max(matchingJob.progressPct, liveFeedSimJob.progressPct),
          gcodeText: liveFeedSimJob.gcodeText || matchingJob.gcodeText,
        };
      }
      return liveFeedSimJob;
    }

    // PRIORITY 2: Active running/paused/online-queued remote job on the connected machine
    if (heroJob) {
      const feedMatch = primaryLiveFeed;
      if (feedMatch && (feedMatch.jobRunning || feedMatch.jobPaused)) {
        return {
          ...heroJob,
          currentLine: Math.max(heroJob.currentLine, feedMatch.jobLineCurrent),
          totalLines: feedMatch.jobLineTotal || heroJob.totalLines,
          progressPct: Math.max(heroJob.progressPct, feedMatch.progressPct),
          gcodeText: feedMatch.simGcodeCompact || heroJob.gcodeText,
        };
      }
      return heroJob;
    }

    // PRIORITY 3: Connected machine reports Run/Hold via Firestore station heartbeat
    if (connectedMachine?.isCutting && connectedMachine.station) {
      const st = connectedMachine.station;
      return {
        id: `station_run_${st.id}`,
        ownerId: st.ownerId,
        targetStationId: st.id,
        targetStationName: st.stationName,
        senderInstanceLabel: st.stationName,
        projectName: st.activeProjectName || connectedMachine.projectName || 'Projeto em Execução',
        materialName: st.materialName || connectedMachine.materialName || 'MDF 3mm',
        machineName: st.machineName,
        gcodeText: primaryLiveFeed?.simGcodeCompact || '',
        totalLines: primaryLiveFeed?.jobLineTotal || 100,
        currentLine: primaryLiveFeed?.jobLineCurrent || Math.round(st.progressPct || 0),
        progressPct: st.progressPct || 0,
        estimatedSeconds: 0,
        status: st.machineStatus === 'Hold' ? 'paused' : 'running',
        controlCommand: 'none',
        createdAt: st.createdAt,
        updatedAt: st.updatedAt,
      } as RemoteCutJob;
    }

    return null;
  }, [heroJob, liveFeedSimJob, runningOrPausedJobs, primaryLiveFeed, connectedMachine]);

  const simJob = useMemo(() => {
    if (effectiveLiveCutJob) return effectiveLiveCutJob;
    if (previewJobId) {
      const found = recentJobs.find((j) => j.id === previewJobId);
      if (found) return found;
    }
    // Show ONLY the selected machine's real open project G-Code — never silently hijack with stale history!
    return liveFeedSimJob ?? null;
  }, [effectiveLiveCutJob, previewJobId, recentJobs, liveFeedSimJob]);

  const simLiveMeta = useMemo(() => {
    const fromSim = parseLiveCutMetaFromGcode(simJob?.gcodeText);
    return fromSim ?? primaryLiveCutMeta;
  }, [simJob?.gcodeText, primaryLiveCutMeta]);

  const simLiveTelemetry = useMemo(() => {
    if (!primaryLiveFeed) return null;
    if (simJob && simJob.targetStationId !== primaryLiveFeed.stationId) return null;
    return {
      wposX: primaryLiveFeed.wposX,
      wposY: primaryLiveFeed.wposY,
      jobRunning: primaryLiveFeed.jobRunning,
      liveSpindleS: primaryLiveFeed.liveSpindleS,
      activeLineIndex: primaryLiveFeed.activeLineIndex,
      activeLineText: primaryLiveFeed.activeLineText,
      jobLineCurrent: primaryLiveFeed.jobLineCurrent,
      jobLineTotal: primaryLiveFeed.jobLineTotal,
    };
  }, [simJob, primaryLiveFeed]);

  // 1-second live timer while a cut is running so elapsed/remaining times tick smoothly on iPhone
  useEffect(() => {
    if (!effectiveLiveCutJob || effectiveLiveCutJob.status !== 'running') return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [effectiveLiveCutJob?.id, effectiveLiveCutJob?.status]);

  const hasAnyLiveWebcam =
    Boolean(connectedMachine?.cameraActive) ||
    liveFeeds.some((f) => f.cameraActive) ||
    monitorSessions.length > 0;

  const connectedStationsCount = accountMachines.filter((m) => m.laserConnected).length;
  const onlineMachinesCount = accountMachines.filter((m) => m.isFresh).length;

  const handleEnableAlerts = async () => {
    unlockAudioEngine();
    setSoundMuted(false);
    setMuted(false);
    setAlertsArmed(true);
    setPushStatusHint(null);
    playJobCompletedSound();

    const perm = await requestPushNotificationPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      const subRes = await subscribeDeviceToWebPush(isIOS ? 'iPhone PWA' : 'Celular Cut And Grave');
      if (subRes.ok) {
        setWebPushActive(true);
        const testRes = await sendTestServerWebPush();
        if (testRes.ok && testRes.sent > 0) {
          setPushStatusHint('Push em tela bloqueada confirmado e ativo!');
        } else {
          setPushStatusHint('Push registrado! Pronto para avisar mesmo com tela bloqueada.');
          void sendCutPushNotification({
            title: 'Alertas Ativados · Cut And Grave',
            body: 'Você receberá notificação Push mesmo com a tela bloqueada ao finalizar cada corte.',
            tag: 'iphone-push-armed',
          });
        }
      } else {
        setWebPushActive(false);
        setPushStatusHint(subRes.reason || 'Notificação local ativada neste navegador.');
        void sendCutPushNotification({
          title: 'Alertas Ativados · Cut And Grave',
          body: 'Você receberá notificação Push e sinal sonoro assim que o corte finalizar.',
          tag: 'iphone-push-armed',
        });
      }
    } else if (perm === 'denied') {
      setPushStatusHint('Notificações bloqueadas no aparelho. Libere em Ajustes → Notificações.');
    } else if (isIOS && !isInstalled) {
      setPushStatusHint(
        'No iPhone, toque em Compartilhar → "Adicionar à Tela de Início" e abra pelo ícone para receber Push com tela bloqueada.'
      );
    }
  };

  const handleDeleteStationFromMobile = async (stationId: string) => {
    setCmdBusyId(stationId);
    try {
      await Promise.all([
        deleteRemoteCutStation(stationId).catch(() => {}),
        deleteStationFromRelay(stationId).catch(() => {}),
      ]);
    } finally {
      setCmdBusyId(null);
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
    if (!next) {
      unlockAudioEngine();
    }
  };

  const handleRemoteControl = async (jobId: string, cmd: 'pause' | 'resume' | 'cancel') => {
    setCmdBusyId(jobId);
    try {
      if (localCompanionMode === 'demo-sim') {
        if (cmd === 'pause') setDemoPaused(true);
        else if (cmd === 'resume') setDemoPaused(false);
        else if (cmd === 'cancel') {
          setDemoPaused(true);
          setDemoTick(0);
        }
        return;
      }
      if (!user && localCompanionMode === 'local-station') {
        sendLocalCompanionJobCommand(connectedMachine?.stationId || '*', cmd);
        return;
      }
      if (cmd === 'cancel') {
        await cancelAndRemoveRemoteCutJob(jobId, true);
      } else {
        await sendRemoteJobControlCommand(jobId, cmd);
      }
    } finally {
      setCmdBusyId(null);
    }
  };

  const formatMobileAuthError = (err: unknown, fallback: string) => {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/unauthorized-domain') {
      return `Domínio não autorizado no Firebase (${window.location.hostname}). Adicione este endereço em Firebase Console > Authentication > Settings > Domínios autorizados.`;
    }
    if (code === 'auth/popup-blocked') {
      return 'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente novamente.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Janela de login do Google fechada antes de concluir.';
    }
    return err instanceof Error ? err.message : fallback;
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithEmail(email.trim(), password);
    } catch (err) {
      setAuthError(formatMobileAuthError(err, 'Falha ao entrar.'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(formatMobileAuthError(err, 'Falha no login Google.'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRequestRemoteCamera = (
    stationId: string,
    command: RemoteCameraCommand,
    fallbackMeta?: { stationName?: string; machineName?: string }
  ) => {
    if (localCompanionMode === 'demo-sim') {
      if (command === 'start') {
        setDemoCamActive(true);
      } else if (command === 'stop') {
        setDemoCamActive(false);
      } else if (command === 'snapshot') {
        const snap = createDemoLiveCutFeed(demoTick, true, {
          includeRenderedFrame: true,
          paused: demoPaused,
          startedAtMs: demoStartedAtRef.current,
        });
        if (snap.frameDataUrl) {
          setDemoSnapFrameUrl(snap.frameDataUrl);
        }
      }
      return;
    }
    // Always notify same-browser local station bridge too for instant frame capture
    sendLocalCompanionCameraCommand(stationId, command);
    if (user) {
      void sendRelayCameraCommand(stationId, command);
      void sendRemoteCameraCommand(stationId, command, fallbackMeta);
    }
  };

  // SVG circular gauge & real-time elapsed / estimated / remaining calculations
  const gaugeRadius = 64;
  const gaugeCirc = 2 * Math.PI * gaugeRadius;
  const gaugePct = effectiveLiveCutJob
    ? Math.max(0, Math.min(100, effectiveLiveCutJob.progressPct))
    : 0;
  const gaugeOffset = gaugeCirc - (gaugePct / 100) * gaugeCirc;

  const estimatedTotalSec = Math.max(
    0,
    simLiveMeta?.estimatedSeconds ?? effectiveLiveCutJob?.estimatedSeconds ?? 0
  );
  const elapsedSec = useMemo(() => {
    if (!effectiveLiveCutJob) return 0;
    if (simLiveMeta?.startedAtMs) {
      return Math.max(
        simLiveMeta.elapsedSeconds ?? 0,
        Math.floor((nowMs - simLiveMeta.startedAtMs) / 1000)
      );
    }
    const createdMs = Date.parse(effectiveLiveCutJob.createdAt || '');
    if (Number.isFinite(createdMs) && effectiveLiveCutJob.status === 'running') {
      return Math.max(0, Math.floor((nowMs - createdMs) / 1000));
    }
    return simLiveMeta?.elapsedSeconds ?? 0;
  }, [effectiveLiveCutJob, simLiveMeta?.startedAtMs, simLiveMeta?.elapsedSeconds, nowMs]);

  const remainingSec = useMemo(() => {
    if (!effectiveLiveCutJob) return 0;
    if (gaugePct >= 5 && elapsedSec >= 4) {
      const paceTotal = Math.round(elapsedSec / (gaugePct / 100));
      const blended =
        estimatedTotalSec > 0 ? Math.round(paceTotal * 0.65 + estimatedTotalSec * 0.35) : paceTotal;
      return Math.max(0, blended - elapsedSec);
    }
    if (estimatedTotalSec > 0) {
      return Math.max(0, Math.round(estimatedTotalSec * (1 - gaugePct / 100)));
    }
    return 0;
  }, [effectiveLiveCutJob, gaugePct, elapsedSec, estimatedTotalSec]);

  const projectSheets: LiveCutSheetSummary[] = useMemo(() => {
    if (simLiveMeta?.sheets && simLiveMeta.sheets.length > 0) {
      return simLiveMeta.sheets.map((sh) => ({
        ...sh,
        progressPct:
          effectiveLiveCutJob && sh.index === simLiveMeta.sheetIndex
            ? Math.round(gaugePct)
            : sh.status === 'done'
              ? 100
              : sh.progressPct ?? 0,
      }));
    }
    return [];
  }, [simLiveMeta, effectiveLiveCutJob, gaugePct]);

  return (
    <div
      className="min-h-screen w-full bg-[#090d16] text-slate-100 flex flex-col"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Mobile Header */}
      <header className="sticky top-0 z-30 bg-[#0d1320]/95 backdrop-blur-md border-b border-slate-800/90 px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative w-9 h-9 rounded-xl bg-slate-900 border border-emerald-500/35 flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4 text-emerald-400" />
            <span
              className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 border-[#0d1320] ${
                connectedStationsCount > 0
                  ? 'bg-emerald-400 shadow-[0_0_10px_#34d399]'
                  : onlineMachinesCount > 0
                    ? 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]'
                    : 'bg-slate-600'
              }`}
            />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-sm leading-tight truncate">Cut And Grave</div>
            <div className="text-[11px] text-slate-400 truncate">
              {connectedMachine
                ? `${connectedMachine.stationName} · ${
                    connectedMachine.isCutting
                      ? 'Cortando agora'
                      : connectedMachine.laserConnected
                        ? 'Laser conectada'
                        : connectedMachine.isFresh
                          ? 'Online'
                          : 'Offline'
                  }`
                : onlineMachinesCount > 0
                  ? `${onlineMachinesCount} computador(es) online`
                  : 'Acompanhamento Laser'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleMute}
            className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 active:scale-95"
            title={muted ? 'Ativar som de alerta' : 'Silenciar alertas'}
          >
            {muted ? <VolumeX className="w-4 h-4 text-slate-500" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>
          <button
            type="button"
            onClick={onOpenDesktopStudio}
            className="px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] font-medium text-slate-300 flex items-center gap-1 active:scale-95"
            title="Abrir versão completa CAD Desktop"
          >
            <Laptop className="w-3.5 h-3.5" />
            CAD
          </button>
          {user && (
            <button
              type="button"
              onClick={() => void signOutGoogle()}
              className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 active:scale-95"
              title="Sair da conta"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-md mx-auto px-4 py-4 space-y-4">
        {/* Completion Celebration / Alert Banner */}
        {completionBanner && (
          <div
            className={`rounded-2xl p-4 border shadow-xl flex items-start gap-3 ${
              completionBanner.outcome === 'completed'
                ? 'bg-emerald-950/85 border-emerald-400/60 text-emerald-100'
                : 'bg-red-950/85 border-red-400/60 text-red-100'
            }`}
          >
            {completionBanner.outcome === 'completed' ? (
              <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0">
              <div className="font-display font-bold text-sm">
                {completionBanner.outcome === 'completed'
                  ? 'Corte Finalizado com Sucesso!'
                  : completionBanner.outcome === 'failed'
                    ? 'Corte Interrompido com Alerta'
                    : 'Corte Cancelado'}
              </div>
              <p className="text-xs opacity-90 mt-0.5 leading-snug">
                <strong>{completionBanner.jobName}</strong> na estação{' '}
                <strong>{completionBanner.stationName}</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCompletionBanner(null)}
              className="p-1 rounded-lg hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Single-Icon Home Screen Install Tip */}
        {!isInstalled && (
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                <Smartphone className="w-4 h-4" />
                Instale 1 única vez na Tela de Início
              </span>
              {canInstallNatively && (
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-bold"
                >
                  Instalar
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {isIOS ? (
                <>
                  No Safari, toque em{' '}
                  <span className="inline-flex items-center gap-0.5 text-slate-200 font-semibold">
                    <Share className="w-3 h-3" /> Compartilhar
                  </span>{' '}
                  → <strong className="text-slate-200">Adicionar à Tela de Início</strong>. Você só precisa fazer isso{' '}
                  <strong className="text-emerald-300">uma vez</strong> — o ícone atualiza sozinho e funciona para todos os seus computadores.
                </>
              ) : (
                'Adicione este app à tela inicial apenas uma vez — ele atualiza automaticamente em todas as melhorias e mostra todos os computadores da sua conta.'
              )}
            </p>
          </div>
        )}

        {!authReady ? (
          <div className="py-16 text-center text-xs text-slate-400">Carregando sessão...</div>
        ) : !user && localCompanionMode === 'off' ? (
          <div className="space-y-3.5">
            {/* Mobile Login Card */}
            <div className="rounded-2xl bg-[#111827] border border-slate-800 p-5 space-y-4">
              <div className="space-y-1">
                <h1 className="font-display font-bold text-lg">Conectar à sua Oficina</h1>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Entre com a mesma conta do computador conectado à sua máquina laser para acompanhar cortes e receber
                  aviso ao finalizar.
                </p>
              </div>

              <button
                type="button"
                disabled={authLoading}
                onClick={() => void handleGoogleLogin()}
                className="w-full py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                Entrar com Google
              </button>

              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <div className="flex-1 h-px bg-slate-800" />
                <span>ou e-mail e senha</span>
                <div className="flex-1 h-px bg-slate-800" />
              </div>

              <form onSubmit={handleEmailLogin} className="space-y-2.5">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Seu e-mail"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:border-emerald-500 focus:outline-none"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Sua senha"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm focus:border-emerald-500 focus:outline-none"
                />
                {authError && (
                  <div className="text-xs text-red-300 bg-red-950/60 border border-red-500/40 rounded-xl p-2.5">
                    {authError}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm disabled:opacity-50"
                >
                  {authLoading ? 'Entrando...' : 'Entrar com E-mail'}
                </button>
              </form>
            </div>

            {/* Instant Local Companion / Demo Testing Card (works without cloud login!) */}
            <div
              className={`rounded-2xl border p-4 space-y-2.5 ${
                localBridgeFeed
                  ? 'bg-cyan-950/45 border-cyan-400/60'
                  : 'bg-[#0f172a] border-slate-700/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-cyan-200">
                  <Radio
                    className={`w-4 h-4 ${
                      localBridgeFeed ? 'text-emerald-400 animate-pulse' : 'text-cyan-400'
                    }`}
                  />
                  Modo Local / Teste Instantâneo
                </div>
                {localBridgeFeed && (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[9px] font-mono font-bold text-emerald-300">
                    ESTAÇÃO DETECTADA
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {localBridgeFeed
                  ? `Estação aberta neste navegador: "${localBridgeFeed.stationName}" (${localBridgeFeed.projectName}). Acompanhe o corte ao vivo e capture quadros agora.`
                  : 'Teste a simulação de corte em tempo real e a inspeção de quadros da câmera mesmo antes de fazer login na nuvem.'}
              </p>
              <div className="space-y-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setLocalCompanionMode('local-station');
                    if (localBridgeFeed) setSelectedStationId(localBridgeFeed.stationId);
                    setHeroView('sim');
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95"
                >
                  <Laptop className="w-4 h-4" />
                  Acompanhar Estação Local deste Navegador
                </button>
                <button
                  type="button"
                  onClick={() => {
                    demoStartedAtRef.current = Date.now() - 24_000;
                    setDemoTick(18);
                    setDemoPaused(false);
                    setDemoCamActive(false);
                    setDemoSnapFrameUrl(undefined);
                    setLocalCompanionMode('demo-sim');
                    setSelectedStationId('demo-local-station');
                    setHeroView('sim');
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-semibold text-xs flex items-center justify-center gap-1.5 active:scale-95"
                >
                  <Flame className="w-4 h-4 text-amber-300" />
                  Simular Corte + Câmera Remota (Demo ao Vivo)
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {!user && localCompanionMode !== 'off' && (
              <div className="rounded-2xl px-3.5 py-2.5 border border-cyan-500/45 bg-cyan-950/40 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-cyan-100 font-medium truncate">
                  {localCompanionMode === 'demo-sim'
                    ? 'Modo Demo ao Vivo (simulação interativa)'
                    : 'Modo Estação Local deste Navegador'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLocalCompanionMode('off');
                    setDemoCamActive(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 border border-cyan-400/40 text-cyan-200 font-semibold shrink-0 active:scale-95"
                >
                  Conectar Conta na Nuvem
                </button>
              </div>
            )}
            {/* Alert Arming Card (True Lock-Screen Web Push + Sound) */}
            <div
              className={`w-full rounded-2xl p-3.5 border space-y-2 transition-colors ${
                webPushActive || alertsArmed || notifPerm === 'granted'
                  ? 'bg-emerald-950/40 border-emerald-500/40'
                  : 'bg-cyan-950/40 border-cyan-500/45'
              }`}
            >
              <button
                type="button"
                onClick={() => void handleEnableAlerts()}
                className="w-full flex items-center justify-between gap-3 text-left active:scale-[0.99]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      webPushActive || alertsArmed || notifPerm === 'granted'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-cyan-500/20 text-cyan-300'
                    }`}
                  >
                    {webPushActive || alertsArmed || notifPerm === 'granted' ? (
                      <BellRing className="w-5 h-5" />
                    ) : (
                      <Bell className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-100">
                      {webPushActive
                        ? 'Push Tela Bloqueada Ativo'
                        : alertsArmed || notifPerm === 'granted'
                          ? 'Alertas de Fim de Corte Ativos'
                          : 'Ativar Push (Mesmo Tela Bloqueada)'}
                    </div>
                    <div className="text-[11px] text-slate-400 leading-snug">
                      {webPushActive
                        ? 'Avisa no celular bloqueado + som ao finalizar o corte'
                        : isIOS && !isInstalled
                          ? 'Adicione à Tela de Início para receber Push com tela bloqueada'
                          : 'Toque para ativar Push em segundo plano e sinal sonoro'}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white/10 shrink-0">
                  {webPushActive || alertsArmed ? 'Testar' : 'Ativar'}
                </span>
              </button>
              {pushStatusHint && (
                <div className="text-[11px] text-emerald-200/90 bg-slate-950/60 border border-emerald-500/25 rounded-xl px-2.5 py-1.5 leading-snug">
                  {pushStatusHint}
                </div>
              )}
            </div>

            {/* Prominent Active Cutting Machine Spotlight (Always shows WHICH machine is working on a cut right now!) */}
            {(() => {
              const cuttingMachines = accountMachines.filter((m) => m.isCutting);
              if (cuttingMachines.length === 0) return null;
              return (
                <div className="rounded-2xl bg-gradient-to-r from-orange-950/85 via-amber-950/70 to-orange-950/85 border border-orange-400/60 p-3.5 space-y-2.5 shadow-xl">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-orange-400 shadow-[0_0_10px_#fb923c] animate-pulse shrink-0" />
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-orange-200 truncate">
                        {cuttingMachines.length === 1
                          ? 'Máquina Trabalhando em um Corte Agora'
                          : `${cuttingMachines.length} Máquinas Trabalhando Agora`}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {cuttingMachines.map((cm) => {
                      const isWatching = connectedMachine?.stationId === cm.stationId;
                      return (
                        <div
                          key={cm.stationId}
                          className="rounded-xl bg-black/35 border border-orange-400/35 px-3 py-2.5 flex items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <Flame className="w-3.5 h-3.5 text-orange-400 animate-pulse shrink-0" />
                              <span className="text-xs font-bold text-white truncate">
                                {cm.stationName}
                              </span>
                              <span className="font-mono text-xs font-extrabold text-orange-300 shrink-0">
                                {cm.isPaused ? 'PAUSADO' : `${Math.round(cm.progressPct)}%`}
                              </span>
                            </div>
                            <div className="text-[11px] text-orange-100/85 truncate">
                              {cm.projectName || cm.machineName}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSelectMachine(cm.stationId)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 active:scale-95 ${
                              isWatching
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-orange-400 text-slate-950'
                            }`}
                          >
                            {isWatching ? 'Acompanhando' : 'Acompanhar'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Explicit Machine Selector Card: Lists ALL PCs signed into this account & lets user connect to the exact laser PC */}
            <div className="rounded-2xl bg-[#11192a] border border-slate-700/85 overflow-hidden shadow-lg">
              <div className="px-3.5 py-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setMachinePickerOpen((v) => !v)}
                  className="flex-1 flex items-center gap-2.5 text-left min-w-0 active:opacity-80"
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      connectedMachine?.isCutting
                        ? 'bg-orange-500/20 border-orange-400/50 text-orange-300'
                        : connectedMachine?.laserConnected
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          : connectedMachine?.isFresh
                            ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                            : 'bg-slate-900 border-slate-700 text-slate-400'
                    }`}
                  >
                    {connectedMachine?.isCutting ? (
                      <Flame className="w-4 h-4 animate-pulse" />
                    ) : connectedMachine?.laserConnected ? (
                      <Usb className="w-4 h-4" />
                    ) : (
                      <Laptop className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {connectedMachine ? 'Máquina Conectada' : 'Escolher Máquina'}
                      </span>
                      {relayConnected && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-[9px] font-mono font-bold text-emerald-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          AO VIVO
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold text-white truncate">
                      {connectedMachine
                        ? connectedMachine.stationName
                        : accountMachines.length > 0
                          ? 'Toque para selecionar um computador'
                          : 'Nenhum computador online nesta conta'}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {connectedMachine?.projectName
                        ? `Projeto: ${connectedMachine.projectName}`
                        : user
                          ? `Conta: ${user.email || 'conectada'}`
                          : 'Modo Local / Demo Ativo'}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={refreshingMachines}
                    onClick={() => void handleRefreshMachines()}
                    className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-emerald-300 active:scale-95 disabled:opacity-50"
                    title="Atualizar lista de máquinas"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingMachines ? 'animate-spin text-emerald-400' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMachinePickerOpen((v) => !v)}
                    className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[10px] font-bold text-cyan-300 flex items-center gap-1"
                  >
                    {accountMachines.length > 1 ? `Trocar (${accountMachines.length})` : `Máquinas (${accountMachines.length})`}
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                        machinePickerOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>
              </div>

              {(machinePickerOpen || !connectedMachine) && (
                <div className="border-t border-slate-800/90 p-2.5 space-y-2 bg-[#0b111e]">
                  {accountMachines.length === 0 ? (
                    <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
                      Abra o <strong className="text-slate-200">Cut And Grave</strong> no computador com o{' '}
                      <strong className="text-emerald-300">
                        {user ? `mesmo login (${user.email || 'sua conta'})` : 'editor desktop aberto neste navegador'}
                      </strong>. Assim que ele abrir, aparecerá aqui automaticamente para você escolher e conectar!
                    </div>
                  ) : (
                    accountMachines.map((m) => {
                      const isSelected = connectedMachine?.stationId === m.stationId;
                      return (
                        <div
                          key={m.stationId}
                          className={`rounded-xl border p-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                            isSelected
                              ? 'bg-emerald-950/35 border-emerald-500/60'
                              : m.isCutting
                                ? 'bg-orange-950/25 border-orange-500/45'
                                : m.laserConnected
                                  ? 'bg-slate-900/90 border-emerald-500/30'
                                  : 'bg-slate-900/65 border-slate-800'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  m.isCutting
                                    ? 'bg-orange-400 shadow-[0_0_8px_#fb923c] animate-pulse'
                                    : m.laserConnected
                                      ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                                      : m.isFresh
                                        ? 'bg-cyan-400'
                                        : 'bg-slate-600'
                                }`}
                              />
                              <span className="text-xs font-bold text-white truncate">
                                {m.stationName}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 flex-wrap">
                              {m.isCutting && (
                                <span className="px-1.5 py-0.5 rounded bg-orange-500/20 border border-orange-400/50 text-[9px] font-bold text-orange-200 uppercase">
                                  {m.isPaused ? 'Pausado' : `Gravando ${Math.round(m.progressPct)}%`}
                                </span>
                              )}
                              {m.laserConnected ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/45 text-[9px] font-bold text-emerald-200 uppercase">
                                  Laser Conectada
                                </span>
                              ) : m.isFresh ? (
                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-[9px] font-bold text-cyan-200 uppercase">
                                  Online · Sem Laser
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[9px] font-bold text-slate-400 uppercase">
                                  Offline
                                </span>
                              )}
                              {m.cameraActive && (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/20 border border-red-500/45 text-[9px] font-bold text-red-200 uppercase">
                                  Webcam
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-300 truncate">
                              {m.projectName ? (
                                <>
                                  Projeto: <strong className="text-white">{m.projectName}</strong>
                                </>
                              ) : (
                                `${m.machineName} · ${m.laserPowerWatts}W`
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleSelectMachine(m.stationId)}
                            className={`px-3 py-2 rounded-xl text-[11px] font-bold shrink-0 flex items-center gap-1 active:scale-95 ${
                              isSelected
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 border border-slate-700 text-slate-100 hover:border-emerald-400/50'
                            }`}
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            {isSelected ? 'Conectado' : 'Conectar'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Primary Live View Card: Swipeable Carousel OR Stacked (One Below Another) */}
            <div
              onTouchStart={handleHeroSwipeStart}
              onTouchEnd={handleHeroSwipeEnd}
              className="rounded-3xl bg-gradient-to-b from-[#131c2e] to-[#0e1524] border border-emerald-500/35 p-4 space-y-3.5 shadow-2xl"
            >
              {/* Top Controls: Mode Switcher + Swipe/Stacked Toggle */}
              <div className="flex items-center justify-between gap-2">
                {layoutMode === 'swipe' ? (
                  <div className="flex-1 grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-950/90 border border-slate-800">
                    <button
                      type="button"
                      onClick={() => setHeroView('gauge')}
                      className={`py-2 px-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${
                        heroView === 'gauge'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Gauge className="w-3.5 h-3.5" />
                      Progresso
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroView('sim')}
                      className={`py-2 px-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${
                        heroView === 'sim'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Activity className="w-3.5 h-3.5" />
                      G-Code
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroView('webcam')}
                      className={`py-2 px-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-colors relative ${
                        heroView === 'webcam'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Webcam
                      {hasAnyLiveWebcam && (
                        <span
                          className={`w-2 h-2 rounded-full ${
                            heroView === 'webcam' ? 'bg-red-600' : 'bg-red-500 animate-pulse'
                          }`}
                        />
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300 px-1">
                    <LayoutList className="w-4 h-4" />
                    Tudo Empilhado ao Vivo
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleToggleLayoutMode}
                  className={`px-2.5 py-2 rounded-xl border text-[10px] font-bold shrink-0 flex items-center gap-1 transition-colors ${
                    layoutMode === 'stacked'
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                      : 'bg-slate-950/90 border-slate-800 text-slate-300 hover:text-white'
                  }`}
                  title={
                    layoutMode === 'stacked'
                      ? 'Voltar ao modo deslizar para o lado'
                      : 'Mostrar Progresso, G-Code e Webcam um embaixo do outro'
                  }
                >
                  <LayoutList className="w-3.5 h-3.5" />
                  {layoutMode === 'stacked' ? 'Deslizar' : 'Empilhar'}
                </button>
              </div>

              {/* Active Status Header */}
              {effectiveLiveCutJob && (
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        effectiveLiveCutJob.status === 'running'
                          ? 'bg-emerald-400 shadow-[0_0_10px_#34d399] animate-pulse'
                          : effectiveLiveCutJob.status === 'paused'
                            ? 'bg-amber-400 shadow-[0_0_10px_#fbbf24]'
                            : 'bg-cyan-400 animate-pulse'
                      }`}
                    />
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-300 truncate">
                      {effectiveLiveCutJob.status === 'running'
                        ? 'Cortando Agora'
                        : effectiveLiveCutJob.status === 'paused'
                          ? 'Corte Pausado'
                          : 'Na Fila da Máquina'}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {effectiveLiveCutJob.targetStationName}
                  </span>
                </div>
              )}

              {/* VIEW A: PROGRESS GAUGE & TIME TELEMETRY */}
              {(layoutMode === 'stacked' || heroView === 'gauge') && (
                effectiveLiveCutJob ? (
                  <div className="space-y-3">
                    {layoutMode === 'stacked' ? (
                      /* Compact horizontal progress bar card in stacked mode */
                      <div className="rounded-2xl bg-slate-950/80 border border-emerald-500/30 p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-display font-bold text-sm text-white truncate">
                              {effectiveLiveCutJob.projectName}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {effectiveLiveCutJob.materialName} · {effectiveLiveCutJob.machineName}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono font-extrabold text-2xl text-emerald-300 tabular-nums leading-none">
                              {gaugePct}%
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {effectiveLiveCutJob.currentLine}/{effectiveLiveCutJob.totalLines} lin
                            </div>
                          </div>
                        </div>
                        <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              effectiveLiveCutJob.status === 'paused' ? 'bg-amber-400' : 'bg-emerald-400'
                            }`}
                            style={{ width: `${Math.max(2, gaugePct)}%` }}
                          />
                        </div>
                        {simLiveMeta?.activePartLabel && (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-950/70 border border-cyan-500/40 text-[11px] text-cyan-200">
                            <Flame className="w-3.5 h-3.5 text-orange-400" />
                            Peça atual: <strong className="text-white">{simLiveMeta.activePartLabel}</strong>
                          </div>
                        )}
                        <div className="grid grid-cols-3 gap-2">
                          <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-2 py-1.5 text-center">
                            <div className="text-[9px] uppercase text-slate-400">Decorrido</div>
                            <div className="font-mono font-bold text-xs text-white tabular-nums">
                              {formatDuration(elapsedSec)}
                            </div>
                          </div>
                          <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-2 py-1.5 text-center">
                            <div className="text-[9px] uppercase text-slate-400">Estimado</div>
                            <div className="font-mono font-bold text-xs text-slate-200 tabular-nums">
                              {estimatedTotalSec > 0 ? formatDuration(estimatedTotalSec) : '--'}
                            </div>
                          </div>
                          <div className="rounded-xl bg-slate-900/90 border border-emerald-500/30 px-2 py-1.5 text-center">
                            <div className="text-[9px] uppercase text-emerald-300/80">Restante</div>
                            <div className="font-mono font-bold text-xs text-emerald-300 tabular-nums">
                              {remainingSec > 0 ? `~${formatDuration(remainingSec)}` : '--'}
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* Full circular gauge in swipe mode */
                      <>
                        <div className="flex flex-col items-center py-1">
                          <div className="relative w-40 h-40 flex items-center justify-center">
                            <svg className="w-40 h-40 -rotate-90" viewBox="0 0 148 148">
                              <circle
                                cx="74"
                                cy="74"
                                r={gaugeRadius}
                                fill="none"
                                stroke="rgba(148,163,184,0.16)"
                                strokeWidth="10"
                              />
                              <circle
                                cx="74"
                                cy="74"
                                r={gaugeRadius}
                                fill="none"
                                stroke={effectiveLiveCutJob.status === 'paused' ? '#f59e0b' : '#34d399'}
                                strokeWidth="10"
                                strokeLinecap="round"
                                strokeDasharray={gaugeCirc}
                                strokeDashoffset={gaugeOffset}
                                style={{ transition: 'stroke-dashoffset 0.5s ease' }}
                              />
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                              <span className="font-mono font-extrabold text-4xl tracking-tight text-white tabular-nums">
                                {gaugePct}%
                              </span>
                              <span className="text-[11px] text-slate-400 font-mono mt-0.5">
                                {effectiveLiveCutJob.currentLine}/{effectiveLiveCutJob.totalLines} lin
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="text-center space-y-1">
                          <div className="font-display font-bold text-base text-white truncate">
                            {effectiveLiveCutJob.projectName}
                          </div>
                          <div className="text-xs text-slate-400 flex items-center justify-center gap-2 flex-wrap">
                            <span>{effectiveLiveCutJob.materialName}</span>
                            <span>·</span>
                            <span>{effectiveLiveCutJob.machineName}</span>
                          </div>
                          {simLiveMeta?.activePartLabel && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-950/70 border border-cyan-500/40 text-[11px] text-cyan-200 mt-1">
                              <Flame className="w-3.5 h-3.5 text-orange-400" />
                              Peça atual: <strong className="text-white">{simLiveMeta.activePartLabel}</strong>
                            </div>
                          )}
                          <div className="grid grid-cols-3 gap-2 pt-2">
                            <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-2 py-2 text-center">
                              <div className="text-[9px] uppercase text-slate-400">Decorrido</div>
                              <div className="font-mono font-bold text-xs text-white tabular-nums mt-0.5">
                                {formatDuration(elapsedSec)}
                              </div>
                            </div>
                            <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-2 py-2 text-center">
                              <div className="text-[9px] uppercase text-slate-400">Estimado</div>
                              <div className="font-mono font-bold text-xs text-slate-200 tabular-nums mt-0.5">
                                {estimatedTotalSec > 0 ? formatDuration(estimatedTotalSec) : '--'}
                              </div>
                            </div>
                            <div className="rounded-xl bg-slate-950/80 border border-emerald-500/30 px-2 py-2 text-center">
                              <div className="text-[9px] uppercase text-emerald-300/80">Restante</div>
                              <div className="font-mono font-bold text-xs text-emerald-300 tabular-nums mt-0.5">
                                {remainingSec > 0 ? `~${formatDuration(remainingSec)}` : '--'}
                              </div>
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                ) : connectedMachine ? (
                  <div className="p-4 space-y-3 rounded-2xl bg-[#0b111d] border border-slate-800/90">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            connectedMachine.laserConnected
                              ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                              : connectedMachine.isFresh
                                ? 'bg-cyan-400'
                                : 'bg-slate-600'
                          }`}
                        />
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 truncate">
                          {connectedMachine.laserConnected
                            ? 'Laser Conectada · Pronta para Cortar'
                            : connectedMachine.isFresh
                              ? 'Computador Online · Laser USB Desconectada'
                              : 'Estação Offline'}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                        {formatTimeShort(connectedMachine.updatedAt)}
                      </span>
                    </div>

                    <div className="rounded-xl bg-slate-950/85 border border-slate-800 p-3 space-y-1">
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        Projeto Aberto em {connectedMachine.stationName}
                      </div>
                      <div className="font-display font-bold text-sm text-white truncate">
                        {connectedMachine.projectName || 'Sem projeto carregado ainda'}
                      </div>
                      <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                        <span>{connectedMachine.materialName || 'MDF 3mm'}</span>
                        <span>·</span>
                        <span>{connectedMachine.machineName}</span>
                        {primaryLiveFeed && primaryLiveFeed.simGcodeCompact && (
                          <>
                            <span>·</span>
                            <span className="text-emerald-300 font-mono">
                              {primaryLiveFeed.jobLineTotal ||
                                primaryLiveFeed.simGcodeCompact.split(/\r?\n/).length}{' '}
                              linhas G-Code
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {layoutMode === 'swipe' && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setHeroView('sim')}
                          className="py-2 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-cyan-200 flex items-center justify-center gap-1.5 active:scale-95"
                        >
                          <Activity className="w-3.5 h-3.5" />
                          Ver G-Code
                        </button>
                        <button
                          type="button"
                          onClick={() => setHeroView('webcam')}
                          className="py-2 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-emerald-200 flex items-center justify-center gap-1.5 active:scale-95"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Webcam 1 FPS
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-6 px-4 text-center space-y-2 rounded-2xl bg-[#0b111d] border border-slate-800/80">
                    <div className="w-10 h-10 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto">
                      <Radio className="w-5 h-5 text-slate-500" />
                    </div>
                    <div className="font-display font-bold text-sm text-slate-200">
                      Nenhuma máquina conectada
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Abra o Cut And Grave no computador com o mesmo login e selecione a máquina acima para carregar o projeto e o corte ao vivo.
                    </p>
                  </div>
                )
              )}

              {/* VIEW B: LIVE G-CODE SIMULATION */}
              {(layoutMode === 'stacked' || heroView === 'sim') && (
                simJob && simJob.gcodeText ? (
                  <div className="space-y-3">
                    {layoutMode === 'stacked' && (
                      <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5 px-1">
                        <Activity className="w-3.5 h-3.5" />
                        Simulação G-Code ao Vivo
                      </div>
                    )}
                    <IphoneLiveCutSim
                      job={simJob}
                      liveTelemetry={simLiveTelemetry}
                      liveCutMeta={simLiveMeta}
                    />
                    {layoutMode === 'swipe' && (
                      <>
                        <div className="text-center space-y-1">
                          <div className="font-display font-bold text-sm text-white truncate">
                            {simJob.projectName}
                          </div>
                          <div className="text-[11px] text-slate-400 flex items-center justify-center gap-2 flex-wrap">
                            <span>{simJob.materialName}</span>
                            <span>·</span>
                            <span>{simJob.machineName}</span>
                            {!effectiveLiveCutJob && (
                              <span>
                                · {simJob.id.startsWith('livefeed_') ? 'Projeto aberto na estação' : 'Último corte (replay)'}
                              </span>
                            )}
                          </div>
                        </div>

                        {effectiveLiveCutJob && (
                          <div className="grid grid-cols-3 gap-2 pt-1">
                            <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-2.5 py-2 text-center">
                              <div className="text-[9px] uppercase tracking-wider text-slate-400 flex items-center justify-center gap-1">
                                <Clock className="w-3 h-3 text-cyan-400" />
                                Decorrido
                              </div>
                              <div className="font-mono font-bold text-xs text-white tabular-nums mt-0.5">
                                {formatDuration(elapsedSec)}
                              </div>
                            </div>
                            <div className="rounded-xl bg-slate-950/80 border border-slate-800 px-2.5 py-2 text-center">
                              <div className="text-[9px] uppercase tracking-wider text-slate-400 flex items-center justify-center gap-1">
                                <Timer className="w-3 h-3 text-amber-400" />
                                Estimado
                              </div>
                              <div className="font-mono font-bold text-xs text-slate-200 tabular-nums mt-0.5">
                                {estimatedTotalSec > 0 ? formatDuration(estimatedTotalSec) : '--'}
                              </div>
                            </div>
                            <div className="rounded-xl bg-slate-950/80 border border-emerald-500/30 px-2.5 py-2 text-center">
                              <div className="text-[9px] uppercase tracking-wider text-emerald-300/80">
                                Restante
                              </div>
                              <div className="font-mono font-bold text-xs text-emerald-300 tabular-nums mt-0.5">
                                {remainingSec > 0 ? `~${formatDuration(remainingSec)}` : '--'}
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div className="py-6 px-4 text-center space-y-2 rounded-2xl bg-[#0b111d] border border-slate-800/80">
                    <div className="w-10 h-10 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto">
                      <Cpu className="w-5 h-5 text-slate-500" />
                    </div>
                    <div className="font-display font-bold text-sm text-slate-200">
                      G-Code ao vivo aguardando projeto
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Ao abrir ou cortar um projeto na estação laser, o desenho dos vetores sendo cortados aparece aqui em tempo real.
                    </p>
                  </div>
                )
              )}

              {/* VIEW C: LIVE WEBCAM */}
              {(layoutMode === 'stacked' || heroView === 'webcam') && (
                <div className="space-y-2">
                  {layoutMode === 'stacked' && (
                    <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5 px-1">
                      <Camera className="w-3.5 h-3.5" />
                      Webcam da Máquina Laser
                    </div>
                  )}
                  <IphoneWebcamFeed
                    sessions={monitorSessions}
                    liveFeeds={liveFeeds}
                    stations={stations}
                    lockedStationId={connectedMachine?.stationId}
                    onRequestRemoteCamera={handleRequestRemoteCamera}
                  />
                </div>
              )}

              {/* Swipe Carousel Hint + Prev/Next Dot Bar */}
              {layoutMode === 'swipe' && (
                <div className="flex items-center justify-between pt-1 px-1 text-[10px] text-slate-400">
                  <button
                    type="button"
                    onClick={() => {
                      const idx = SLIDE_ORDER.indexOf(heroView);
                      setHeroView(SLIDE_ORDER[(idx - 1 + SLIDE_ORDER.length) % SLIDE_ORDER.length]);
                    }}
                    className="p-1 rounded-lg bg-slate-900/90 border border-slate-800 text-slate-300 active:scale-95"
                    title="Tela anterior"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                      {SLIDE_ORDER.map((slideId) => (
                        <button
                          key={slideId}
                          type="button"
                          onClick={() => setHeroView(slideId)}
                          className={`h-1.5 rounded-full transition-all ${
                            heroView === slideId
                              ? 'w-5 bg-emerald-400'
                              : 'w-1.5 bg-slate-600'
                          }`}
                          aria-label={slideId}
                        />
                      ))}
                    </div>
                    <span className="text-[10px] text-slate-400">Arraste p/ lado</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const idx = SLIDE_ORDER.indexOf(heroView);
                      setHeroView(SLIDE_ORDER[(idx + 1) % SLIDE_ORDER.length]);
                    }}
                    className="p-1 rounded-lg bg-slate-900/90 border border-slate-800 text-slate-300 active:scale-95"
                    title="Próxima tela"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* ALL PROJECT SHEETS OVERVIEW (Completed, Cutting Now & Pending) */}
              {projectSheets.length > 0 && (
                <div className="rounded-2xl bg-slate-950/75 border border-slate-800/90 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-200 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-cyan-400" />
                      Chapas do Projeto
                    </span>
                    <span className="font-mono text-emerald-300 font-semibold">
                      {projectSheets.filter((s) => s.status === 'done').length}/{projectSheets.length} concluídas
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {projectSheets.map((sh) => {
                      const cls =
                        sh.status === 'cutting'
                          ? 'bg-orange-500/15 border-orange-500/55 text-orange-200'
                          : sh.status === 'done'
                            ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-200'
                            : 'bg-slate-900/90 border-slate-800 text-slate-400';
                      return (
                        <div
                          key={sh.index}
                          className={`rounded-xl border px-2.5 py-2 space-y-1 ${cls}`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px] font-semibold">
                            <span className="flex items-center gap-1 truncate">
                              {sh.status === 'done' && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              )}
                              {sh.status === 'cutting' && (
                                <Flame className="w-3.5 h-3.5 text-orange-400 animate-pulse shrink-0" />
                              )}
                              {sh.label}
                            </span>
                            <span className="font-mono text-[10px]">
                              {sh.status === 'done'
                                ? '100%'
                                : sh.status === 'cutting'
                                  ? `${sh.progressPct ?? Math.round(gaugePct)}%`
                                  : 'Pendente'}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-black/40 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                sh.status === 'done'
                                  ? 'bg-emerald-400'
                                  : sh.status === 'cutting'
                                    ? 'bg-orange-400'
                                    : 'bg-slate-700'
                              }`}
                              style={{
                                width: `${
                                  sh.status === 'done'
                                    ? 100
                                    : sh.status === 'cutting'
                                      ? Math.max(4, sh.progressPct ?? Math.round(gaugePct))
                                      : 0
                                }%`,
                              }}
                            />
                          </div>
                          {sh.panelCount > 0 && (
                            <div className="text-[9px] opacity-75">
                              {sh.panelCount} peça{sh.panelCount === 1 ? '' : 's'}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Remote Touch Controls (always available during an active cut regardless of tab!) */}
              {heroJob && (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={cmdBusyId === heroJob.id || heroJob.status === 'queued'}
                    onClick={() =>
                      void handleRemoteControl(
                        heroJob.id,
                        heroJob.status === 'paused' ? 'resume' : 'pause'
                      )
                    }
                    className="py-3 rounded-xl border border-amber-500/45 bg-amber-500/15 text-amber-200 font-bold text-xs flex items-center justify-center gap-2 active:scale-95 disabled:opacity-40"
                  >
                    {heroJob.status === 'paused' ? (
                      <>
                        <Play className="w-4 h-4" /> Retomar
                      </>
                    ) : (
                      <>
                        <Pause className="w-4 h-4" /> Pausar
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={cmdBusyId === heroJob.id}
                    onClick={() => void handleRemoteControl(heroJob.id, 'cancel')}
                    className="py-3 rounded-xl border border-red-500/45 bg-red-500/15 text-red-200 font-bold text-xs flex items-center justify-center gap-2 active:scale-95 disabled:opacity-40"
                  >
                    <Square className="w-4 h-4" /> Cancelar Corte
                  </button>
                </div>
              )}
            </div>

            {/* Stale Queued Jobs on Offline Stations (separated so they NEVER hijack the live cut at 0%!) */}
            {staleOfflineQueuedJobs.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-amber-300/90 px-1 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Fila em Estação Offline ({staleOfflineQueuedJobs.length})
                </h2>
                <div className="space-y-2">
                  {staleOfflineQueuedJobs.map((job) => (
                    <div
                      key={job.id}
                      className="rounded-2xl bg-amber-950/25 border border-amber-500/35 p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-amber-100 truncate">
                          {job.projectName}
                        </div>
                        <div className="text-[10px] text-amber-200/70 truncate">
                          {job.targetStationName} (Offline) · {formatTimeShort(job.createdAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={cmdBusyId === job.id}
                        onClick={() => void handleRemoteControl(job.id, 'cancel')}
                        className="px-2.5 py-1.5 rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 text-[10px] font-bold flex items-center gap-1 shrink-0 active:scale-95 disabled:opacity-40"
                      >
                        <Trash2 className="w-3 h-3" />
                        Remover
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* All Machines Signed Into This Account — Pick Any PC to Connect */}
            <section className="space-y-2">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                Máquinas na sua conta ({accountMachines.length})
              </h2>
              {accountMachines.length === 0 ? (
                <div className="rounded-2xl bg-[#111827] border border-slate-800 p-4 text-xs text-slate-400">
                  {user ? (
                    <>Nenhum computador encontrado com o login <strong className="text-slate-200">{user.email}</strong>. Abra o Cut And Grave no computador da laser para aparecer aqui automaticamente.</>
                  ) : (
                    <>Nenhuma estação local detectada neste navegador ainda. Abra o editor desktop ou use o <strong className="text-amber-300">Modo Demo ao Vivo</strong>.</>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {accountMachines.map((m) => {
                    const isSelected = connectedMachine?.stationId === m.stationId;
                    return (
                      <div
                        key={m.stationId}
                        className={`rounded-2xl bg-[#111827] border p-3.5 flex items-center justify-between gap-2.5 ${
                          isSelected
                            ? 'border-emerald-500/60 bg-emerald-950/20'
                            : m.isCutting
                              ? 'border-orange-500/45'
                              : 'border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span
                            className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                              m.isCutting
                                ? 'bg-orange-400 shadow-[0_0_12px_#fb923c] animate-pulse'
                                : m.laserConnected
                                  ? m.machineStatus === 'Alarm'
                                    ? 'bg-red-500 shadow-[0_0_12px_#ef4444]'
                                    : m.machineStatus === 'Hold'
                                      ? 'bg-amber-400 shadow-[0_0_12px_#fbbf24]'
                                      : 'bg-emerald-400 shadow-[0_0_12px_#34d399]'
                                  : m.isFresh
                                    ? 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]'
                                    : 'bg-slate-600'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-xs text-slate-100 truncate">
                              {m.stationName}
                            </div>
                            <div className="text-[11px] text-slate-300 truncate">
                              {m.projectName || `${m.machineName} · ${m.laserPowerWatts}W`}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              {m.isCutting ? (
                                <span className="text-[10px] font-mono font-bold text-orange-300">
                                  {m.isPaused ? 'Pausado' : `Gravando ${Math.round(m.progressPct)}%`}
                                </span>
                              ) : m.laserConnected ? (
                                <span className="text-[10px] font-mono font-bold text-emerald-400">
                                  Laser Conectada ({m.machineStatus})
                                </span>
                              ) : m.isFresh ? (
                                <span className="text-[10px] font-mono text-cyan-300">
                                  Online · Sem laser USB
                                </span>
                              ) : (
                                <span className="text-[10px] font-mono text-slate-500">
                                  Offline · {formatTimeShort(m.updatedAt)}
                                </span>
                              )}
                              {m.cameraActive && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-500/20 text-red-300">
                                  CAM
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              handleSelectMachine(m.stationId);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold active:scale-95 ${
                              isSelected
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 border border-slate-700 text-slate-200'
                            }`}
                          >
                            {isSelected ? 'Conectado' : 'Conectar'}
                          </button>
                          {!m.isFresh && (
                            <button
                              type="button"
                              disabled={cmdBusyId === m.stationId}
                              onClick={() => void handleDeleteStationFromMobile(m.stationId)}
                              className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-400 hover:text-red-300 hover:border-red-500/40 active:scale-95 disabled:opacity-40"
                              title="Excluir estação offline"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Recent Completed/Finished Jobs */}
            {recentJobs.length > 0 && (
              <section className="space-y-2 pb-6">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                  Histórico Recente de Cortes
                </h2>
                <div className="space-y-2">
                  {recentJobs.map((job) => (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => {
                        setPreviewJobId(job.id);
                        setHeroView('sim');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`w-full text-left rounded-2xl bg-[#111827] border p-3.5 flex items-center justify-between gap-3 transition-colors active:scale-[0.99] ${
                        !heroJob && simJob?.id === job.id
                          ? 'border-emerald-500/50'
                          : 'border-slate-800/90 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100 truncate">
                          {job.projectName}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {job.targetStationName} · {job.materialName} · {formatTimeShort(job.finishedAt || job.updatedAt)}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                          job.status === 'completed'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                            : job.status === 'failed'
                              ? 'bg-red-500/20 text-red-300 border border-red-500/35'
                              : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {job.status === 'completed'
                          ? 'Concluído'
                          : job.status === 'failed'
                            ? 'Erro'
                            : 'Cancelado'}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
