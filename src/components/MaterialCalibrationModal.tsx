import React, { useMemo, useState } from 'react';
import { Grid3X3, Sliders, X } from 'lucide-react';
import { CadPanel, LayerRole, MaterialPreset } from '../types/cad';
import {
  DEFAULT_CALIBRATION_MATRIX_CONFIG,
  generateMaterialCalibrationMatrixPanel,
  MaterialCalibrationMatrixConfig,
} from '../engine/materialCalibration';

interface MaterialCalibrationModalProps {
  open: boolean;
  onClose: () => void;
  activeMaterial: MaterialPreset;
  materials: MaterialPreset[];
  activeSheetIndex: number;
  defaultX: number;
  defaultY: number;
  onGenerateMatrix: (panel: CadPanel) => void;
}

export const MaterialCalibrationModal: React.FC<MaterialCalibrationModalProps> = ({
  open,
  onClose,
  activeMaterial,
  materials,
  activeSheetIndex,
  defaultX,
  defaultY,
  onGenerateMatrix,
}) => {
  const [cfg, setCfg] = useState<MaterialCalibrationMatrixConfig>(() => ({
    ...DEFAULT_CALIBRATION_MATRIX_CONFIG,
    materialName: activeMaterial.name,
  }));
  const [showLabelParams, setShowLabelParams] = useState(false);

  const estimatedSize = useMemo(() => {
    const leftM = cfg.includeLabels ? 20 : 6;
    const topM = cfg.includeLabels ? 18 : 6;
    const w = leftM + cfg.cols * cfg.cellSizeMm + (cfg.cols - 1) * cfg.cellGapMm + 6;
    const h = topM + cfg.rows * cfg.cellSizeMm + (cfg.rows - 1) * cfg.cellGapMm + 6;
    return { w: Math.round(w), h: Math.round(h) };
  }, [cfg]);

  if (!open) return null;

  const handleConfirm = () => {
    const panel = generateMaterialCalibrationMatrixPanel(cfg, defaultX, defaultY, activeSheetIndex);
    onGenerateMatrix(panel);
    onClose();
  };

  const colCount = Math.max(2, Math.min(12, cfg.cols));
  const rowCount = Math.max(2, Math.min(12, cfg.rows));
  const colPowers: number[] = Array.from({ length: colCount }, (_, i) =>
    Math.round(cfg.powerMinPct + (i / (colCount - 1)) * (cfg.powerMaxPct - cfg.powerMinPct))
  );
  const rowSpeeds: number[] = Array.from({ length: rowCount }, (_, i) =>
    Math.round(cfg.speedMinMmS + (i / (rowCount - 1)) * (cfg.speedMaxMmS - cfg.speedMinMmS))
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl rounded-xl border border-hairline surface-panel shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Grid3X3 className="w-4 h-4 text-[var(--accent)]" />
            <div>
              <h2 className="text-sm font-semibold">Calibração de materiais</h2>
              <p className="text-[11px] text-muted">
                Crie uma matriz real de Potência (%) × Velocidade (mm/s) com G-Code individual por célula
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/10 text-muted hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-[1.2fr_0.9fr] gap-5">
          {/* Left Form Controls */}
          <div className="space-y-4 text-xs">
            {/* Process Mode & Material */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-muted mb-1">Modo de processo</label>
                <select
                  value={cfg.processMode}
                  onChange={(e) => {
                    const nextRole = e.target.value as LayerRole;
                    setCfg((prev) => ({
                      ...prev,
                      processMode: nextRole,
                      speedMinMmS: nextRole === 'cut' ? 4 : 40,
                      speedMaxMmS: nextRole === 'cut' ? 30 : 300,
                      powerMinPct: nextRole === 'cut' ? 50 : 10,
                      powerMaxPct: 100,
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-hairline bg-[var(--bg-elevated)] focus:outline-none focus:border-[var(--accent)]"
                >
                  <option value="engrave">Gravação a laser</option>
                  <option value="cut">Corte a laser</option>
                  <option value="score">Marcação / Linha de laser</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-muted mb-1">Tipo de material</label>
                <select
                  value={cfg.materialName}
                  onChange={(e) => setCfg((prev) => ({ ...prev, materialName: e.target.value }))}
                  className="w-full px-2.5 py-1.5 rounded border border-hairline bg-[var(--bg-elevated)] focus:outline-none focus:border-[var(--accent)]"
                >
                  {materials.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                  <option value="Personalizado">Personalizado</option>
                </select>
              </div>
            </div>

            {/* Matrix Config: Eixo X & Eixo Y */}
            <div className="rounded-lg border border-hairline bg-[var(--bg-elevated)] p-3.5 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                Configuração da matriz
              </div>
              <div className="grid grid-cols-2 gap-4">
                {/* Eixo X */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-[var(--accent)]">
                    Eixo X · Potência (%)
                  </div>
                  <div className="grid grid-cols-2 items-center gap-1.5">
                    <span className="text-muted">Quantidade</span>
                    <input
                      type="number"
                      min={2}
                      max={12}
                      value={cfg.cols}
                      onChange={(e) =>
                        setCfg((p) => ({
                          ...p,
                          cols: Math.max(2, Math.min(12, Number(e.target.value) || 6)),
                        }))
                      }
                      className="px-2 py-1 rounded border border-hairline bg-[var(--bg-surface)] font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 items-center gap-1.5">
                    <span className="text-muted">Mín (%)</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={cfg.powerMinPct}
                      onChange={(e) =>
                        setCfg((p) => ({ ...p, powerMinPct: Number(e.target.value) || 10 }))
                      }
                      className="px-2 py-1 rounded border border-hairline bg-[var(--bg-surface)] font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 items-center gap-1.5">
                    <span className="text-muted">Máx (%)</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={cfg.powerMaxPct}
                      onChange={(e) =>
                        setCfg((p) => ({ ...p, powerMaxPct: Number(e.target.value) || 100 }))
                      }
                      className="px-2 py-1 rounded border border-hairline bg-[var(--bg-surface)] font-mono"
                    />
                  </div>
                </div>

                {/* Eixo Y */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-cyan-400">
                    Eixo Y · Velocidade (mm/s)
                  </div>
                  <div className="grid grid-cols-2 items-center gap-1.5">
                    <span className="text-muted">Quantidade</span>
                    <input
                      type="number"
                      min={2}
                      max={12}
                      value={cfg.rows}
                      onChange={(e) =>
                        setCfg((p) => ({
                          ...p,
                          rows: Math.max(2, Math.min(12, Number(e.target.value) || 6)),
                        }))
                      }
                      className="px-2 py-1 rounded border border-hairline bg-[var(--bg-surface)] font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 items-center gap-1.5">
                    <span className="text-muted">Mín (mm/s)</span>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={cfg.speedMinMmS}
                      onChange={(e) =>
                        setCfg((p) => ({ ...p, speedMinMmS: Number(e.target.value) || 10 }))
                      }
                      className="px-2 py-1 rounded border border-hairline bg-[var(--bg-surface)] font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 items-center gap-1.5">
                    <span className="text-muted">Máx (mm/s)</span>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={cfg.speedMaxMmS}
                      onChange={(e) =>
                        setCfg((p) => ({ ...p, speedMaxMmS: Number(e.target.value) || 300 }))
                      }
                      className="px-2 py-1 rounded border border-hairline bg-[var(--bg-surface)] font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Other Parameters */}
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] text-muted mb-1">Passos</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={cfg.passes}
                  onChange={(e) =>
                    setCfg((p) => ({ ...p, passes: Math.max(1, Number(e.target.value) || 1) }))
                  }
                  className="w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-muted mb-1">Célula (mm)</label>
                <input
                  type="number"
                  min={5}
                  max={25}
                  value={cfg.cellSizeMm}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      cellSizeMm: Math.max(5, Math.min(25, Number(e.target.value) || 10)),
                    }))
                  }
                  className="w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-muted mb-1">Espaço (mm)</label>
                <input
                  type="number"
                  min={1.5}
                  max={10}
                  step={0.5}
                  value={cfg.cellGapMm}
                  onChange={(e) =>
                    setCfg((p) => ({
                      ...p,
                      cellGapMm: Math.max(1.5, Math.min(10, Number(e.target.value) || 3)),
                    }))
                  }
                  className="w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.includeLabels}
                    onChange={(e) => setCfg((p) => ({ ...p, includeLabels: e.target.checked }))}
                    className="accent-[var(--accent)]"
                  />
                  Gravar rótulos
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.includeOuterCut}
                    onChange={(e) => setCfg((p) => ({ ...p, includeOuterCut: e.target.checked }))}
                    className="accent-[var(--accent)]"
                  />
                  Cortar borda externa
                </label>
              </div>
              <button
                type="button"
                onClick={() => setShowLabelParams((v) => !v)}
                className="text-[11px] text-[var(--accent)] hover:underline inline-flex items-center gap-1"
              >
                <Sliders className="w-3 h-3" />
                Parâmetros dos rótulos
              </button>
            </div>

            {showLabelParams && (
              <div className="grid grid-cols-2 gap-3 p-2.5 rounded border border-hairline bg-[var(--bg-elevated)]">
                <div>
                  <label className="block text-[10px] text-muted mb-1">Potência rótulos (%)</label>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={cfg.labelPowerPct}
                    onChange={(e) =>
                      setCfg((p) => ({ ...p, labelPowerPct: Number(e.target.value) || 35 }))
                    }
                    className="w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-surface)] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-muted mb-1">
                    Velocidade rótulos (mm/s)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={500}
                    value={cfg.labelSpeedMmS}
                    onChange={(e) =>
                      setCfg((p) => ({ ...p, labelSpeedMmS: Number(e.target.value) || 120 }))
                    }
                    className="w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-surface)] font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right Live Matrix Preview */}
          <div className="rounded-lg border border-hairline bg-[var(--bg-elevated)] p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[11px] mb-2">
              <span className="font-semibold text-muted uppercase tracking-wider">
                Prévia da matriz
              </span>
              <span className="font-mono text-[var(--accent)]">
                {estimatedSize.w} × {estimatedSize.h} mm
              </span>
            </div>

            <div className="flex-1 flex items-center justify-center p-2 bg-[#11151d] rounded border border-hairline overflow-hidden">
              <div className="space-y-1">
                {cfg.includeLabels && (
                  <div
                    className="grid gap-1 pl-8"
                    style={{ gridTemplateColumns: `repeat(${colPowers.length}, minmax(0, 1fr))` }}
                  >
                    {colPowers.map((p, idx) => (
                      <div
                        key={idx}
                        className="text-[8px] font-mono text-amber-300 text-center leading-none"
                      >
                        {p}%
                      </div>
                    ))}
                  </div>
                )}
                {rowSpeeds.map((spd, rIdx) => (
                  <div key={rIdx} className="flex items-center gap-1">
                    {cfg.includeLabels && (
                      <div className="w-7 text-right text-[8px] font-mono text-cyan-300 pr-1">
                        {spd}
                      </div>
                    )}
                    <div
                      className="grid gap-1"
                      style={{
                        gridTemplateColumns: `repeat(${colPowers.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {colPowers.map((pwr, cIdx) => {
                        const energy =
                          (pwr / Math.max(1, cfg.powerMaxPct)) *
                          (cfg.speedMinMmS / Math.max(1, spd));
                        const alpha = Math.max(0.16, Math.min(0.95, 0.2 + energy * 0.75));
                        const bg =
                          cfg.processMode === 'cut'
                            ? `rgba(239, 68, 68, ${alpha.toFixed(2)})`
                            : cfg.processMode === 'score'
                            ? `rgba(56, 189, 248, ${alpha.toFixed(2)})`
                            : `rgba(245, 158, 11, ${alpha.toFixed(2)})`;
                        return (
                          <div
                            key={cIdx}
                            title={`Potência ${pwr}% · Velocidade ${spd} mm/s`}
                            className="w-5 h-5 rounded-[2px] border border-white/20"
                            style={{ backgroundColor: bg }}
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-[10px] text-muted mt-2 leading-relaxed">
              Total de <strong className="text-[var(--text-primary)]">{cfg.cols * cfg.rows}</strong>{' '}
              células de teste. Ao exportar ou enviar G-Code, cada quadrado aplica automaticamente
              sua potência (<code className="font-mono">S</code>) e velocidade (
              <code className="font-mono">F</code>) exatas.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-hairline flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md border border-hairline text-xs text-muted hover:text-[var(--text-primary)]"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-4 py-1.5 rounded-md bg-[var(--accent)] text-slate-950 font-semibold text-xs hover:brightness-110 transition-all"
          >
            Criar matriz na chapa
          </button>
        </div>
      </div>
    </div>
  );
};
