import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  CutLayerConfig,
  FitMode,
  GCodeProgram,
  GrblMachineState,
  LaserPresetMode,
  LiveCutMeta,
  MachineProfile,
  MaterialPreset,
  PanelTransform3D,
  SheetConfig,
  ThemeId,
} from '../types/cad';

export type DetachableModuleId = '3d' | '2d' | 'gcode' | 'camera' | 'layers';

export interface DetachableModuleMeta {
  id: DetachableModuleId;
  label: string;
  shortLabel: string;
  description: string;
  defaultWidth: number;
  defaultHeight: number;
}

export const DETACHABLE_MODULES: DetachableModuleMeta[] = [
  {
    id: '3d',
    label: 'Montagem 3D',
    shortLabel: '3D',
    description: 'Visualização e inspeção 3D em tempo real das peças e encaixes.',
    defaultWidth: 560,
    defaultHeight: 420,
  },
  {
    id: '2d',
    label: 'Chapa 2D CAD',
    shortLabel: '2D CAD',
    description: 'Plano de corte 2D sincronizado para conferência em tela cheia.',
    defaultWidth: 600,
    defaultHeight: 440,
  },
  {
    id: 'gcode',
    label: 'Simulador de Corte',
    shortLabel: 'Simulador',
    description: 'Trajetória G-Code, tempo decorrido, progresso e chapas em tempo real.',
    defaultWidth: 560,
    defaultHeight: 430,
  },
  {
    id: 'camera',
    label: 'Câmera da Máquina',
    shortLabel: 'Câmera',
    description: 'Monitoramento ao vivo da câmera conectada à máquina laser.',
    defaultWidth: 520,
    defaultHeight: 380,
  },
  {
    id: 'layers',
    label: 'Cortes & Camadas',
    shortLabel: 'Camadas',
    description: 'Potência, velocidade, passadas e modo inteligente de corte.',
    defaultWidth: 520,
    defaultHeight: 340,
  },
];

export const DETACHABLE_MODULE_MAP: Record<DetachableModuleId, DetachableModuleMeta> =
  DETACHABLE_MODULES.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<DetachableModuleId, DetachableModuleMeta>
  );

export function parseDetachedModuleFromUrl(): DetachableModuleId | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const val = (params.get('detach') || '').trim().toLowerCase();
    if (val === '3d' || val === '2d' || val === 'gcode' || val === 'camera' || val === 'layers') {
      return val;
    }
  } catch {
    // ignore URL errors
  }
  return null;
}

export function buildDetachedModuleUrl(moduleId: DetachableModuleId): string {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('mode');
    url.searchParams.delete('monitor');
    url.searchParams.set('detach', moduleId);
    return url.toString();
  } catch {
    return `?detach=${moduleId}`;
  }
}

export interface DualMonitorSnapshot {
  version: number;
  updatedAt: number;
  projectName: string;
  theme: ThemeId;
  panels: CadPanel[];
  activeSheetPanels: CadPanel[];
  allPanelsCountBySheet: number[];
  textElements: CadTextElement[];
  artworkElements: CadArtworkElement[];
  material: MaterialPreset;
  machine: MachineProfile;
  sheetConfig: SheetConfig;
  activeSheetIndex: number;
  sheetCount: number;
  completedSheetIndices: number[];
  layers: CutLayerConfig[];
  laserPresetMode: LaserPresetMode;
  boxDims: { widthMm: number; depthMm: number; heightMm: number };
  fitMode: FitMode;
  kerfCompensation: boolean;
  selectedPanelId: string | null;
  gcodeProgram: GCodeProgram;
  activeCutProgram: GCodeProgram | null;
  activeCutSheetIndex: number | null;
  liveCutMeta: LiveCutMeta | null;
  machineState: GrblMachineState;
  remoteStationName: string | null;
  cameraFrameDataUrl: string | null;
  cameraSourceLabel: string | null;
}

export type DualMonitorAction =
  | { type: 'sync_request'; fromModule: DetachableModuleId }
  | { type: 'select_panel'; panelId: string | null }
  | { type: 'update_panel_3d'; panelId: string; transform3D: PanelTransform3D }
  | { type: 'select_sheet'; sheetIndex: number }
  | { type: 'update_layer'; layerId: string; patch: Partial<CutLayerConfig> }
  | { type: 'select_preset_mode'; mode: LaserPresetMode }
  | { type: 'pause_job' }
  | { type: 'resume_job' }
  | { type: 'cancel_job' }
  | { type: 'emergency_stop' };

type WireMessage =
  | { kind: 'snapshot'; payload: DualMonitorSnapshot }
  | { kind: 'action'; payload: DualMonitorAction };

const CHANNEL_NAME = 'cut-and-grave-dual-monitor-v1';
const SNAPSHOT_STORAGE_KEY = 'cag_dual_monitor_snapshot_v1';

class DualMonitorSyncBus {
  private channel: BroadcastChannel | null = null;
  private snapshotListeners = new Set<(snap: DualMonitorSnapshot) => void>();
  private actionListeners = new Set<(action: DualMonitorAction) => void>();

  private ensureChannel(): BroadcastChannel | null {
    if (this.channel) return this.channel;
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
      return null;
    }
    try {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (event: MessageEvent<WireMessage>) => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.kind === 'snapshot' && msg.payload) {
          this.snapshotListeners.forEach((cb) => cb(msg.payload));
        } else if (msg.kind === 'action' && msg.payload) {
          this.actionListeners.forEach((cb) => cb(msg.payload));
        }
      };
      this.channel = ch;
      return ch;
    } catch {
      return null;
    }
  }

  publishSnapshot(snapshot: DualMonitorSnapshot): void {
    const ch = this.ensureChannel();
    if (ch) {
      try {
        ch.postMessage({ kind: 'snapshot', payload: snapshot } as WireMessage);
      } catch {
        // ignore structured clone issues
      }
    }
    try {
      // Cache compact snapshot in localStorage so freshly opened Monitor 2 tabs hydrate instantly
      const compact: DualMonitorSnapshot = {
        ...snapshot,
        // Avoid blowing localStorage quota with giant G-Code line arrays if huge
        gcodeProgram:
          snapshot.gcodeProgram.segments.length > 6000
            ? {
                ...snapshot.gcodeProgram,
                lines: [],
                segments: snapshot.gcodeProgram.segments.slice(0, 6000),
              }
            : { ...snapshot.gcodeProgram, lines: [] },
        activeCutProgram: snapshot.activeCutProgram
          ? {
              ...snapshot.activeCutProgram,
              lines: [],
              segments: snapshot.activeCutProgram.segments.slice(0, 6000),
            }
          : null,
        cameraFrameDataUrl:
          snapshot.cameraFrameDataUrl && snapshot.cameraFrameDataUrl.length < 280_000
            ? snapshot.cameraFrameDataUrl
            : null,
      };
      localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // localStorage quota exceeded — BroadcastChannel still delivers live frames
    }
  }

  readCachedSnapshot(): DualMonitorSnapshot | null {
    try {
      const raw = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as DualMonitorSnapshot;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.panels)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  sendAction(action: DualMonitorAction): void {
    const ch = this.ensureChannel();
    if (!ch) return;
    try {
      ch.postMessage({ kind: 'action', payload: action } as WireMessage);
    } catch {
      // ignore
    }
  }

  subscribeSnapshots(listener: (snap: DualMonitorSnapshot) => void): () => void {
    this.ensureChannel();
    this.snapshotListeners.add(listener);
    return () => {
      this.snapshotListeners.delete(listener);
    };
  }

  subscribeActions(listener: (action: DualMonitorAction) => void): () => void {
    this.ensureChannel();
    this.actionListeners.add(listener);
    return () => {
      this.actionListeners.delete(listener);
    };
  }
}

export const dualMonitorSync = new DualMonitorSyncBus();
