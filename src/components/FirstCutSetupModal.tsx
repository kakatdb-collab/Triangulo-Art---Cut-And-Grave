import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  HeartPulse,
  Info,
  Loader2,
  Sliders,
  Sparkles,
  Usb,
  Wind,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { DEFAULT_MACHINES } from '../data/presets';
import { grblController } from '../engine/grblController';
import {
  computeLaserRecommendation,
  LASER_PRESET_MODE_META,
  LaserJobContext,
} from '../engine/laserAdvisor';
import { buildMachineProfileFromSetup } from '../engine/machineAutoDetect';
import {
  DetectedHardwareInfo,
  EquipmentType,
  LaserPresetMode,
  MachineProfile,
  MaterialPreset,
  RemoteCutStation,
} from '../types/cad';

interface FirstCutSetupModalProps {
  open: boolean;
  isFirstCutTrigger: boolean;
  currentMachine: MachineProfile;
  currentMaterial: MaterialPreset;
  currentPresetMode: LaserPresetMode;
  jobContext: LaserJobContext;
  initialDetectedHardware: DetectedHardwareInfo | null;
  remoteTargetStation?: RemoteCutStation | null;
  onRequestRemoteConnectUsb?: () => void;
  onClose: () => void;
  onConfirm: (result: {
    machine: MachineProfile;
    presetMode: LaserPresetMode;
    detectedHardware: DetectedHardwareInfo | null;
  }) => void;
}

const QUICK_LASER_WATTS = [5, 10, 20, 30, 40, 60, 80, 100];
const QUICK_CNC_WATTS = [150, 300, 500, 800, 1500];

export const FirstCutSetupModal: React.FC<FirstCutSetupModalProps> = ({
  open,
  isFirstCutTrigger,
  currentMachine,
  currentMaterial,
  currentPresetMode,
  jobContext,
  initialDetectedHardware,
  remoteTargetStation = null,
  onRequestRemoteConnectUsb,
  onClose,
  onConfirm,
}) => {
  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState<DetectedHardwareInfo | null>(initialDetectedHardware);

  const [equipmentType, setEquipmentType] = useState<EquipmentType>(
    currentMachine.equipmentType ?? (currentMachine.laserMode ? 'diode' : 'cnc-spindle')
  );
  const [machineName, setMachineName] = useState(currentMachine.name);
  const [laserPowerWatts, setLaserPowerWatts] = useState<number>(currentMachine.laserPowerWatts);
  const [bedWidthMm, setBedWidthMm] = useState<number>(currentMachine.bedWidthMm);
  const [bedHeightMm, setBedHeightMm] = useState<number>(currentMachine.bedHeightMm);
  const [zTravelMm, setZTravelMm] = useState<number>(currentMachine.zTravelMm);
  const [airAssist, setAirAssist] = useState<boolean>(currentMachine.airAssist);
  const [presetMode, setPresetMode] = useState<LaserPresetMode>(
    currentPresetMode === 'manual' ? 'best-for-job' : currentPresetMode
  );

  const previewMachine = useMemo(
    () =>
      buildMachineProfileFromSetup({
        baseMachine: currentMachine,
        name: machineName,
        equipmentType,
        laserPowerWatts,
        bedWidthMm,
        bedHeightMm,
        zTravelMm,
        airAssist,
        sMax: detected?.sMax,
        firmwareName: detected?.firmwareName,
      }),
    [
      airAssist,
      bedHeightMm,
      bedWidthMm,
      currentMachine,
      detected?.firmwareName,
      detected?.sMax,
      equipmentType,
      laserPowerWatts,
      machineName,
      zTravelMm,
    ]
  );

  const liveRecommendation = useMemo(
    () =>
      computeLaserRecommendation({
        machine: previewMachine,
        material: currentMaterial,
        mode: presetMode,
        context: jobContext,
      }),
    [currentMaterial, jobContext, presetMode, previewMachine]
  );

  if (!open) return null;

  const handleAutoDetect = async () => {
    if (remoteTargetStation) {
      onRequestRemoteConnectUsb?.();
      setDetected({
        status: remoteTargetStation.connected ? 'detected' : 'partial',
        detectedAt: new Date().toISOString(),
        portLabel: remoteTargetStation.portLabel || `Remoto · ${remoteTargetStation.stationName}`,
        detectedModelName: remoteTargetStation.machineName,
        equipmentType: currentMachine.equipmentType ?? 'diode',
        bedWidthMm: remoteTargetStation.bedWidthMm,
        bedHeightMm: remoteTargetStation.bedHeightMm,
        needsWattageConfirmation: false,
        summary: `Modo remoto ativo (${remoteTargetStation.stationName}): comando de conexão USB padrão enviado diretamente para a máquina remota.`,
        rawLines: [],
      });
      return;
    }
    setDetecting(true);
    try {
      const info = await grblController.detectConnectedMachine({
        baudRate: currentMachine.baudRate || 115200,
      });
      setDetected(info);

      if (info.status === 'detected' || info.status === 'partial') {
        setEquipmentType(info.equipmentType);
        if (info.detectedModelName) setMachineName(info.detectedModelName);
        if (info.bedWidthMm && info.bedWidthMm >= 80) setBedWidthMm(info.bedWidthMm);
        if (info.bedHeightMm && info.bedHeightMm >= 80) setBedHeightMm(info.bedHeightMm);
        if (info.zTravelMm !== undefined && info.zTravelMm >= 0) setZTravelMm(info.zTravelMm);
        if (info.equipmentType === 'cnc-spindle' && laserPowerWatts < 100) {
          setLaserPowerWatts(500);
          setAirAssist(false);
        } else if (info.equipmentType !== 'cnc-spindle' && laserPowerWatts > 150) {
          setLaserPowerWatts(20);
          setAirAssist(true);
        }
      }
    } finally {
      setDetecting(false);
    }
  };

  const applyQuickPreset = (preset: MachineProfile) => {
    setMachineName(preset.name);
    setEquipmentType(preset.equipmentType ?? (preset.laserMode ? 'diode' : 'cnc-spindle'));
    setLaserPowerWatts(preset.laserPowerWatts);
    setBedWidthMm(preset.bedWidthMm);
    setBedHeightMm(preset.bedHeightMm);
    setZTravelMm(preset.zTravelMm);
    setAirAssist(preset.airAssist);
  };

  const handleConfirm = () => {
    onConfirm({
      machine: previewMachine,
      presetMode,
      detectedHardware: detected,
    });
  };

  const isCnc = equipmentType === 'cnc-spindle';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl text-slate-100">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur px-5 py-4 border-b border-slate-800 flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
                <Cpu size={17} />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-100">
                  {isFirstCutTrigger
                    ? 'Configuração do Primeiro Corte — Identifique sua Máquina'
                    : 'Identificação Automática de Máquina & Potência do Laser'}
                </h2>
                <p className="text-[11px] text-slate-400">
                  Detecte via USB ou confirme a potência real para sugerirmos velocidade, potência e vida útil ideais.
                </p>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* 1. USB Auto-Detection Card */}
          <div className="p-3.5 rounded-xl bg-slate-950/75 border border-cyan-500/30 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Usb size={16} className="text-cyan-400" />
                <div>
                  <div className="text-xs font-bold text-cyan-200">
                    Módulo de Detecção Automática (USB Serial / GRBL / CNC)
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Lê chip USB, firmware ($I), área da mesa ($130/$131/$132) e modo Laser ($32=1) vs CNC ($32=0).
                  </div>
                </div>
              </div>
              <button
                onClick={handleAutoDetect}
                disabled={detecting}
                className="px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-cyan-950/50 transition-colors"
              >
                {detecting ? <Loader2 size={14} className="animate-spin" /> : <Usb size={14} />}
                {detecting ? 'Sondando USB...' : 'Identificar Máquina Conectada'}
              </button>
            </div>

            {detected && (
              <div
                className={`p-2.5 rounded-lg border text-[11px] space-y-1.5 ${
                  detected.status === 'detected'
                    ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
                    : detected.status === 'partial'
                      ? 'bg-amber-950/35 border-amber-500/35 text-amber-200'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                <div className="flex items-start gap-2">
                  {detected.status === 'detected' ? (
                    <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Info size={15} className="text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1 flex-1">
                    <div className="font-semibold">{detected.summary}</div>
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-mono text-slate-300">
                      {detected.usbChipName && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700">
                          USB: {detected.usbChipName}
                        </span>
                      )}
                      {detected.firmwareName && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700">
                          Firmware: {detected.firmwareName} {detected.firmwareVersion || ''}
                        </span>
                      )}
                      {detected.laserModeEnabled !== undefined && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700">
                          {detected.laserModeEnabled ? 'Laser ($32=1)' : 'CNC Spindle ($32=0)'}
                        </span>
                      )}
                      {detected.bedWidthMm && detected.bedHeightMm && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700">
                          Mesa: {detected.bedWidthMm}×{detected.bedHeightMm} mm
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Machine & Laser Power Confirmation */}
          <div className="p-3.5 rounded-xl bg-slate-950/50 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                1. Sua Máquina e Potência Real
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                {DEFAULT_MACHINES.slice(0, 4).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyQuickPreset(preset)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 border border-slate-700 transition-colors"
                  >
                    {preset.name.split(' ')[0]} {preset.laserPowerWatts}W
                  </button>
                ))}
              </div>
            </div>

            {/* Equipment Type Selector */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'diode', label: 'Laser Diodo', sub: '450 nm (5W–40W)' },
                  { id: 'hybrid', label: 'Híbrida CNC+Laser', sub: 'Ex: TTC 450 + TC20' },
                  { id: 'co2', label: 'Laser CO2', sub: 'Tubo 40W–100W+' },
                  { id: 'cnc-spindle', label: 'CNC Fresa', sub: 'Spindle / Tupia' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setEquipmentType(opt.id);
                    if (opt.id === 'cnc-spindle' && laserPowerWatts < 100) {
                      setLaserPowerWatts(500);
                      setAirAssist(false);
                    } else if (opt.id === 'co2' && laserPowerWatts < 35) {
                      setLaserPowerWatts(60);
                      setAirAssist(true);
                    } else if ((opt.id === 'diode' || opt.id === 'hybrid') && laserPowerWatts > 80) {
                      setLaserPowerWatts(20);
                      setAirAssist(true);
                    }
                  }}
                  className={`p-2 rounded-lg border text-left transition-colors ${
                    equipmentType === opt.id
                      ? 'bg-amber-500/15 border-amber-400 text-amber-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="text-[11px] font-bold">{opt.label}</div>
                  <div className="text-[9px] opacity-80">{opt.sub}</div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Modelo da Máquina</label>
                <input
                  type="text"
                  value={machineName}
                  onChange={(e) => setMachineName(e.target.value)}
                  placeholder="Ex: TwoTrees TTC 450 Pro + TC20"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  {isCnc ? 'Potência do Spindle (Watts)' : 'Potência Óptica Real do Laser (Watts)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={3000}
                    value={laserPowerWatts}
                    onChange={(e) => setLaserPowerWatts(Math.max(1, Number(e.target.value) || 10))}
                    className="w-24 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-amber-500/50 text-xs font-mono font-bold text-amber-300"
                  />
                  <div className="flex flex-wrap gap-1">
                    {(isCnc ? QUICK_CNC_WATTS : QUICK_LASER_WATTS).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setLaserPowerWatts(w)}
                        className={`px-1.5 py-1 rounded text-[10px] font-mono border ${
                          laserPowerWatts === w
                            ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                            : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                        }`}
                      >
                        {w}W
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 items-end">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Mesa X (mm)</label>
                <input
                  type="number"
                  min={80}
                  max={2500}
                  value={bedWidthMm}
                  onChange={(e) => setBedWidthMm(Math.max(80, Number(e.target.value) || 400))}
                  className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Mesa Y (mm)</label>
                <input
                  type="number"
                  min={80}
                  max={2500}
                  value={bedHeightMm}
                  onChange={(e) => setBedHeightMm(Math.max(80, Number(e.target.value) || 400))}
                  className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Eixo Z (mm)</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={zTravelMm}
                  onChange={(e) => setZTravelMm(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-100"
                />
              </div>
              {!isCnc && (
                <button
                  type="button"
                  onClick={() => setAirAssist((v) => !v)}
                  className={`col-span-3 sm:col-span-1 py-1.5 px-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 ${
                    airAssist
                      ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  <Wind size={13} />
                  Air Assist {airAssist ? 'ON' : 'OFF'}
                </button>
              )}
            </div>
          </div>

          {/* 3. Smart Configuration Optimization Mode Selector */}
          <div className="p-3.5 rounded-xl bg-slate-950/50 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                2. Perfil de Sugestão para {currentMaterial.name}
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                Ordem Segura: 1º Gravação → 2º Corte
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'best-for-job', icon: Sparkles, accent: 'cyan' },
                  { id: 'longevity', icon: HeartPulse, accent: 'emerald' },
                  { id: 'speed', icon: Gauge, accent: 'amber' },
                  { id: 'manual', icon: Sliders, accent: 'slate' },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const meta = LASER_PRESET_MODE_META[item.id];
                const active = presetMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPresetMode(item.id)}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-cyan-500/15 border-cyan-400 text-white'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-bold mb-1">
                      <Icon size={13} className={active ? 'text-cyan-300' : 'text-slate-400'} />
                      {meta.shortLabel}
                    </div>
                    <div className="text-[9.5px] leading-snug opacity-80">{meta.description}</div>
                  </button>
                );
              })}
            </div>

            {/* Live Computed Parameters Preview */}
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-2">
              <div className="text-[11px] text-slate-200 flex items-start gap-2">
                <Zap size={14} className="text-amber-400 shrink-0 mt-0.5" />
                <span>{liveRecommendation.summary}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                <div className="p-2 rounded bg-blue-950/35 border border-blue-500/30">
                  <div className="text-[9px] text-blue-300 uppercase font-sans font-bold">
                    1º Gravação (Executa Primeiro)
                  </div>
                  <div className="text-slate-100 mt-0.5">
                    {liveRecommendation.engrave.speedMmMin} mm/min · {liveRecommendation.engrave.powerPct}% ·{' '}
                    {liveRecommendation.engrave.passes}x
                  </div>
                </div>
                <div className="p-2 rounded bg-red-950/35 border border-red-500/30">
                  <div className="text-[9px] text-red-300 uppercase font-sans font-bold">
                    2º Corte Principal (Por Último)
                  </div>
                  <div className="text-slate-100 mt-0.5">
                    {liveRecommendation.cut.speedMmMin} mm/min · {liveRecommendation.cut.powerPct}% ·{' '}
                    {liveRecommendation.cut.passes}x
                    {liveRecommendation.cut.zStepMm !== 0 ? ` · Z ${liveRecommendation.cut.zStepMm}mm` : ''}
                  </div>
                </div>
              </div>

              {liveRecommendation.warning && (
                <div className="flex items-start gap-1.5 text-[10px] text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded px-2 py-1.5">
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  <span>{liveRecommendation.warning}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 bg-slate-900/95 backdrop-blur px-5 py-3.5 border-t border-slate-800 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-950/50"
          >
            <Wrench size={14} />
            {isFirstCutTrigger
              ? 'Confirmar Máquina, Aplicar Parâmetros e Iniciar Corte'
              : 'Salvar Máquina e Aplicar Sugestão'}
          </button>
        </div>
      </div>
    </div>
  );
};
