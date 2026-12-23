import React, { useEffect, useRef, useState } from 'react';
import {
  Combine,
  Eye,
  EyeOff,
  Group,
  Layers,
  Lock,
  RotateCw,
  Scissors,
  Sparkles,
  Trash2,
  Ungroup,
  Unlock,
} from 'lucide-react';
import { CadPanel, CadTextElement, LayerRole } from '../types/cad';
import { BooleanOpType } from '../engine/cadToolsEngine';

interface ObjectsBooleansPanelProps {
  panels: CadPanel[];
  allPanels?: CadPanel[];
  activeSheetIndex?: number;
  onSelectSheet?: (sheetIndex: number) => void;
  patternTargetIds?: string[];
  textElements: CadTextElement[];
  selectedPanelIds: string[];
  selectedTextId: string | null;
  onSelectPanel: (panelId: string, additive: boolean) => void;
  onSelectText: (textId: string | null) => void;
  onToggleHidden: (panelId: string) => void;
  onToggleLocked: (panelId: string) => void;
  onChangePanelRole: (panelId: string, role: LayerRole) => void;
  onDeletePanel: (panelId: string) => void;
  onRotatePanel?: (panelId: string, deltaDeg: number) => void;
  onTogglePatternForPanel?: (panelId: string) => void;
  onSplitSelectedPanel?: () => void;
  canSplitSelected?: boolean;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  onBooleanOp: (op: BooleanOpType) => void;
}

export const ObjectsBooleansPanel: React.FC<ObjectsBooleansPanelProps> = ({
  panels,
  allPanels,
  activeSheetIndex = 0,
  onSelectSheet,
  patternTargetIds = [],
  textElements,
  selectedPanelIds,
  selectedTextId,
  onSelectPanel,
  onSelectText,
  onToggleHidden,
  onToggleLocked,
  onChangePanelRole,
  onDeletePanel,
  onRotatePanel,
  onTogglePatternForPanel,
  onSplitSelectedPanel,
  canSplitSelected = false,
  onGroupSelected,
  onUngroupSelected,
  onBooleanOp,
}) => {
  const [boolMenuOpen, setBoolMenuOpen] = useState(false);
  const [showAllSheets, setShowAllSheets] = useState(false);
  const boolRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!boolMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (boolRef.current && !boolRef.current.contains(e.target as Node)) {
        setBoolMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [boolMenuOpen]);

  const hasMultiSheet = Boolean(allPanels && allPanels.length > panels.length);
  const displayedPanels = hasMultiSheet && showAllSheets ? allPanels! : panels;

  const selSet = new Set(selectedPanelIds);
  const patternSet = new Set(patternTargetIds);
  const selectedPanels = (allPanels ?? panels).filter((p) => selSet.has(p.id));
  const hasGroupInSelection = selectedPanels.some((p) => Boolean(p.groupId));
  const canGroup = selectedPanels.length >= 2;
  const canBoolean = selectedPanels.length >= 2;

  const getPrimaryRole = (panel: CadPanel): LayerRole =>
    panel.paths[0]?.role ?? 'cut';

  const roleBadgeStyle = (role: LayerRole) => {
    if (role === 'cut') return 'bg-red-500/15 text-red-300 border-red-500/30';
    if (role === 'engrave') return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
  };

  return (
    <aside className="w-[260px] shrink-0 border-l border-hairline surface-panel flex flex-col min-h-0 select-none">
      {/* Header */}
      <div className="px-3 py-2 border-b border-hairline space-y-1.5">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="text-xs font-semibold">Objetos</span>
            <span className="text-[10px] font-mono text-muted">
              ({displayedPanels.length + textElements.length})
            </span>
          </div>
          <span className="text-[9px] text-muted" title="Use Shift+Clique para seleção múltipla">
            Shift+Clique = Multi
          </span>
        </div>

        {hasMultiSheet && (
          <div className="grid grid-cols-2 gap-1 text-[9.5px]">
            <button
              type="button"
              onClick={() => setShowAllSheets(false)}
              className={`px-1.5 py-0.5 rounded border transition-colors ${
                !showAllSheets
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                  : 'border-hairline text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Chapa {activeSheetIndex + 1} ({panels.length})
            </button>
            <button
              type="button"
              onClick={() => setShowAllSheets(true)}
              className={`px-1.5 py-0.5 rounded border transition-colors ${
                showAllSheets
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                  : 'border-hairline text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Todas ({allPanels!.length})
            </button>
          </div>
        )}
      </div>

      {/* Object List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {displayedPanels.length === 0 && textElements.length === 0 && (
          <div className="text-center text-[11px] text-muted py-8">
            Nenhum objeto nesta chapa.
          </div>
        )}

        {[...displayedPanels].reverse().map((panel, revIdx) => {
          const isSelected = selSet.has(panel.id);
          const hasPattern = patternSet.has(panel.id);
          const role = getPrimaryRole(panel);
          const partNum = displayedPanels.length - revIdx;
          const rotDeg = Math.round(panel.rotationDeg ?? 0) % 360;
          const sheetIdx = panel.sheetIndex ?? 0;

          return (
            <div
              key={panel.id}
              onClick={(e) => {
                if (hasMultiSheet && sheetIdx !== activeSheetIndex && onSelectSheet) {
                  onSelectSheet(sheetIdx);
                }
                onSelectPanel(panel.id, e.shiftKey || e.ctrlKey || e.metaKey);
              }}
              className={`group rounded-md border px-2 py-1.5 cursor-pointer transition-colors ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-hairline bg-[var(--bg-elevated)]/60 hover:border-white/20'
              } ${panel.hidden ? 'opacity-50' : ''}`}
            >
              <div className="flex items-start justify-between gap-1">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium truncate flex items-center gap-1">
                    <span className="text-[9px] font-mono text-muted shrink-0">#{partNum}</span>
                    {panel.groupId && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
                        title="Objeto agrupado"
                      />
                    )}
                    <span className="truncate">{panel.label}</span>
                  </div>
                  <div className="flex items-center flex-wrap gap-1 mt-0.5 text-[9px] font-mono text-muted">
                    <span>
                      {Math.round(panel.widthMm)}×{Math.round(panel.heightMm)}mm
                    </span>
                    {hasMultiSheet && showAllSheets && (
                      <span className="px-1 rounded bg-white/10 text-[var(--text-primary)]">
                        C{sheetIdx + 1}
                      </span>
                    )}
                    {rotDeg !== 0 && (
                      <span className="px-1 rounded bg-sky-500/15 text-sky-300">
                        {rotDeg}°
                      </span>
                    )}
                    {hasPattern && (
                      <span className="px-1 rounded bg-[var(--accent)]/20 text-[var(--accent)]">
                        Pattern
                      </span>
                    )}
                    {panel.processTag && (
                      <span className="text-[var(--accent)] truncate">{panel.processTag}</span>
                    )}
                  </div>
                </div>

                {/* Role select + delete */}
                <div
                  className="flex items-center gap-0.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <select
                    aria-label="Modo do objeto"
                    value={role}
                    onChange={(e) => onChangePanelRole(panel.id, e.target.value as LayerRole)}
                    className={`text-[9px] px-1 py-0.5 rounded border focus:outline-none cursor-pointer ${roleBadgeStyle(role)}`}
                  >
                    <option value="cut" className="bg-slate-900 text-white">Corte</option>
                    <option value="engrave" className="bg-slate-900 text-white">Grava</option>
                    <option value="score" className="bg-slate-900 text-white">Marca</option>
                  </select>
                </div>
              </div>

              {/* Compact per-piece timeline controls */}
              <div
                className="flex items-center justify-end gap-0.5 mt-1 pt-1 border-t border-white/5"
                onClick={(e) => e.stopPropagation()}
              >
                {onTogglePatternForPanel && (
                  <button
                    type="button"
                    disabled={Boolean(panel.locked)}
                    onClick={() => onTogglePatternForPanel(panel.id)}
                    className={`p-1 rounded hover:bg-white/10 disabled:opacity-35 transition-colors ${
                      hasPattern
                        ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'text-muted hover:text-[var(--text-primary)]'
                    }`}
                    title={hasPattern ? 'Remover Pattern desta peça' : 'Aplicar Pattern nesta peça'}
                  >
                    <Sparkles className="w-3 h-3" />
                  </button>
                )}

                {onRotatePanel && (
                  <button
                    type="button"
                    disabled={Boolean(panel.locked)}
                    onClick={() => onRotatePanel(panel.id, 90)}
                    className="p-1 rounded hover:bg-white/10 text-muted hover:text-[var(--text-primary)] disabled:opacity-35"
                    title="Girar peça +90°"
                  >
                    <RotateCw className="w-3 h-3" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleHidden(panel.id)}
                  className="p-1 rounded hover:bg-white/10 text-muted hover:text-[var(--text-primary)]"
                  title={panel.hidden ? 'Mostrar objeto' : 'Ocultar objeto'}
                >
                  {panel.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleLocked(panel.id)}
                  className={`p-1 rounded hover:bg-white/10 ${
                    panel.locked ? 'text-amber-400' : 'text-muted hover:text-[var(--text-primary)]'
                  }`}
                  title={panel.locked ? 'Desbloquear objeto' : 'Bloquear posição/edição'}
                >
                  {panel.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>

                <button
                  type="button"
                  onClick={() => onDeletePanel(panel.id)}
                  className="p-1 rounded hover:bg-red-500/20 text-muted hover:text-red-300 transition-colors"
                  title="Excluir objeto"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}

        {textElements.length > 0 && (
          <div className="pt-2 mt-2 border-t border-hairline space-y-1">
            <div className="text-[10px] uppercase tracking-wider text-muted font-semibold px-1">
              Textos ({textElements.length})
            </div>
            {textElements.map((txt) => (
              <div
                key={txt.id}
                onClick={() => onSelectText(txt.id)}
                className={`rounded-md border px-2 py-1.5 cursor-pointer text-[11px] flex items-center justify-between ${
                  selectedTextId === txt.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-hairline bg-[var(--bg-elevated)]/60 hover:border-white/20'
                }`}
              >
                <span className="truncate font-medium">T · {txt.text}</span>
                <span className="text-[9px] font-mono text-muted">
                  {Math.round(txt.widthMm)}mm
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Sticky Actions: Separar Peças + Agrupar / Desagrupar & Booleanos */}
      <div
        ref={boolRef}
        className="relative p-2 border-t border-hairline bg-[var(--bg-elevated)]/80 space-y-1.5"
      >
        {onSplitSelectedPanel && (
          <button
            type="button"
            disabled={!canSplitSelected}
            onClick={onSplitSelectedPanel}
            className="w-full px-2 py-1.5 rounded-md border border-hairline surface-panel hover:border-[var(--accent)] text-[11px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            title={
              canSplitSelected
                ? 'Identificar e separar os contornos desta peça em objetos individuais na lista'
                : 'Selecione um objeto com múltiplos contornos independentes para separar'
            }
          >
            <Scissors className="w-3.5 h-3.5 text-[var(--accent)]" />
            Separar Peças
          </button>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={!canGroup && !hasGroupInSelection}
            onClick={hasGroupInSelection ? onUngroupSelected : onGroupSelected}
            className="px-2 py-1.5 rounded-md border border-hairline surface-panel hover:border-[var(--accent)] text-[11px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            title={
              hasGroupInSelection
                ? 'Desagrupar objetos selecionados (Ctrl+Shift+G)'
                : 'Agrupar 2+ objetos selecionados (Ctrl+G)'
            }
          >
            {hasGroupInSelection ? (
              <>
                <Ungroup className="w-3.5 h-3.5 text-[var(--accent)]" />
                Desagrupar
              </>
            ) : (
              <>
                <Group className="w-3.5 h-3.5 text-[var(--accent)]" />
                Agrupar
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!canBoolean}
            onClick={() => setBoolMenuOpen((v) => !v)}
            className={`px-2 py-1.5 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed transition-colors ${
              boolMenuOpen
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-hairline surface-panel hover:border-[var(--accent)]'
            }`}
            title="Operações Booleanas (selecione 2 ou mais objetos com Shift+Clique)"
          >
            <Combine className="w-3.5 h-3.5 text-[var(--accent)]" />
            Booleanos
          </button>
        </div>

        {boolMenuOpen && canBoolean && (
          <div className="absolute right-2 bottom-20 w-56 rounded-lg border border-hairline surface-panel shadow-2xl p-1.5 space-y-0.5 z-50 text-xs">
            {(
              [
                { op: 'union' as const, label: 'União', desc: 'Funde as formas em um só contorno' },
                { op: 'subtract' as const, label: 'Subtrair', desc: 'Remove as peças de cima da primeira' },
                { op: 'intersect' as const, label: 'Cruzar', desc: 'Mantém apenas a área em comum' },
                { op: 'xor' as const, label: 'Subtrair na interseção', desc: 'Remove a área sobreposta (XOR)' },
                { op: 'merge' as const, label: 'Mesclar', desc: 'Combina caminhos em um único objeto' },
              ] as const
            ).map((item) => (
              <button
                key={item.op}
                type="button"
                onClick={() => {
                  onBooleanOp(item.op);
                  setBoolMenuOpen(false);
                }}
                className="w-full px-2.5 py-1.5 rounded hover:bg-white/5 text-left transition-colors"
              >
                <div className="font-medium text-[var(--text-primary)]">{item.label}</div>
                <div className="text-[10px] text-muted">{item.desc}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
