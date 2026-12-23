import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Cpu,
  Crosshair,
  Download,
  Eye,
  Frame,
  Gauge,
  HeartPulse,
  History,
  Home,
  Lasso,
  Lock,
  Pause,
  Play,
  Plug,
  Plus,
  Power,
  Radio,
  Repeat,
  RotateCcw,
  Send,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Square,
  Target,
  Terminal,
  Trash2,
  Unlock,
  Unplug,
  UploadCloud,
  Usb,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  CncRouter25DConfig,
  ConsoleLogEntry,
  CutErrorLogEntry,
  DetectedHardwareInfo,
  GCodeProgram,
  GrblMachineState,
  GrblMacro,
  JobOriginAnchor,
  LaserAlignmentConfig,
  LaserFrameMode,
  LaserPresetMode,
  MachineProfile,
  MaterialPreset,
  PreCutGateReport,
  RemoteControlCommand,
  RemoteCutJob,
  RemoteCutStation,
  RotaryAxisConfig,
  SheetConfig,
  StartFromMode,
  WifiControllerConfig,
} from '../types/cad';
import { grblController } from '../engine/grblController';
import {
  getStationAvailability,
  isStationPcOnline,
} from '../lib/remoteStationMerge';
import { buildResumeGCodeProgram } from '../engine/cutRecoveryEngine';
import { LaserRecommendation } from '../engine/laserAdvisor';
import { buildDefaultGrblMacros } from '../data/grblEepromCatalog';
import { EepromEditorModal } from './EepromEditorModal';
import {
  buildRotaryTestMacro,
  computeRotaryMetrics,
  DEFAULT_ROTARY_CONFIG,
} from '../engine/rotaryEngine';
import { DEFAULT_CNC_25D_CONFIG } from '../engine/cncRouter25DEngine';
import { DEFAULT_WIFI_CONFIG, wifiGrblController } from '../engine/wifiController';

const CUSTOM_MACROS_STORAGE_KEY = 'cutandgrave_grbl_macros_v1';

function loadCustomMacros(): GrblMacro[] {
  try {
    const raw = localStorage.getItem(CUSTOM_MACROS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is GrblMacro =>
        Boolean(m && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.gcode === 'string')
    );
  } catch {
    return [];
  }
}

interface MachineControlPanelProps {
  machine: MachineProfile;
  machines: MachineProfile[];
  material: MaterialPreset;
  sheetConfig: SheetConfig;
  onSelectMachine: (machine: MachineProfile) => void;
  machineState: GrblMachineState;
  remoteTargetStation?: RemoteCutStation | null;
  onConnectUsb?: (forcePicker?: boolean, autoHome?: boolean) => Promise<{ ok: boolean; error?: string }>;
  onConnectVirtual?: () => void;
  onDisconnect?: () => Promise<void>;
  onHome?: () => Promise<void>;
  onJog?: (axis: 'X' | 'Y' | 'Z', distanceMm: number, feedMmMin?: number) => Promise<void>;
  onSetWorkOrigin?: () => Promise<void>;
  onGoToOrigin?: () => Promise<void>;
  onSendCommand?: (command: string) => Promise<void>;
  onRunMacro?: (macroName: string, macroGcode: string) => Promise<void>;
  onPauseJob?: () => Promise<void>;
  onResumeJob?: () => Promise<void>;
  onEmergencyStop?: () => Promise<void>;
  onAdjustFeedOverride?: (deltaPct: number) => Promise<void>;
  onAdjustPowerOverride?: (deltaPct: number) => Promise<void>;
  consoleLogs: ConsoleLogEntry[];
  gcodeProgram: GCodeProgram;
  startFrom: StartFromMode;
  jobOrigin: JobOriginAnchor;
  onChangeStartFrom: (mode: StartFromMode) => void;
  onChangeJobOrigin: (anchor: JobOriginAnchor) => void;
  laserPresetMode: LaserPresetMode;
  recommendation: LaserRecommendation;
  onSelectPresetMode: (mode: LaserPresetMode) => void;
  detectedHardware: DetectedHardwareInfo | null;
  machineSetupConfirmed: boolean;
  onOpenMachineSetup: () => void;
  onRequestStartCut: (gcodeLines: string[]) => void;
  preCutGate?: PreCutGateReport;
  onAutoFixIssues?: () => void;
  onFocusValidationIssue?: (issueId: string) => void;
  onOpenValidatorTab?: () => void;
  onOpenLassoForOpenVectors?: () => void;
  // Remote Cutting Station & Fire-and-Forget Job Queue
  isSignedIn: boolean;
  onOpenAccountModal: () => void;
  onOpenIphoneModal: () => void;
  stationId: string;
  stationName: string;
  onChangeStationName: (name: string) => void;
  hostStationEnabled: boolean;
  onToggleHostStation: (enabled: boolean) => void;
  remoteStations: RemoteCutStation[];
  remoteJobs: RemoteCutJob[];
  onDispatchRemoteJob: (station: RemoteCutStation) => Promise<void>;
  onSendRemoteJobCommand: (jobId: string, command: RemoteControlCommand) => Promise<void>;
  onCancelJob?: () => Promise<void>;
  onDeleteRemoteStation?: (stationId: string) => Promise<void>;
  onCleanupOfflineStations?: () => Promise<void>;
  onDeleteRemoteJob?: (jobId: string) => Promise<void>;
  onClearFinishedRemoteJobs?: () => Promise<void>;
  // Shared Optical Focus & Multi-Mode Framing Controls
  alignmentConfig: LaserAlignmentConfig;
  onChangeAlignmentConfig: (patch: Partial<LaserAlignmentConfig>) => void;
  focusActive: boolean;
  focusRemainingSec: number;
  framingActive: boolean;
  framingCornerIndex: number | null;
  onToggleFocus: () => void;
  onRunFrame: (modeOverride?: LaserFrameMode) => void;
  onStopFrame: () => void;
  // Batch Production Repeat (1x..50x with safe manual material swap between copies)
  requestedBatchCopies?: number;
  onChangeRequestedBatchCopies?: (copies: number) => void;
  batchCutState?: {
    totalCopies: number;
    completedCopies: number;
    awaitingNextCopy: boolean;
    sheetIndex: number;
    projectName: string;
  } | null;
  onStartNextBatchCopy?: () => void;
  onCancelBatchQueue?: () => void;
  // Manual Cut Override & Cut Error Logs / Resume with Rewind
  manualCutOverride?: boolean;
  onToggleManualCutOverride?: (next: boolean) => void;
  cutErrorLogs?: CutErrorLogEntry[];
  onResumeFromCutLog?: (log: CutErrorLogEntry, rewindLines: number) => void;
  onFocusCutStopOnCanvas?: (log: CutErrorLogEntry) => void;
  onDeleteCutErrorLog?: (id: string) => void;
  onClearCutErrorLogs?: () => void;
  onExportCutErrorLogs?: () => void;
  // Rotary Axis, CNC Router 2.5D & Lightweight Performance Mode
  rotaryConfig?: RotaryAxisConfig;
  onChangeRotaryConfig?: (next: RotaryAxisConfig) => void;
  cnc25DConfig?: CncRouter25DConfig;
  onChangeCnc25DConfig?: (next: CncRouter25DConfig) => void;
  lightweightMode?: boolean;
  onToggleLightweightMode?: (next: boolean) => void;
}

const ORIGIN_GRID: JobOriginAnchor[] = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

export const MachineControlPanel: React.FC<MachineControlPanelProps> = ({
  machine,
  machines,
  material,
  sheetConfig,
  onSelectMachine,
  machineState,
  remoteTargetStation = null,
  onConnectUsb,
  onConnectVirtual,
  onDisconnect,
  onHome,
  onJog,
  onSetWorkOrigin,
  onGoToOrigin,
  onSendCommand,
  onRunMacro,
  onPauseJob,
  onResumeJob,
  onEmergencyStop,
  onAdjustFeedOverride,
  onAdjustPowerOverride,
  consoleLogs,
  gcodeProgram,
  startFrom,
  jobOrigin,
  onChangeStartFrom,
  onChangeJobOrigin,
  laserPresetMode,
  recommendation,
  onSelectPresetMode,
  detectedHardware,
  machineSetupConfirmed,
  onOpenMachineSetup,
  onRequestStartCut,
  preCutGate,
  onAutoFixIssues,
  onFocusValidationIssue,
  onOpenValidatorTab,
  onOpenLassoForOpenVectors,
  isSignedIn,
  onOpenAccountModal,
  onOpenIphoneModal,
  stationId,
  stationName,
  onChangeStationName,
  hostStationEnabled,
  onToggleHostStation,
  remoteStations,
  remoteJobs,
  onDispatchRemoteJob,
  onSendRemoteJobCommand,
  onCancelJob,
  onDeleteRemoteStation,
  onCleanupOfflineStations,
  onDeleteRemoteJob,
  onClearFinishedRemoteJobs,
  alignmentConfig,
  onChangeAlignmentConfig,
  focusActive,
  focusRemainingSec,
  framingActive,
  framingCornerIndex,
  onToggleFocus,
  onRunFrame,
  onStopFrame,
  requestedBatchCopies = 1,
  onChangeRequestedBatchCopies,
  batchCutState = null,
  onStartNextBatchCopy,
  onCancelBatchQueue,
  manualCutOverride = false,
  onToggleManualCutOverride,
  cutErrorLogs = [],
  onResumeFromCutLog,
  onFocusCutStopOnCanvas,
  onDeleteCutErrorLog,
  onClearCutErrorLogs,
  onExportCutErrorLogs,
  rotaryConfig = DEFAULT_ROTARY_CONFIG,
  onChangeRotaryConfig,
  cnc25DConfig = DEFAULT_CNC_25D_CONFIG,
  onChangeCnc25DConfig,
  lightweightMode = false,
  onToggleLightweightMode,
}) => {
  const isRemoteMode = Boolean(remoteTargetStation);
  const [jogStep, setJogStep] = useState(10);
  const [connectingUsb, setConnectingUsb] = useState(false);
  const [autoHomeOnConnect, setAutoHomeOnConnect] = useState(true);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [cmdInput, setCmdInput] = useState('');
  const [dispatchingStationId, setDispatchingStationId] = useState<string | null>(null);
  const [dispatchFeedback, setDispatchFeedback] = useState<string | null>(null);
  const [safetyChecked, setSafetyChecked] = useState({
    goggles: false,
    focus8mm: false,
    airAssist: false,
  });
  const [eepromModalOpen, setEepromModalOpen] = useState(false);
  const [customMacros, setCustomMacros] = useState<GrblMacro[]>(() => loadCustomMacros());
  const [addingMacro, setAddingMacro] = useState(false);
  const [newMacroName, setNewMacroName] = useState('');
  const [newMacroGcode, setNewMacroGcode] = useState('');
  const [runningMacroId, setRunningMacroId] = useState<string | null>(null);
  const [selectedCutLogId, setSelectedCutLogId] = useState<string | null>(null);
  const [rewindLines, setRewindLines] = useState<number>(5);
  const [showAllCutLogs, setShowAllCutLogs] = useState(false);
  const [wifiOpen, setWifiOpen] = useState(false);
  const [rotaryOpen, setRotaryOpen] = useState(false);
  const [cncOpen, setCncOpen] = useState(false);
  const [wifiCfg, setWifiCfg] = useState<WifiControllerConfig>(DEFAULT_WIFI_CONFIG);
  const [wifiConnected, setWifiConnected] = useState(false);
  const [wifiBusy, setWifiBusy] = useState(false);
  const [wifiMsg, setWifiMsg] = useState<string | null>(null);

  const activeCutLog = useMemo(() => {
    if (cutErrorLogs.length === 0) return null;
    if (selectedCutLogId) {
      const found = cutErrorLogs.find((l) => l.id === selectedCutLogId);
      if (found) return found;
    }
    return cutErrorLogs[0];
  }, [cutErrorLogs, selectedCutLogId]);

  const resumePreview = useMemo(() => {
    if (!activeCutLog || !activeCutLog.gcodeLines || activeCutLog.gcodeLines.length === 0) return null;
    return buildResumeGCodeProgram({
      originalLines: activeCutLog.gcodeLines,
      stoppedLineIndex: activeCutLog.stoppedLineIndex,
      rewindLines,
      machine,
      sheetHeightMm: sheetConfig.heightMm,
    });
  }, [activeCutLog, rewindLines, machine, sheetConfig.heightMm]);

  const builtinMacros = useMemo(() => buildDefaultGrblMacros(machine), [machine]);
  const allMacros = useMemo(() => [...builtinMacros, ...customMacros], [builtinMacros, customMacros]);

  const criticalLintIssues = useMemo(
    () => gcodeProgram.lintIssues.filter((i) => i.severity === 'critical'),
    [gcodeProgram.lintIssues]
  );
  const warningLintIssues = useMemo(
    () => gcodeProgram.lintIssues.filter((i) => i.severity === 'warning'),
    [gcodeProgram.lintIssues]
  );
  const cutBlocked = preCutGate ? !preCutGate.canCut : criticalLintIssues.length > 0;
  const effectiveCutBlocked = cutBlocked && !manualCutOverride;
  const totalBlockers = preCutGate ? preCutGate.blockers.length : criticalLintIssues.length;
  const totalWarnings = preCutGate ? preCutGate.warnings.length : warningLintIssues.length;

  const allSafe = safetyChecked.goggles && safetyChecked.focus8mm && safetyChecked.airAssist;
  const pctDone =
    machineState.jobLineTotal > 0
      ? Math.round((machineState.jobLineCurrent / machineState.jobLineTotal) * 100)
      : 0;

  const handleAddCustomMacro = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newMacroName.trim();
    const cleanCode = newMacroGcode.trim();
    if (!cleanName || !cleanCode) return;
    const created: GrblMacro = {
      id: `macro-custom-${Date.now()}`,
      name: cleanName.slice(0, 32),
      gcode: cleanCode.slice(0, 800),
      color: 'accent',
      builtin: false,
    };
    const next = [...customMacros, created];
    setCustomMacros(next);
    try {
      localStorage.setItem(CUSTOM_MACROS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
    setNewMacroName('');
    setNewMacroGcode('');
    setAddingMacro(false);
  };

  const handleDeleteCustomMacro = (id: string) => {
    const next = customMacros.filter((m) => m.id !== id);
    setCustomMacros(next);
    try {
      localStorage.setItem(CUSTOM_MACROS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const execSendCommand = async (cmd: string) => {
    if (onSendCommand) {
      await onSendCommand(cmd);
    } else {
      await grblController.sendCommand(cmd);
    }
  };

  const execHome = async () => {
    if (onHome) {
      await onHome();
    } else {
      await grblController.home();
    }
  };

  const execJog = async (axis: 'X' | 'Y' | 'Z', deltaMm: number, feedMmMin?: number) => {
    if (onJog) {
      await onJog(axis, deltaMm, feedMmMin);
    } else {
      await grblController.jog(axis, deltaMm, feedMmMin);
    }
  };

  const execSetWorkOrigin = async () => {
    if (onSetWorkOrigin) {
      await onSetWorkOrigin();
    } else {
      await grblController.setWorkOrigin();
    }
  };

  const execGoToOrigin = async () => {
    if (onGoToOrigin) {
      await onGoToOrigin();
    } else {
      await grblController.goToOrigin();
    }
  };

  const execDisconnect = async () => {
    if (onDisconnect) {
      await onDisconnect();
    } else {
      await grblController.disconnect();
    }
  };

  const execConnectVirtual = () => {
    setConnectError(null);
    if (onConnectVirtual) {
      onConnectVirtual();
    } else {
      grblController.connectVirtual(machine);
    }
  };

  const execPauseOrResume = async () => {
    if (machineState.jobPaused) {
      if (onResumeJob) {
        await onResumeJob();
      } else {
        await grblController.resumeJob();
      }
    } else {
      if (onPauseJob) {
        await onPauseJob();
      } else {
        await grblController.pauseJob();
      }
    }
  };

  const execCancelJob = async () => {
    if (onCancelJob) {
      await onCancelJob();
    } else {
      await grblController.cancelJob();
    }
  };

  const execEmergencyStop = async () => {
    if (onEmergencyStop) {
      await onEmergencyStop();
    } else {
      await grblController.emergencyStop();
    }
  };

  const execFeedOverride = async (deltaPct: number) => {
    if (onAdjustFeedOverride) {
      await onAdjustFeedOverride(deltaPct);
    } else {
      await grblController.adjustFeedOverride(deltaPct);
    }
  };

  const execPowerOverride = async (deltaPct: number) => {
    if (onAdjustPowerOverride) {
      await onAdjustPowerOverride(deltaPct);
    } else {
      await grblController.adjustPowerOverride(deltaPct);
    }
  };

  const handleExecuteMacro = async (macro: GrblMacro) => {
    if (!machineState.connected || machineState.jobRunning) return;
    setRunningMacroId(macro.id);
    try {
      if (onRunMacro) {
        await onRunMacro(macro.name, macro.gcode);
      } else {
        await grblController.runMacroLines(macro.name, macro.gcode);
      }
    } finally {
      setRunningMacroId(null);
    }
  };

  const handleConnectUsb = async (forcePicker = false) => {
    setConnectError(null);
    setConnectingUsb(true);
    try {
      const res = onConnectUsb
        ? await onConnectUsb(forcePicker, autoHomeOnConnect)
        : await grblController.connectWebSerialAuto(machine, {
            forcePicker,
            autoHome: autoHomeOnConnect,
          });
      if (!res.ok && res.error) {
        setConnectError(res.error);
      }
    } finally {
      setConnectingUsb(false);
    }
  };

  const handleSendManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdInput.trim()) return;
    await execSendCommand(cmdInput);
    setCmdInput('');
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-3.5 space-y-4 text-xs">
      {/* Hardware Selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-display font-semibold text-sm">Controle Laser (LightBurn)</span>
          <span
            className={`font-mono text-[11px] font-medium ${
              machineState.status === 'Alarm'
                ? 'text-[var(--danger)]'
                : machineState.connected
                ? 'text-[var(--success)]'
                : 'text-muted'
            }`}
          >
            {machineState.status}
          </span>
        </div>

        <select
          value={machine.id}
          onChange={(e) => {
            const found = machines.find((m) => m.id === e.target.value);
            if (found) onSelectMachine(found);
          }}
          className="w-full px-2.5 py-1.5 rounded-md border border-hairline surface-elevated text-xs font-medium"
        >
          {machines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>

        <div className="text-[11px] text-muted font-mono tabular-nums">
          Mesa {machine.bedWidthMm}×{machine.bedHeightMm}×{machine.zTravelMm} mm · {machine.laserPowerWatts}W ·{' '}
          {machine.equipmentType === 'cnc-spindle' ? 'CNC Spindle' : `Foco ${machine.focalLengthMm} mm`}
        </div>

        {/* Auto-Detect USB Machine & Laser Power Setup Trigger */}
        <button
          type="button"
          onClick={onOpenMachineSetup}
          className="w-full py-1.5 px-2.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 font-medium flex items-center justify-between gap-1.5 transition-colors"
        >
          <span className="flex items-center gap-1.5">
            <Usb className="w-3.5 h-3.5 text-cyan-400" />
            {detectedHardware?.status === 'detected'
              ? 'Hardware USB Detectado · Configurar'
              : 'Identificar Máquina USB / Laser'}
          </span>
          {machineSetupConfirmed && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
        </button>

        {/* Smart Laser Configuration Advisor Box */}
        <div className="p-2.5 rounded-lg border border-hairline surface-elevated space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">
              Sugestão p/ {recommendation.badge} ({material.name})
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {(
              [
                { id: 'best-for-job', label: 'Melhor p/ Opção', icon: Sparkles },
                { id: 'longevity', label: 'Vida Útil Laser', icon: HeartPulse },
                { id: 'speed', label: 'Velocidade', icon: Gauge },
                { id: 'manual', label: 'Manual', icon: Sliders },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectPresetMode(id)}
                className={`py-1 px-1.5 rounded border text-[10px] font-medium flex items-center justify-center gap-1 transition-colors ${
                  laserPresetMode === id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3 h-3" />
                {label}
              </button>
            ))}
          </div>
          <div className="text-[10px] text-muted leading-snug">{recommendation.summary}</div>
          <div className="flex items-center gap-1.5 text-[10px] text-emerald-300 font-medium">
            <Lock className="w-3 h-3 shrink-0" />
            Sequência travada: 1º Gravação → 2º Risco → 3º Corte
          </div>
        </div>
      </div>

      {/* Connection Controls (Auto USB Web Serial + Handshake + Auto-Home + Virtual GRBL) */}
      <div className="space-y-2">
        {isRemoteMode && remoteTargetStation && (
          <div className="p-2.5 rounded-lg border border-cyan-400/50 bg-cyan-500/10 space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-cyan-200">
              <span className="flex items-center gap-1.5 truncate">
                <Radio className="w-3.5 h-3.5 text-cyan-400 animate-pulse shrink-0" />
                Comandando Remoto: {remoteTargetStation.stationName}
              </span>
            </div>
            <p className="text-[10px] text-cyan-100/80 leading-snug">
              Conexão USB, Home, Jog, Foco, Framing, Console e Corte serão executados na máquina remota (porta USB
              padrão de lá). Saia do modo remoto no topo para voltar a comandar este PC.
            </p>
          </div>
        )}

        {!machineState.connected ? (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={connectingUsb}
                onClick={() => void handleConnectUsb(false)}
                className="py-2 px-2.5 rounded-md btn-accent font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                title={
                  isRemoteMode
                    ? `Conectar automaticamente na porta USB padrão do PC remoto "${remoteTargetStation?.stationName}"`
                    : 'Autodetecta porta serial, executa handshake GRBL ($I, $100, $101, $110, $130, $131), faz Auto-Home e alinha a chapa em (0,0)'
                }
              >
                <Plug className="w-3.5 h-3.5" />
                {connectingUsb
                  ? 'Conectando...'
                  : isRemoteMode
                    ? 'USB Remoto'
                    : 'Conectar USB'}
              </button>
              <button
                type="button"
                disabled={connectingUsb}
                onClick={execConnectVirtual}
                className="py-2 px-2.5 rounded-md border border-hairline hover:border-[var(--accent)] font-medium flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Power className="w-3.5 h-3.5" />
                {isRemoteMode ? 'Virtual Remoto' : 'GRBL Virtual'}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 px-1">
              <label className="flex items-center gap-1.5 text-[10.5px] text-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoHomeOnConnect}
                  onChange={(e) => setAutoHomeOnConnect(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Auto-Home ($H) e alinhar chapa em (0,0)</span>
              </label>
              {!isRemoteMode && (
                <button
                  type="button"
                  disabled={connectingUsb}
                  onClick={() => void handleConnectUsb(true)}
                  className="text-[10px] text-muted hover:text-[var(--accent)] underline underline-offset-2 shrink-0"
                  title="Selecionar manualmente outra porta serial USB"
                >
                  Trocar porta
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div
              className={`flex items-center justify-between p-2 rounded-md border ${
                isRemoteMode
                  ? 'border-cyan-400/50 bg-cyan-500/10'
                  : 'border-emerald-500/40 bg-emerald-500/10'
              }`}
            >
              <span
                className={`font-mono text-[11px] truncate flex items-center gap-1.5 ${
                  isRemoteMode ? 'text-cyan-200' : 'text-emerald-200'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isRemoteMode ? 'bg-cyan-400' : 'bg-emerald-400'
                  }`}
                />
                {machineState.portLabel}
              </span>
              <button
                type="button"
                onClick={() => void execDisconnect()}
                className="px-2 py-1 rounded text-[11px] text-[var(--danger)] hover:bg-red-500/10 flex items-center gap-1 whitespace-nowrap"
              >
                <Unplug className="w-3 h-3" /> Desconectar
              </button>
            </div>

            {/* Real Synced GRBL Handshake ($I, $100, $101, $110, $130, $131) + Home (0,0) Alignment */}
            <div className="p-2 rounded-md border border-hairline surface-elevated space-y-1.5 text-[10.5px]">
              <div className="flex items-center justify-between font-mono text-[10px] text-muted">
                <span>
                  $130×$131:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {machineState.hardwareLimitsMm?.x ?? machine.bedWidthMm}×
                    {machineState.hardwareLimitsMm?.y ?? machine.bedHeightMm} mm
                  </strong>
                </span>
                <span>
                  $30={machineState.sMax} · $32={machineState.laserModeEnabled ? 1 : 0}
                </span>
              </div>
              {machineState.hardwareProfile && !isRemoteMode && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[9.5px] text-subtle">
                  {machineState.hardwareProfile.firmwareName && (
                    <span className="text-cyan-300">$I {machineState.hardwareProfile.firmwareName}</span>
                  )}
                  {machineState.hardwareProfile.stepsPerMmX !== undefined && (
                    <span>$100={machineState.hardwareProfile.stepsPerMmX}</span>
                  )}
                  {machineState.hardwareProfile.stepsPerMmY !== undefined && (
                    <span>$101={machineState.hardwareProfile.stepsPerMmY}</span>
                  )}
                  {machineState.hardwareProfile.maxRateX !== undefined && (
                    <span>$110={machineState.hardwareProfile.maxRateX}</span>
                  )}
                </div>
              )}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={machineState.jobRunning}
                  onClick={() => void execHome()}
                  className={`flex-1 py-1.5 px-2 rounded font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                    machineState.status === 'Alarm' || !machineState.homed
                      ? 'bg-amber-500/20 border border-amber-400/60 text-amber-200 hover:bg-amber-500/30'
                      : 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25'
                  }`}
                >
                  <Home className="w-3.5 h-3.5" />
                  {machineState.homed ? 'Home (0,0) Alinhado · Refazer ($H)' : 'Fazer Home ($H) e Alinhar Chapa'}
                </button>
                {machineState.status === 'Alarm' && (
                  <button
                    type="button"
                    onClick={() => void execSendCommand('$X')}
                    className="py-1.5 px-2 rounded border border-red-400/50 bg-red-500/15 text-red-200 font-mono text-[10px] hover:bg-red-500/25"
                    title="Destravar alarme GRBL ($X)"
                  >
                    $X
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {connectError && (
          <div className="p-2.5 rounded-md border border-[var(--warning)] text-[11px] text-[var(--warning)] leading-snug">
            {connectError}
          </div>
        )}

        {machineState.connected && !machineState.laserModeEnabled && (
          <button
            type="button"
            onClick={() => void execSendCommand('$32=1')}
            className="w-full py-1.5 px-2.5 rounded-md border border-[var(--warning)] text-[var(--warning)] font-medium text-[11px]"
          >
            $32=0 detectado (Modo CNC) — Clique para ativar Modo Laser ($32=1)
          </button>
        )}
      </div>

      {/* Live DRO (X / Y / Z + Feed/Power) */}
      <div className="p-2.5 rounded-lg border border-hairline surface-elevated font-mono tabular-nums space-y-1.5">
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div>
            <div className="text-[10px] text-subtle">X (mm)</div>
            <div className="text-sm font-semibold">{machineState.wpos.x.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[10px] text-subtle">Y (mm)</div>
            <div className="text-sm font-semibold">{machineState.wpos.y.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[10px] text-subtle">Z (mm)</div>
            <div className="text-sm font-semibold">{machineState.wpos.z.toFixed(2)}</div>
          </div>
        </div>
        {machineState.connected && (
          <div className="flex items-center justify-between pt-1 border-t border-hairline text-[10px] text-muted">
            <span>Vel: {machineState.liveFeedMmMin} mm/min</span>
            <span>Laser S: {machineState.liveSpindleS}/{machineState.sMax}</span>
          </div>
        )}
      </div>

      {/* Move / Jog Pad (X, Y, Z) */}
      <div className="space-y-2 pt-2 border-t border-hairline">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-muted">Movimentação (Jog X/Y/Z)</span>
          <div className="flex gap-1">
            {[0.1, 1, 10, 50].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setJogStep(s)}
                className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                  jogStep === s ? 'btn-accent' : 'surface-elevated text-muted'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          <button
            type="button"
            disabled={!machineState.connected}
            onClick={() => void execHome()}
            className="p-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] flex items-center justify-center disabled:opacity-40"
            title="Homing ($H)"
          >
            <Home className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!machineState.connected}
            onClick={() => void execJog('Y', jogStep)}
            className="p-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] flex items-center justify-center disabled:opacity-40"
            title={`Y +${jogStep} mm`}
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!machineState.connected}
            onClick={() => void execSetWorkOrigin()}
            className="p-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] flex items-center justify-center font-mono text-[10px] disabled:opacity-40"
            title="Definir Origem (G92 X0 Y0 Z0)"
          >
            G92
          </button>
          <button
            type="button"
            disabled={!machineState.connected || machine.zTravelMm === 0}
            onClick={() => void execJog('Z', Math.min(10, jogStep), 600)}
            className="p-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] font-mono text-[10px] disabled:opacity-40"
            title="Subir eixo Z"
          >
            Z+
          </button>

          <button
            type="button"
            disabled={!machineState.connected}
            onClick={() => void execJog('X', -jogStep)}
            className="p-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] flex items-center justify-center disabled:opacity-40"
            title={`X -${jogStep} mm`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!machineState.connected}
            onClick={() => void execGoToOrigin()}
            className="p-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] flex items-center justify-center disabled:opacity-40"
            title="Ir para Origem (X0 Y0)"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!machineState.connected}
            onClick={() => void execJog('X', jogStep)}
            className="p-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] flex items-center justify-center disabled:opacity-40"
            title={`X +${jogStep} mm`}
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!machineState.connected || machine.zTravelMm === 0}
            onClick={() => void execJog('Z', -Math.min(10, jogStep), 600)}
            className="p-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] font-mono text-[10px] disabled:opacity-40"
            title="Descer eixo Z"
          >
            Z-
          </button>

          <div />
          <button
            type="button"
            disabled={!machineState.connected}
            onClick={() => void execJog('Y', -jogStep)}
            className="p-2 rounded border border-hairline surface-elevated hover:border-[var(--accent)] flex items-center justify-center disabled:opacity-40"
            title={`Y -${jogStep} mm`}
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!machineState.connected || machineState.jobRunning}
            onClick={onToggleFocus}
            className={`col-span-2 p-1.5 rounded border text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-40 ${
              focusActive
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-hairline surface-elevated text-muted hover:border-amber-400 hover:text-[var(--text-primary)]'
            }`}
          >
            <Target className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            {focusActive
              ? `Desligar Foco · 00:${String(focusRemainingSec).padStart(2, '0')}`
              : `Ponto Foco ${alignmentConfig.focusPowerPct.toFixed(1)}%`}
          </button>
        </div>
      </div>

      {/* Optical Alignment: Low-Power Focus Spot + Multi-Mode Framing (Rect / Contorno / 4 Cantos) */}
      <div className="p-2.5 rounded-lg border border-hairline surface-elevated space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5 text-amber-400" />
            Foco Visual & Framing Laser
          </span>
          <span className="text-[10px] font-mono tabular-nums text-amber-300">
            {alignmentConfig.focusPowerPct.toFixed(1)}% · {alignmentConfig.frameSpeedMmMin} mm/min
          </span>
        </div>

        {/* Safe Power & Framing Speed Sliders */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="flex justify-between text-[10px] text-subtle mb-0.5">
              <span>Potência Segura</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {alignmentConfig.focusPowerPct.toFixed(1)}%
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={10.0}
              step={0.5}
              value={alignmentConfig.focusPowerPct}
              onChange={(e) =>
                onChangeAlignmentConfig({ focusPowerPct: Number(e.target.value) })
              }
              className="w-full accent-amber-400"
            />
          </div>
          <div>
            <div className="flex justify-between text-[10px] text-subtle mb-0.5">
              <span>Velocidade Frame</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {alignmentConfig.frameSpeedMmMin}
              </span>
            </div>
            <input
              type="range"
              min={600}
              max={4000}
              step={100}
              value={alignmentConfig.frameSpeedMmMin}
              onChange={(e) =>
                onChangeAlignmentConfig({ frameSpeedMmMin: Number(e.target.value) })
              }
              className="w-full accent-[var(--accent)]"
            />
          </div>
        </div>

        {/* Safety Auto-Off Timer & Laser-On during Framing */}
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <label className="flex items-center gap-1.5 cursor-pointer text-muted">
            <input
              type="checkbox"
              checked={alignmentConfig.frameWithLaser}
              onChange={(e) =>
                onChangeAlignmentConfig({ frameWithLaser: e.target.checked })
              }
              className="accent-amber-400"
            />
            Feixe baixo no Framing
          </label>
          <div className="flex items-center gap-1">
            <span className="text-subtle">Auto-OFF:</span>
            {([30, 60, 120] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onChangeAlignmentConfig({ autoOffSeconds: sec })}
                className={`px-1.5 py-0.5 rounded border font-mono tabular-nums ${
                  alignmentConfig.autoOffSeconds === sec
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-semibold'
                    : 'border-hairline text-muted'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>

        {/* 3 Multi-Mode Framing Buttons + Stop */}
        {framingActive ? (
          <div className="space-y-1.5">
            {framingCornerIndex !== null && (
              <div className="text-[10px] font-mono text-amber-300 text-center">
                Conferindo Canto {framingCornerIndex + 1} de 4...
              </div>
            )}
            <button
              type="button"
              onClick={onStopFrame}
              className="w-full py-1.5 px-2.5 rounded-md bg-red-600 hover:bg-red-500 text-white font-semibold text-[11px] flex items-center justify-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5" />
              Parar Framing Agora (M5)
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                ['rect', 'Retangular'],
                ['contour', 'Contorno Real'],
                ['corners', '4 Cantos'],
              ] as Array<[LaserFrameMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                disabled={!machineState.connected || machineState.jobRunning}
                onClick={() => {
                  onChangeAlignmentConfig({ frameMode: mode });
                  onRunFrame(mode);
                }}
                className={`py-1.5 px-1.5 rounded border text-[10px] font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-40 ${
                  alignmentConfig.frameMode === mode
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-hairline surface-panel text-muted hover:text-[var(--text-primary)] hover:border-[var(--accent)]'
                }`}
                title={
                  mode === 'rect'
                    ? 'Percorre o retângulo da área total do projeto'
                    : mode === 'contour'
                      ? 'Percorre o contorno real (Rubber-Band) acompanhando o formato das peças'
                      : 'Para 1,2s com ponto de foco baixo em cada um dos 4 cantos extremos'
                }
              >
                <Frame className="w-3 h-3 shrink-0" />
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Start From + 9-Point Origin Grid + 1-Click Center Alignment (LightBurn style) */}
      <div className="pt-2 border-t border-hairline space-y-2.5">
        {/* 1-Click Center-of-Piece Alignment Mode */}
        {(() => {
          const isCenterMode = startFrom === 'current-position' && jobOrigin === 'center';
          const bw = Math.max(0, gcodeProgram.boundsMm.maxX - gcodeProgram.boundsMm.minX);
          const bh = Math.max(0, gcodeProgram.boundsMm.maxY - gcodeProgram.boundsMm.minY);
          return (
            <div
              className={`p-2.5 rounded-lg border space-y-1.5 transition-colors ${
                isCenterMode
                  ? 'border-emerald-500/50 bg-emerald-500/10'
                  : 'border-hairline surface-elevated'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onChangeStartFrom('current-position');
                  onChangeJobOrigin('center');
                }}
                className={`w-full py-1.5 px-2 rounded-md font-semibold text-[11px] flex items-center justify-center gap-1.5 transition-colors ${
                  isCenterMode
                    ? 'bg-emerald-600 text-white'
                    : 'border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                {isCenterMode
                  ? 'Alinhamento pelo Centro ATIVO (G92)'
                  : 'Alinhar pelo Centro da Peça (Posição Atual)'}
              </button>
              <div className="text-[10px] text-muted leading-snug">
                {isCenterMode ? (
                  <>
                    Posicione a mira do laser no <strong>centro físico da peça</strong>. O desenho (
                    <span className="font-mono text-emerald-300">
                      {bw.toFixed(1)}×{bh.toFixed(1)} mm
                    </span>
                    ) será gravado simetricamente de{' '}
                    <span className="font-mono text-slate-200">
                      X -{(bw / 2).toFixed(1)} a +{(bw / 2).toFixed(1)} mm
                    </span>{' '}
                    e{' '}
                    <span className="font-mono text-slate-200">
                      Y -{(bh / 2).toFixed(1)} a +{(bh / 2).toFixed(1)} mm
                    </span>
                    .
                  </>
                ) : (
                  'Ideal para gravar nomes/logos centralizados: mire o laser no meio da peça e o software centraliza automaticamente.'
                )}
              </div>
            </div>
          );
        })()}

        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 space-y-1.5">
            <span className="block text-[11px] font-medium text-muted">Iniciar De (Start From)</span>
            <select
              value={startFrom}
              onChange={(e) => onChangeStartFrom(e.target.value as StartFromMode)}
              className="w-full px-2 py-1.5 rounded border border-hairline surface-elevated text-xs"
            >
              <option value="absolute">Coordenadas Absolutas</option>
              <option value="current-position">Posição Atual (G92)</option>
              <option value="user-origin">Origem do Usuário</option>
            </select>
            <button
              type="button"
              disabled={!machineState.connected || machineState.jobRunning}
              onClick={() => onRunFrame()}
              className="w-full py-1.5 px-2.5 rounded border border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent-soft)] font-medium flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Frame className="w-3.5 h-3.5" />
              {startFrom === 'current-position' && jobOrigin === 'center'
                ? 'Framing pelo Centro'
                : `Framing (${
                    alignmentConfig.frameMode === 'contour'
                      ? 'Contorno'
                      : alignmentConfig.frameMode === 'corners'
                        ? '4 Cantos'
                        : 'Retangular'
                  })`}
            </button>
          </div>

          <div className="shrink-0">
            <span className="block text-[10px] text-subtle text-center mb-1">Âncora 3×3</span>
            <div className="grid grid-cols-3 gap-1 p-1.5 rounded border border-hairline surface-elevated">
              {ORIGIN_GRID.map((anchor) => (
                <button
                  key={anchor}
                  type="button"
                  onClick={() => onChangeJobOrigin(anchor)}
                  title={anchor === 'center' ? 'Centro do desenho' : anchor}
                  className={`w-4 h-4 rounded-sm border transition-colors ${
                    jobOrigin === anchor
                      ? 'bg-[var(--accent)] border-[var(--accent)]'
                      : 'border-hairline hover:border-[var(--text-muted)]'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Pre-flight Safety Interlock & Execution */}
      <div className="pt-2 border-t border-hairline space-y-2">
        <div className="text-[11px] font-medium text-muted flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
          Checklist Pré-Corte ({machine.moduleName})
        </div>
        <div className="space-y-1 text-[11px]">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={safetyChecked.goggles}
              onChange={(e) => setSafetyChecked((s) => ({ ...s, goggles: e.target.checked }))}
              className="accent-[var(--accent)]"
            />
            <span>Óculos proteção 450 nm e área livre</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={safetyChecked.focus8mm}
              onChange={(e) => setSafetyChecked((s) => ({ ...s, focus8mm: e.target.checked }))}
              className="accent-[var(--accent)]"
            />
            <span>Foco calibrado ({machine.focalLengthMm} mm) sobre a chapa</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={safetyChecked.airAssist}
              onChange={(e) => setSafetyChecked((s) => ({ ...s, airAssist: e.target.checked }))}
              className="accent-[var(--accent)]"
            />
            <span>Bomba de Air Assist e exaustão ligados</span>
          </label>
        </div>

        {/* Pre-Cut Quality Shield: Closures, Mechanical Joints, Structure & G-Code Bed Safety */}
        <div
          className={`p-2.5 rounded-md border text-[10.5px] space-y-2 ${
            effectiveCutBlocked
              ? 'border-red-500/60 bg-red-500/12 text-red-100'
              : cutBlocked && manualCutOverride
                ? 'border-amber-400/75 bg-amber-500/15 text-amber-100'
                : totalWarnings > 0
                  ? 'border-amber-500/45 bg-amber-500/10 text-amber-100'
                  : 'border-emerald-500/45 bg-emerald-500/10 text-emerald-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-semibold">
            <span className="flex items-center gap-1.5">
              {effectiveCutBlocked ? (
                <AlertOctagon className="w-3.5 h-3.5 text-red-400 shrink-0" />
              ) : cutBlocked && manualCutOverride ? (
                <Unlock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              ) : totalWarnings > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              Escudo Pré-Corte · Fechamento & Encaixes
            </span>
            <span className="font-mono text-[10px]">
              {effectiveCutBlocked
                ? `BLOQUEADO (${totalBlockers})`
                : cutBlocked && manualCutOverride
                  ? 'LIBERADO MANUAL'
                  : totalWarnings > 0
                    ? `${totalWarnings} aviso(s)`
                    : 'APROVADO'}
            </span>
          </div>

          {/* 4-Pillar Status Matrix */}
          {preCutGate && (
            <div className="grid grid-cols-2 gap-1.5">
              {preCutGate.pillars.map((pillar) => (
                <div
                  key={pillar.id}
                  className={`px-2 py-1 rounded border text-[9.5px] leading-tight ${
                    pillar.status === 'fail'
                      ? 'border-red-500/50 bg-red-950/50 text-red-200'
                      : pillar.status === 'warning'
                        ? 'border-amber-500/40 bg-amber-950/40 text-amber-200'
                        : 'border-emerald-500/35 bg-emerald-950/35 text-emerald-200'
                  }`}
                >
                  <div className="font-semibold flex items-center justify-between gap-1">
                    <span className="truncate">{pillar.label}</span>
                    <span>
                      {pillar.status === 'fail' ? '✕' : pillar.status === 'warning' ? '!' : '✓'}
                    </span>
                  </div>
                  <div className="opacity-85 truncate mt-0.5" title={pillar.detail}>
                    {pillar.detail}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!cutBlocked && totalWarnings === 0 ? (
            <div className="text-[10px] opacity-90">
              Fechamentos 0.00 mm · Encaixes p/ {material.thicknessMm} mm · Mesa {machine.bedWidthMm}×{machine.bedHeightMm} mm · M5 seguro
              {gcodeProgram.rapidSavedMm && gcodeProgram.rapidSavedMm > 1
                ? ` · -${gcodeProgram.rapidSavedMm.toFixed(0)} mm G0`
                : ''}
              {gcodeProgram.tabsInserted ? ` · ${gcodeProgram.tabsInserted} tabs` : ''}.
            </div>
          ) : (
            <div className="space-y-1.5">
              {(preCutGate
                ? [...preCutGate.blockers, ...preCutGate.warnings].slice(0, 3)
                : gcodeProgram.lintIssues.slice(0, 3).map((i, idx) => ({
                    id: `${i.code}-${idx}`,
                    code: i.code,
                    title: `L${i.lineNumber} [${i.code}]`,
                    message: i.message,
                    suggestedFix: 'Corrija antes de iniciar o corte.',
                    issueId: undefined as string | undefined,
                  }))
              ).map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    if (item.issueId && onFocusValidationIssue) {
                      onFocusValidationIssue(item.issueId);
                    }
                  }}
                  className={`p-1.5 rounded bg-black/25 border border-white/10 text-[10px] leading-snug space-y-0.5 ${
                    item.issueId && onFocusValidationIssue
                      ? 'cursor-pointer hover:border-fuchsia-400/70 hover:bg-fuchsia-500/10 transition-colors'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-semibold">{item.title}</span>
                    {item.issueId && onFocusValidationIssue && (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onFocusValidationIssue(item.issueId!);
                        }}
                        className="px-1.5 py-0.5 rounded border border-fuchsia-400/60 bg-fuchsia-500/20 hover:bg-fuchsia-500/35 text-fuchsia-100 text-[9.5px] font-medium flex items-center gap-0.5 shrink-0"
                        title="Ir para o projeto 2D e destacar o erro em magenta"
                      >
                        <Eye className="w-2.5 h-2.5" />
                        Ver no 2D
                      </button>
                    )}
                  </div>
                  <div className="opacity-90">{item.message}</div>
                  <div className="text-[9.5px] text-amber-200/95">
                    <strong>Como corrigir:</strong> {item.suggestedFix}
                  </div>
                </div>
              ))}

              {/* Guided 1-click Repair Actions */}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {preCutGate && preCutGate.autoFixableCount > 0 && onAutoFixIssues && (
                  <button
                    type="button"
                    onClick={onAutoFixIssues}
                    className="flex-1 py-1.5 px-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[10.5px] flex items-center justify-center gap-1"
                  >
                    <Wrench className="w-3 h-3" />
                    Auto-Corrigir ({preCutGate.autoFixableCount})
                  </button>
                )}
                {preCutGate && preCutGate.openVectorCount > 0 && onOpenLassoForOpenVectors && (
                  <button
                    type="button"
                    onClick={onOpenLassoForOpenVectors}
                    className="py-1.5 px-2 rounded border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 font-semibold text-[10.5px] flex items-center gap-1"
                  >
                    <Lasso className="w-3 h-3" />
                    Laço Unir
                  </button>
                )}
                {onOpenValidatorTab && (
                  <button
                    type="button"
                    onClick={onOpenValidatorTab}
                    className="py-1.5 px-2 rounded border border-white/20 hover:bg-white/10 text-[10.5px] font-medium"
                  >
                    Abrir Validador
                  </button>
                )}
              </div>

              {/* Conscious Manual Cut Override (allows operator to cut despite detected errors) */}
              {cutBlocked && onToggleManualCutOverride && (
                <label
                  className={`flex items-start gap-2 p-2 rounded border cursor-pointer transition-colors ${
                    manualCutOverride
                      ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                      : 'border-amber-500/35 bg-black/30 text-amber-200/90 hover:border-amber-400/60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={manualCutOverride}
                    onChange={(e) => onToggleManualCutOverride(e.target.checked)}
                    className="mt-0.5 accent-amber-400"
                  />
                  <div className="space-y-0.5 text-[10px] leading-snug">
                    <div className="font-semibold flex items-center gap-1">
                      <Unlock className="w-3 h-3 text-amber-300 shrink-0" />
                      Liberar corte manualmente (ciente dos erros)
                    </div>
                    <div className="opacity-85">
                      {manualCutOverride
                        ? 'Liberação manual ativa — você assumiu o risco dos erros listados acima.'
                        : 'Marque para liberar o botão Iniciar Corte mesmo com falhas críticas detectadas.'}
                    </div>
                  </div>
                </label>
              )}
            </div>
          )}
        </div>

        {/* Machine Batch Repeat Selector (1x, 2x, 3x ... 50x) */}
        {!machineState.jobRunning && onChangeRequestedBatchCopies && (
          <div className="rounded-md border border-hairline surface-elevated p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium flex items-center gap-1.5">
                <Repeat className="w-3.5 h-3.5 text-sky-400" />
                Corte em Lote (Repetir na Máquina)
              </span>
              {requestedBatchCopies > 1 && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-mono text-[10px] font-semibold">
                  {requestedBatchCopies}× cópias
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChangeRequestedBatchCopies(n)}
                  className={`flex-1 py-1 rounded border text-[11px] font-mono font-semibold transition-colors ${
                    requestedBatchCopies === n
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {n}×
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={50}
                value={requestedBatchCopies}
                onChange={(e) =>
                  onChangeRequestedBatchCopies(
                    Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1)))
                  )
                }
                className="w-12 px-1.5 py-1 rounded border border-hairline surface-panel text-center font-mono text-[11px] text-[var(--text-primary)]"
                title="Quantas vezes deseja repetir este corte (1 a 50)"
              />
            </div>
            {requestedBatchCopies > 1 && (
              <p className="text-[10px] text-muted leading-snug">
                A máquina pausa com segurança após cada cópia (com som + Push) para você trocar a chapa antes da próxima.
              </p>
            )}
          </div>
        )}

        {/* Safe Workshop Pause Between Batch Copies */}
        {!machineState.jobRunning && batchCutState?.awaitingNextCopy && (
          <div className="rounded-md border border-emerald-500/50 bg-emerald-500/12 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Cópia {batchCutState.completedCopies} de {batchCutState.totalCopies} concluída!
              </span>
              <span className="font-mono text-[10px] text-emerald-200/80">
                Chapa {batchCutState.sheetIndex + 1}
              </span>
            </div>
            <p className="text-[10.5px] text-emerald-100/90 leading-snug">
              Troque a madeira/chapa na mesa da laser, confira o foco e clique abaixo para iniciar a{' '}
              <strong>
                Cópia {batchCutState.completedCopies + 1} de {batchCutState.totalCopies}
              </strong>
              .
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!machineState.connected || !allSafe || effectiveCutBlocked}
                onClick={onStartNextBatchCopy}
                className="flex-1 py-1.5 px-2.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <Play className="w-3.5 h-3.5" />
                Iniciar Cópia {batchCutState.completedCopies + 1}/{batchCutState.totalCopies}
              </button>
              <button
                type="button"
                onClick={onCancelBatchQueue}
                className="py-1.5 px-2.5 rounded border border-white/20 hover:bg-white/10 text-[11px] text-muted"
              >
                Encerrar Lote
              </button>
            </div>
          </div>
        )}

        {/* Job Action Buttons */}
        <div className="grid grid-cols-2 gap-1.5 pt-1">
          {!machineState.jobRunning ? (
            <>
              <button
                type="button"
                disabled={!machineState.connected || !allSafe || effectiveCutBlocked}
                onClick={() => onRequestStartCut(gcodeProgram.lines)}
                className={`col-span-2 py-2 px-3 rounded-md font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 ${
                  cutBlocked && manualCutOverride
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    : 'btn-accent'
                }`}
              >
                {effectiveCutBlocked ? (
                  <Lock className="w-4 h-4" />
                ) : cutBlocked && manualCutOverride ? (
                  <Unlock className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                {effectiveCutBlocked
                  ? `Corte Bloqueado · Corrija ${totalBlockers} Falha(s) Crítica(s)`
                  : cutBlocked && manualCutOverride
                    ? `Iniciar Corte (Liberado Manualmente · ${gcodeProgram.lines.length} linhas)`
                    : requestedBatchCopies > 1
                      ? `${isRemoteMode ? 'Iniciar Lote Remoto' : 'Iniciar Lote'} · Cópia 1/${requestedBatchCopies} (${gcodeProgram.lines.length} linhas)`
                      : isRemoteMode
                        ? `Iniciar Corte Remoto (${gcodeProgram.lines.length} linhas)`
                        : `Iniciar Corte (${gcodeProgram.lines.length} linhas)`}
              </button>
              {machineState.connected && machineState.status === 'Alarm' && (
                <button
                  type="button"
                  onClick={() => void execSendCommand('$X')}
                  className="col-span-2 py-1.5 px-3 rounded-md border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 font-semibold text-[11px] flex items-center justify-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Destravar Alarme ($X) e Liberar Máquina
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void execPauseOrResume()}
                className="py-2 px-2.5 rounded-md border border-[var(--warning)] text-[var(--warning)] font-medium flex items-center justify-center gap-1.5"
              >
                {machineState.jobPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                {machineState.jobPaused ? 'Retomar (~)' : 'Pausar (!)'}
              </button>
              <button
                type="button"
                onClick={() => void execCancelJob()}
                className="py-2 px-2.5 rounded-md border border-red-500/60 bg-red-500/15 hover:bg-red-500/25 text-red-200 font-semibold flex items-center justify-center gap-1.5"
                title="Para o laser, cancela o corte, remove da fila e devolve a máquina em Idle sem travar"
              >
                <Square className="w-3.5 h-3.5" />
                Cancelar Corte
              </button>
              <button
                type="button"
                onClick={() => void execEmergencyStop()}
                className="col-span-2 py-1.5 px-3 rounded-md bg-[#dc2626] hover:bg-red-500 text-white font-semibold flex items-center justify-center gap-1.5 text-[11px]"
              >
                <AlertOctagon className="w-3.5 h-3.5" />
                PARADA DE EMERGÊNCIA (0x18)
              </button>
            </>
          )}
        </div>

        {/* Progress, Active G-Code Line & Overrides */}
        {machineState.jobRunning && (
          <div className="space-y-1.5 pt-1">
            <div className="flex justify-between items-center font-mono text-[11px] tabular-nums">
              <span className="flex items-center gap-1.5">
                Progresso do Corte
                {batchCutState && batchCutState.totalCopies > 1 && (
                  <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-semibold">
                    Lote {batchCutState.completedCopies + 1}/{batchCutState.totalCopies}
                  </span>
                )}
              </span>
              <span>
                {pctDone}% ({machineState.jobLineCurrent}/{machineState.jobLineTotal})
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full surface-elevated overflow-hidden">
              <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${pctDone}%` }} />
            </div>
            {machineState.activeLineText && (
              <div className="px-2 py-1 rounded border border-amber-400/40 bg-amber-500/10 font-mono text-[10px] text-amber-200 truncate">
                <span className="text-amber-400 font-semibold">
                  L{machineState.activeLineIndex >= 0 ? machineState.activeLineIndex + 1 : machineState.jobLineCurrent}:
                </span>{' '}
                {machineState.activeLineText}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[10px]">
              <div className="flex items-center justify-between p-1.5 rounded border border-hairline">
                <span>Vel. {machineState.feedOverridePct}%</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => void execFeedOverride(-10)}
                    className="px-1.5 rounded surface-elevated"
                  >
                    -
                  </button>
                  <button
                    type="button"
                    onClick={() => void execFeedOverride(10)}
                    className="px-1.5 rounded surface-elevated"
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between p-1.5 rounded border border-hairline">
                <span>Pot. {machineState.powerOverridePct}%</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => void execPowerOverride(-10)}
                    className="px-1.5 rounded surface-elevated"
                  >
                    -
                  </button>
                  <button
                    type="button"
                    onClick={() => void execPowerOverride(10)}
                    className="px-1.5 rounded surface-elevated"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Cut Error Logs + Exact Stop Location + Rewind & Safe Resume */}
        <div className="pt-2 border-t border-hairline space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold flex items-center gap-1.5 text-cyan-300">
              <History className="w-3.5 h-3.5" />
              Logs de Erros & Retomada
              {cutErrorLogs.length > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 font-mono text-[9.5px]">
                  {cutErrorLogs.length}
                </span>
              )}
            </span>
            {cutErrorLogs.length > 0 && (
              <div className="flex items-center gap-1">
                {onExportCutErrorLogs && (
                  <button
                    type="button"
                    onClick={onExportCutErrorLogs}
                    className="px-1.5 py-0.5 rounded border border-hairline hover:border-cyan-400/60 text-[10px] text-muted hover:text-[var(--text-primary)] flex items-center gap-1"
                    title="Exportar histórico completo de erros de corte (.txt)"
                  >
                    <Download className="w-2.5 h-2.5" />
                    .txt
                  </button>
                )}
                {onClearCutErrorLogs && (
                  <button
                    type="button"
                    onClick={onClearCutErrorLogs}
                    className="px-1.5 py-0.5 rounded border border-hairline hover:border-red-400/60 text-[10px] text-muted hover:text-red-300"
                    title="Limpar todos os logs salvos"
                  >
                    Limpar
                  </button>
                )}
              </div>
            )}
          </div>

          {!activeCutLog ? (
            <div className="p-2 rounded-md border border-hairline surface-elevated text-[10px] text-muted leading-snug">
              Nenhum erro de corte gravado. Se houver alarme GRBL, queda USB, parada de emergência ou cancelamento,
              a linha exata e a posição X/Y serão salvas aqui para continuar de onde parou (ou voltar algumas linhas).
            </div>
          ) : (
            <div className="p-2.5 rounded-lg border border-cyan-500/45 bg-cyan-950/20 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold ${
                        activeCutLog.severity === 'alarm'
                          ? 'bg-red-500/25 text-red-200 border border-red-400/50'
                          : activeCutLog.severity === 'disconnected'
                            ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50'
                            : 'bg-fuchsia-500/25 text-fuchsia-200 border border-fuchsia-400/50'
                      }`}
                    >
                      {activeCutLog.severity === 'alarm'
                        ? 'ALARME GRBL'
                        : activeCutLog.severity === 'error'
                          ? 'ERRO GRBL'
                          : activeCutLog.severity === 'disconnected'
                            ? 'QUEDA USB'
                            : 'CANCELADO'}
                    </span>
                    <span className="font-mono text-[10px] text-cyan-200 font-semibold">
                      Parou em L{activeCutLog.stoppedLineIndex + 1}/{activeCutLog.totalLines} ({activeCutLog.progressPct}%)
                    </span>
                    {activeCutLog.resumedAtIso && (
                      <span className="text-[9.5px] text-emerald-300 font-mono">
                        · Retomado
                      </span>
                    )}
                  </div>
                  <div className="text-[10.5px] font-medium text-[var(--text-primary)] truncate mt-1">
                    {activeCutLog.projectName} · Chapa {activeCutLog.sheetIndex + 1}
                  </div>
                  <div className="text-[10px] text-muted">
                    {new Date(activeCutLog.timestampIso).toLocaleString('pt-BR')} · Posição X
                    {activeCutLog.stoppedPosMm.x.toFixed(1)} Y{activeCutLog.stoppedPosMm.y.toFixed(1)} mm
                  </div>
                </div>
                {onFocusCutStopOnCanvas && (
                  <button
                    type="button"
                    onClick={() => onFocusCutStopOnCanvas(activeCutLog)}
                    className="px-2 py-1 rounded border border-cyan-400/60 bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-100 text-[10px] font-semibold flex items-center gap-1 shrink-0"
                    title="Abrir o projeto 2D e marcar exatamente onde o corte parou"
                  >
                    <Eye className="w-3 h-3" />
                    Ver no 2D
                  </button>
                )}
              </div>

              <div className="px-2 py-1 rounded bg-black/35 border border-white/10 font-mono text-[10px] space-y-0.5">
                <div className="text-red-200/95 truncate" title={activeCutLog.reason}>
                  Motivo: {activeCutLog.reason}
                </div>
                <div className="text-amber-200 truncate" title={activeCutLog.stoppedLineText}>
                  Linha L{activeCutLog.stoppedLineIndex + 1}: {activeCutLog.stoppedLineText}
                </div>
              </div>

              {/* Rewind Controls ("voltar algumas linhas atrás") */}
              {activeCutLog.gcodeLines && activeCutLog.gcodeLines.length > 0 && onResumeFromCutLog && (
                <div className="space-y-1.5 pt-1 border-t border-white/10">
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-medium text-cyan-200 flex items-center gap-1">
                      <RotateCcw className="w-3 h-3" />
                      Voltar linhas antes de continuar:
                    </span>
                    <span className="font-mono text-muted">
                      {rewindLines === 0 ? 'Ponto exato' : `-${rewindLines} linha(s)`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {[0, 3, 5, 10, 20].map((rw) => (
                      <button
                        key={rw}
                        type="button"
                        onClick={() => setRewindLines(rw)}
                        className={`flex-1 py-1 rounded border font-mono text-[10px] font-semibold transition-colors ${
                          rewindLines === rw
                            ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                            : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {rw === 0 ? 'Exato' : `-${rw}`}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={rewindLines}
                      onChange={(e) =>
                        setRewindLines(Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0))))
                      }
                      className="w-11 px-1 py-1 rounded border border-hairline surface-panel text-center font-mono text-[10px]"
                      title="Quantas linhas voltar atrás (0 a 200)"
                    />
                  </div>

                  {resumePreview && (
                    <div className="px-2 py-1 rounded bg-emerald-950/40 border border-emerald-500/35 text-[9.5px] font-mono text-emerald-200 space-y-0.5">
                      <div className="truncate" title={resumePreview.firstResumedLineText}>
                        Retomará na <strong>L{resumePreview.resumeSourceLineNumber}</strong>: {resumePreview.firstResumedLineText}
                      </div>
                      <div className="text-emerald-300/80">
                        Reposiciona com laser OFF (M5 → G0 X{resumePreview.startPosMm.x.toFixed(1)} Y
                        {resumePreview.startPosMm.y.toFixed(1)}) · {resumePreview.lines.length} linhas restantes
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!machineState.connected || machineState.jobRunning || !allSafe}
                    onClick={() => onResumeFromCutLog(activeCutLog, rewindLines)}
                    className="w-full py-1.5 px-2.5 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-40"
                    title={
                      !machineState.connected
                        ? 'Conecte a máquina primeiro'
                        : !allSafe
                          ? 'Marque os 3 itens do Checklist Pré-Corte acima'
                          : 'Retomar o corte com reposicionamento seguro (M5 → G0 → Laser)'
                    }
                  >
                    <Play className="w-3.5 h-3.5" />
                    {resumePreview
                      ? `Continuar Corte da L${resumePreview.resumeSourceLineNumber} (${rewindLines === 0 ? 'Exato' : `-${rewindLines} linhas`})`
                      : 'Continuar Corte'}
                  </button>
                </div>
              )}

              {/* History selector when multiple error logs exist */}
              {cutErrorLogs.length > 1 && (
                <div className="pt-1 border-t border-white/10 space-y-1">
                  <button
                    type="button"
                    onClick={() => setShowAllCutLogs((v) => !v)}
                    className="text-[10px] text-cyan-300 hover:underline"
                  >
                    {showAllCutLogs
                      ? 'Ocultar histórico anterior'
                      : `Ver histórico anterior (${cutErrorLogs.length - 1} outro(s) registro(s))`}
                  </button>
                  {showAllCutLogs && (
                    <div className="max-h-32 overflow-y-auto space-y-1 pr-0.5">
                      {cutErrorLogs.map((entry) => {
                        const isCurrent = entry.id === activeCutLog.id;
                        return (
                          <div
                            key={entry.id}
                            onClick={() => setSelectedCutLogId(entry.id)}
                            className={`px-2 py-1 rounded border text-[10px] flex items-center justify-between gap-1.5 cursor-pointer ${
                              isCurrent
                                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                                : 'border-hairline bg-black/20 text-muted hover:border-white/25'
                            }`}
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-mono font-semibold">L{entry.stoppedLineIndex + 1}</span> ·{' '}
                              {entry.projectName} ({entry.progressPct}%)
                            </div>
                            {onDeleteCutErrorLog && (
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  onDeleteCutErrorLog(entry.id);
                                }}
                                className="p-0.5 text-subtle hover:text-red-400 shrink-0"
                                title="Apagar este registro"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Remote Cutting Station & Fire-and-Forget Remote Job Queue */}
      <div className="pt-2 border-t border-hairline space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
            <UploadCloud className="w-3.5 h-3.5" />
            Corte Remoto & App iPhone
          </span>
          <button
            type="button"
            onClick={onOpenIphoneModal}
            className="px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-[10px] font-medium text-emerald-200 flex items-center gap-1"
          >
            <Smartphone className="w-3 h-3" />
            QR iPhone
          </button>
        </div>

        {!isSignedIn ? (
          <div className="p-2.5 rounded-lg border border-hairline surface-elevated space-y-2">
            <p className="text-[11px] text-muted leading-snug">
              Faça login na sua conta para transformar este PC em uma estação de corte remota, enviar projetos de
              outro computador e acompanhar o progresso no iPhone.
            </p>
            <button
              type="button"
              onClick={onOpenAccountModal}
              className="w-full py-1.5 rounded-md btn-accent font-semibold text-[11px]"
            >
              Entrar na Conta para Ativar Corte Remoto
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Host Station Registration (This PC) */}
            <div
              className={`p-2.5 rounded-lg border space-y-2 ${
                hostStationEnabled
                  ? 'border-emerald-500/50 bg-emerald-500/10'
                  : 'border-hairline surface-elevated'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      hostStationEnabled && machineState.connected
                        ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                        : hostStationEnabled
                          ? 'bg-amber-400 animate-pulse'
                          : 'bg-slate-600'
                    }`}
                  />
                  <span className="font-semibold text-[11px] truncate">
                    Modo Estação (Receber Cortes)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleHostStation(!hostStationEnabled)}
                  className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                    hostStationEnabled
                      ? 'bg-emerald-500 text-slate-950'
                      : 'border border-hairline text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {hostStationEnabled ? 'ATIVO' : 'ATIVAR'}
                </button>
              </div>

              <input
                type="text"
                value={stationName}
                onChange={(e) => onChangeStationName(e.target.value)}
                placeholder="Nome desta estação (ex: PC Oficina Laser)"
                className="w-full px-2 py-1 rounded border border-hairline surface-panel text-[11px]"
              />

              <div className="text-[10px] text-muted leading-snug">
                {hostStationEnabled
                  ? machineState.connected
                    ? 'Online! Este PC executará automaticamente arquivos enviados de outros computadores, mesmo depois que você fechar o outro PC.'
                    : 'Conecte a máquina (USB ou GRBL Virtual) para executar cortes recebidos remotamente.'
                  : 'Ative no computador ligado à máquina laser para receber trabalhos de qualquer outro PC da sua conta.'}
              </div>
            </div>

            {/* Online Stations List & Send Remote Cut */}
            <div className="space-y-1.5">
              {(() => {
                const offlineRemovableCount = remoteStations.filter(
                  (st) => st.id !== stationId && !isStationPcOnline(st)
                ).length;
                return (
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-muted flex items-center justify-between gap-2">
                    <span>Estações na Conta ({remoteStations.length})</span>
                    {offlineRemovableCount > 0 && onCleanupOfflineStations && (
                      <button
                        type="button"
                        onClick={() => void onCleanupOfflineStations()}
                        className="px-1.5 py-0.5 rounded border border-red-500/35 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[9.5px] font-medium normal-case tracking-normal flex items-center gap-1"
                        title="Excluir todas as máquinas remotas offline que não estão em uso"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                        Limpar offline ({offlineRemovableCount})
                      </button>
                    )}
                  </div>
                );
              })()}

              {remoteStations.length === 0 ? (
                <div className="p-2 rounded border border-hairline surface-elevated text-[10px] text-muted">
                  Nenhuma estação ativa encontrada. Abra o Cut And Grave no computador da oficina com o mesmo login.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {remoteStations.map((st) => {
                    const availability = getStationAvailability(st);
                    const isCutting = availability === 'cutting' || availability === 'paused';
                    const isLaserReady = isCutting || availability === 'laser_ready';
                    const isPcOnline = availability !== 'offline';
                    const isReady = isLaserReady && st.acceptingRemoteJobs;
                    const isThisPc = st.id === stationId;
                    const canDeleteStation = !isThisPc && Boolean(onDeleteRemoteStation);
                    return (
                      <div
                        key={st.id}
                        className={`p-2 rounded-lg border space-y-1.5 ${
                          isCutting
                            ? 'border-orange-500/55 bg-orange-500/10'
                            : 'border-hairline surface-elevated'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isCutting
                                  ? 'bg-orange-400 animate-pulse'
                                  : isReady
                                    ? 'bg-emerald-400'
                                    : isLaserReady
                                      ? 'bg-amber-400'
                                      : isPcOnline
                                        ? 'bg-cyan-400'
                                        : 'bg-slate-600'
                              }`}
                            />
                            <span className="font-semibold text-[11px] truncate">
                              {st.stationName}
                              {isThisPc ? ' (Este PC)' : ''}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`font-mono text-[10px] ${
                                isCutting
                                  ? 'text-orange-300 font-bold'
                                  : isLaserReady
                                    ? 'text-emerald-300'
                                    : isPcOnline
                                      ? 'text-cyan-300'
                                      : 'text-muted'
                              }`}
                            >
                              {availability === 'cutting'
                                ? `Cortando ${st.progressPct}%`
                                : availability === 'paused'
                                  ? `Pausado ${st.progressPct}%`
                                  : isLaserReady
                                    ? st.machineStatus
                                    : isPcOnline
                                      ? 'Online · Sem USB'
                                      : 'Offline'}
                            </span>
                            {canDeleteStation && (
                              <button
                                type="button"
                                onClick={() => void onDeleteRemoteStation?.(st.id)}
                                className="p-1 rounded border border-hairline hover:border-red-500/50 hover:bg-red-500/15 text-muted hover:text-red-300 transition-colors"
                                title={`Excluir estação remota "${st.stationName}" da lista`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="text-[10px] text-muted truncate">
                          {st.machineName} · {st.laserPowerWatts}W
                          {st.activeProjectName
                            ? isCutting
                              ? ` · Trabalhando: ${st.activeProjectName} (${st.progressPct}%)`
                              : ` · Projeto: ${st.activeProjectName}`
                            : ''}
                        </div>
                        <button
                          type="button"
                          disabled={
                            !isReady ||
                            dispatchingStationId === st.id ||
                            gcodeProgram.lines.length === 0 ||
                            cutBlocked
                          }
                          onClick={async () => {
                            setDispatchFeedback(null);
                            setDispatchingStationId(st.id);
                            try {
                              await onDispatchRemoteJob(st);
                              setDispatchFeedback(
                                `Corte enviado para "${st.stationName}"! Você já pode sair deste PC — o corte continuará na estação e seu iPhone será avisado ao concluir.`
                              );
                            } catch (err) {
                              setDispatchFeedback(
                                err instanceof Error ? err.message : 'Erro ao enviar corte remoto.'
                              );
                            } finally {
                              setDispatchingStationId(null);
                            }
                          }}
                          className="w-full py-1.5 px-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-40 transition-colors"
                        >
                          {cutBlocked ? <Lock className="w-3 h-3" /> : <Radio className="w-3 h-3" />}
                          {cutBlocked
                            ? 'Bloqueado · Corrija Falhas Antes de Enviar'
                            : dispatchingStationId === st.id
                              ? 'Enviando G-Code...'
                              : `Enviar Projeto p/ ${st.stationName}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {dispatchFeedback && (
                <div className="p-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-[10px] text-emerald-200 leading-snug">
                  {dispatchFeedback}
                </div>
              )}
            </div>

            {/* Active / Recent Remote Queue */}
            {remoteJobs.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-muted flex items-center justify-between gap-2">
                  <span>Fila Remota ({remoteJobs.length})</span>
                  {onClearFinishedRemoteJobs &&
                    remoteJobs.some((j) =>
                      ['completed', 'cancelled', 'failed'].includes(j.status)
                    ) && (
                      <button
                        type="button"
                        onClick={() => void onClearFinishedRemoteJobs()}
                        className="px-1.5 py-0.5 rounded border border-hairline hover:border-red-500/40 text-muted hover:text-red-300 text-[9.5px] font-medium normal-case tracking-normal flex items-center gap-1"
                        title="Remover cortes finalizados ou cancelados da fila"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                        Limpar histórico
                      </button>
                    )}
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                  {remoteJobs.slice(0, 8).map((job) => {
                    const isActive =
                      job.status === 'queued' || job.status === 'running' || job.status === 'paused';
                    return (
                      <div
                        key={job.id}
                        className="p-2 rounded border border-hairline surface-panel space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-medium text-[11px] truncate">{job.projectName}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`text-[10px] font-mono font-semibold ${
                                job.status === 'completed'
                                  ? 'text-emerald-400'
                                  : job.status === 'running'
                                    ? 'text-cyan-300'
                                    : job.status === 'paused'
                                      ? 'text-amber-300'
                                      : job.status === 'failed'
                                        ? 'text-red-400'
                                        : 'text-muted'
                              }`}
                            >
                              {job.status === 'running'
                                ? `${job.progressPct}%`
                                : job.status === 'queued'
                                  ? 'Na fila'
                                  : job.status === 'paused'
                                    ? `Pausado ${job.progressPct}%`
                                    : job.status === 'completed'
                                      ? 'Concluído'
                                      : job.status === 'failed'
                                        ? 'Erro'
                                        : 'Cancelado'}
                            </span>
                            {onDeleteRemoteJob && (
                              <button
                                type="button"
                                onClick={() => void onDeleteRemoteJob(job.id)}
                                className="p-0.5 rounded text-muted hover:text-red-300 transition-colors"
                                title={
                                  isActive
                                    ? 'Cancelar e excluir imediatamente da fila'
                                    : 'Excluir da fila'
                                }
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="text-[10px] text-muted truncate">
                          Destino: {job.targetStationName} · {job.currentLine}/{job.totalLines} lin
                        </div>
                        {isActive && (
                          <div className="space-y-1 pt-0.5">
                            <div className="w-full h-1 rounded-full surface-elevated overflow-hidden">
                              <div
                                className="h-full bg-emerald-400 transition-all"
                                style={{ width: `${job.progressPct}%` }}
                              />
                            </div>
                            <div className="flex gap-1">
                              {job.status !== 'queued' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onSendRemoteJobCommand(
                                      job.id,
                                      job.status === 'paused' ? 'resume' : 'pause'
                                    )
                                  }
                                  className="flex-1 py-0.5 rounded border border-amber-500/40 text-amber-300 text-[10px] font-medium flex items-center justify-center gap-1"
                                >
                                  {job.status === 'paused' ? (
                                    <>
                                      <Play className="w-2.5 h-2.5" /> Retomar
                                    </>
                                  ) : (
                                    <>
                                      <Pause className="w-2.5 h-2.5" /> Pausar
                                    </>
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void onSendRemoteJobCommand(job.id, 'cancel')}
                                className="flex-1 py-0.5 rounded border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[10px] font-medium flex items-center justify-center gap-1"
                              >
                                <Square className="w-2.5 h-2.5" /> Cancelar e Remover
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Custom GRBL Macros & Portuguese EEPROM ($$) Editor (CNCjs / ioSender / UGS) */}
      <div className="pt-2 border-t border-hairline space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-[var(--accent)]" />
            Macros & EEPROM ($$)
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setAddingMacro((v) => !v)}
              className="px-2 py-0.5 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-[10px] font-medium flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              Nova Macro
            </button>
            <button
              type="button"
              onClick={() => setEepromModalOpen(true)}
              className="px-2 py-0.5 rounded border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-[10px] font-semibold flex items-center gap-1"
            >
              <Cpu className="w-3 h-3" />
              EEPROM $$
            </button>
          </div>
        </div>

        {/* Macro Quick Buttons Grid */}
        <div className="grid grid-cols-2 gap-1.5">
          {allMacros.map((macro) => (
            <div key={macro.id} className="relative group flex">
              <button
                type="button"
                disabled={!machineState.connected || machineState.jobRunning || runningMacroId === macro.id}
                onClick={() => void handleExecuteMacro(macro)}
                title={`${macro.description ? `${macro.description}\n` : ''}G-Code: ${macro.gcode.replace(/\n/g, ' ; ')}`}
                className={`flex-1 px-2 py-1.5 rounded-md border text-[10.5px] font-medium text-left truncate transition-colors disabled:opacity-40 ${
                  macro.color === 'emerald'
                    ? 'border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200'
                    : macro.color === 'amber'
                      ? 'border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200'
                      : macro.color === 'sky'
                        ? 'border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200'
                        : macro.color === 'rose'
                          ? 'border-red-500/35 bg-red-500/10 hover:bg-red-500/20 text-red-200'
                          : 'border-hairline surface-elevated hover:border-[var(--accent)]'
                }`}
              >
                {runningMacroId === macro.id ? 'Executando...' : macro.name}
              </button>
              {!macro.builtin && (
                <button
                  type="button"
                  onClick={() => handleDeleteCustomMacro(macro.id)}
                  title="Remover macro personalizada"
                  className="ml-1 px-1.5 rounded border border-hairline surface-panel text-muted hover:text-red-400"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Inline Add Custom Macro Form */}
        {addingMacro && (
          <form
            onSubmit={handleAddCustomMacro}
            className="p-2 rounded-lg border border-hairline surface-elevated space-y-1.5"
          >
            <input
              type="text"
              value={newMacroName}
              onChange={(e) => setNewMacroName(e.target.value)}
              placeholder="Nome da macro (ex: Z-Probe Foco 8mm)"
              className="w-full px-2 py-1 rounded border border-hairline surface-panel text-[11px]"
              required
            />
            <textarea
              rows={3}
              value={newMacroGcode}
              onChange={(e) => setNewMacroGcode(e.target.value)}
              placeholder={'Comandos G-Code (um por linha)\nEx:\nG91\nG0 Z-8\nG90'}
              className="w-full px-2 py-1 rounded border border-hairline surface-panel font-mono text-[10.5px]"
              required
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setAddingMacro(false)}
                className="px-2 py-1 rounded border border-hairline text-[10px] text-muted"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-2.5 py-1 rounded btn-accent text-[10px] font-semibold"
              >
                Salvar Macro
              </button>
            </div>
          </form>
        )}
      </div>

      {/* GRBL Console + Portuguese Alarm Translator */}
      <div className="pt-2 border-t border-hairline space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-muted">
          <span className="flex items-center gap-1.5 font-medium">
            <Terminal className="w-3.5 h-3.5" /> Console GRBL
          </span>
          <div className="flex gap-1.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => setEepromModalOpen(true)}
              className="hover:text-[var(--accent)]"
              title="Abrir Editor EEPROM ($$) em Português"
            >
              Editor $$
            </button>
            <button
              type="button"
              disabled={!machineState.connected}
              onClick={() => void execSendCommand('$X')}
              className="hover:text-[var(--accent)] disabled:opacity-40"
            >
              $X
            </button>
            <button
              type="button"
              disabled={!machineState.connected}
              onClick={() => void execSendCommand('$32=1')}
              className="hover:text-[var(--accent)] disabled:opacity-40"
            >
              $32=1
            </button>
          </div>
        </div>

        <div className="h-32 overflow-y-auto p-2 rounded-md border border-hairline bg-[var(--bg-canvas)] font-mono text-[10px] space-y-1">
          {consoleLogs.length === 0 ? (
            <div className="text-subtle">Conecte via USB Web Serial ou GRBL Virtual para enviar comandos.</div>
          ) : (
            consoleLogs.slice(-40).map((log) => (
              <div key={log.id} className="leading-snug">
                <span className="text-subtle mr-1.5">{log.timestamp}</span>
                <span
                  className={
                    log.direction === 'tx'
                      ? 'text-[var(--accent)]'
                      : log.direction === 'err'
                      ? 'text-[var(--danger)]'
                      : log.direction === 'sys'
                      ? 'text-[var(--info)]'
                      : 'text-[var(--text-primary)]'
                  }
                >
                  {log.direction === 'tx' ? '> ' : ''}
                  {log.text}
                </span>
                {log.translation && (
                  <div className="text-[var(--warning)] pl-4">↳ {log.translation}</div>
                )}
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSendManual} className="flex gap-1.5">
          <input
            type="text"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            disabled={!machineState.connected}
            placeholder="Comando G-Code (ex: $$, G0 X10 Y10)"
            className="flex-1 px-2 py-1 rounded border border-hairline surface-elevated font-mono text-[11px] disabled:opacity-40"
          />
          <button
            type="submit"
            disabled={!machineState.connected || !cmdInput.trim()}
            className="px-2.5 py-1 rounded btn-accent disabled:opacity-40"
          >
            <Send className="w-3 h-3" />
          </button>
        </form>
      </div>

      {/* Wi-Fi / FluidNC & MicroSD */}
      <div className="shrink-0 rounded-lg border border-hairline surface-panel overflow-hidden">
        <button
          type="button"
          onClick={() => setWifiOpen((v) => !v)}
          className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold hover:bg-white/5"
        >
          <span className="inline-flex items-center gap-1.5">
            <Wifi className={`w-3.5 h-3.5 ${wifiConnected ? 'text-emerald-400' : 'text-sky-400'}`} />
            Wi-Fi / FluidNC & MicroSD
          </span>
          <span className="text-[10px] font-mono text-subtle">{wifiOpen ? '▲' : '▼'}</span>
        </button>
        {wifiOpen && (
          <div className="px-3 pb-3 pt-1 border-t border-hairline space-y-2 text-[11px]">
            <div className="grid grid-cols-[1fr_72px] gap-1.5">
              <input
                type="text"
                value={wifiCfg.host}
                onChange={(e) => setWifiCfg({ ...wifiCfg, host: e.target.value })}
                placeholder="192.168.4.1"
                className="px-2 py-1 rounded border border-hairline surface-elevated font-mono text-[11px]"
              />
              <input
                type="number"
                value={wifiCfg.wsPort}
                onChange={(e) => setWifiCfg({ ...wifiCfg, wsPort: Number(e.target.value) || 81 })}
                className="px-2 py-1 rounded border border-hairline surface-elevated font-mono text-[11px]"
              />
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={wifiBusy}
                onClick={async () => {
                  if (wifiConnected) {
                    wifiGrblController.disconnect();
                    setWifiConnected(false);
                    setWifiMsg('Desconectado do Wi-Fi.');
                    return;
                  }
                  setWifiBusy(true);
                  const res = await wifiGrblController.connect(wifiCfg);
                  setWifiConnected(res.ok);
                  setWifiMsg(res.message);
                  setWifiBusy(false);
                }}
                className={`flex-1 py-1.5 px-2 rounded border text-[10.5px] font-semibold ${
                  wifiConnected
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                }`}
              >
                {wifiConnected ? 'Desconectar WS' : 'Conectar WebSocket'}
              </button>
              <button
                type="button"
                disabled={wifiBusy}
                onClick={async () => {
                  setWifiBusy(true);
                  const res = await wifiGrblController.uploadGCodeToMicroSd(
                    gcodeProgram.lines.join('\n'),
                    'cutandgrave_job.nc',
                    wifiCfg
                  );
                  setWifiMsg(res.message);
                  setWifiBusy(false);
                }}
                className="flex-1 py-1.5 px-2 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10.5px] font-semibold"
              >
                Enviar p/ MicroSD
              </button>
            </div>
            {wifiMsg && <p className="text-[10px] text-subtle leading-snug">{wifiMsg}</p>}
          </div>
        )}
      </div>

      {/* Eixo Rotativo (Roletes / Mandril) */}
      <div className="shrink-0 rounded-lg border border-hairline surface-panel overflow-hidden">
        <button
          type="button"
          onClick={() => setRotaryOpen((v) => !v)}
          className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold hover:bg-white/5"
        >
          <span className="inline-flex items-center gap-1.5">
            <Repeat className={`w-3.5 h-3.5 ${rotaryConfig.enabled ? 'text-emerald-400' : 'text-amber-400'}`} />
            Eixo Rotativo {rotaryConfig.enabled ? '(Ativo)' : ''}
          </span>
          <span className="text-[10px] font-mono text-subtle">{rotaryOpen ? '▲' : '▼'}</span>
        </button>
        {rotaryOpen && (() => {
          const metrics = computeRotaryMetrics(rotaryConfig);
          return (
            <div className="px-3 pb-3 pt-1 border-t border-hairline space-y-2 text-[11px]">
              <label className="flex items-center gap-2 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={rotaryConfig.enabled}
                  onChange={(e) =>
                    onChangeRotaryConfig?.({ ...rotaryConfig, enabled: e.target.checked })
                  }
                  className="accent-emerald-500"
                />
                Habilitar G-Code Rotativo (copos, garrafas, cilindros)
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={rotaryConfig.mode}
                  onChange={(e) =>
                    onChangeRotaryConfig?.({
                      ...rotaryConfig,
                      mode: e.target.value as RotaryAxisConfig['mode'],
                    })
                  }
                  className="px-2 py-1 rounded border border-hairline surface-elevated text-[11px]"
                >
                  <option value="roller">Roletes (Roller)</option>
                  <option value="chuck">Mandril (Chuck)</option>
                </select>
                <select
                  value={rotaryConfig.axis}
                  onChange={(e) =>
                    onChangeRotaryConfig?.({
                      ...rotaryConfig,
                      axis: e.target.value as RotaryAxisConfig['axis'],
                    })
                  }
                  className="px-2 py-1 rounded border border-hairline surface-elevated text-[11px]"
                >
                  <option value="Y">Substituir eixo Y</option>
                  <option value="A">Eixo dedicado A (°)</option>
                </select>
                <label className="flex flex-col text-[10px] text-subtle">
                  Ø Peça (mm)
                  <input
                    type="number"
                    min={5}
                    max={400}
                    value={rotaryConfig.objectDiameterMm}
                    onChange={(e) =>
                      onChangeRotaryConfig?.({
                        ...rotaryConfig,
                        objectDiameterMm: Math.max(5, Number(e.target.value) || 75),
                      })
                    }
                    className="px-2 py-1 rounded border border-hairline surface-elevated font-mono text-[11px] text-[var(--text-primary)]"
                  />
                </label>
                <label className="flex flex-col text-[10px] text-subtle">
                  Ø Rolete (mm)
                  <input
                    type="number"
                    min={4}
                    max={100}
                    value={rotaryConfig.rollerDiameterMm}
                    onChange={(e) =>
                      onChangeRotaryConfig?.({
                        ...rotaryConfig,
                        rollerDiameterMm: Math.max(4, Number(e.target.value) || 16),
                      })
                    }
                    className="px-2 py-1 rounded border border-hairline surface-elevated font-mono text-[11px] text-[var(--text-primary)]"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-subtle">
                <span>Circunf.: {metrics.circumferenceMm.toFixed(1)}mm</span>
                <span>Escala Y: {metrics.yScaleFactor.toFixed(3)}×</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const macro = buildRotaryTestMacro(rotaryConfig).join('\n');
                  if (onRunMacro && machineState.connected) {
                    onRunMacro('Teste Rotativo', macro);
                  } else {
                    navigator.clipboard?.writeText(macro).catch(() => {});
                    setWifiMsg('Macro de teste rotativo copiada para a área de transferência.');
                  }
                }}
                className="w-full py-1 px-2 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10.5px] font-medium"
              >
                {machineState.connected ? 'Executar Teste de 1 Volta' : 'Copiar Macro de Teste (1 Volta)'}
              </button>
            </div>
          );
        })()}
      </div>

      {/* CNC Router 2.5D */}
      <div className="shrink-0 rounded-lg border border-hairline surface-panel overflow-hidden">
        <button
          type="button"
          onClick={() => setCncOpen((v) => !v)}
          className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold hover:bg-white/5"
        >
          <span className="inline-flex items-center gap-1.5">
            <Wrench className={`w-3.5 h-3.5 ${cnc25DConfig.enabled ? 'text-purple-400' : 'text-muted'}`} />
            CNC Router 2.5D {cnc25DConfig.enabled ? '(Ativo)' : ''}
          </span>
          <span className="text-[10px] font-mono text-subtle">{cncOpen ? '▲' : '▼'}</span>
        </button>
        {cncOpen && (
          <div className="px-3 pb-3 pt-1 border-t border-hairline space-y-2 text-[11px]">
            <label className="flex items-center gap-2 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={cnc25DConfig.enabled}
                onChange={(e) =>
                  onChangeCnc25DConfig?.({ ...cnc25DConfig, enabled: e.target.checked })
                }
                className="accent-purple-500"
              />
              Ativar mergulho Z multi-passe (Spindle / TTC 450)
            </label>
            <div className="grid grid-cols-2 gap-1.5 text-[10px] text-subtle">
              <label className="flex flex-col">
                Ø Fresa (mm)
                <input
                  type="number"
                  min={0.5}
                  max={12.7}
                  step={0.125}
                  value={cnc25DConfig.toolDiameterMm}
                  onChange={(e) =>
                    onChangeCnc25DConfig?.({
                      ...cnc25DConfig,
                      toolDiameterMm: Math.max(0.5, Number(e.target.value) || 3.175),
                    })
                  }
                  className="px-2 py-1 rounded border border-hairline surface-elevated font-mono text-[11px] text-[var(--text-primary)]"
                />
              </label>
              <label className="flex flex-col">
                Prof. Total (mm)
                <input
                  type="number"
                  min={0.5}
                  max={30}
                  step={0.5}
                  value={cnc25DConfig.cutDepthMm}
                  onChange={(e) =>
                    onChangeCnc25DConfig?.({
                      ...cnc25DConfig,
                      cutDepthMm: Math.max(0.5, Number(e.target.value) || 3),
                    })
                  }
                  className="px-2 py-1 rounded border border-hairline surface-elevated font-mono text-[11px] text-[var(--text-primary)]"
                />
              </label>
              <label className="flex flex-col">
                Passo Z (mm)
                <input
                  type="number"
                  min={0.2}
                  max={10}
                  step={0.25}
                  value={cnc25DConfig.stepdownMm}
                  onChange={(e) =>
                    onChangeCnc25DConfig?.({
                      ...cnc25DConfig,
                      stepdownMm: Math.max(0.2, Number(e.target.value) || 1.5),
                    })
                  }
                  className="px-2 py-1 rounded border border-hairline surface-elevated font-mono text-[11px] text-[var(--text-primary)]"
                />
              </label>
              <label className="flex flex-col">
                Safe Z (mm)
                <input
                  type="number"
                  min={2}
                  max={25}
                  step={1}
                  value={cnc25DConfig.safeZMm}
                  onChange={(e) =>
                    onChangeCnc25DConfig?.({
                      ...cnc25DConfig,
                      safeZMm: Math.max(2, Number(e.target.value) || 5),
                    })
                  }
                  className="px-2 py-1 rounded border border-hairline surface-elevated font-mono text-[11px] text-[var(--text-primary)]"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-[10.5px] cursor-pointer">
              <input
                type="checkbox"
                checked={cnc25DConfig.autoDogbones}
                onChange={(e) =>
                  onChangeCnc25DConfig?.({ ...cnc25DConfig, autoDogbones: e.target.checked })
                }
                className="accent-purple-500"
              />
              Alívios Dogbone automáticos em cantos 90°
            </label>
          </div>
        )}
      </div>

      {/* Performance / Modo Leve */}
      <div className="shrink-0 rounded-lg border border-hairline surface-panel px-3 py-2 flex items-center justify-between gap-2 text-xs">
        <div>
          <div className="font-semibold flex items-center gap-1.5">
            <Gauge className="w-3.5 h-3.5 text-emerald-400" />
            Modo Leve (Performance)
          </div>
          <p className="text-[10px] text-subtle">
            {gcodeProgram.segments.length > 25000
              ? `Sugerido: ${gcodeProgram.segments.length.toLocaleString()} segmentos G-Code ativos.`
              : 'Reduz efeitos visuais p/ arquivos densos.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onToggleLightweightMode?.(!lightweightMode)}
          className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold border transition-colors ${
            lightweightMode
              ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
              : 'border-hairline text-muted hover:text-[var(--text-primary)]'
          }`}
        >
          {lightweightMode ? 'Ligado' : 'Desligado'}
        </button>
      </div>

      <EepromEditorModal
        open={eepromModalOpen}
        connected={machineState.connected}
        machine={machine}
        remoteStationName={remoteTargetStation?.stationName ?? null}
        onSendCommand={onSendCommand}
        onClose={() => setEepromModalOpen(false)}
      />
    </div>
  );
};
