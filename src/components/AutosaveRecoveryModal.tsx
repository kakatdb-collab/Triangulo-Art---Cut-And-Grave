import React from 'react';
import {
  Clock,
  HardDrive,
  History,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AutosaveRecoveryEntry } from '../types/cad';

interface AutosaveRecoveryModalProps {
  open: boolean;
  isCrashPrompt: boolean;
  entries: AutosaveRecoveryEntry[];
  lastAutosaveAt: string | null;
  nextAutosaveSeconds: number;
  onRestoreEntry: (entry: AutosaveRecoveryEntry) => void;
  onCreateManualBackupNow: () => void;
  onClearHistory: () => void;
  onDismiss: () => void;
}

const REASON_LABELS: Record<AutosaveRecoveryEntry['reason'], string> = {
  'interval-10m': 'Auto-save 10 min',
  'page-hide': 'Proteção ao sair/queda',
  'manual-backup': 'Backup manual',
  'pre-remote-switch': 'Antes de conectar remoto',
};

function formatDateTimePtBr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const AutosaveRecoveryModal: React.FC<AutosaveRecoveryModalProps> = ({
  open,
  isCrashPrompt,
  entries,
  lastAutosaveAt,
  nextAutosaveSeconds,
  onRestoreEntry,
  onCreateManualBackupNow,
  onClearHistory,
  onDismiss,
}) => {
  if (!open) return null;

  const mins = Math.floor(nextAutosaveSeconds / 60);
  const secs = nextAutosaveSeconds % 60;

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onDismiss}
    >
      <div
        className="w-full max-w-xl max-h-[88vh] rounded-2xl border border-hairline surface-panel shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b border-hairline flex items-start justify-between gap-3 ${
            isCrashPrompt ? 'bg-emerald-500/10' : ''
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0 mt-0.5">
              {isCrashPrompt ? (
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
              ) : (
                <History className="w-5 h-5 text-emerald-400" />
              )}
            </div>
            <div>
              <h2 className="font-display font-bold text-base">
                {isCrashPrompt
                  ? 'Recuperação Automática de Projeto'
                  : 'Salvamento Automático (10 em 10 min)'}
              </h2>
              <p className="text-xs text-muted mt-0.5">
                {isCrashPrompt
                  ? 'Encontramos um backup automático salvo antes do último fechamento ou queda de energia. Deseja restaurar de onde parou?'
                  : 'Seus projetos são salvos automaticamente a cada 10 minutos para proteção contra travamentos ou falta de energia.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1.5 rounded-lg border border-hairline text-muted hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Bar */}
        <div className="px-5 py-2.5 border-b border-hairline surface-elevated flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 text-muted font-mono">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              Último backup:{' '}
              <strong className="text-[var(--text-primary)]">
                {lastAutosaveAt ? formatDateTimePtBr(lastAutosaveAt) : 'Ainda não realizado'}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-subtle">
              Próximo auto-save em {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={onCreateManualBackupNow}
              className="px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 font-semibold flex items-center gap-1 transition-colors"
            >
              <Save className="w-3 h-3" />
              Backup Agora
            </button>
          </div>
        </div>

        {/* Recovery Entries List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
          {entries.length === 0 ? (
            <div className="p-6 rounded-xl border border-dashed border-hairline text-center space-y-2">
              <HardDrive className="w-6 h-6 text-slate-500 mx-auto" />
              <div className="text-xs font-medium text-muted">
                Nenhum ponto de recuperação salvo neste navegador ainda.
              </div>
              <p className="text-[11px] text-subtle">
                O primeiro backup automático será gravado automaticamente a cada 10 minutos ou ao clicar em "Backup Agora".
              </p>
            </div>
          ) : (
            entries.map((entry, idx) => (
              <div
                key={entry.id}
                className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 transition-colors ${
                  idx === 0
                    ? 'border-emerald-500/45 bg-emerald-500/10'
                    : 'border-hairline surface-elevated'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm truncate max-w-[230px]">
                      {entry.projectName}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                        idx === 0
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/35'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {REASON_LABELS[entry.reason]}
                    </span>
                    {idx === 0 && (
                      <span className="text-[10px] font-semibold text-emerald-300 uppercase">
                        Mais recente
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span>{formatDateTimePtBr(entry.savedAt)}</span>
                    <span>
                      {entry.panelCount} peça{entry.panelCount === 1 ? '' : 's'} · {entry.sheetCount}{' '}
                      chapa{entry.sheetCount === 1 ? '' : 's'}
                    </span>
                    <span>{entry.materialName}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onRestoreEntry(entry)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
                    idx === 0
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'border border-hairline surface-panel hover:border-emerald-400 text-[var(--text-primary)]'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-hairline surface-elevated flex items-center justify-between gap-2 text-xs">
          {entries.length > 0 ? (
            <button
              type="button"
              onClick={onClearHistory}
              className="px-2.5 py-1.5 rounded-lg text-red-300 hover:bg-red-500/15 flex items-center gap-1.5 text-[11px] transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar Histórico Local
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onDismiss}
            className="px-4 py-1.5 rounded-lg border border-hairline surface-panel hover:border-[var(--accent)] text-xs font-medium"
          >
            {isCrashPrompt ? 'Descartar e Abrir Limpo' : 'Fechar'}
          </button>
        </div>
      </div>
    </div>
  );
};
