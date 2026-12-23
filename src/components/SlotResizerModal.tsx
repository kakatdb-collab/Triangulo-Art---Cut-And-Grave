import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Ruler, X } from 'lucide-react';
import { CadPanel } from '../types/cad';
import { resizeProjectThickness } from '../engine/slotTabResizer';

export type SlotResizeResult = ReturnType<typeof resizeProjectThickness>;

interface SlotResizerModalProps {
  open: boolean;
  onClose: () => void;
  panels: CadPanel[];
  currentMaterialThicknessMm: number;
  onApplyResize: (result: SlotResizeResult, targetThicknessMm: number) => void;
}

const THICKNESS_PRESETS = [2.8, 3.0, 4.0, 5.0, 6.0];

export const SlotResizerModal: React.FC<SlotResizerModalProps> = ({
  open,
  onClose,
  panels,
  currentMaterialThicknessMm,
  onApplyResize,
}) => {
  const [sourceThicknessMm, setSourceThicknessMm] = useState(currentMaterialThicknessMm || 3.0);
  const [targetThicknessMm, setTargetThicknessMm] = useState(
    currentMaterialThicknessMm >= 5 ? 3.0 : 6.0
  );
  const [clearanceMm, setClearanceMm] = useState(0.1);
  const [resizeInternalSlots, setResizeInternalSlots] = useState(true);
  const [resizeOuterTabs, setResizeOuterTabs] = useState(true);

  React.useEffect(() => {
    if (open) {
      setSourceThicknessMm(currentMaterialThicknessMm || 3.0);
    }
  }, [open, currentMaterialThicknessMm]);

  const preview = useMemo(() => {
    if (!open || panels.length === 0) return null;
    return resizeProjectThickness(panels, {
      sourceThicknessMm,
      targetThicknessMm,
      clearanceMm,
      resizeInternalSlots,
      resizeOuterTabs,
    });
  }, [
    open,
    panels,
    sourceThicknessMm,
    targetThicknessMm,
    clearanceMm,
    resizeInternalSlots,
    resizeOuterTabs,
  ]);

  if (!open) return null;

  const handleApply = () => {
    if (!preview) return;
    onApplyResize(preview, targetThicknessMm);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-edge bg-panel text-ink shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-edge bg-surface px-4 py-3">
          <div className="flex items-center gap-2">
            <Ruler className="h-4 w-4 text-sky-400" />
            <div>
              <h2 className="text-sm font-semibold">Redimensionador de Encaixes & Abas (mm)</h2>
              <p className="text-[11px] text-subtle">
                Adapta furos, rasgos e abas externas p/ nova espessura sem deformar a peça
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-subtle hover:bg-panel hover:text-ink"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <label className="flex flex-col gap-1 text-[11px] text-subtle">
              Espessura Original (mm)
              <input
                type="number"
                min={1}
                max={20}
                step={0.1}
                value={sourceThicknessMm}
                onChange={(e) => setSourceThicknessMm(Number(e.target.value) || 3)}
                className="rounded-md border border-edge bg-surface px-2.5 py-1.5 text-sm font-mono text-ink"
              />
            </label>
            <ArrowRight className="mb-2 h-4 w-4 text-subtle" />
            <label className="flex flex-col gap-1 text-[11px] text-subtle">
              Espessura Nova (mm)
              <input
                type="number"
                min={1}
                max={20}
                step={0.1}
                value={targetThicknessMm}
                onChange={(e) => setTargetThicknessMm(Number(e.target.value) || 3)}
                className="rounded-md border border-edge bg-surface px-2.5 py-1.5 text-sm font-mono text-ink"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-wide text-subtle mr-1">Atalhos:</span>
            {THICKNESS_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setTargetThicknessMm(preset)}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-mono ${
                  Math.abs(targetThicknessMm - preset) < 0.05
                    ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                    : 'border-edge bg-surface text-subtle hover:text-ink'
                }`}
              >
                {preset.toFixed(1)}mm
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-edge bg-surface/60 p-3">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={resizeInternalSlots}
                onChange={(e) => setResizeInternalSlots(e.target.checked)}
                className="accent-sky-500"
              />
              Furos / rasgos internos
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={resizeOuterTabs}
                onChange={(e) => setResizeOuterTabs(e.target.checked)}
                className="accent-sky-500"
              />
              Abas & dentes externos
            </label>
            <label className="sm:col-span-2 flex items-center justify-between pt-1 text-[11px] text-subtle">
              <span>Folga positiva garantida (Regra de Ouro ≥ espessura)</span>
              <input
                type="number"
                min={0.05}
                max={0.45}
                step={0.05}
                value={clearanceMm}
                onChange={(e) => setClearanceMm(Math.max(0.05, Number(e.target.value) || 0.1))}
                className="w-20 rounded border border-edge bg-panel px-2 py-0.5 text-right font-mono text-ink"
              />
            </label>
          </div>

          {preview && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Prévia de Recálculo
              </div>
              <p className="text-ink/90">{preview.summary}</p>
              <div className="flex gap-4 pt-1 font-mono text-[11px] text-subtle">
                <span>Furos/Rasgos: {preview.slotsResized}</span>
                <span>Abas Externas: {preview.tabsResized}</span>
                <span>Largura alvo: {preview.targetSlotMm.toFixed(2)}mm</span>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-edge bg-surface px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-edge px-3 py-1.5 text-xs hover:bg-panel"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={!preview || (preview.slotsResized === 0 && preview.tabsResized === 0)}
            className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
          >
            Aplicar Recálculo de Encaixes
          </button>
        </div>
      </div>
    </div>
  );
};
