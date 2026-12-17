import React, { useEffect, useState } from 'react';
import {
  Camera,
  ExternalLink,
  Eye,
  Link2,
  Maximize2,
  Radio,
  RefreshCw,
  VideoOff,
  X,
} from 'lucide-react';
import { RemoteMonitorSession, RemoteTelemetryPayload } from '../types/cad';

const CUSTOM_WEBCAM_URL_KEY = 'cutandgrave_iphone_custom_cam_url_v1';

interface IphoneWebcamFeedProps {
  sessions: RemoteMonitorSession[];
}

export const IphoneWebcamFeed: React.FC<IphoneWebcamFeedProps> = ({ sessions }) => {
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [frameDataUrl, setFrameDataUrl] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<RemoteTelemetryPayload | null>(null);
  const [viewers, setViewers] = useState(1);
  const [streamState, setStreamState] = useState<'idle' | 'connecting' | 'live' | 'ended' | 'error'>(
    'idle'
  );
  const [retryTick, setRetryTick] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  // Optional direct Wi-Fi IP Camera / MJPEG fallback URL (useful on LAN or static hosts)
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

  const activeSession =
    sessions.find((s) => s.id === selectedSessionId) ?? sessions[0] ?? null;

  useEffect(() => {
    if (sessions.length > 0 && (!selectedSessionId || !sessions.some((s) => s.id === selectedSessionId))) {
      setSelectedSessionId(sessions[0].id);
    }
  }, [sessions, selectedSessionId]);

  useEffect(() => {
    if (useCustomMode || !activeSession) {
      setFrameDataUrl(null);
      setTelemetry(null);
      setStreamState('idle');
      return;
    }

    let closed = false;
    let pollTimer: number | null = null;
    const encodedId = encodeURIComponent(activeSession.id);
    const encodedKey = encodeURIComponent(activeSession.shareToken);
    const streamUrl = `/api/monitor/${encodedId}/stream?k=${encodedKey}`;
    const snapUrl = `/api/monitor/${encodedId}/snapshot?k=${encodedKey}`;

    setStreamState('connecting');
    setFrameDataUrl(null);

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
        if (data.frameDataUrl) setFrameDataUrl(data.frameDataUrl);
        if (data.telemetry) setTelemetry(data.telemetry);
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
        if (parsed.frameDataUrl) setFrameDataUrl(parsed.frameDataUrl);
        if (parsed.telemetry) setTelemetry(parsed.telemetry);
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
        }, 1600);
      }
    };

    return () => {
      closed = true;
      es.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [activeSession?.id, activeSession?.shareToken, useCustomMode, retryTick]);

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

  const activeImgSrc = useCustomMode ? customUrl || null : frameDataUrl;

  return (
    <div className="space-y-2.5">
      {/* Camera Source Switcher when multiple cameras or custom IP cam are available */}
      {(sessions.length > 1 || Boolean(customUrl)) && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setUseCustomMode(false);
                setSelectedSessionId(s.id);
              }}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                !useCustomMode && activeSession?.id === s.id
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              {s.instanceLabel}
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
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Verifique se o computador da laser está transmitindo na mesma origem ou use uma Câmera IP local.
                </p>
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
              Nenhuma webcam transmitindo agora
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              No computador ligado à laser, abra a aba <strong className="text-slate-200">Câmera</strong> e clique em{' '}
              <strong className="text-emerald-300">Iniciar Transmissão Remota</strong> para ver a mesa ao vivo aqui.
            </p>
          </div>
        )}

        {/* Top-left Live Badge */}
        {(streamState === 'live' || (useCustomMode && customUrl)) && (
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/75 border border-red-500/40 backdrop-blur-sm text-[10px] font-mono">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="font-bold text-red-200">
              {useCustomMode ? 'CÂMERA IP' : 'WEBCAM AO VIVO'}
            </span>
            {!useCustomMode && (
              <span className="inline-flex items-center gap-0.5 text-slate-300 pl-1 border-l border-slate-700">
                <Eye className="w-3 h-3" />
                {viewers}
              </span>
            )}
          </div>
        )}

        {/* Top-right Controls */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1">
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
          {fullStandaloneUrl && !useCustomMode && (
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

        {/* Bottom Telemetry Overlay (from live stream) */}
        {!useCustomMode && telemetry && (
          <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-black/75 border border-slate-800 backdrop-blur-sm text-[10px] font-mono">
            <span className="text-emerald-300 font-semibold tabular-nums">
              X:{telemetry.wpos.x.toFixed(1)} Y:{telemetry.wpos.y.toFixed(1)}
            </span>
            <span className="text-slate-300 truncate">
              {telemetry.status} · {telemetry.progressPct.toFixed(0)}%
            </span>
          </div>
        )}
      </div>

      {/* Footer action bar: Direct IP Camera URL option */}
      <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
        <span className="text-slate-400 truncate">
          {activeSession && !useCustomMode
            ? `${activeSession.instanceLabel} · ${activeSession.machineName}`
            : useCustomMode
              ? 'Fluxo direto de Câmera IP / Wi-Fi'
              : 'Sincronização automática de câmeras ativa'}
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
              {activeSession && !useCustomMode ? activeSession.instanceLabel : 'Webcam ao Vivo'}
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
