import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Gauge,
  RefreshCw,
  Sliders,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  MachineProfile,
  MaterialPreset,
  PhotoDitheringAlgorithm,
  WoodPhotoPresetId,
} from '../types/cad';
import {
  DITHERING_LABELS,
  PhotoOptimizationAnalysis,
  WOOD_PHOTO_PRESETS,
} from '../engine/photoEngraveOptimizer';

export interface PhotoTuningValues {
  contrast: number;
  brightness: number;
  gamma: number;
  sharpen: number;
  threshold: number;
  invert: boolean;
  dithering: PhotoDitheringAlgorithm;
  scanlineDensity?: number;
  dotGainCompPct?: number;
  localDetailPct?: number;
  woodPresetId?: WoodPhotoPresetId;
}

interface PhotoEngraveAnalyzerCardProps {
  material: MaterialPreset;
  machine: MachineProfile;
  sourceDataUrl?: string;
  laserPreviewDataUrl?: string;
  materialPreviewDataUrl?: string;
  analysis: PhotoOptimizationAnalysis | null;
  afterBins32?: number[];
  values: PhotoTuningValues;
  optimizedForKey?: string;
  busy?: boolean;
  showScanlineDensity?: boolean;
  physicalHeightMm?: number;
  onChangeValues: (patch: Partial<PhotoTuningValues>) => void;
  onAutoOptimize: () => void;
  onApplyEngraveLayerParams?: (speedMmMin: number, powerPct: number, overscanMm?: number) => void;
}

export const PhotoEngraveAnalyzerCard: React.FC<PhotoEngraveAnalyzerCardProps> = ({
  material,
  machine,
  sourceDataUrl,
  laserPreviewDataUrl,
  materialPreviewDataUrl,
  analysis,
  afterBins32,
  values,
  optimizedForKey,
  busy = false,
  showScanlineDensity = false,
  physicalHeightMm,
  onChangeValues,
  onAutoOptimize,
  onApplyEngraveLayerParams,
}) => {
  const [previewTab, setPreviewTab] = useState<'material' | 'compare' | 'laser'>('material');
  const [compareSplitPct, setCompareSplitPct] = useState(50);
  const [showFineTune, setShowFineTune] = useState(false);
  const [appliedLayerNotice, setAppliedLayerNotice] = useState(false);

  const currentContextKey = `${material.id}|${machine.id}|${machine.laserPowerWatts}|${machine.spotSizeMm}`;
  const contextChanged = Boolean(optimizedForKey && optimizedForKey !== currentContextKey);

  const activeMaterialImg = materialPreviewDataUrl || laserPreviewDataUrl;
  const beforeBins = analysis?.stats.bins32 ?? [];
  const treatedBins = afterBins32 && afterBins32.length === 32 ? afterBins32 : beforeBins;

  const recommendedOverscanMm =
    material.category === 'mdf' || material.category === 'plywood' || material.category === 'leather'
      ? 2.5
      : 2.0;

  const handleApplyLayer = () => {
    if (!analysis || !onApplyEngraveLayerParams) return;
    onApplyEngraveLayerParams(
      analysis.recipe.recommendedSpeedMmMin,
      analysis.recipe.recommendedPowerPct,
      recommendedOverscanMm
    );
    setAppliedLayerNotice(true);
    window.setTimeout(() => setAppliedLayerNotice(false), 2400);
  };

  return (
    <div className="rounded-lg border border-hairline surface-panel p-2.5 space-y-2.5 text-xs">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-semibold text-[11px]">
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="truncate">Analisador Inteligente de Foto</span>
          </div>
          <div className="text-[10px] text-muted font-mono tabular-nums truncate mt-0.5">
            {material.name} · {machine.laserPowerWatts}W (foco {(machine.spotSizeMm || 0.08).toFixed(2)} mm)
          </div>
        </div>
        {analysis && (
          <div className="shrink-0 text-right">
            <div className="font-mono tabular-nums text-[11px] font-semibold text-emerald-400">
              {analysis.qualityScorePct}% nitidez
            </div>
            <div className="text-[9px] text-subtle font-mono tabular-nums">
              {analysis.recipe.recommendedDpi} DPI
            </div>
          </div>
        )}
      </div>

      {/* Material / Machine changed warning */}
      {contextChanged && (
        <div className="p-2 rounded-md border border-amber-500/45 bg-amber-500/10 flex items-center justify-between gap-2 text-[10px]">
          <span className="text-amber-200 leading-snug">
            Material ou laser alterado para <strong>{material.name}</strong> ({machine.laserPowerWatts}W).
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={onAutoOptimize}
            className="px-2 py-1 rounded bg-amber-500 text-slate-950 font-semibold shrink-0 flex items-center gap-1 hover:bg-amber-400"
          >
            <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
            Recalibrar
          </button>
        </div>
      )}

      {/* Preview Mode Switcher + Simulated Material Canvas */}
      {(activeMaterialImg || sourceDataUrl) && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md surface-elevated border border-hairline text-[10px]">
            <button
              type="button"
              onClick={() => setPreviewTab('material')}
              className={`py-1 px-1.5 rounded font-medium transition-colors truncate ${
                previewTab === 'material' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              No Material
            </button>
            <button
              type="button"
              disabled={!sourceDataUrl || !activeMaterialImg}
              onClick={() => setPreviewTab('compare')}
              className={`py-1 px-1.5 rounded font-medium transition-colors truncate disabled:opacity-40 ${
                previewTab === 'compare' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Antes / Depois
            </button>
            <button
              type="button"
              onClick={() => setPreviewTab('laser')}
              className={`py-1 px-1.5 rounded font-medium transition-colors truncate ${
                previewTab === 'laser' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Máscara Laser
            </button>
          </div>

          <div className="relative rounded-md border border-hairline bg-[#090d16] h-40 overflow-hidden flex items-center justify-center">
            {previewTab === 'material' && activeMaterialImg && (
              <img
                src={activeMaterialImg}
                alt={`Simulação de gravação em ${material.name}`}
                className="max-h-full max-w-full object-contain"
              />
            )}

            {previewTab === 'laser' && laserPreviewDataUrl && (
              <img
                src={laserPreviewDataUrl}
                alt="Máscara binária do feixe laser"
                className="max-h-full max-w-full object-contain bg-white"
              />
            )}

            {previewTab === 'compare' && sourceDataUrl && activeMaterialImg && (
              <div className="relative w-full h-full flex items-center justify-center select-none">
                <img
                  src={activeMaterialImg}
                  alt="Simulação no material"
                  className="max-h-full max-w-full object-contain"
                />
                <div
                  className="absolute inset-0 flex items-center justify-center overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - compareSplitPct}% 0 0)` }}
                >
                  <img
                    src={sourceDataUrl}
                    alt="Foto original"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-[var(--accent)] pointer-events-none"
                  style={{ left: `${compareSplitPct}%` }}
                />
                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-mono text-slate-200 pointer-events-none">
                  Original
                </span>
                <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-mono text-amber-300 pointer-events-none">
                  {material.name}
                </span>
                <input
                  type="range"
                  aria-label="Divisor comparativo Original vs Material"
                  min={5}
                  max={95}
                  value={compareSplitPct}
                  onChange={(e) => setCompareSplitPct(Number(e.target.value))}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Wood Engraving Quick Presets */}
      <div className="space-y-1">
        <span className="block text-[10px] text-subtle">Perfis de Gravação em Madeira</span>
        <div className="flex flex-wrap gap-1">
          {WOOD_PHOTO_PRESETS.map((preset) => {
            const active = (values.woodPresetId ?? 'auto-wood') === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                title={preset.description}
                onClick={() => {
                  if (preset.id === 'auto-wood') {
                    onAutoOptimize();
                  } else {
                    onChangeValues({
                      ...preset.patch,
                      woodPresetId: preset.id,
                    });
                  }
                }}
                className={`px-2 py-1 rounded border text-[10px] font-medium transition-colors disabled:opacity-50 ${
                  active
                    ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                    : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                {preset.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1-Click Auto Optimize CTA */}
      <button
        type="button"
        disabled={busy}
        onClick={onAutoOptimize}
        className="w-full py-1.5 px-2.5 rounded-md btn-accent font-semibold flex items-center justify-center gap-1.5 text-[11px] disabled:opacity-60"
      >
        <Wand2 className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
        {busy
          ? 'Analisando histograma...'
          : `Otimizar Contraste p/ ${material.name} (${machine.laserPowerWatts}W)`}
      </button>

      {/* Histogram & Physics Diagnosis */}
      {analysis && (
        <div className="space-y-2 pt-1.5 border-t border-hairline">
          {/* Compact SVG Histogram: Original (muted) vs Treated (accent) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-muted">Histograma de Luminância</span>
              <span className="font-mono tabular-nums text-subtle">
                Média {analysis.stats.mean.toFixed(0)} · σ {analysis.stats.stdDev.toFixed(0)} · Detalhe{' '}
                {analysis.stats.edgeDetailScore}%
              </span>
            </div>
            <div className="h-11 rounded border border-hairline bg-[#080c13] px-1 pt-1 flex items-end gap-[1px]">
              {treatedBins.map((val, idx) => {
                const origVal = beforeBins[idx] ?? 0;
                return (
                  <div key={idx} className="relative flex-1 h-full flex items-end">
                    <div
                      className="absolute bottom-0 inset-x-0 bg-slate-500/35 rounded-t-[1px]"
                      style={{ height: `${Math.max(4, Math.round(origVal * 100))}%` }}
                    />
                    <div
                      className="relative w-full bg-amber-400/80 rounded-t-[1px]"
                      style={{ height: `${Math.max(3, Math.round(val * 100))}%` }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Plain-Portuguese Diagnostic Reasons */}
          <ul className="space-y-1 text-[10px] text-muted leading-snug">
            {analysis.reasons.map((r, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <span className="text-[var(--accent)] font-bold">•</span>
                <span>{r}</span>
              </li>
            ))}
          </ul>

          {/* Recommended Laser Engraving Parameters */}
          <div className="p-2 rounded-md border border-hairline surface-elevated space-y-2">
            <div className="grid grid-cols-4 gap-1 text-center font-mono tabular-nums">
              <div className="p-1 rounded surface-panel border border-hairline">
                <div className="text-[9px] text-subtle font-sans">DPI</div>
                <div className="text-[11px] font-semibold text-sky-300">
                  {analysis.recipe.recommendedDpi}
                </div>
              </div>
              <div className="p-1 rounded surface-panel border border-hairline">
                <div className="text-[9px] text-subtle font-sans">Veloc.</div>
                <div className="text-[11px] font-semibold">
                  {analysis.recipe.recommendedSpeedMmMin}
                </div>
              </div>
              <div className="p-1 rounded surface-panel border border-hairline">
                <div className="text-[9px] text-subtle font-sans">Potência</div>
                <div className="text-[11px] font-semibold text-amber-300">
                  {analysis.recipe.recommendedPowerPct}%
                </div>
              </div>
              <div className="p-1 rounded surface-panel border border-hairline">
                <div className="text-[9px] text-subtle font-sans">Overscan</div>
                <div className="text-[11px] font-semibold text-emerald-300">
                  {recommendedOverscanMm.toFixed(1)}mm
                </div>
              </div>
            </div>

            {onApplyEngraveLayerParams && (
              <button
                type="button"
                onClick={handleApplyLayer}
                className={`w-full py-1.5 px-2 rounded border text-[10px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  appliedLayerNotice
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-hairline surface-panel hover:border-[var(--accent)] text-[var(--text-primary)]'
                }`}
              >
                {appliedLayerNotice ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Vel/Potência + Overscan aplicados na Gravação!
                  </>
                ) : (
                  <>
                    <Gauge className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Aplicar Vel, Potência e Overscan na Gravação
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Collapsible Manual Fine-Tuning */}
      <div className="pt-1 border-t border-hairline">
        <button
          type="button"
          onClick={() => setShowFineTune((v) => !v)}
          className="w-full py-1 flex items-center justify-between text-[11px] font-medium text-muted hover:text-[var(--text-primary)]"
        >
          <span className="flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5" />
            Ajuste Fino Manual (Retícula, Gama, Nitidez)
          </span>
          {showFineTune ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {showFineTune && (
          <div className="pt-2 space-y-2.5">
            {/* Dithering Algorithm */}
            <div>
              <span className="block text-[10px] text-subtle mb-1">Algoritmo de Retícula (Dithering)</span>
              <select
                value={values.dithering}
                onChange={(e) =>
                  onChangeValues({ dithering: e.target.value as PhotoDitheringAlgorithm })
                }
                className="w-full px-2 py-1.5 rounded border border-hairline surface-elevated text-[11px]"
              >
                {(Object.keys(DITHERING_LABELS) as PhotoDitheringAlgorithm[]).map((key) => (
                  <option key={key} value={key}>
                    {DITHERING_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>

            {/* Contrast */}
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted">Contraste</span>
                <span className="font-mono tabular-nums text-subtle">
                  {values.contrast >= 0 ? `+${values.contrast}` : values.contrast}%
                </span>
              </div>
              <input
                type="range"
                min={-60}
                max={80}
                step={2}
                value={values.contrast}
                onChange={(e) => onChangeValues({ contrast: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            {/* Brightness */}
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted">Brilho</span>
                <span className="font-mono tabular-nums text-subtle">
                  {values.brightness >= 0 ? `+${values.brightness}` : values.brightness}
                </span>
              </div>
              <input
                type="range"
                min={-60}
                max={60}
                step={2}
                value={values.brightness}
                onChange={(e) => onChangeValues({ brightness: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            {/* Gamma */}
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted">Gama (Meios-Tons)</span>
                <span className="font-mono tabular-nums text-subtle">{values.gamma.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.2}
                step={0.05}
                value={values.gamma}
                onChange={(e) => onChangeValues({ gamma: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            {/* Unsharp Mask Sharpening */}
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted">Nitidez de Bordas (Unsharp)</span>
                <span className="font-mono tabular-nums text-subtle">{values.sharpen}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={values.sharpen}
                onChange={(e) => onChangeValues({ sharpen: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            {/* Threshold */}
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted">Limiar (Threshold)</span>
                <span className="font-mono tabular-nums text-subtle">{values.threshold}</span>
              </div>
              <input
                type="range"
                min={55}
                max={210}
                step={5}
                value={values.threshold}
                onChange={(e) => onChangeValues({ threshold: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </div>

            {/* Optional Scanline Density */}
            {showScanlineDensity && values.scanlineDensity !== undefined && (() => {
              const density = Math.max(40, values.scanlineDensity);
              const intervalMm = physicalHeightMm && physicalHeightMm > 0 ? physicalHeightMm / density : null;
              const lpi = intervalMm && intervalMm > 0.01 ? Math.round(25.4 / intervalMm) : null;
              return (
                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-muted">Densidade de Varredura</span>
                    <span className="font-mono tabular-nums text-subtle">
                      {density} linhas
                      {intervalMm !== null && lpi !== null
                        ? ` · ${intervalMm.toFixed(2)} mm/linha (${lpi} LPI)`
                        : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={220}
                    step={5}
                    value={Math.min(220, Math.max(50, density))}
                    onChange={(e) => onChangeValues({ scanlineDensity: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              );
            })()}

            {/* Anti-Charring / Thermal Dot-Gain Compensation */}
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted">Anti-Carbonização / Ganho Térmico</span>
                <span className="font-mono tabular-nums text-subtle">
                  {values.dotGainCompPct ?? 0}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                step={2}
                value={values.dotGainCompPct ?? 0}
                onChange={(e) => onChangeValues({ dotGainCompPct: Number(e.target.value) })}
                className="w-full accent-amber-400"
              />
            </div>

            {/* Local Micro-Contrast Detail */}
            <div className="space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-muted">Realce de Detalhes Locais</span>
                <span className="font-mono tabular-nums text-subtle">
                  {values.localDetailPct ?? 0}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                step={2}
                value={values.localDetailPct ?? 0}
                onChange={(e) => onChangeValues({ localDetailPct: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </div>

            {/* Invert toggle */}
            <label className="flex items-center gap-2 text-[11px] cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={values.invert}
                onChange={(e) => onChangeValues({ invert: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              <span>Inverter claro/escuro (ideal p/ acrílico preto e metal)</span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
