import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Cpu,
  Flame,
  Laptop,
  Loader2,
  Pause,
  Pencil,
  Play,
  Radio,
  Send,
  Settings2,
  ShieldAlert,
  Square,
  Trash2,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  RemoteControlCommand,
  RemoteCutJob,
  RemoteCutStation,
} from '../types/cad';
import {
  getStationAvailability,
  isStationCurrentlyCutting,
  isStationPcOnline,
} from '../lib/remoteStationMerge';

interface RemoteStationConnectModalProps {
  open: boolean;
  onClose: () => void;
  isLoggedIn: boolean;
  userEmail?: string | null;
  onOpenAccountLogin: () => void;
  currentInstanceId: string;
  currentInstanceLabel: string;
  onChangeInstanceLabel?: (next: string) => void;
  localMachineConnected: boolean;
  hostStationEnabled: boolean;
  onToggleHostStation: (enabled: boolean) => void;
  remoteStations: RemoteCutStation[];
  remoteJobs: RemoteCutJob[];
  activeRemoteStationId: string | null;
  onAssumeRemoteStation: (station: RemoteCutStation) => void;
  onDisconnectRemoteStation: () => void;
  onSendCurrentProjectToStation: (station: RemoteCutStation) => Promise<void>;
  onSendRemoteJobCommand: (jobId: string, cmd: RemoteControlCommand) => Promise<void>;
  onDeleteRemoteStation?: (stationId: string) => Promise<void>;
  onCleanupOfflineStations?: () => Promise<void>;
  onDeleteRemoteJob?: (jobId: string) => Promise<void>;
  projectName: string;
  gcodeLineCount: number;
}

function isLaserStationReady(station: RemoteCutStation): boolean {
  const state = getStationAvailability(station);
  return state === 'cutting' || state === 'paused' || state === 'laser_ready';
}

export const RemoteStationConnectModal: React.FC<RemoteStationConnectModalProps> = ({
  open,
  onClose,
  isLoggedIn,
  userEmail,
  onOpenAccountLogin,
  currentInstanceId,
  currentInstanceLabel,
  onChangeInstanceLabel,
  localMachineConnected,
  hostStationEnabled,
  onToggleHostStation,
  remoteStations,
  remoteJobs,
  activeRemoteStationId,
  onAssumeRemoteStation,
  onDisconnectRemoteStation,
  onSendCurrentProjectToStation,
  onSendRemoteJobCommand,
  onDeleteRemoteStation,
  onCleanupOfflineStations,
  onDeleteRemoteJob,
  projectName,
  gcodeLineCount,
}) => {
  const [sendingStationId, setSendingStationId] = useState<string | null>(null);
  const [deletingStationId, setDeletingStationId] = useState<string | null>(null);
  const [cleaningOffline, setCleaningOffline] = useState(false);
  const [editingPcName, setEditingPcName] = useState(false);
  const [pcNameDraft, setPcNameDraft] = useState(currentInstanceLabel);
  const [statusFeedback, setStatusFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const sortedStations = useMemo(() => {
    const rank = (s: RemoteCutStation) => {
      const state = getStationAvailability(s);
      if (state === 'cutting') return 4;
      if (state === 'paused') return 3;
      if (state === 'laser_ready') return 2;
      if (state === 'pc_online') return 1;
      return 0;
    };
    return [...remoteStations].sort((a, b) => {
      const rDiff = rank(b) - rank(a);
      if (rDiff !== 0) return rDiff;
      const aOther = a.id !== currentInstanceId ? 1 : 0;
      const bOther = b.id !== currentInstanceId ? 1 : 0;
      if (aOther !== bOther) return bOther - aOther;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  }, [remoteStations, currentInstanceId]);

  const cuttingStations = useMemo(
    () => sortedStations.filter((s) => isStationCurrentlyCutting(s)),
    [sortedStations]
  );

  const activeRemoteStation = useMemo(
    () => remoteStations.find((s) => s.id === activeRemoteStationId) ?? null,
    [remoteStations, activeRemoteStationId]
  );

  const recentActiveJobs = useMemo(
    () =>
      remoteJobs
        .filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused')
        .slice(0, 4),
    [remoteJobs]
  );

  if (!open) return null;

  const handleDispatch = async (station: RemoteCutStation) => {
    setSendingStationId(station.id);
    setStatusFeedback(null);
    try {
      await onSendCurrentProjectToStation(station);
      setStatusFeedback({
        type: 'ok',
        text: `Projeto "${projectName}" enviado para "${station.stationName}"! A máquina remota iniciará o corte automaticamente.`,
      });
    } catch (err) {
      setStatusFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao enviar projeto para o computador remoto.',
      });
    } finally {
      setSendingStationId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] rounded-2xl border border-hairline surface-panel shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-hairline flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center shrink-0">
              <Laptop className="w-5 h-5 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base truncate">
                Conexão Rápida · PC Remoto da Oficina
              </h2>
              <p className="text-xs text-muted truncate">
                Assuma as configurações de um computador conectado à laser na mesma conta e mande cortar agora.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-hairline text-muted hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!isLoggedIn ? (
            <div className="p-5 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-3 text-center">
              <ShieldAlert className="w-8 h-8 text-amber-400 mx-auto" />
              <div className="text-sm font-semibold text-amber-200">
                Entre com sua conta para conectar a outro computador
              </div>
              <p className="text-xs text-muted max-w-md mx-auto">
                Use o mesmo e-mail/Google no computador da oficina (ligado à laser) e neste computador para enxergar a máquina, assumir todas as configurações e disparar cortes à distância.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAccountLogin();
                }}
                className="px-4 py-2 rounded-lg btn-accent text-xs font-semibold"
              >
                Entrar na Minha Conta Agora
              </button>
            </div>
          ) : (
            <>
              {/* Active Remote Takeover Banner */}
              {activeRemoteStation && (
                <div className="p-3.5 rounded-xl border border-cyan-500/50 bg-cyan-500/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Radio className="w-4 h-4 text-cyan-400 animate-pulse shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-cyan-200 truncate">
                        Controlando remotamente: {activeRemoteStation.stationName}
                      </div>
                      <div className="text-[11px] font-mono text-cyan-300/80 truncate">
                        {activeRemoteStation.machineName} · {activeRemoteStation.laserPowerWatts}W
                        {activeRemoteStation.bedWidthMm && activeRemoteStation.bedHeightMm
                          ? ` · Mesa ${activeRemoteStation.bedWidthMm}×${activeRemoteStation.bedHeightMm} mm`
                          : ''}
                        {activeRemoteStation.materialName
                          ? ` · ${activeRemoteStation.materialName}`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={
                        sendingStationId === activeRemoteStation.id ||
                        !activeRemoteStation.acceptingRemoteJobs ||
                        gcodeLineCount === 0
                      }
                      onClick={() => void handleDispatch(activeRemoteStation)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
                    >
                      {sendingStationId === activeRemoteStation.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      Mandar Cortar Agora
                    </button>
                    <button
                      type="button"
                      onClick={onDisconnectRemoteStation}
                      className="px-2.5 py-1.5 rounded-lg border border-hairline surface-elevated text-[11px] text-muted hover:text-[var(--text-primary)]"
                    >
                      Desvincular
                    </button>
                  </div>
                </div>
              )}

              {statusFeedback && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                    statusFeedback.type === 'ok'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-red-500/40 bg-red-500/10 text-red-200'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{statusFeedback.text}</span>
                </div>
              )}

              {/* Active Cutting Highlight Banner */}
              {cuttingStations.length > 0 && (
                <div className="p-3.5 rounded-xl border border-orange-500/55 bg-orange-500/12 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-orange-200 flex items-center gap-1.5">
                      <Flame className="w-4 h-4 text-orange-400 animate-pulse" />
                      Máquina Trabalhando em um Corte Agora ({cuttingStations.length})
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {cuttingStations.map((cs) => (
                      <div
                        key={cs.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/25 px-2.5 py-2 border border-orange-500/30"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {cs.stationName}
                            {cs.id === currentInstanceId ? ' (Este PC)' : ''} ·{' '}
                            <span className="text-orange-300 font-mono">
                              {cs.machineStatus === 'Hold'
                                ? `Pausado (${cs.progressPct}%)`
                                : `Cortando ${cs.progressPct}%`}
                            </span>
                          </div>
                          <div className="text-[11px] text-orange-100/80 truncate">
                            {cs.activeProjectName || cs.machineName}
                          </div>
                        </div>
                        {cs.id !== currentInstanceId && cs.id !== activeRemoteStationId && (
                          <button
                            type="button"
                            onClick={() => onAssumeRemoteStation(cs)}
                            className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-bold text-[11px] shrink-0"
                          >
                            Acompanhar / Conectar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Account summary + current project ready */}
              <div className="p-3 rounded-xl border border-hairline surface-elevated flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="text-muted">
                  Conta ativa: <strong className="text-[var(--text-primary)]">{userEmail}</strong>
                </div>
                <div className="font-mono text-subtle">
                  Projeto atual: <strong className="text-[var(--text-primary)]">{projectName}</strong> ({gcodeLineCount} linhas G-Code)
                </div>
              </div>

              {/* Discovered Remote Stations List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Computadores na Sua Conta ({sortedStations.length})
                  </span>
                  <div className="flex items-center gap-2">
                    {(() => {
                      const offlineCount = sortedStations.filter(
                        (s) => s.id !== currentInstanceId && !isStationPcOnline(s)
                      ).length;
                      if (offlineCount === 0 || !onCleanupOfflineStations) {
                        return (
                          <span className="text-[11px] text-subtle">
                            Atualização em tempo real
                          </span>
                        );
                      }
                      return (
                        <button
                          type="button"
                          disabled={cleaningOffline}
                          onClick={async () => {
                            setCleaningOffline(true);
                            try {
                              await onCleanupOfflineStations();
                              setStatusFeedback({
                                type: 'ok',
                                text: `${offlineCount} máquina(s) offline removida(s) da lista.`,
                              });
                            } catch (err) {
                              setStatusFeedback({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Erro ao limpar máquinas offline.',
                              });
                            } finally {
                              setCleaningOffline(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[11px] font-medium flex items-center gap-1.5 disabled:opacity-40 transition-colors"
                        >
                          {cleaningOffline ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                          Excluir {offlineCount} offline
                        </button>
                      );
                    })()}
                  </div>
                </div>

                {sortedStations.length === 0 ? (
                  <div className="p-5 rounded-xl border border-dashed border-hairline text-center space-y-2">
                    <WifiOff className="w-6 h-6 text-slate-500 mx-auto" />
                    <div className="text-xs font-medium text-muted">
                      Nenhum computador com máquina laser encontrado nesta conta ainda.
                    </div>
                    <p className="text-[11px] text-subtle max-w-md mx-auto">
                      No computador ligado via USB à máquina laser, entre com <strong>{userEmail}</strong>, clique em <strong>Conectar USB</strong> e ative o botão <strong>Estação Anfitriã</strong> abaixo. Ele aparecerá aqui instantaneamente.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {sortedStations.map((st) => {
                      const availability = getStationAvailability(st);
                      const pcOnline = availability !== 'offline';
                      const laserReady = isLaserStationReady(st);
                      const isCutting = availability === 'cutting' || availability === 'paused';
                      const isSelf = st.id === currentInstanceId;
                      const isAssumed = st.id === activeRemoteStationId;
                      const canDispatch = laserReady && st.acceptingRemoteJobs && gcodeLineCount > 0;

                      return (
                        <div
                          key={st.id}
                          className={`p-3.5 rounded-xl border transition-colors space-y-3 ${
                            isAssumed
                              ? 'border-cyan-400/70 bg-cyan-500/10'
                              : isCutting
                                ? 'border-orange-500/60 bg-orange-500/10'
                                : laserReady
                                  ? 'border-emerald-500/35 surface-elevated'
                                  : pcOnline
                                    ? 'border-cyan-500/25 surface-elevated'
                                    : 'border-hairline surface-elevated opacity-75'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                    isCutting
                                      ? 'bg-orange-400 shadow-[0_0_8px_#fb923c] animate-pulse'
                                      : laserReady
                                        ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                                        : pcOnline
                                          ? 'bg-cyan-400 shadow-[0_0_6px_#22d3ee]'
                                          : 'bg-slate-600'
                                  }`}
                                />
                                <span className="font-semibold text-sm truncate">
                                  {st.stationName}
                                </span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-700/80 text-[10px] font-mono text-slate-300">
                                    Este PC
                                  </span>
                                )}
                                {isAssumed && (
                                  <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-[10px] font-semibold text-cyan-300">
                                    Conectado / Assumido
                                  </span>
                                )}
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                                    isCutting
                                      ? 'bg-orange-500/25 text-orange-200 border border-orange-400/40'
                                      : laserReady
                                        ? 'bg-emerald-500/15 text-emerald-300'
                                        : pcOnline
                                          ? 'bg-cyan-500/15 text-cyan-300'
                                          : 'bg-slate-800 text-slate-400'
                                  }`}
                                >
                                  {availability === 'cutting'
                                    ? `CORTANDO ${st.progressPct}%`
                                    : availability === 'paused'
                                      ? `PAUSADO ${st.progressPct}%`
                                      : laserReady
                                        ? `Laser Conectada (${st.machineStatus})`
                                        : pcOnline
                                          ? 'Online · Sem Laser USB'
                                          : 'Offline'}
                                </span>
                              </div>

                              {/* Full synced hardware & material specs */}
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-muted">
                                <span className="flex items-center gap-1">
                                  <Cpu className="w-3 h-3 text-subtle" />
                                  {st.machineName}
                                </span>
                                <span className="flex items-center gap-1">
                                  <Zap className="w-3 h-3 text-amber-400" />
                                  {st.laserPowerWatts}W
                                </span>
                                {st.bedWidthMm && st.bedHeightMm && (
                                  <span>
                                    Mesa {st.bedWidthMm}×{st.bedHeightMm} mm
                                  </span>
                                )}
                                {st.materialName && (
                                  <span>
                                    {st.materialName}
                                    {st.thicknessMm ? ` (${st.thicknessMm}mm)` : ''}
                                  </span>
                                )}
                                <span className="text-subtle">USB: {st.portLabel}</span>
                              </div>

                              {st.activeProjectName && (
                                <div
                                  className={`text-[11px] font-mono ${
                                    isCutting ? 'text-orange-300 font-semibold' : 'text-cyan-200/80'
                                  }`}
                                >
                                  {isCutting
                                    ? `Trabalhando agora: ${st.activeProjectName} (${st.progressPct}%)`
                                    : `Projeto aberto: ${st.activeProjectName}`}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/5">
                            <button
                              type="button"
                              onClick={() => {
                                onAssumeRemoteStation(st);
                              }}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                                isAssumed
                                  ? 'border border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                                  : 'border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200'
                              }`}
                            >
                              <Settings2 className="w-3.5 h-3.5" />
                              {isAssumed
                                ? 'Sincronizado ao Vivo (Re-sincronizar)'
                                : 'Conectar e Sincronizar ao Vivo'}
                            </button>

                            <button
                              type="button"
                              disabled={!canDispatch || sendingStationId === st.id}
                              onClick={() => void handleDispatch(st)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors"
                              title={
                                !laserReady
                                  ? 'Conecte o cabo USB da máquina laser naquele computador para receber cortes'
                                  : !st.acceptingRemoteJobs
                                    ? 'Ative o modo Estação Anfitriã no computador ligado à laser'
                                    : 'Enviar o G-Code do projeto atual para cortar agora nesta máquina'
                              }
                            >
                              {sendingStationId === st.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Send className="w-3.5 h-3.5" />
                              )}
                              Mandar Cortar Agora
                            </button>

                            {!st.acceptingRemoteJobs && laserReady && (
                              <span className="text-[10px] text-amber-300">
                                Ative "Aceitar Cortes Remotos" naquele PC para disparar.
                              </span>
                            )}

                            {!isSelf && onDeleteRemoteStation && (
                              <button
                                type="button"
                                disabled={deletingStationId === st.id}
                                onClick={async () => {
                                  setDeletingStationId(st.id);
                                  setStatusFeedback(null);
                                  try {
                                    await onDeleteRemoteStation(st.id);
                                    setStatusFeedback({
                                      type: 'ok',
                                      text: `Estação "${st.stationName}" excluída da sua lista.`,
                                    });
                                  } catch (err) {
                                    setStatusFeedback({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Erro ao excluir estação.',
                                    });
                                  } finally {
                                    setDeletingStationId(null);
                                  }
                                }}
                                className="ml-auto px-2.5 py-1.5 rounded-lg border border-hairline hover:border-red-500/50 hover:bg-red-500/15 text-muted hover:text-red-300 text-xs font-medium flex items-center gap-1 transition-colors disabled:opacity-40"
                                title={`Remover "${st.stationName}" da lista de estações remotas`}
                              >
                                {deletingStationId === st.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                                Excluir
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Active Remote Jobs Live Control */}
              {recentActiveJobs.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-hairline">
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Cortes Remotos em Andamento
                  </div>
                  <div className="space-y-2">
                    {recentActiveJobs.map((job) => (
                      <div
                        key={job.id}
                        className="p-3 rounded-xl border border-hairline surface-elevated flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">
                            {job.projectName} → {job.targetStationName}
                          </div>
                          <div className="text-[11px] font-mono text-muted">
                            Status: {job.status} · {job.progressPct}% ({job.currentLine}/{job.totalLines} linhas)
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {job.status === 'running' && (
                            <button
                              type="button"
                              onClick={() => void onSendRemoteJobCommand(job.id, 'pause')}
                              className="px-2.5 py-1 rounded border border-amber-500/40 bg-amber-500/15 text-amber-200 text-[11px] font-medium flex items-center gap-1"
                            >
                              <Pause className="w-3 h-3" /> Pausar
                            </button>
                          )}
                          {job.status === 'paused' && (
                            <button
                              type="button"
                              onClick={() => void onSendRemoteJobCommand(job.id, 'resume')}
                              className="px-2.5 py-1 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 text-[11px] font-medium flex items-center gap-1"
                            >
                              <Play className="w-3 h-3" /> Retomar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onSendRemoteJobCommand(job.id, 'cancel')}
                            className="px-2.5 py-1 rounded border border-red-500/40 bg-red-500/15 hover:bg-red-500/25 text-red-200 text-[11px] font-medium flex items-center gap-1"
                          >
                            <Square className="w-3 h-3" /> Cancelar e Remover
                          </button>
                          {onDeleteRemoteJob && (
                            <button
                              type="button"
                              onClick={() => void onDeleteRemoteJob(job.id)}
                              className="p-1.5 rounded border border-hairline hover:border-red-500/50 text-muted hover:text-red-300 transition-colors"
                              title="Forçar exclusão imediata da fila"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Host Station Quick Switch + Editable Computer Name (for the PC connected to the Laser) */}
              <div className="p-3.5 rounded-xl border border-hairline surface-elevated space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold flex items-center gap-1.5 flex-wrap">
                      <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Este Computador:</span>
                      {!editingPcName ? (
                        <span className="inline-flex items-center gap-1.5 text-cyan-200 font-mono">
                          <span>{currentInstanceLabel}</span>
                          {onChangeInstanceLabel && (
                            <button
                              type="button"
                              onClick={() => {
                                setPcNameDraft(currentInstanceLabel);
                                setEditingPcName(true);
                              }}
                              className="p-1 rounded hover:bg-white/10 text-muted hover:text-white transition-colors"
                              title="Alterar o nome deste computador na rede remota"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      ) : (
                        <form
                          className="inline-flex items-center gap-1.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (pcNameDraft.trim() && onChangeInstanceLabel) {
                              onChangeInstanceLabel(pcNameDraft.trim());
                            }
                            setEditingPcName(false);
                          }}
                        >
                          <input
                            type="text"
                            maxLength={50}
                            autoFocus
                            value={pcNameDraft}
                            onChange={(e) => setPcNameDraft(e.target.value)}
                            placeholder="Nome do computador..."
                            className="px-2 py-0.5 rounded border border-cyan-500/60 bg-slate-950 text-xs font-mono text-white w-44 focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 text-[11px] font-bold flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" /> Salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPcName(false)}
                            className="p-1 rounded border border-hairline text-muted hover:text-white"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </form>
                      )}
                    </div>
                    <p className="text-[11px] text-muted mt-0.5">
                      {localMachineConnected
                        ? 'Ative para permitir que outros computadores e o celular assumam esta laser, vejam a câmera e acompanhem o corte.'
                        : 'Conecte uma máquina laser via USB neste PC e ative para receber cortes de outros computadores.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleHostStation(!hostStationEnabled)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 border transition-colors ${
                      hostStationEnabled
                        ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                        : 'border-hairline surface-panel text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {hostStationEnabled ? 'Anfitrião Ativo' : 'Ativar Anfitrião'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
