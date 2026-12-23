import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Camera,
  Eye,
  Maximize2,
  Radio,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { RemoteTelemetryPayload } from '../types/cad';

interface RemoteMonitorStandaloneViewProps {
  sessionId: string;
  shareToken: string;
  onExitMonitor: () => void;
}

export const RemoteMonitorStandaloneView: React.FC<RemoteMonitorStandaloneViewProps> = ({
  sessionId,
  shareToken,
  onExitMonitor,
}) => {
  const [frameDataUrl, setFrameDataUrl] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<RemoteTelemetryPayload | null>(null);
  const [viewers, setViewers] = useState(1);
  const [connectionState, setConnectionState] = useState<'connecting' | 'live' | 'ended' | 'error'>(
    'connecting'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [recentFrames, setRecentFrames] = useState<
    Array<{ id: string; src: string; timeLabel: string; progressPct: number }>
  >([]);
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [refreshingFrame, setRefreshingFrame] = useState(false);

  const pushFrame = (src: string, pct: number) => {
    setRecentFrames((prev) => {
      if (prev.length > 0 && prev[0].src === src) return prev;
      const timeLabel = new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      return [{ id: `mf_${Date.now()}`, src, timeLabel, progressPct: pct }, ...prev].slice(0, 4);
    });
  };

  const fetchManualSnapshot = async () => {
    setRefreshingFrame(true);
    try {
      const encodedId = encodeURIComponent(sessionId);
      const encodedKey = encodeURIComponent(shareToken);
      const resp = await fetch(`/api/monitor/${encodedId}/snapshot?k=${encodedKey}`);
      if (!resp.ok) return;
      const data = await resp.json();
      if (data.frameDataUrl) {
        setFrameDataUrl(data.frameDataUrl);
        pushFrame(data.frameDataUrl, data.telemetry?.progressPct ?? 0);
        setSelectedFrameId(null);
      }
      if (data.telemetry) setTelemetry(data.telemetry);
      if (typeof data.viewers === 'number') setViewers(data.viewers);
      setConnectionState('live');
    } catch {
      // ignore transient error
    } finally {
      setRefreshingFrame(false);
    }
  };

  useEffect(() => {
    let closed = false;
    let pollTimer: number | null = null;
    const encodedId = encodeURIComponent(sessionId);
    const encodedKey = encodeURIComponent(shareToken);
    const streamUrl = `/api/monitor/${encodedId}/stream?k=${encodedKey}`;
    const snapUrl = `/api/monitor/${encodedId}/snapshot?k=${encodedKey}`;

    setConnectionState('connecting');
    setErrorMsg(null);

    const fetchSnapshot = async () => {
      try {
        const resp = await fetch(snapUrl);
        if (!resp.ok) {
          if (resp.status === 404) {
            setConnectionState('ended');
            setErrorMsg('Esta transmissão foi encerrada pelo operador da máquina.');
          } else if (resp.status === 403) {
            setConnectionState('error');
            setErrorMsg('Link de monitoramento inválido ou expirado.');
          }
          return;
        }
        const data = await resp.json();
        if (closed) return;
        if (data.frameDataUrl) {
          setFrameDataUrl(data.frameDataUrl);
          pushFrame(data.frameDataUrl, data.telemetry?.progressPct ?? 0);
        }
        if (data.telemetry) setTelemetry(data.telemetry);
        if (typeof data.viewers === 'number') setViewers(data.viewers);
        setConnectionState('live');
      } catch {
        // retry on next tick
      }
    };

    void fetchSnapshot();

    const es = new EventSource(streamUrl);
    es.addEventListener('update', (ev) => {
      if (closed) return;
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        if (parsed.frameDataUrl) {
          setFrameDataUrl(parsed.frameDataUrl);
          pushFrame(parsed.frameDataUrl, parsed.telemetry?.progressPct ?? 0);
        }
        if (parsed.telemetry) setTelemetry(parsed.telemetry);
        if (typeof parsed.viewers === 'number') setViewers(parsed.viewers);
        setConnectionState('live');
      } catch {
        // ignore malformed event
      }
    });

    es.addEventListener('ended', () => {
      if (closed) return;
      setConnectionState('ended');
      setErrorMsg('A estação encerrou a transmissão ao vivo.');
      es.close();
    });

    es.onerror = () => {
      if (closed) return;
      // Start snapshot fallback polling if SSE encounters proxy buffering
      if (pollTimer === null) {
        pollTimer = window.setInterval(() => {
          void fetchSnapshot();
        }, 1800);
      }
    };

    return () => {
      closed = true;
      es.close();
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [sessionId, shareToken, retryTick]);

  const statusColor =
    telemetry?.status === 'Run'
      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
      : telemetry?.status === 'Alarm'
      ? 'bg-red-500/20 text-red-300 border-red-500/40'
      : telemetry?.status === 'Hold'
      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
      : 'bg-sky-500/15 text-sky-300 border-sky-500/30';

  const handleFullscreen = () => {
    const el = document.documentElement;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <div className="min-h-screen w-screen flex flex-col surface-app text-[var(--text-primary)]">
      {/* Top Bar */}
      <header className="h-14 shrink-0 px-4 md:px-6 border-b border-hairline surface-panel flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="font-display font-bold text-base tracking-tight whitespace-nowrap">
            Cut And Grave
          </div>
          <span className="text-muted text-xs hidden sm:inline">· Monitoramento Remoto</span>
          {connectionState === 'live' && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-red-400 font-mono text-[11px]">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              AO VIVO
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded border border-hairline surface-elevated text-xs font-mono text-muted">
            <Eye className="w-3.5 h-3.5 text-[var(--accent)]" />
            {viewers}
          </span>
          <button
            type="button"
            onClick={handleFullscreen}
            className="px-2.5 py-1.5 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-xs flex items-center gap-1"
            title="Tela cheia"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Tela Cheia</span>
          </button>
          <button
            type="button"
            onClick={onExitMonitor}
            className="px-3 py-1.5 rounded btn-accent text-xs font-semibold flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Abrir Editor
          </button>
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 p-4 md:p-6 max-w-6xl w-full mx-auto grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Live Camera Video Feed */}
        <section className="lg:col-span-2 flex flex-col rounded-xl border border-hairline surface-panel overflow-hidden">
          <div className="px-4 py-2.5 border-b border-hairline flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Camera className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span className="font-semibold truncate">
                {telemetry?.instanceLabel || 'Estação Laser'} — {telemetry?.machineName || 'Conectando...'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={refreshingFrame}
                onClick={() => void fetchManualSnapshot()}
                className="px-2 py-1 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-[11px] font-medium flex items-center gap-1 disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${refreshingFrame ? 'animate-spin' : ''}`} />
                Atualizar Quadro Agora
              </button>
              {telemetry?.updatedAt && (
                <span className="font-mono text-[11px] text-muted hidden sm:inline">
                  {new Date(telemetry.updatedAt).toLocaleTimeString('pt-BR')}
                </span>
              )}
            </div>
          </div>

          <div className="relative flex-1 min-h-[300px] md:min-h-[460px] bg-black/90 flex items-center justify-center">
            {(() => {
              const displayedSrc = selectedFrameId
                ? recentFrames.find((f) => f.id === selectedFrameId)?.src ?? frameDataUrl
                : frameDataUrl;
              return displayedSrc ? (
                <img
                  src={displayedSrc}
                  alt="Transmissão ao vivo da mesa de corte"
                  className="w-full h-full object-contain max-h-[70vh]"
                />
              ) : (
                <div className="text-center p-6 space-y-3 text-muted">
                  {connectionState === 'ended' || connectionState === 'error' ? (
                    <>
                      <WifiOff className="w-10 h-10 mx-auto text-red-400 opacity-80" />
                      <p className="text-sm font-medium text-[var(--text-primary)]">
                        {errorMsg || 'Transmissão indisponível'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setRetryTick((t) => t + 1)}
                        className="px-3 py-1.5 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-xs inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Tentar Reconectar
                      </button>
                    </>
                  ) : (
                    <>
                      <Radio className="w-10 h-10 mx-auto text-[var(--accent)] animate-pulse" />
                      <p className="text-sm">Aguardando primeiro quadro da câmera...</p>
                    </>
                  )}
                </div>
              );
            })()}
          </div>

          {recentFrames.length > 0 && (
            <div className="px-4 py-2.5 border-t border-hairline bg-black/30 flex items-center gap-3 overflow-x-auto">
              <span className="text-[11px] font-semibold text-muted whitespace-nowrap">
                Últimos Quadros ({recentFrames.length}/4)
              </span>
              <div className="flex items-center gap-2">
                {recentFrames.map((frm, idx) => {
                  const active = selectedFrameId ? selectedFrameId === frm.id : idx === 0;
                  return (
                    <button
                      key={frm.id}
                      type="button"
                      onClick={() => setSelectedFrameId(idx === 0 ? null : frm.id)}
                      className={`relative shrink-0 w-24 h-14 rounded-md overflow-hidden border ${
                        active ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-hairline opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img src={frm.src} alt={`Quadro ${frm.timeLabel}`} className="w-full h-full object-cover" />
                      <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[9px] font-mono text-slate-200 px-1 truncate">
                        {idx === 0 ? 'Atual' : frm.timeLabel} · {frm.progressPct.toFixed(0)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Real-Time Telemetry Column */}
        <aside className="flex flex-col gap-4">
          <div className="p-4 rounded-xl border border-hairline surface-panel space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-[var(--accent)]" />
                Telemetria do Corte
              </span>
              <span className={`px-2 py-0.5 rounded border text-xs font-mono font-semibold ${statusColor}`}>
                {telemetry?.status || 'Conectando'}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-muted">Projeto</span>
                <span className="font-semibold text-right truncate">
                  {telemetry?.projectName || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Chapa</span>
                <span className="font-mono">{telemetry?.sheetLabel || '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted">Máquina</span>
                <span className="font-medium text-right truncate">
                  {telemetry?.machineName || '—'}
                </span>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="space-y-1.5 pt-2 border-t border-hairline">
              <div className="flex justify-between text-xs">
                <span className="text-muted">Progresso do Trabalho</span>
                <span className="font-mono font-semibold text-[var(--accent)]">
                  {telemetry ? `${telemetry.progressPct.toFixed(1)}%` : '0%'}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${telemetry?.progressPct ?? 0}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-muted text-right">
                Linha {telemetry?.jobLineCurrent ?? 0} / {telemetry?.jobLineTotal ?? 0}
              </div>
            </div>

            {/* Live DRO */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-hairline">
              {(
                [
                  ['X', telemetry?.wpos.x ?? 0],
                  ['Y', telemetry?.wpos.y ?? 0],
                  ['Z', telemetry?.wpos.z ?? 0],
                ] as const
              ).map(([axis, val]) => (
                <div
                  key={axis}
                  className="p-2.5 rounded-lg border border-hairline surface-elevated text-center"
                >
                  <div className="text-[10px] text-muted font-semibold">EIXO {axis}</div>
                  <div className="font-mono text-sm font-bold tabular-nums mt-0.5">
                    {val.toFixed(1)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-xl border border-hairline surface-panel text-xs text-muted leading-relaxed">
            Acompanhe sua máquina de qualquer celular ou computador sem interferir no corte em andamento. A imagem atualiza automaticamente em tempo real.
          </div>
        </aside>
      </main>
    </div>
  );
};
