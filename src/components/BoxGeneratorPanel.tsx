import React, { useState } from 'react';
import { Box, Grid, Ruler, Sliders } from 'lucide-react';
import {
  CalibrationSpec,
  FitMode,
  LidType,
  MachineProfile,
  MaterialPreset,
  ParametricBoxSpec,
} from '../types/cad';
import { getClearanceOffset } from '../engine/boxGenerator';

interface BoxGeneratorPanelProps {
  spec: ParametricBoxSpec;
  material: MaterialPreset;
  machine: MachineProfile;
  onChangeSpec: (next: ParametricBoxSpec) => void;
  onGenerateCalibration: (spec: CalibrationSpec) => void;
}

export const BoxGeneratorPanel: React.FC<BoxGeneratorPanelProps> = ({
  spec,
  material,
  machine,
  onChangeSpec,
  onGenerateCalibration,
}) => {
  const [subMode, setSubMode] = useState<'box' | 'calibration'>('box');
  const [calSpec, setCalSpec] = useState<CalibrationSpec>({
    kind: 'kerf-comb',
    kerfStartMm: 0.06,
    kerfStepMm: 0.02,
    kerfSlots: 8,
    speedMin: 180,
    speedMax: 600,
    powerMin: 40,
    powerMax: 100,
    gridCols: 5,
    gridRows: 5,
  });

  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = spec.kerfCompensation ? material.kerfMm - clearance : 0;
  const tabW = spec.fingerWidthMm + kerfAdj;
  const slotW = spec.fingerWidthMm - kerfAdj;
  const effectiveFit = (slotW + material.kerfMm) - (tabW - material.kerfMm);

  const update = <K extends keyof ParametricBoxSpec>(key: K, value: ParametricBoxSpec[K]) => {
    onChangeSpec({ ...spec, [key]: value });
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto text-xs">
      {/* Sub-mode switch: Box vs Calibration Wizards */}
      <div className="p-3 border-b border-hairline">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg surface-elevated">
          <button
            type="button"
            onClick={() => setSubMode('box')}
            className={`py-1.5 px-2 rounded-md font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              subMode === 'box' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            Caixa Paramétrica
          </button>
          <button
            type="button"
            onClick={() => setSubMode('calibration')}
            className={`py-1.5 px-2 rounded-md font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              subMode === 'calibration' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            Calibração {machine.laserPowerWatts}W
          </button>
        </div>
      </div>

      {subMode === 'box' ? (
        <div className="p-3.5 space-y-4">
          <div>
            <label className="block text-[11px] font-medium text-muted mb-1">Nome do Projeto</label>
            <input
              type="text"
              value={spec.name}
              onChange={(e) => update('name', e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-md border border-hairline surface-elevated text-xs focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          {/* Dimensions W x D x H */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-medium text-muted">Dimensões Externas (mm)</span>
              <span className="font-mono text-[11px] text-subtle tabular-nums">
                Mesa {machine.bedWidthMm}×{machine.bedHeightMm}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['widthMm', 'Largura (X)', 30, 400],
                  ['depthMm', 'Profund. (Y)', 30, 400],
                  ['heightMm', 'Altura (Z)', 20, 260],
                ] as const
              ).map(([field, lbl, min, max]) => (
                <div key={field}>
                  <span className="block text-[10px] text-subtle mb-1">{lbl}</span>
                  <input
                    type="number"
                    min={min}
                    max={max}
                    value={spec[field]}
                    onChange={(e) => update(field, Math.max(min, Math.min(max, Number(e.target.value) || min)))}
                    className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Lid Type */}
          <div>
            <span className="block text-[11px] font-medium text-muted mb-1.5">Tipo de Tampa / Estrutura</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['open', 'Aberta (Sem tampa)'],
                  ['finger', 'Tampa Encaixada'],
                  ['sliding', 'Tampa Deslizante'],
                  ['hinged', 'Articulada (Hinge)'],
                ] as Array<[LidType, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => update('lidType', id)}
                  className={`px-2.5 py-1.5 rounded-md border text-left transition-colors ${
                    spec.lidType === id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-subtle">
              {spec.lidType === 'hinged' &&
                'Dobradiça real a laser: pinos pivô integrados na tampa, orelhas reforçadas com furo nas laterais e trava frontal chanfrada com encaixe de apoio.'}
              {spec.lidType === 'sliding' &&
                'Canal cativo a laser: 2 trilhos inferiores encaixados em rasgos nas laterais + 2 guias superiores de travamento para deslizar firme sem folga.'}
              {spec.lidType === 'finger' &&
                'Tampa removível com dentes finger-joint nas 4 bordas e compensação de kerf.'}
              {spec.lidType === 'open' &&
                'Caixa organizadora aberta no topo com encaixes finger-joint nas 4 paredes e fundo.'}
            </p>
          </div>

          {/* Finger joints & Dividers */}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-hairline">
            <div>
              <span className="block text-[10px] text-subtle mb-1">Dente (mm)</span>
              <input
                type="number"
                min={5}
                max={30}
                value={spec.fingerWidthMm}
                onChange={(e) => update('fingerWidthMm', Math.max(5, Math.min(30, Number(e.target.value) || 10)))}
                className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums"
              />
            </div>
            <div>
              <span className="block text-[10px] text-subtle mb-1">Divisórias X</span>
              <input
                type="number"
                min={0}
                max={5}
                value={spec.dividersX}
                onChange={(e) => update('dividersX', Math.max(0, Math.min(5, Number(e.target.value) || 0)))}
                className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums"
              />
            </div>
            <div>
              <span className="block text-[10px] text-subtle mb-1">Divisórias Y</span>
              <input
                type="number"
                min={0}
                max={5}
                value={spec.dividersY}
                onChange={(e) => update('dividersY', Math.max(0, Math.min(5, Number(e.target.value) || 0)))}
                className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums"
              />
            </div>
          </div>

          {/* Fit Mode & Kerf Compensation */}
          <div className="pt-2 border-t border-hairline space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-muted flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5" /> Compensação de Kerf ({material.kerfMm.toFixed(2)} mm)
              </span>
              <input
                type="checkbox"
                checked={spec.kerfCompensation}
                onChange={(e) => update('kerfCompensation', e.target.checked)}
                className="accent-[var(--accent)] w-4 h-4"
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['press', 'Press-Fit'],
                  ['glue', 'Para Cola'],
                  ['slip', 'Deslizante'],
                ] as Array<[FitMode, string]>
              ).map(([fm, label]) => (
                <button
                  key={fm}
                  type="button"
                  onClick={() => update('fitMode', fm)}
                  className={`py-1.5 px-2 rounded-md border text-center transition-colors ${
                    spec.fitMode === fm
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-hairline text-muted'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* OpenCAMStudio-inspired Cross-Section Kerf & Material Preview */}
            <div className="p-2.5 rounded-lg border border-hairline surface-elevated">
              <div className="flex items-center justify-between text-[10px] text-muted mb-1.5">
                <span className="flex items-center gap-1">
                  <Ruler className="w-3 h-3" /> Corte Transversal da Junta
                </span>
                <span className="font-mono tabular-nums">Espessura {material.thicknessMm.toFixed(1)} mm</span>
              </div>
              <svg viewBox="0 0 220 56" className="w-full h-14">
                {/* Left Material Sheet */}
                <rect x="8" y="18" width="90" height="24" fill={material.colorHex} opacity="0.75" stroke={material.edgeBurnHex} strokeWidth="1" />
                {/* Right Material Sheet */}
                <rect x={102 + Math.max(0, material.kerfMm * 18)} y="18" width="104" height="24" fill={material.colorHex} opacity="0.75" stroke={material.edgeBurnHex} strokeWidth="1" />
                {/* 450nm Laser Beam */}
                <line x1="100" y1="2" x2="100" y2="48" stroke="#38bdf8" strokeWidth={Math.max(1.5, material.kerfMm * 14)} opacity="0.85" />
                <polygon points="94,2 106,2 101,18 99,18" fill="#38bdf8" opacity="0.35" />
                <text x="114" y="12" fill="currentColor" fontSize="8.5" fontFamily="JetBrains Mono, monospace" opacity="0.85">
                  Kerf {material.kerfMm.toFixed(2)} mm · Spot {machine.spotSizeMm} mm
                </text>
                <text x="10" y="53" fill="currentColor" fontSize="8" fontFamily="JetBrains Mono, monospace" opacity="0.7">
                  Macho: {tabW.toFixed(2)}mm · Rasgo: {slotW.toFixed(2)}mm · Folga final: {effectiveFit >= 0 ? '+' : ''}
                  {effectiveFit.toFixed(2)}mm
                </text>
              </svg>
            </div>
          </div>

          {/* Engraved Label & Spacing */}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-hairline">
            <div className="col-span-2">
              <span className="block text-[10px] text-subtle mb-1">Texto Gravado na Frente</span>
              <input
                type="text"
                maxLength={24}
                value={spec.engraveLabel}
                onChange={(e) => update('engraveLabel', e.target.value)}
                placeholder="Ex: OFICINA 20W"
                className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono text-xs"
              />
            </div>
            <div>
              <span className="block text-[10px] text-subtle mb-1">Espaço (mm)</span>
              <input
                type="number"
                min={2}
                max={25}
                value={spec.partSpacingMm}
                onChange={(e) => update('partSpacingMm', Math.max(2, Math.min(25, Number(e.target.value) || 6)))}
                className="w-full px-2 py-1.5 rounded-md border border-hairline surface-elevated font-mono tabular-nums"
              />
            </div>
          </div>
        </div>
      ) : (
        /* Calibration Wizards inspired by gSender & LaserGRBL */
        <div className="p-3.5 space-y-4">
          <div className="space-y-1">
            <h3 className="font-display font-semibold text-sm">Assistentes de Calibração</h3>
            <p className="text-muted leading-relaxed">
              Gere gabaritos prontos para calibrar o kerf real e a potência ideal da sua{' '}
              <strong>{machine.name}</strong> em <strong>{material.name}</strong>.
            </p>
          </div>

          <div className="p-3 rounded-lg border border-hairline space-y-2.5">
            <div className="font-medium">1. Pente Medidor de Kerf (Encaixes)</div>
            <p className="text-[11px] text-muted">
              Corta {calSpec.kerfSlots} rasgos variando de {calSpec.kerfStartMm.toFixed(2)} mm com passo de{' '}
              {calSpec.kerfStepMm.toFixed(2)} mm + espiga de teste. O rasgo mais firme indica o kerf exato.
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Início (mm)</span>
                <input
                  type="number"
                  step={0.01}
                  value={calSpec.kerfStartMm}
                  onChange={(e) => setCalSpec((s) => ({ ...s, kerfStartMm: Number(e.target.value) || 0.06 }))}
                  className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Passo (mm)</span>
                <input
                  type="number"
                  step={0.01}
                  value={calSpec.kerfStepMm}
                  onChange={(e) => setCalSpec((s) => ({ ...s, kerfStepMm: Number(e.target.value) || 0.02 }))}
                  className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                />
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Rasgos</span>
                <input
                  type="number"
                  min={4}
                  max={12}
                  value={calSpec.kerfSlots}
                  onChange={(e) => setCalSpec((s) => ({ ...s, kerfSlots: Number(e.target.value) || 8 }))}
                  className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => onGenerateCalibration({ ...calSpec, kind: 'kerf-comb' })}
              className="w-full py-2 px-3 rounded-md btn-accent font-medium transition-colors"
            >
              Gerar Pente de Kerf na Mesa
            </button>
          </div>

          <div className="p-3 rounded-lg border border-hairline space-y-2.5">
            <div className="font-medium">2. Grade Potência × Velocidade ({machine.laserPowerWatts}W)</div>
            <p className="text-[11px] text-muted">
              Cria matriz rotulada para descobrir a combinação ideal sem carbonização em novos lotes de chapa.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Vel. Mín / Máx (mm/min)</span>
                <div className="flex gap-1">
                  <input
                    type="number"
                    value={calSpec.speedMin}
                    onChange={(e) => setCalSpec((s) => ({ ...s, speedMin: Number(e.target.value) || 150 }))}
                    className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                  />
                  <input
                    type="number"
                    value={calSpec.speedMax}
                    onChange={(e) => setCalSpec((s) => ({ ...s, speedMax: Number(e.target.value) || 600 }))}
                    className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                  />
                </div>
              </div>
              <div>
                <span className="block text-[10px] text-subtle mb-0.5">Potência Mín / Máx (%)</span>
                <div className="flex gap-1">
                  <input
                    type="number"
                    value={calSpec.powerMin}
                    onChange={(e) => setCalSpec((s) => ({ ...s, powerMin: Number(e.target.value) || 40 }))}
                    className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                  />
                  <input
                    type="number"
                    value={calSpec.powerMax}
                    onChange={(e) => setCalSpec((s) => ({ ...s, powerMax: Number(e.target.value) || 100 }))}
                    className="w-full px-2 py-1 rounded border border-hairline surface-elevated font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onGenerateCalibration({ ...calSpec, kind: 'power-speed-grid' })}
              className="w-full py-2 px-3 rounded-md border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] font-medium transition-colors"
            >
              Gerar Grade de Teste na Mesa
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
