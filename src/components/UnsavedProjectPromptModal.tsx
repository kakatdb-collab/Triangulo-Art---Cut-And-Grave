import React, { useState } from 'react';
import { AlertTriangle, Cloud, Loader2, Save, Trash2, X } from 'lucide-react';

interface UnsavedProjectPromptModalProps {
  open: boolean;
  projectName: string;
  panelCount: number;
  sheetCount: number;
  targetDescription: string;
  isSignedIn: boolean;
  onSaveAndContinue: (alsoCloud: boolean) => Promise<void>;
  onDiscardAndContinue: () => void;
  onCancel: () => void;
}

export const UnsavedProjectPromptModal: React.FC<UnsavedProjectPromptModalProps> = ({
  open,
  projectName,
  panelCount,
  sheetCount,
  targetDescription,
  isSignedIn,
  onSaveAndContinue,
  onDiscardAndContinue,
  onCancel,
}) => {
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSave = async (alsoCloud: boolean) => {
    setSaving(true);
    try {
      await onSaveAndContinue(alsoCloud);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={saving ? undefined : onCancel}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-amber-500/40 surface-panel shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-hairline flex items-start justify-between gap-3 bg-amber-500/10">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/45 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base text-amber-100">
                Deseja salvar o projeto atual antes de continuar?
              </h2>
              <p className="text-xs text-muted mt-0.5">
                Você possui alterações não salvas que podem ser substituídas.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="p-1.5 rounded-lg border border-hairline text-muted hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          <div className="p-3.5 rounded-xl border border-hairline surface-elevated space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Projeto aberto neste computador:</span>
              <span className="font-semibold text-[var(--text-primary)] truncate max-w-[240px]">
                {projectName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-subtle">
              <span>Conteúdo atual</span>
              <span>
                {panelCount} peça{panelCount === 1 ? '' : 's'} · {sheetCount} chapa
                {sheetCount === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          <p className="text-xs text-muted leading-relaxed">{targetDescription}</p>

          {/* Actions */}
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(isSignedIn)}
              className="w-full py-2.5 px-4 rounded-xl btn-accent font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isSignedIn ? (
                <Cloud className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {isSignedIn
                ? 'Salvar (Local + Nuvem) e Continuar'
                : 'Salvar na Biblioteca Local e Continuar'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={onDiscardAndContinue}
                className="py-2 px-3 rounded-xl border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-200 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Continuar sem Salvar
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={onCancel}
                className="py-2 px-3 rounded-xl border border-hairline surface-elevated hover:border-[var(--accent)] text-muted hover:text-[var(--text-primary)] font-medium text-xs disabled:opacity-40 transition-colors"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
