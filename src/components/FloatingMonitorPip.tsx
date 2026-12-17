import React, { useEffect, useState } from 'react';
import { ExternalLink, Minimize2, Maximize2, Radio, X } from 'lucide-react';
import { RemoteMonitorSession, RemoteTelemetryPayload } from '../types/cad';

interface FloatingMonitorPipProps {
  session: RemoteMonitorSession;
  onClose: () => void;
}

export const FloatingMonitorPip: React.FC<FloatingMonitorPipProps> = ({ session, onClose }) => {
  const [frameDataUrl, setFrameDataUrl] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<RemoteTelemetryPayload | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [statusNote, setStatusNote] = useState<'connecting' | 'live' | 'ended'>('connecting');

  useEffect(() => {
    let closed = false;
    const url = `/api/monitor/${encodeURIComponent(session.id)}/stream?k=${encodeURIComponent(
      session.shareToken
    )}`;
    const es = new EventSource(url);

    es.addEventListener('update', (ev) => {
      if (closed) return;
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        if (parsed.frameDataUrl) setFrameDataUrl(parsed.frameDataUrl);
        if (parsed.telemetry) setTelemetry(parsed.telemetry);
        setStatusNote('live');
      } catch {
        // ignore
      }
    });

    es.addEventListener('ended', () => {
      if (closed) return;
      setStatusNote('ended');
      es.close();
    });

    return () => {
      closed = true;
      es.close();
    };
  }, [session.id, session.shareToken]);

  const fullLink = `${window.location.origin}/?monitor=${encodeURIComponent(
    session.id
  )}&k=${encodeURIComponent(session.shareToken)}`;

  return (
    <div className="fixed bottom-4 left-4 z-40 w-[300px] rounded-xl border border-hairline surface-panel shadow-2xl overflow-hidden">
      <div className="px-3 py-2 border-b border-hairline flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              statusNote === 'live'
                ? 'bg-emerald-400 animate-pulse'
                : statusNote === 'ended'
                ? 'bg-red-400'
                : 'bg-amber-400'
            }`}
          />
          <span className="font-semibold truncate">{session.instanceLabel}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <a
            href={fullLink}
            target="_blank"
            rel="noopener noreferrer"
            className="p-1 rounded hover:bg-white/10 text-muted hover:text-[var(--text-primary)]"
            title="Abrir em nova aba"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="p-1 rounded hover:bg-white/10 text-muted hover:text-[var(--text-primary)]"
            title={collapsed ? 'Expandir' : 'Minimizar'}
          >
            {collapsed ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/10 text-muted hover:text-red-400"
            title="Fechar monitor PiP"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-2.5 space-y-2">
          <div className="aspect-video rounded-lg bg-black/90 overflow-hidden flex items-center justify-center border border-hairline">
            {frameDataUrl ? (
              <img
                src={frameDataUrl}
                alt="Monitor remoto PiP"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-[11px] text-muted flex flex-col items-center gap-1">
                <Radio className="w-5 h-5 text-[var(--accent)] animate-pulse" />
                <span>{statusNote === 'ended' ? 'Transmissão encerrada' : 'Conectando...'}</span>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted truncate pr-2">
              {telemetry?.projectName || session.projectName}
            </span>
            <span className="font-mono text-[var(--accent)] shrink-0">
              {telemetry ? `${telemetry.progressPct.toFixed(0)}% · ${telemetry.status}` : session.status}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
