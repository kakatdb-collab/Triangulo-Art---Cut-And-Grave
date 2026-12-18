import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Flame,
  Gauge,
  Laptop,
  Layers,
  LogIn,
  LogOut,
  Pause,
  Play,
  Share,
  Smartphone,
  Square,
  Timer,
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
  if (!updatedAt) return false;
  const diffMs = Date.now() - new Date(updatedAt).getTime();
  return diffMs < 90_000;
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

  const [stations, setStations] = useState<RemoteCutStation[]>([]);
  const [jobs, setJobs] = useState<RemoteCutJob[]>([]);
  const [monitorSessions, setMonitorSessions] = useState<RemoteMonitorSession[]>([]);
  const [liveFeeds, setLiveFeeds] = useState<RemoteLiveFeedDoc[]>([]);
  const [heroView, setHeroView] = useState<'sim' | 'webcam' | 'gauge'>('sim');
  const [previewJobId, setPreviewJobId] = useState<string | null>(null);
  const [muted, setMuted] = useState(() => isSoundMuted());
  const [alertsArmed, setAlertsArmed] = useState(false);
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

  const prevJobStatusesRef = useRef<Map<string, RemoteJobStatus>>(new Map());
  const prevFeedRunningRef = useRef<Map<string, boolean>>(new Map());
  const notifiedEventsRef = useRef<Set<string>>(new Set());
  const initialJobsLoadedRef = useRef(false);
  const initialFeedsLoadedRef = useRef(false);
  const { isInstalled, isIOS, canInstallNatively, promptInstall } = usePWAInstall();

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
      setLiveFeeds([]);
      prevJobStatusesRef.current.clear();
      prevFeedRunningRef.current.clear();
      notifiedEventsRef.current.clear();
      initialJobsLoadedRef.current = false;
      initialFeedsLoadedRef.current = false;
      return;
    }

    const unsubStations = subscribeMyRemoteStations(user.uid, setStations);
    const unsubMonitors = subscribeMyActiveMonitorSessions(user.uid, setMonitorSessions);
    const unsubLiveFeeds = subscribeMyRemoteLiveFeeds(user.uid, (nextFeeds) => {
      setLiveFeeds(nextFeeds);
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
      unsubLiveFeeds();
      unsubJobs();
    };
  }, [user]);

  const activeJobs = useMemo(
    () => jobs.filter((j) => j.status === 'running' || j.status === 'paused' || j.status === 'queued'),
    [jobs]
  );
  const heroJob = activeJobs[0] ?? null;
  const recentJobs = useMemo(
    () => jobs.filter((j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled').slice(0, 12),
    [jobs]
  );

  // Pick the most relevant live Host PC feed (actively cutting > connected > any with G-code preview)
  const primaryLiveFeed = useMemo(() => {
    if (liveFeeds.length === 0) return null;
    return (
      liveFeeds.find((f) => f.jobRunning || f.jobPaused) ??
      liveFeeds.find((f) => f.machineConnected && f.simGcodeCompact) ??
      liveFeeds.find((f) => Boolean(f.simGcodeCompact)) ??
      liveFeeds[0] ??
      null
    );
  }, [liveFeeds]);

  const primaryLiveCutMeta = useMemo(
    () => parseLiveCutMetaFromGcode(primaryLiveFeed?.simGcodeCompact),
    [primaryLiveFeed?.simGcodeCompact]
  );

  // Synthesize a live simulation job from Host PC's live feed (covers local USB cuts + open projects!)
  const liveFeedSimJob = useMemo<RemoteCutJob | null>(() => {
    if (!primaryLiveFeed || !primaryLiveFeed.simGcodeCompact) return null;
    const lineCount = Math.max(
      1,
      primaryLiveFeed.jobLineTotal ||
        primaryLiveCutMeta?.execLineTotal ||
        primaryLiveFeed.simGcodeCompact.split(/\r?\n/).length
    );
    const status: RemoteJobStatus = primaryLiveFeed.jobPaused
      ? 'paused'
      : primaryLiveFeed.jobRunning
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
      gcodeText: primaryLiveFeed.simGcodeCompact,
      totalLines: lineCount,
      currentLine: primaryLiveFeed.jobRunning || primaryLiveFeed.jobPaused ? primaryLiveFeed.jobLineCurrent : lineCount,
      progressPct: primaryLiveFeed.jobRunning || primaryLiveFeed.jobPaused ? primaryLiveFeed.progressPct : 100,
      estimatedSeconds: primaryLiveCutMeta?.estimatedSeconds ?? 0,
      status,
      controlCommand: 'none',
      createdAt: primaryLiveFeed.createdAt,
      updatedAt: primaryLiveFeed.updatedAt,
    };
  }, [primaryLiveFeed, primaryLiveCutMeta]);

  const effectiveLiveCutJob = useMemo(() => {
    if (heroJob) {
      // Prefer real-time Host liveFeed progress/line counts when newer than throttled remoteJob!
      const feedMatch = liveFeeds.find((f) => f.stationId === heroJob.targetStationId);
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
    if (liveFeedSimJob && (liveFeedSimJob.status === 'running' || liveFeedSimJob.status === 'paused')) {
      return liveFeedSimJob;
    }
    return null;
  }, [heroJob, liveFeedSimJob, liveFeeds]);

  const simJob = useMemo(() => {
    if (effectiveLiveCutJob) return effectiveLiveCutJob;
    if (previewJobId) {
      const found = recentJobs.find((j) => j.id === previewJobId);
      if (found) return found;
    }
    return liveFeedSimJob ?? recentJobs[0] ?? null;
  }, [effectiveLiveCutJob, previewJobId, recentJobs, liveFeedSimJob]);

  const simLiveMeta = useMemo(() => {
    const fromSim = parseLiveCutMetaFromGcode(simJob?.gcodeText);
    return fromSim ?? primaryLiveCutMeta;
  }, [simJob?.gcodeText, primaryLiveCutMeta]);

  const simLiveTelemetry = useMemo(() => {
    if (!simJob) return null;
    const match =
      liveFeeds.find((f) => f.stationId === simJob.targetStationId) ?? primaryLiveFeed;
    if (!match) return null;
    return {
      wposX: match.wposX,
      wposY: match.wposY,
      jobRunning: match.jobRunning,
      liveSpindleS: match.liveSpindleS,
    };
  }, [simJob, liveFeeds, primaryLiveFeed]);

  // 1-second live timer while a cut is running so elapsed/remaining times tick smoothly on iPhone
  useEffect(() => {
    if (!effectiveLiveCutJob || effectiveLiveCutJob.status !== 'running') return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [effectiveLiveCutJob?.id, effectiveLiveCutJob?.status]);

  const hasAnyLiveWebcam =
    liveFeeds.some((f) => f.cameraActive) || monitorSessions.length > 0;

  const connectedStationsCount = stations.filter((s) => s.connected && isStationFresh(s.updatedAt)).length;

  const handleEnableAlerts = async () => {
    unlockAudioEngine();
    setSoundMuted(false);
    setMuted(false);
    setAlertsArmed(true);
    playJobCompletedSound();

    const perm = await requestPushNotificationPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      void sendCutPushNotification({
        title: 'Alertas Ativados · Cut And Grave',
        body: 'Você receberá notificação Push e sinal sonoro assim que o corte finalizar.',
        tag: 'iphone-push-armed',
      });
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
    void sendRemoteCameraCommand(stationId, command, fallbackMeta);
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
                  : 'bg-slate-600'
              }`}
            />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-sm leading-tight truncate">Cut And Grave</div>
            <div className="text-[11px] text-slate-400 truncate">
              {connectedStationsCount > 0
                ? `${connectedStationsCount} máquina(s) conectada(s)`
                : 'Acompanhamento Laser iPhone'}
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

        {/* iPhone Home Screen Install Tip */}
        {!isInstalled && (
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                <Smartphone className="w-4 h-4" />
                Instale na Tela de Início do iPhone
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
                  No Safari, toque no ícone{' '}
                  <span className="inline-flex items-center gap-0.5 text-slate-200 font-semibold">
                    <Share className="w-3 h-3" /> Compartilhar
                  </span>{' '}
                  e escolha <strong className="text-slate-200">Adicionar à Tela de Início</strong> para abrir em
                  tela cheia e receber notificações iOS.
                </>
              ) : (
                'Adicione este painel à tela inicial do seu iPhone pelo Safari (Compartilhar → Adicionar à Tela de Início) para usar como aplicativo nativo.'
              )}
            </p>
          </div>
        )}

        {!authReady ? (
          <div className="py-16 text-center text-xs text-slate-400">Carregando sessão...</div>
        ) : !user ? (
          /* Mobile Login Card */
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
        ) : (
          <>
            {/* Alert Arming Card */}
            <button
              type="button"
              onClick={() => void handleEnableAlerts()}
              className={`w-full rounded-2xl p-3.5 border flex items-center justify-between gap-3 text-left transition-colors active:scale-[0.99] ${
                alertsArmed || notifPerm === 'granted'
                  ? 'bg-emerald-950/40 border-emerald-500/40'
                  : 'bg-cyan-950/40 border-cyan-500/45'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    alertsArmed || notifPerm === 'granted'
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : 'bg-cyan-500/20 text-cyan-300'
                  }`}
                >
                  {alertsArmed || notifPerm === 'granted' ? (
                    <BellRing className="w-5 h-5" />
                  ) : (
                    <Bell className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-100">
                    {alertsArmed || notifPerm === 'granted'
                      ? 'Alertas de Fim de Corte Ativos'
                      : 'Ativar Aviso de Fim de Corte'}
                  </div>
                  <div className="text-[11px] text-slate-400 leading-snug">
                    {notifPerm === 'granted'
                      ? 'Notificação iOS + sinal sonoro prontos (toque para testar)'
                      : 'Toque para liberar som e notificação quando o corte acabar'}
                  </div>
                </div>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white/10 shrink-0">
                {alertsArmed ? 'Testar' : 'Ativar'}
              </span>
            </button>

            {/* Primary Live View Switcher: Simulação em Tempo Real | Webcam | Progresso */}
            <div className="rounded-3xl bg-gradient-to-b from-[#131c2e] to-[#0e1524] border border-emerald-500/35 p-4 space-y-4 shadow-2xl">
              {/* Top Mode Switcher */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-950/90 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setHeroView('sim')}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                    heroView === 'sim'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  Simulação
                </button>
                <button
                  type="button"
                  onClick={() => setHeroView('webcam')}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors relative ${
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
                <button
                  type="button"
                  onClick={() => setHeroView('gauge')}
                  className={`py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                    heroView === 'gauge'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Gauge className="w-3.5 h-3.5" />
                  Progresso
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

              {/* VIEW 1: LIVE CUTTING SIMULATION */}
              {heroView === 'sim' && (
                simJob ? (
                  <div className="space-y-3">
                    <IphoneLiveCutSim
                      job={simJob}
                      liveTelemetry={simLiveTelemetry}
                      liveCutMeta={simLiveMeta}
                    />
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

                    {/* Live Time & Progress Telemetry Grid (Elapsed, Estimated Total, Remaining) */}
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
                  </div>
                ) : (
                  <div className="py-8 px-4 text-center space-y-2 rounded-2xl bg-[#0b111d] border border-slate-800/80">
                    <div className="w-11 h-11 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto">
                      <Cpu className="w-5 h-5 text-slate-500" />
                    </div>
                    <div className="font-display font-bold text-sm text-slate-200">
                      Nenhum corte em andamento
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Ao abrir um projeto ou iniciar um corte na estação laser (USB ou remoto), a simulação em tempo real do laser cortando cada vetor aparecerá aqui automaticamente.
                    </p>
                  </div>
                )
              )}

              {/* VIEW 2: LIVE WEBCAM (Cloud Firestore Relay + Express SSE + IP Cam) */}
              {heroView === 'webcam' && (
                <IphoneWebcamFeed
                  sessions={monitorSessions}
                  liveFeeds={liveFeeds}
                  stations={stations}
                  onRequestRemoteCamera={handleRequestRemoteCamera}
                />
              )}

              {/* VIEW 3: CIRCULAR PROGRESS GAUGE */}
              {heroView === 'gauge' && (
                effectiveLiveCutJob ? (
                  <div className="space-y-3">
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
                  </div>
                ) : (
                  <div className="py-8 px-4 text-center space-y-2 rounded-2xl bg-[#0b111d] border border-slate-800/80">
                    <div className="w-11 h-11 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto">
                      <Gauge className="w-5 h-5 text-slate-500" />
                    </div>
                    <div className="font-display font-bold text-sm text-slate-200">
                      Aguardando próximo corte
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Inicie ou envie um corte remoto para acompanhar o percentual e tempo restante ao vivo.
                    </p>
                  </div>
                )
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

            {/* Stations List with Green LED */}
            <section className="space-y-2">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                Estações Conectadas ({stations.length})
              </h2>
              {stations.length === 0 ? (
                <div className="rounded-2xl bg-[#111827] border border-slate-800 p-4 text-xs text-slate-400">
                  Nenhuma estação registrada ainda. No computador ligado à laser, abra a aba{' '}
                  <strong className="text-slate-200">Máquina</strong> e ative{' '}
                  <strong className="text-emerald-300">Modo Estação Remota</strong>.
                </div>
              ) : (
                <div className="space-y-2">
                  {stations.map((st) => {
                    const online = st.connected && isStationFresh(st.updatedAt);
                    return (
                      <div
                        key={st.id}
                        className="rounded-2xl bg-[#111827] border border-slate-800 p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                              online
                                ? st.machineStatus === 'Alarm'
                                  ? 'bg-red-500 shadow-[0_0_12px_#ef4444]'
                                  : st.machineStatus === 'Hold'
                                    ? 'bg-amber-400 shadow-[0_0_12px_#fbbf24]'
                                    : 'bg-emerald-400 shadow-[0_0_12px_#34d399]'
                                : 'bg-slate-600'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-slate-100 truncate">
                              {st.stationName}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {st.machineName} · {st.laserPowerWatts}W
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className={`text-[11px] font-mono font-bold ${
                              online ? 'text-emerald-400' : 'text-slate-500'
                            }`}
                          >
                            {online ? st.machineStatus : 'Offline'}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            {formatTimeShort(st.updatedAt)}
                          </div>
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
