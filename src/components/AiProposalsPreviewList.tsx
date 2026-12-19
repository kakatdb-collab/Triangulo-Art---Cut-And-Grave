import React from 'react';
import { ArrowRight, Check, RotateCcw, Sparkles } from 'lucide-react';
import { AiChangeProposal } from '../types/cad';

interface AiProposalsPreviewListProps {
  proposals: AiChangeProposal[];
  onToggleProposal: (id: string) => void;
  onApplySelected: () => void;
  onResetApplied?: () => void;
  hasAppliedChanges?: boolean;
  appliedLog?: string[];
  applyButtonLabel?: string;
}

export const AiProposalsPreviewList: React.FC<AiProposalsPreviewListProps> = ({
  proposals,
  onToggleProposal,
  onApplySelected,
  onResetApplied,
  hasAppliedChanges = false,
  appliedLog = [],
  applyButtonLabel,
}) => {
  const selectedCount = proposals.filter((p) => p.selected).length;

  if (proposals.length === 0) {
    return null;
  }

  return (
    <div
      className="rounded-xl border p-3.5 space-y-2.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>Prévia das Mudanças (Antes → Depois)</span>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-muted">
          {selectedCount}/{proposals.length} selecionada(s)
        </span>
      </div>

      <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
        {proposals.map((prop) => (
          <label
            key={prop.id}
            className="flex items-start gap-2.5 py-2.5 first:pt-1 last:pb-1 cursor-pointer select-none"
          >
            <input
              type="checkbox"
              checked={prop.selected}
              onChange={() => onToggleProposal(prop.id)}
              className="mt-0.5 accent-[var(--accent)] shrink-0"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-primary)] leading-snug">
                  {prop.title}
                </span>
                {prop.impactLevel === 'review' && (
                  <span className="text-[10px] font-mono text-amber-300 shrink-0">Revisar</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
                <span className="text-muted line-through decoration-slate-500/70">
                  {prop.beforeLabel}
                </span>
                <ArrowRight className="w-3 h-3 text-[var(--accent)] shrink-0" />
                <span className="text-emerald-300 font-medium">{prop.afterLabel}</span>
              </div>

              <div className="text-[11px] text-muted leading-snug">{prop.reason}</div>
            </div>
          </label>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={onApplySelected}
          className="flex-1 py-2 px-3 rounded-lg btn-accent text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
        >
          <Check className="w-3.5 h-3.5" />
          {applyButtonLabel || `Aplicar Selecionadas (${selectedCount})`}
        </button>

        {hasAppliedChanges && onResetApplied && (
          <button
            type="button"
            onClick={onResetApplied}
            className="py-2 px-3 rounded-lg border text-xs text-muted hover:text-[var(--text-primary)] flex items-center gap-1.5"
            style={{ borderColor: 'var(--border-hairline)' }}
            title="Voltar as peças para o estado original recém-importado"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Desfazer IA
          </button>
        )}
      </div>

      {appliedLog.length > 0 && (
        <div
          className="pt-2 border-t text-[11px] text-emerald-300 space-y-0.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {appliedLog.map((line, i) => (
            <div key={i}>✓ {line}</div>
          ))}
        </div>
      )}
    </div>
  );
};
