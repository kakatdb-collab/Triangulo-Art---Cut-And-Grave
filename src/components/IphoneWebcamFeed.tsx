import React, { useEffect, useState } from 'react';
import {
  Camera,
  ExternalLink,
  Eye,
  Link2,
  Maximize2,
  Radio,
  RefreshCw,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import {
  RemoteCameraCommand,
  RemoteCutStation,
  RemoteLiveFeedDoc,
  RemoteMonitorSession,
  RemoteTelemetryPayload,
} from '../types/cad';

const CUSTOM_WEBCAM_URL_KEY = 'cutandgrave_iphone_custom_cam_url_v1';

interface IphoneWebcamFeedProps {
  sessions: RemoteMonitorSession[];
  liveFeeds?: RemoteLiveFeedDoc[];
  stations?: RemoteCutStation[];
  lockedStationId?: string;
  onRequestRemoteCamera?: (
    stationId: string,
    command: RemoteCameraCommand,
    fallbackMeta?: { stationName?: string; machineName?: string }
  ) => void;
}

export const IphoneWebcamFeed: React.FC<IphoneWebcamFeedProps> = ({
  sessions,
  liveFeeds = [],
  stations = [],
  lockedStationId,
  onRequestRemoteCamera,
}) => {
  const [selectedStationId, setSelectedStationId] = useState<string>(lockedStationId || '');
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [sseFrameDataUrl, setSseFrameDataUrl] = useState<string | null>(null);
  const [lastFrameAtMs, setLastFrameAtMs] = useState<number>(0);
  const [ageTick, setAgeTick] = useState<number>(0);
  const [sseTelemetry, setSseTelemetry] = useState<RemoteTelemetryPayload | null>(null);
  const [viewers, setViewers] = useState(1);
  const [streamState, setStreamState] = useState<'idle' | 'connecting' | 'live' | 'ended' | 'error'>(
    'idle'
  );
  const [retryTick, setRetryTick] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  const [customUrl, setCustomUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(CUSTOM_WEBCAM_URL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [customUrlInput, setCustomUrlInput] = useState(customUrl);
  const [showCustomUrlForm, setShowCustomUrlForm] = useState(false);
  const [useCustomMode, setUseCustomMode] = useState(false);
  const [recentFrames, setRecentFrames] = useState<
    Array<{
      id: string;
      src: string;
      timeLabel: string;
      progressPct: number;
      wposX: number;
      wposY: number;
    }>
  >([]);
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [burstBusy, setBurstBusy] = useState(false);
  const burstTimersRef = React.useRef<number[]>([]);

  useEffect(() => {
    return () => {
      burstTimersRef.current.forEach((t) => window.clearTimeout(t));
      burstTimersRef.current = [];
    };
  }, []);

  // Merge stations & liveFeeds into a unified station list for Cloud Firestore Webcam Relay
  const stationChoices = React.useMemo(() => {
    const map = new Map<
      string,
      {
        stationId: string;
        stationName: string;
        machineName: string;
        feed: RemoteLiveFeedDoc | null;
        station: RemoteCutStation | null;
      }
    >();
    for (const f of liveFeeds) {
      map.set(f.stationId, {
        stationId: f.stationId,
        stationName: f.stationName,
        machineName: f.machineName,
        feed: f,
        station: stations.find((s) => s.id === f.stationId) ?? null,
      });
    }
    for (const s of stations) {
      if (!map.has(s.id)) {
        map.set(s.id, {
          stationId: s.id,
          stationName: s.stationName,
          machineName: s.machineName,
          feed: null,
          station: s,
        });
      }
    }
    const merged = Array.from(map.values());
    return merged.sort((a, b) => {
      if (lockedStationId && a.stationId === lockedStationId) return -1;
      if (lockedStationId && b.stationId === lockedStationId) return 1;
      const aRunning =
        a.feed?.jobRunning ||
        a.feed?.jobPaused ||
        a.station?.machineStatus === 'Run' ||
        a.station?.machineStatus === 'Hold'
          ? 1
          : 0;
      const bRunning =
        b.feed?.jobRunning ||
        b.feed?.jobPaused ||
        b.station?.machineStatus === 'Run' ||
        b.station?.machineStatus === 'Hold'
          ? 1
          : 0;
      if (aRunning !== bRunning) return bRunning - aRunning;
      const aConn = a.station?.connected || a.feed?.machineConnected ? 1 : 0;
      const bConn = b.station?.connected || b.feed?.machineConnected ? 1 : 0;
      if (aConn !== bConn) return bConn - aConn;
      const aLive = a.feed?.cameraActive ? 1 : 0;
      const bLive = b.feed?.cameraActive ? 1 : 0;
      return bLive - aLive;
    });
  }, [liveFeeds, stations, lockedStationId]);

  useEffect(() => {
    if (lockedStationId) {
      setSelectedStationId(lockedStationId);
      setUseCustomMode(false);
    }
  }, [lockedStationId]);

  const activeChoice =
    stationChoices.find((c) => c.stationId === (lockedStationId || selectedStationId)) ??
    stationChoices[0] ??
    null;

  useEffect(() => {
    if (
      !lockedStationId &&
      stationChoices.length > 0 &&
      (!selectedStationId || !stationChoices.some((c) => c.stationId === selectedStationId))
    ) {
      setSelectedStationId(stationChoices[0].stationId);
    }
  }, [stationChoices, selectedStationId, lockedStationId]);

  // Track exact 1 FPS frame updates so user can see live 1 frame/sec freshness
  useEffect(() => {
    if (activeChoice?.feed?.frameDataUrl) {
      setLastFrameAtMs(Date.now());
    }
  }, [activeChoice?.feed?.frameDataUrl, activeChoice?.feed?.updatedAt]);

  useEffect(() => {
    if (!activeChoice?.feed?.cameraActive) return;
    const id = window.setInterval(() => setAgeTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [activeChoice?.feed?.cameraActive]);

  const activeSession =
    sessions.find((s) => s.id === selectedSessionId) ?? sessions[0] ?? null;

  useEffect(() => {
    if (sessions.length > 0 && (!selectedSessionId || !sessions.some((s) => s.id === selectedSessionId))) {
      setSelectedSessionId(sessions[0].id);
    }
  }, [sessions, selectedSessionId]);

  const hasCloudFeedFrame = Boolean(activeChoice?.feed?.frameDataUrl);

  // Fallback Express SSE only when no Firestore cloud frame is active and an Express monitor session exists
  useEffect(() => {
    if (useCustomMode || hasCloudFeedFrame || !activeSession) {
      setSseFrameDataUrl(null);
      setSseTelemetry(null);
      setStreamState(hasCloudFeedFrame ? 'live' : 'idle');
      return;
    }

    let closed = false;
    let pollTimer: number | null = null;
    const encodedId = encodeURIComponent(activeSession.id);
    const encodedKey = encodeURIComponent(activeSession.shareToken);
    const streamUrl = `/api/monitor/${encodedId}/stream?k=${encodedKey}`;
    const snapUrl = `/api/monitor/${encodedId}/snapshot?k=${encodedKey}`;

    setStreamState('connecting');
    setSseFrameDataUrl(null);

    const fetchSnapshot = async () => {
      try {
        const resp = await fetch(snapUrl);
        if (!resp.ok) {
          if (resp.status === 404) setStreamState('ended');
          else setStreamState('error');
          return;
        }
        const data = await resp.json();
        if (closed) return;
        if (data.frameDataUrl) setSseFrameDataUrl(data.frameDataUrl);
        if (data.telemetry) setSseTelemetry(data.telemetry);
        if (typeof data.viewers === 'number') setViewers(data.viewers);
        setStreamState('live');
      } catch {
        // retry on next poll tick
      }
    };

    void fetchSnapshot();

    const es = new EventSource(streamUrl);
    es.addEventListener('update', (ev) => {
      if (closed) return;
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        if (parsed.frameDataUrl) setSseFrameDataUrl(parsed.frameDataUrl);
        if (parsed.telemetry) setSseTelemetry(parsed.telemetry);
        if (typeof parsed.viewers === 'number') setViewers(parsed.viewers);
        setStreamState('live');
      } catch {
        // ignore malformed event
      }
    });

    es.addEventListener('ended', () => {
      if (closed) return;
      setStreamState('ended');
      es.close();
    });

    es.onerror = () => {
      if (closed) return;
      if (pollTimer === null) {
        pollTimer = window.setInterval(() => {
          void fetchSnapshot();
        }, 2000);
      }
    };

    return () => {
      closed = true;
      es.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [activeSession?.id, activeSession?.shareToken, useCustomMode, hasCloudFeedFrame, retryTick]);

  const handleSaveCustomUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customUrlInput.trim();
    setCustomUrl(trimmed);
    try {
      if (trimmed) localStorage.setItem(CUSTOM_WEBCAM_URL_KEY, trimmed);
      else localStorage.removeItem(CUSTOM_WEBCAM_URL_KEY);
    } catch {
      // ignore storage errors
    }
    setUseCustomMode(Boolean(trimmed));
    setShowCustomUrlForm(false);
  };

  const fullStandaloneUrl = activeSession
    ? `${window.location.origin}/?monitor=${encodeURIComponent(activeSession.id)}&k=${encodeURIComponent(
        activeSession.shareToken
      )}`
    : null;

  const activeFeed = activeChoice?.feed ?? null;
  const liveLatestSrc = useCustomMode
    ? customUrl || null
    : activeFeed?.frameDataUrl || sseFrameDataUrl || null;

  // Record up to 6 recent timestamped frames so the user can inspect cutting progress across snapshots
  useEffect(() => {
    if (!liveLatestSrc || useCustomMode) return;
    setRecentFrames((prev) => {
      if (prev.length > 0 && prev[0].src === liveLatestSrc) return prev;
      const nowStr = new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const entry = {
        id: `frm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        src: liveLatestSrc,
        timeLabel: nowStr,
        progressPct: activeFeed ? activeFeed.progressPct : sseTelemetry?.progressPct ?? 0,
        wposX: activeFeed ? activeFeed.wposX : sseTelemetry?.wpos.x ?? 0,
        wposY: activeFeed ? activeFeed.wposY : sseTelemetry?.wpos.y ?? 0,
      };
      return [entry, ...prev].slice(0, 6);
    });
  }, [liveLatestSrc, useCustomMode]);

  const inspectedFrame = selectedFrameId
    ? recentFrames.find((f) => f.id === selectedFrameId) ?? null
    : null;
  const activeImgSrc = inspectedFrame ? inspectedFrame.src : liveLatestSrc;

  const handleRequestBurst3Frames = () => {
    if (!activeChoice || !onRequestRemoteCamera) return;
    burstTimersRef.current.forEach((t) => window.clearTimeout(t));
    burstTimersRef.current = [];
    setSelectedFrameId(null);
    setBurstBusy(true);
    const meta = {
      stationName: activeChoice.stationName,
      machineName: activeChoice.machineName,
    };
    onRequestRemoteCamera(activeChoice.stationId, 'snapshot', meta);
    const t1 = window.setTimeout(() => {
      onRequestRemoteCamera(activeChoice.stationId, 'snapshot', meta);
    }, 1400);
    const t2 = window.setTimeout(() => {
      onRequestRemoteCamera(activeChoice.stationId, 'snapshot', meta);
      setBurstBusy(false);
    }, 2800);
    burstTimersRef.current = [t1, t2];
  };

  const lastAutoDemandRef = React.useRef<{ stationId: string; at: number }>({ stationId: '', at: 0 });
  useEffect(() => {
    if (useCustomMode || !activeChoice || !onRequestRemoteCamera) return;
    if (liveLatestSrc) return;
    if (!activeFeed?.cameraActive) return;
    const now = Date.now();
    if (
      lastAutoDemandRef.current.stationId === activeChoice.stationId &&
      now - lastAutoDemandRef.current.at < 15_000
    ) {
      return;
    }
    lastAutoDemandRef.current = { stationId: activeChoice.stationId, at: now };
    onRequestRemoteCamera(activeChoice.stationId, 'snapshot', {
      stationName: activeChoice.stationName,
      machineName: activeChoice.machineName,
    });
  }, [useCustomMode, activeChoice, activeFeed?.cameraActive, liveLatestSrc, onRequestRemoteCamera]);

  const isCloudLive = !useCustomMode && Boolean(activeFeed?.cameraActive && activeFeed?.frameDataUrl);
  const isSseLive = !useCustomMode && !isCloudLive && streamState === 'live' && Boolean(sseFrameDataUrl);
  const frameAgeSec =
    lastFrameAtMs > 0 ? Math.max(0, Math.floor((Date.now() - lastFrameAtMs) / 1000)) : null;
  void ageTick;

  return (
    <div className="space-y-2.5">
      {/* Station / Camera Source Switcher (hidden when locked to user's chosen station unless IP cam exists) */}
      {((!lockedStationId && stationChoices.length > 1) || Boolean(customUrl)) && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {stationChoices.map((c) => (
            <button
              key={c.stationId}
              type="button"
              onClick={() => {
                setUseCustomMode(false);
                setSelectedFrameId(null);
                setSelectedStationId(c.stationId);
              }}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                !useCustomMode && activeChoice?.stationId === c.stationId
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  c.feed?.cameraActive ? 'bg-red-500 animate-pulse' : 'bg-slate-500'
                }`}
              />
              {c.stationName}
            </button>
          ))}
          {customUrl && (
            <button
              type="button"
              onClick={() => setUseCustomMode(true)}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                useCustomMode
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              <Link2 className="w-3 h-3" />
              Câmera IP
            </button>
          )}
        </div>
      )}

      {/* Video Frame Container */}
      <div className="relative w-full h-64 rounded-2xl overflow-hidden border border-slate-700/80 bg-black flex items-center justify-center">
        {activeImgSrc ? (
          <img
            src={activeImgSrc}
            alt="Webcam ao vivo da máquina laser"
            className="w-full h-full object-contain"
          />
        ) : activeChoice && !useCustomMode ? (
          <div className="text-center px-5 space-y-2.5">
            {activeFeed?.cameraCommand === 'start' || activeFeed?.cameraActive ? (
              <>
                <Radio className="w-8 h-8 mx-auto text-emerald-400 animate-pulse" />
                <div className="text-xs font-semibold text-slate-200">
                  {activeFeed?.cameraActive
                    ? <>Recebendo vídeo de <strong>{activeChoice.stationName}</strong>...</>
                    : <>Ligando webcam de <strong>{activeChoice.stationName}</strong>...</>}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Aguardando o computador conectado à laser enviar o próximo quadro.
                </p>
                {onRequestRemoteCamera && (
                  <button
                    type="button"
                    onClick={() =>
                      onRequestRemoteCamera(activeChoice.stationId, 'snapshot', {
                        stationName: activeChoice.stationName,
                        machineName: activeChoice.machineName,
                      })
                    }
                    className="px-3.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-200 inline-flex items-center gap-1.5 active:scale-95"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Solicitar Quadro Agora
                  </button>
                )}
              </>
            ) : (
              <>
                <Camera className="w-8 h-8 mx-auto text-cyan-400/80" />
                <div className="text-xs font-semibold text-slate-200">
                  Câmera de {activeChoice.stationName} em espera
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Capture um quadro instantâneo do processo ou ligue o acompanhamento contínuo (1 FPS).
                </p>
                {onRequestRemoteCamera && (
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        onRequestRemoteCamera(activeChoice.stationId, 'snapshot', {
                          stationName: activeChoice.stationName,
                          machineName: activeChoice.machineName,
                        })
                      }
                      className="px-3.5 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 active:scale-95"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Capturar Quadro
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onRequestRemoteCamera(activeChoice.stationId, 'start', {
                          stationName: activeChoice.stationName,
                          machineName: activeChoice.machineName,
                        })
                      }
                      className="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 active:scale-95"
                    >
                      <Video className="w-3.5 h-3.5" />
                      Ao Vivo 1 FPS
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : activeSession && !useCustomMode ? (
          <div className="text-center px-5 space-y-2.5">
            {streamState === 'ended' || streamState === 'error' ? (
              <>
                <VideoOff className="w-8 h-8 mx-auto text-amber-400/80" />
                <div className="text-xs font-semibold text-slate-200">
                  {streamState === 'ended'
                    ? 'Transmissão encerrada pelo computador'
                    : 'Não foi possível carregar o vídeo da câmera'}
                </div>
                <button
                  type="button"
                  onClick={() => setRetryTick((t) => t + 1)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Tentar Reconectar
                </button>
              </>
            ) : (
              <>
                <Radio className="w-8 h-8 mx-auto text-emerald-400 animate-pulse" />
                <div className="text-xs text-slate-300">
                  Conectando à webcam de <strong>{activeSession.instanceLabel}</strong>...
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="text-center px-5 space-y-2.5">
            <Camera className="w-8 h-8 mx-auto text-slate-500" />
            <div className="text-xs font-semibold text-slate-200">
              Nenhuma estação com webcam encontrada
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              No computador ligado à laser, entre com a mesma conta e ative o{' '}
              <strong className="text-emerald-300">Modo Estação Remota</strong> (ou conecte a laser via USB) para liberar a câmera ao vivo aqui.
            </p>
          </div>
        )}

        {/* Top-left Live Badge or Historical Frame Inspection Badge */}
        {inspectedFrame ? (
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-950/90 border border-amber-400/60 text-[10px] font-mono">
            <span className="font-bold text-amber-200">
              QUADRO {inspectedFrame.timeLabel}
            </span>
            <button
              type="button"
              onClick={() => setSelectedFrameId(null)}
              className="text-emerald-300 underline font-sans font-semibold pl-1 border-l border-amber-500/40"
            >
              Voltar ao Mais Recente
            </button>
          </div>
        ) : (
          (isCloudLive || isSseLive || (useCustomMode && customUrl)) && (
            <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/75 border border-red-500/40 backdrop-blur-sm text-[10px] font-mono">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              <span className="font-bold text-red-200">
                {useCustomMode
                  ? 'CÂMERA IP'
                  : isCloudLive
                    ? 'AO VIVO · 1 FPS'
                    : 'CÂMERA DA LASER'}
              </span>
              {isCloudLive && frameAgeSec !== null && (
                <span className="text-emerald-300/90 pl-1 border-l border-slate-700">
                  {frameAgeSec <= 2 ? 'agora' : `há ${frameAgeSec}s`}
                </span>
              )}
              {isSseLive && (
                <span className="inline-flex items-center gap-0.5 text-slate-300 pl-1 border-l border-slate-700">
                  <Eye className="w-3 h-3" />
                  {viewers}
                </span>
              )}
            </div>
          )
        )}

        {/* Top-right Controls */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1">
          {!useCustomMode && activeChoice && onRequestRemoteCamera && activeFeed?.cameraActive && (
            <button
              type="button"
              onClick={() =>
                onRequestRemoteCamera(activeChoice.stationId, 'stop', {
                  stationName: activeChoice.stationName,
                  machineName: activeChoice.machineName,
                })
              }
              className="px-2 py-1.5 rounded-lg bg-rose-950/85 border border-rose-500/50 text-rose-200 text-[10px] font-semibold active:scale-95 flex items-center gap-1"
              title="Desligar webcam remota"
            >
              <VideoOff className="w-3 h-3" />
              Parar
            </button>
          )}
          {activeImgSrc && (
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="p-1.5 rounded-lg bg-black/75 border border-slate-700 text-slate-200 active:scale-95"
              title="Ampliar webcam"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
          {fullStandaloneUrl && !useCustomMode && !isCloudLive && (
            <a
              href={fullStandaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 rounded-lg bg-black/75 border border-slate-700 text-slate-200 active:scale-95"
              title="Abrir monitor em tela dedicada"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        {/* Bottom Telemetry Overlay (from inspected frame, Firestore live feed, or SSE) */}
        {!useCustomMode && (inspectedFrame || activeFeed || sseTelemetry) && (
          <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-black/75 border border-slate-800 backdrop-blur-sm text-[10px] font-mono">
            <span className="text-emerald-300 font-semibold tabular-nums">
              X:{(inspectedFrame ? inspectedFrame.wposX : activeFeed ? activeFeed.wposX : sseTelemetry!.wpos.x).toFixed(1)} Y:
              {(inspectedFrame ? inspectedFrame.wposY : activeFeed ? activeFeed.wposY : sseTelemetry!.wpos.y).toFixed(1)}
            </span>
            <span className="text-slate-300 truncate">
              {inspectedFrame
                ? `Snapshot ${inspectedFrame.timeLabel} · ${inspectedFrame.progressPct.toFixed(0)}%`
                : activeFeed
                  ? `${activeFeed.machineStatus} · ${activeFeed.progressPct.toFixed(0)}%`
                  : `${sseTelemetry!.status} · ${sseTelemetry!.progressPct.toFixed(0)}%`}
            </span>
          </div>
        )}
      </div>

      {/* Always-Visible Remote Frame Control Bar */}
      {!useCustomMode && activeChoice && onRequestRemoteCamera && (
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedFrameId(null);
              onRequestRemoteCamera(activeChoice.stationId, 'snapshot', {
                stationName: activeChoice.stationName,
                machineName: activeChoice.machineName,
              });
            }}
            className="px-2 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:border-cyan-400/60 text-[10px] font-semibold text-cyan-200 flex items-center justify-center gap-1 active:scale-95"
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Capturar Quadro</span>
          </button>
          <button
            type="button"
            disabled={burstBusy}
            onClick={handleRequestBurst3Frames}
            className="px-2 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:border-amber-400/60 text-[10px] font-semibold text-amber-200 flex items-center justify-center gap-1 active:scale-95 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${burstBusy ? 'animate-spin' : ''}`} />
            <span className="truncate">{burstBusy ? 'Capturando...' : '3 Quadros (Progresso)'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedFrameId(null);
              onRequestRemoteCamera(
                activeChoice.stationId,
                activeFeed?.cameraActive ? 'stop' : 'start',
                {
                  stationName: activeChoice.stationName,
                  machineName: activeChoice.machineName,
                }
              );
            }}
            className={`px-2 py-2 rounded-xl border text-[10px] font-semibold flex items-center justify-center gap-1 active:scale-95 ${
              activeFeed?.cameraActive
                ? 'bg-rose-950/80 border-rose-500/60 text-rose-200'
                : 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
            }`}
          >
            {activeFeed?.cameraActive ? (
              <>
                <VideoOff className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Parar Ao Vivo</span>
              </>
            ) : (
              <>
                <Video className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Ao Vivo 1 FPS</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Recent Captured Process Frames Strip */}
      {!useCustomMode && recentFrames.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between px-1 text-[10px] text-slate-400">
            <span className="font-semibold">Quadros Capturados do Processo ({recentFrames.length}/6)</span>
            {selectedFrameId && (
              <button
                type="button"
                onClick={() => setSelectedFrameId(null)}
                className="text-emerald-300 underline font-semibold"
              >
                Voltar ao Mais Recente
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {recentFrames.map((frm, idx) => {
              const isSelected = selectedFrameId ? selectedFrameId === frm.id : idx === 0;
              return (
                <button
                  key={frm.id}
                  type="button"
                  onClick={() => setSelectedFrameId(idx === 0 ? null : frm.id)}
                  className={`relative shrink-0 w-20 h-14 rounded-lg overflow-hidden border transition-all ${
                    isSelected
                      ? 'border-emerald-400 ring-1 ring-emerald-400/60'
                      : 'border-slate-700 opacity-75 hover:opacity-100'
                  }`}
                  title={`Quadro de ${frm.timeLabel} (${frm.progressPct.toFixed(0)}%)`}
                >
                  <img
                    src={frm.src}
                    alt={`Quadro ${frm.timeLabel}`}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[8px] font-mono text-slate-200 px-1 py-0.5 text-center truncate">
                    {idx === 0 ? 'Atual' : frm.timeLabel} · {frm.progressPct.toFixed(0)}%
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer action bar: Remote camera quick start + Direct IP Camera URL option */}
      <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
        <span className="text-slate-400 truncate">
          {activeChoice && !useCustomMode
            ? `${activeChoice.stationName} · ${activeChoice.machineName}`
            : useCustomMode
              ? 'Fluxo direto de Câmera IP / Wi-Fi'
              : 'Sincronização em nuvem ativa'}
        </span>
        <button
          type="button"
          onClick={() => setShowCustomUrlForm((v) => !v)}
          className="text-cyan-300 font-semibold flex items-center gap-1 shrink-0"
        >
          <Link2 className="w-3 h-3" />
          {showCustomUrlForm ? 'Fechar' : 'URL Câmera IP'}
        </button>
      </div>

      {showCustomUrlForm && (
        <form
          onSubmit={handleSaveCustomUrl}
          className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2"
        >
          <label className="text-[11px] text-slate-300 block">
            Endereço MJPEG / Snapshot da câmera na sua rede Wi-Fi:
          </label>
          <div className="flex gap-2">
            <input
              type="url"
              value={customUrlInput}
              onChange={(e) => setCustomUrlInput(e.target.value)}
              placeholder="http://192.168.0.50:8080/video"
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold shrink-0"
            >
              Usar
            </button>
          </div>
        </form>
      )}

      {/* Fullscreen Lightbox for iPhone Landscape Viewing */}
      {fullscreen && activeImgSrc && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 bg-black/80 border-b border-slate-800">
            <span className="text-xs font-mono font-bold text-red-300 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              {activeChoice && !useCustomMode ? activeChoice.stationName : 'Webcam ao Vivo'}
            </span>
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              className="p-2 rounded-lg bg-slate-900 text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 flex items-center justify-center p-2">
            <img
              src={activeImgSrc}
              alt="Webcam em tela cheia"
              className="max-w-full max-h-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
