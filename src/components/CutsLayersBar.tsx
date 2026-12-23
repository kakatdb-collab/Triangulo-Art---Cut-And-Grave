import React from 'react';
import {
  AlertTriangle,
  Cpu,
  Eye,
  EyeOff,
  Gauge,
  HeartPulse,
  Lock,
  Sliders,
  Sparkles,
  Wind,
} from 'lucide-react';
import {
  CutLayerConfig,
  LaserPresetMode,
  MachineProfile,
  MaterialPreset,
} from '../types/cad';
import { LASER_PRESET_MODE_META, LaserRecommendation } from '../engine/laserAdvisor';

interface CutsLayersBarProps {
  layers: CutLayerConfig[];
  machine: MachineProfile;
  material: MaterialPreset;
  laserPresetMode: LaserPresetMode;
  recommendation: LaserRecommendation;
  onSelectPresetMode: (mode: LaserPresetMode) => void;
  onOpenMachineSetup: () => void;
  onUpdateLayer: (id: string, patch: Partial<CutLayerConfig>) => void;
}

const ROLE_ORDER: Record<'engrave' | 'score' | 'cut', number> = {
  engrave: 1,
  score: 2,
  cut: 3,
};

export const CutsLayersBar: React.FC<CutsLayersBarProps> = ({
  layers,
  machine,
  material,
  laserPresetMode,
  recommendation,
  onSelectPresetMode,
  onOpenMachineSetup,
  onUpdateLayer,
}) => {
  // Always display in enforced CAM execution sequence: 1º Engrave -> 2º Score -> 3º Cut
  const sorted = [...layers].sort((a, b) => {
    const diff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
    return diff !== 0 ? diff : a.order - b.order;
  });

  const modeButtons: Array<{
    id: LaserPresetMode;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'best-for-job', label: 'Melhor p/ Opção', icon: Sparkles },
    { id: 'longevity', label: 'Vida Útil Laser', icon: HeartPulse },
    { id: 'speed', label: 'Velocidade', icon: Gauge },
    { id: 'manual', label: 'Manual', icon: Sliders },
  ];

  return (
    <div className="border-t border-hairline surface-panel px-3 py-2 text-xs space-y-1.5">
      {/* Smart Laser Advisor Bar + Enforced Engrave-Before-Cut Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-display font-semibold text-xs">Cortes e Camadas</span>
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-medium"
            title="Regra CAM travada: gravação sempre termina antes do corte, furos internos antes dos contornos externos e deslocamentos G0 minimizados."
          >
            <Lock className="w-2.5 h-2.5" />
            1º Gravação → 2º Risco → 3º Corte · Furos → Externos · G0 Otimizado
          </span>

          {/* 4 Selectable Optimization Modes */}
          <div className="flex items-center gap-1 p-0.5 rounded-md border border-hairline surface-elevated">
            {modeButtons.map(({ id, label, icon: Icon }) => {
              const active = laserPresetMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectPresetMode(id)}
                  title={LASER_PRESET_MODE_META[id].description}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                    active
                      ? id === 'longevity'
                        ? 'bg-emerald-600 text-white'
                        : id === 'speed'
                          ? 'bg-amber-600 text-white'
                          : 'btn-accent'
                      : 'text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenMachineSetup}
            className="px-2 py-0.5 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-[10px] font-mono text-muted hover:text-[var(--text-primary)] flex items-center gap-1 transition-colors"
            title="Identificar máquina USB ou alterar potência real do laser"
          >
            <Cpu className="w-3 h-3 text-[var(--accent)]" />
            {recommendation.badge} · {material.name}
          </button>
          <span className="font-mono text-[10px] text-subtle tabular-nums hidden xl:inline">
            {machine.postProcessor.toUpperCase()} · $30={machine.sMax}
          </span>
        </div>
      </div>

      {/* Live Advisor Rationale */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted">
        <span>{recommendation.summary}</span>
        {recommendation.warning && (
          <span className="inline-flex items-center gap-1 text-amber-400">
            <AlertTriangle className="w-3 h-3 shrink-0" />
            {recommendation.warning}
          </span>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-hairline text-[10px] text-subtle">
              <th className="py-1 pr-2 font-medium">Ordem / Camada</th>
              <th className="py-1 px-1.5 font-medium text-center">Ver</th>
              <th className="py-1 px-1.5 font-medium text-center">Saída</th>
              <th className="py-1 px-1.5 font-medium text-right">Vel. (mm/min)</th>
              <th className="py-1 px-1.5 font-medium text-right">
                {machine.equipmentType === 'cnc-spindle' ? 'RPM (%)' : 'Potência (%)'}
              </th>
              <th className="py-1 px-1.5 font-medium text-right">Passes</th>
              <th className="py-1 px-1.5 font-medium text-right">Z-Step (mm)</th>
              <th className="py-1 px-1.5 font-medium text-left">CAM (Tabs / Overscan)</th>
              <th className="py-1 pl-1.5 font-medium text-center">Air</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)] font-mono tabular-nums text-[11px]">
            {sorted.map((layer, idx) => (
              <React.Fragment key={layer.id}>
                <tr className="hover:bg-white/[0.02]">
                  <td className="py-1.5 pr-2 font-sans font-medium whitespace-nowrap">
                    <span className="inline-flex items-center gap-2">
                      <span className="px-1 py-0.2 rounded bg-white/5 border border-hairline font-mono text-[9px] text-muted">
                        {idx + 1}º
                      </span>
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: layer.color }}
                      />
                      {layer.name}
                    </span>
                  </td>
                  <td className="py-1 px-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => onUpdateLayer(layer.id, { visible: !layer.visible })}
                      className="p-1 rounded hover:bg-white/10 text-muted"
                      title="Mostrar/ocultar no canvas"
                    >
                      {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-40" />}
                    </button>
                  </td>
                  <td className="py-1 px-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={layer.enabled}
                      onChange={(e) => onUpdateLayer(layer.id, { enabled: e.target.checked })}
                      className="accent-[var(--accent)]"
                    />
                  </td>
                  <td className="py-1 px-1.5 text-right">
                    <input
                      type="number"
                      min={20}
                      max={12000}
                      step={20}
                      value={layer.speedMmMin}
                      onChange={(e) =>
                        onUpdateLayer(layer.id, { speedMmMin: Math.max(20, Number(e.target.value) || 200) })
                      }
                      className="w-16 px-1.5 py-0.5 rounded border border-hairline surface-elevated text-right"
                    />
                  </td>
                  <td className="py-1 px-1.5 text-right">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={layer.powerPct}
                      onChange={(e) =>
                        onUpdateLayer(layer.id, {
                          powerPct: Math.max(1, Math.min(100, Number(e.target.value) || 50)),
                        })
                      }
                      className="w-14 px-1.5 py-0.5 rounded border border-hairline surface-elevated text-right"
                    />
                  </td>
                  <td className="py-1 px-1.5 text-right">
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={layer.passes}
                      onChange={(e) =>
                        onUpdateLayer(layer.id, {
                          passes: Math.max(1, Math.min(12, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-11 px-1.5 py-0.5 rounded border border-hairline surface-elevated text-right"
                    />
                  </td>
                  <td className="py-1 px-1.5 text-right">
                    <input
                      type="number"
                      min={-10}
                      max={5}
                      step={0.5}
                      disabled={machine.zTravelMm === 0}
                      value={layer.zStepMm}
                      onChange={(e) =>
                        onUpdateLayer(layer.id, { zStepMm: Number(e.target.value) || 0 })
                      }
                      title="Descida do eixo Z a cada passe"
                      className="w-14 px-1.5 py-0.5 rounded border border-hairline surface-elevated text-right disabled:opacity-35"
                    />
                  </td>
                  <td className="py-1 px-1.5 whitespace-nowrap">
                    {layer.role === 'cut' ? (
                      <div className="inline-flex items-center gap-1.5">
                        <label
                          className="inline-flex items-center gap-1 cursor-pointer font-sans text-[10px] text-muted"
                          title="Pontes de retenção (Tabs/Bridges): mantém peças pequenas presas na chapa durante o corte"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(layer.tabsEnabled)}
                            onChange={(e) =>
                              onUpdateLayer(layer.id, {
                                tabsEnabled: e.target.checked,
                                tabsCount: layer.tabsCount ?? 4,
                                tabWidthMm: layer.tabWidthMm ?? 1.5,
                              })
                            }
                            className="accent-[var(--accent)]"
                          />
                          <span>Tabs</span>
                        </label>
                        {layer.tabsEnabled && (
                          <>
                            <input
                              type="number"
                              min={2}
                              max={12}
                              value={layer.tabsCount ?? 4}
                              onChange={(e) =>
                                onUpdateLayer(layer.id, {
                                  tabsCount: Math.max(2, Math.min(12, Number(e.target.value) || 4)),
                                })
                              }
                              title="Quantidade de pontes por contorno externo"
                              className="w-10 px-1 py-0.5 rounded border border-hairline surface-elevated text-right text-[10px]"
                            />
                            <span className="text-[9px] text-subtle">×</span>
                            <input
                              type="number"
                              min={0.6}
                              max={5}
                              step={0.2}
                              value={layer.tabWidthMm ?? 1.5}
                              onChange={(e) =>
                                onUpdateLayer(layer.id, {
                                  tabWidthMm: Math.max(0.6, Math.min(5, Number(e.target.value) || 1.5)),
                                })
                              }
                              title="Largura de cada ponte em mm"
                              className="w-12 px-1 py-0.5 rounded border border-hairline surface-elevated text-right text-[10px]"
                            />
                            <span className="text-[9px] text-subtle">mm</span>
                          </>
                        )}
                        <label
                          className="inline-flex items-center gap-1 cursor-pointer font-sans text-[10px] text-sky-300/90 ml-1"
                          title="Compensação direcional de kerf (externos +kerf/2; rasgos estruturais protegidos)"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(layer.applyKerfOffset)}
                            onChange={(e) =>
                              onUpdateLayer(layer.id, { applyKerfOffset: e.target.checked })
                            }
                            className="accent-sky-400"
                          />
                          <span>Kerf</span>
                        </label>
                        <label
                          className="inline-flex items-center gap-1 cursor-pointer font-sans text-[10px] text-emerald-300/90"
                          title="Corte de linha comum: remove arestas compartilhadas entre peças encostadas"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(layer.commonLineCutting)}
                            onChange={(e) =>
                              onUpdateLayer(layer.id, { commonLineCutting: e.target.checked })
                            }
                            className="accent-emerald-400"
                          />
                          <span>Comum</span>
                        </label>
                        <span className="inline-flex items-center gap-0.5 font-sans text-[9.5px] text-muted" title="Lead-in em mm (entrada fora da peça)">
                          LI
                          <input
                            type="number"
                            min={0}
                            max={5}
                            step={0.2}
                            value={layer.leadInMm ?? 0}
                            onChange={(e) =>
                              onUpdateLayer(layer.id, {
                                leadInMm: Math.max(0, Math.min(5, Number(e.target.value) || 0)),
                              })
                            }
                            className="w-10 px-1 py-0.5 rounded border border-hairline surface-elevated text-right text-[10px]"
                          />
                        </span>
                        <span className="inline-flex items-center gap-0.5 font-sans text-[9.5px] text-muted" title="Overcut em mm (avanço extra p/ destacar MDF fibroso)">
                          OC
                          <input
                            type="number"
                            min={0}
                            max={2.5}
                            step={0.1}
                            value={layer.overcutMm ?? 0}
                            onChange={(e) =>
                              onUpdateLayer(layer.id, {
                                overcutMm: Math.max(0, Math.min(2.5, Number(e.target.value) || 0)),
                              })
                            }
                            className="w-10 px-1 py-0.5 rounded border border-hairline surface-elevated text-right text-[10px]"
                          />
                        </span>
                        {machine.equipmentType === 'cnc-spindle' && (
                          <span className="inline-flex items-center gap-1 ml-1 font-sans text-[9.5px] text-purple-300">
                            <select
                              value={layer.cncOperation ?? 'profile'}
                              onChange={(e) =>
                                onUpdateLayer(layer.id, {
                                  cncOperation: e.target.value as CutLayerConfig['cncOperation'],
                                })
                              }
                              className="px-1 py-0.5 rounded border border-hairline surface-elevated text-[10px]"
                              title="Operação CNC 2.5D"
                            >
                              <option value="profile">Perfil</option>
                              <option value="pocket">Bolso (Pocket)</option>
                            </select>
                            Ø
                            <input
                              type="number"
                              min={0.5}
                              max={12.7}
                              step={0.25}
                              value={layer.toolDiameterMm ?? 3.175}
                              onChange={(e) =>
                                onUpdateLayer(layer.id, {
                                  toolDiameterMm: Math.max(0.5, Number(e.target.value) || 3.175),
                                })
                              }
                              className="w-12 px-1 py-0.5 rounded border border-hairline surface-elevated text-right text-[10px]"
                              title="Diâmetro da fresa (mm)"
                            />
                          </span>
                        )}
                      </div>
                    ) : layer.role === 'engrave' ? (
                      <div
                        className="inline-flex items-center gap-1"
                        title="Overscan: rampa de aceleração com laser apagado nas bordas para fotos sem bordas queimadas"
                      >
                        <span className="font-sans text-[10px] text-muted">Overscan</span>
                        <input
                          type="number"
                          min={0}
                          max={6}
                          step={0.5}
                          value={layer.overscanMm ?? 2.5}
                          onChange={(e) =>
                            onUpdateLayer(layer.id, {
                              overscanMm: Math.max(0, Math.min(6, Number(e.target.value) || 0)),
                            })
                          }
                          className="w-12 px-1 py-0.5 rounded border border-hairline surface-elevated text-right text-[10px]"
                        />
                        <span className="text-[9px] text-subtle">mm</span>
                      </div>
                    ) : (
                      <span className="font-sans text-[10px] text-subtle">G0 Otimizado</span>
                    )}
                  </td>
                  <td className="py-1 pl-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => onUpdateLayer(layer.id, { airAssist: !layer.airAssist })}
                      className={`p-1 rounded transition-colors ${
                        layer.airAssist ? 'text-[var(--accent)]' : 'text-subtle opacity-45'
                      }`}
                      title="Ativar/Desativar Air Assist (M8/M9)"
                    >
                      <Wind className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
