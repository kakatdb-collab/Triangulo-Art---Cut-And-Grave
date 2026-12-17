import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Play, RotateCcw, Search, Trash2, X } from 'lucide-react';
import {
  DEFAULT_SHORTCUTS,
  formatComboForDisplay,
  getDefaultShortcutMap,
  keyboardEventToCombo,
  normalizeStoredCombo,
  SHORTCUT_CATEGORY_LABELS,
  ShortcutActionId,
  ShortcutCategory,
  ShortcutMap,
} from '../engine/shortcuts';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
  shortcutMap: ShortcutMap;
  onUpdateShortcutMap: (next: ShortcutMap) => void;
  onExecuteAction: (actionId: ShortcutActionId) => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  open,
  onClose,
  shortcutMap,
  onUpdateShortcutMap,
  onExecuteAction,
}) => {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<ShortcutCategory | 'all'>('all');
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setRecordingId(null);
      setConflictNotice(null);
      setSearch('');
    }
  }, [open]);

  // Capture live keystroke combination while recording a shortcut
  useEffect(() => {
    if (!open || !recordingId) return;

    const handleCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setRecordingId(null);
        setConflictNotice(null);
        return;
      }

      const combo = keyboardEventToCombo(e);
      if (!combo) return;

      const normNew = normalizeStoredCombo(combo);
      const nextMap: ShortcutMap = { ...shortcutMap };

      // Check if another action already uses this exact combo
      const conflictingDef = DEFAULT_SHORTCUTS.find(
        (d) => d.id !== recordingId && normalizeStoredCombo(nextMap[d.id] || '') === normNew
      );

      if (conflictingDef) {
        // Reassign cleanly: clear previous holder so there are never silent duplicate triggers
        nextMap[conflictingDef.id] = '';
        setConflictNotice(
          `"${formatComboForDisplay(normNew)}" foi movido de "${conflictingDef.label}" para o novo comando.`
        );
      } else {
        setConflictNotice(null);
      }

      nextMap[recordingId] = normNew;
      onUpdateShortcutMap(nextMap);
      setRecordingId(null);
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [open, recordingId, shortcutMap, onUpdateShortcutMap]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return DEFAULT_SHORTCUTS.filter((def) => {
      if (activeCategory !== 'all' && def.category !== activeCategory) return false;
      if (!q) return true;
      return (
        def.label.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        (shortcutMap[def.id] || '').toLowerCase().includes(q)
      );
    });
  }, [search, activeCategory, shortcutMap]);

  if (!open) return null;

  const handleResetSingle = (id: ShortcutActionId) => {
    const def = DEFAULT_SHORTCUTS.find((d) => d.id === id);
    if (!def) return;
    const normDefault = normalizeStoredCombo(def.defaultCombo);
    const nextMap: ShortcutMap = { ...shortcutMap };
    for (const other of DEFAULT_SHORTCUTS) {
      if (other.id !== id && normalizeStoredCombo(nextMap[other.id] || '') === normDefault) {
        nextMap[other.id] = '';
      }
    }
    nextMap[id] = def.defaultCombo;
    onUpdateShortcutMap(nextMap);
    setConflictNotice(null);
  };

  const handleClearSingle = (id: ShortcutActionId) => {
    onUpdateShortcutMap({ ...shortcutMap, [id]: '' });
    setConflictNotice(null);
  };

  const handleResetAll = () => {
    onUpdateShortcutMap(getDefaultShortcutMap());
    setRecordingId(null);
    setConflictNotice('Todos os atalhos foram restaurados para o padrão de fábrica.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !recordingId) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[86vh] rounded-xl border border-hairline surface-panel shadow-2xl flex flex-col overflow-hidden text-xs">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <Keyboard className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">
                Painel de Comandos &amp; Atalhos de Teclado
              </h2>
              <p className="text-[11px] text-muted">
                Clique em qualquer atalho para gravar uma nova tecla ou clique em Executar para acionar imediatamente.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetAll}
              className="px-2.5 py-1.5 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors"
              title="Restaurar todos os atalhos para o padrão"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar Padrões
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-muted hover:text-[var(--text-primary)] hover:bg-white/5"
              title="Fechar (ESC)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Category Tabs */}
        <div className="px-5 py-3 border-b border-hairline surface-elevated flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar comando ou atalho (ex: desfazer, zoom, tampa, Ctrl+Z)..."
              className="w-full pl-8 pr-3 py-1.5 rounded-md border border-hairline surface-panel text-xs focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                activeCategory === 'all'
                  ? 'btn-accent'
                  : 'border border-hairline text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Todos ({DEFAULT_SHORTCUTS.length})
            </button>
            {(Object.keys(SHORTCUT_CATEGORY_LABELS) as ShortcutCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  activeCategory === cat
                    ? 'btn-accent'
                    : 'border border-hairline text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                {SHORTCUT_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        </div>

        {/* Recording / Conflict Banner */}
        {(recordingId || conflictNotice) && (
          <div
            className={`px-5 py-2 border-b border-hairline text-[11px] flex items-center justify-between ${
              recordingId
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                : 'bg-amber-500/10 text-amber-300'
            }`}
          >
            <span>
              {recordingId
                ? `Gravando atalho para "${DEFAULT_SHORTCUTS.find((d) => d.id === recordingId)?.label}": pressione a tecla ou combinação desejada (ESC cancela).`
                : conflictNotice}
            </span>
            {recordingId && (
              <button
                type="button"
                onClick={() => setRecordingId(null)}
                className="px-2 py-0.5 rounded border border-current text-[10px]"
              >
                Cancelar
              </button>
            )}
          </div>
        )}

        {/* Commands List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-muted">
              Nenhum comando encontrado para &ldquo;{search}&rdquo;.
            </div>
          ) : (
            filtered.map((def) => {
              const currentCombo = shortcutMap[def.id] || '';
              const isRecording = recordingId === def.id;
              const isCustomized = normalizeStoredCombo(currentCombo) !== normalizeStoredCombo(def.defaultCombo);

              return (
                <div
                  key={def.id}
                  className={`px-5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                    isRecording ? 'bg-[var(--accent-soft)]/50' : 'hover:bg-white/[0.02]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[var(--text-primary)]">{def.label}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded surface-elevated text-subtle">
                        {SHORTCUT_CATEGORY_LABELS[def.category]}
                      </span>
                      {isCustomized && (
                        <span className="text-[10px] text-[var(--accent)] font-medium">Personalizado</span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted truncate mt-0.5">{def.description}</p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Clickable Keybinding Recorder Pill */}
                    <button
                      type="button"
                      onClick={() => {
                        setConflictNotice(null);
                        setRecordingId(isRecording ? null : def.id);
                      }}
                      className={`min-w-[118px] px-2.5 py-1 rounded-md border font-mono text-[11px] text-center transition-colors ${
                        isRecording
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white font-semibold'
                          : currentCombo
                          ? 'border-hairline surface-elevated text-[var(--text-primary)] hover:border-[var(--accent)]'
                          : 'border-dashed border-hairline text-subtle hover:border-[var(--accent)]'
                      }`}
                      title="Clique e pressione uma tecla/combinação para alterar este atalho"
                    >
                      {isRecording ? 'Pressione...' : formatComboForDisplay(currentCombo)}
                    </button>

                    {isCustomized && (
                      <button
                        type="button"
                        onClick={() => handleResetSingle(def.id)}
                        className="p-1.5 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)]"
                        title={`Restaurar padrão (${formatComboForDisplay(def.defaultCombo)})`}
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}

                    {currentCombo && (
                      <button
                        type="button"
                        onClick={() => handleClearSingle(def.id)}
                        className="p-1.5 rounded-md border border-hairline text-muted hover:text-red-400"
                        title="Remover atalho"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onExecuteAction(def.id);
                      }}
                      className="px-2 py-1 rounded-md border border-hairline text-muted hover:text-[var(--accent)] hover:border-[var(--accent)] flex items-center gap-1 transition-colors"
                      title="Executar este comando agora"
                    >
                      <Play className="w-3 h-3" />
                      Usar
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-5 py-2.5 border-t border-hairline surface-elevated flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              <strong className="text-[var(--text-primary)] font-mono">Setas</strong>: mover peça/texto 1 mm (
              <strong className="text-[var(--text-primary)] font-mono">Shift+Setas</strong>: 5 mm)
            </span>
            <span>
              <strong className="text-[var(--text-primary)] font-mono">Espaço + Arrastar</strong>: Pan temporário no 2D
            </span>
          </div>
          <span className="text-subtle">Salvo automaticamente no navegador</span>
        </div>
      </div>
    </div>
  );
};
