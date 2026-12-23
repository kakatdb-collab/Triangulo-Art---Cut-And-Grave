import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Bell,
  BellOff,
  Camera,
  Columns2,
  Cpu,
  Download,
  ExternalLink,
  FolderKanban,
  Frame,
  Gauge,
  History,
  Keyboard,
  Laptop,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Monitor,
  MoreHorizontal,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PictureInPicture2,
  Radio,
  Receipt,
  Redo2,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Target,
  Undo2,
  Upload,
  User as UserIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AiAuditReport,
  AppAccessConfig,
  AutosaveRecoveryEntry,
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  CalibrationSpec,
  CameraOverlayConfig,
  CatalogCategory,
  ConsoleLogEntry,
  CutErrorLogEntry,
  CutLayerConfig,
  CutStopMarker,
  DecorativeTraySpec,
  DetectedHardwareInfo,
  DrawToolMode,
  GCodeProgram,
  GCodeSegment,
  GrblMachineState,
  JobOriginAnchor,
  LaserAlignmentConfig,
  LaserFrameMode,
  LaserPresetMode,
  LayerRole,
  LiveCutMeta,
  LiveCutSheetSummary,
  MachineProfile,
  MaterialPreset,
  PanelTransform3D,
  ParametricBoxSpec,
  ParametricModelId,
  ParametricModelSpec,
  PatternOverlayConfig,
  Point2D,
  AiChangeProposal,
  PostProcessorId,
  ProjectInfoMetadata,
  ProjectReferenceContext,
  RemoteCameraCommand,
  RemoteControlCommand,
  RemoteCutJob,
  RemoteCutStation,
  RemoteLiveAction,
  RemoteLiveFeedDoc,
  RemoteMonitorSession,
  RemoteWorkspaceSnapshotData,
  SaasPlanConfig,
  SaasUserProfile,
  SavedLaserProject,
  SheetConfig,
  StartFromMode,
  ThemeId,
  ValidationIssue,
  ViewportMode,
  WebcamSheetCalibration,
  WorkspaceTab,
} from './types/cad';
import {
  createDefaultLayers,
  DEFAULT_BOX_SPEC,
  DEFAULT_MACHINES,
  DEFAULT_MATERIALS,
} from './data/presets';
import { generateCalibrationPanels, generateParametricBoxPanels } from './engine/boxGenerator';
import {
  DEFAULT_DECORATIVE_TRAY_SPEC,
  generateDecorativeTrayPanels,
} from './engine/decorativeTrayGenerator';
import {
  generateParametricModelPanels,
  getDefaultModelSpec,
} from './engine/modelsGenerator';
import {
  createStandalonePatternPanel,
  DEFAULT_PATTERN_CONFIG,
  PATTERN_CATALOG,
  StandalonePanelPreset,
} from './engine/patternEngine';
import {
  composeEffectivePanels,
  DEFAULT_SHEET_CONFIG,
  filterPanelsBySheet,
  getTotalSheetCount,
  packPanelsIntoSheets,
  packPanelsWithRotation,
  scalePanelGeometry,
} from './engine/sheetEngine';
import {
  autoFixPanels,
  autoFixSingleIssue,
  calculateCostAndTime,
  evaluatePreCutSafetyGate,
  validatePanels,
} from './engine/validator';
import { buildEditableProjectJson, exportToSvg, generateGCodeProgram } from './engine/exporters';
import {
  adjustSlotsForCaliperThickness,
  applySelectedImportProposals,
  EMPTY_PROJECT_REFERENCE_CONTEXT,
  parseDataUrl,
} from './engine/hybridImportAiEngine';
import {
  applyRecommendationToLayers,
  computeLaserRecommendation,
  LaserJobContext,
} from './engine/laserAdvisor';
import {
  canSplitPanelIntoParts,
  parseDxfToPanels,
  parseSvgToPanels,
  splitPanelIntoSeparateParts,
} from './engine/cadParsers';
import type { LacImportResult } from './engine/lacParser';
import { autoReassemblePanels3D, ReassemblyMode } from './engine/projectReassembler';
import {
  importExternalProjectBuffer,
  importExternalProjectFile,
  type UniversalImportResult,
} from './engine/universalImporter';

const SUPPORTED_IMPORT_ACCEPT =
  '.svg,.dxf,.lbrn,.lbrn2,.xcs,.lac,.rlc,.ai,.eps,.cdr,.pdf,.png,.jpg,.jpeg,.webp,.bmp,.json,.nc,.gcode,.gc';
import { weldOpenVectorsInLasso } from './engine/vectorRepair';
import {
  alignPanels,
  AlignMode,
  applyBooleanOperation,
  applyCornerRadiusToPanel,
  BooleanOpType,
  createCircularArray,
  createGridArray,
  createOffsetOutlinePanel,
  distributePanels,
  mirrorPanelHorizontal,
  mirrorPanelVertical,
  reorderPanelsZ,
  rotatePanelByDegrees,
  simplifyPanelPaths,
  ZOrderAction,
} from './engine/cadToolsEngine';
import { instantiateShapePanel, ShapePresetDef } from './engine/shapesLibrary';
import { grblController } from './engine/grblController';
import {
  getPushNotificationPermission,
  isSoundMuted,
  playJobAlarmSound,
  playJobCompletedSound,
  playMachineConnectSound,
  playMachineDisconnectSound,
  requestPushNotificationPermission,
  sendCutPushNotification,
  setSoundMuted,
  unlockAudioEngine,
} from './engine/soundAlerts';
import {
  AUTOSAVE_INTERVAL_MS,
  clearAllAutosaveHistory,
  deleteLocalProject,
  dismissPendingCrashRecovery,
  getPendingCrashRecovery,
  loadAutosaveRecoveryHistory,
  loadCustomMaterials,
  loadLocalProjects,
  loadSavedTheme,
  markSessionDirtyState,
  saveAutosaveRecoverySnapshot,
  saveCustomMaterial,
  saveLocalProject,
  saveThemePreference,
} from './lib/localStore';
import {
  deleteStationFromRelay,
  fetchStationLiveRelayList,
  MAX_RELAY_GCODE_CHARS,
  mergeLiveFeeds,
  pushStationLiveRelay,
  sendRelayCameraCommand,
  subscribeDeviceToWebPush,
  subscribeLiveRelayFeeds,
  triggerServerWebPush,
} from './lib/liveRelay';
import {
  publishLocalCompanionFeed,
  renderProcessInspectionFrameSync,
  subscribeLocalCompanionCameraCommands,
  subscribeLocalCompanionJobCommands,
} from './lib/localCompanionBridge';
import {
  acknowledgeRemoteWorkspaceAction,
  cancelAndRemoveRemoteCutJob,
  clearDriveAccessToken,
  compactGcodeForLiveFeed,
  DEFAULT_APP_ACCESS_CONFIG,
  DEFAULT_SAAS_PLANS,
  deleteCloudProject,
  deleteRemoteCutJob,
  deleteRemoteCutStation,
  dispatchRemoteCutJob,
  ensureUserProfile,
  getDriveAccessToken,
  getRemoteStationWorkspace,
  isStrictGoogleAdminUser,
  listCloudProjects,
  listMyActiveMonitorSessions,
  listSaasPlans,
  logUserActivity,
  parseLiveCutMetaFromGcode,
  publishMonitorSessionDoc,
  saveAppAccessConfig,
  saveCloudProject,
  sendRemoteCameraCommand,
  sendRemoteJobControlCommand,
  sendRemoteWorkspaceAction,
  signInWithGoogle,
  signOutGoogle,
  stopMonitorSessionDoc,
  subscribeAppAccessConfig,
  subscribeAuth,
  subscribeMyRemoteJobs,
  subscribeMyRemoteStations,
  subscribeRemoteLiveFeed,
  subscribeRemoteStationWorkspace,
  updateMonitorSessionStatusDoc,
  updateRemoteJobExecution,
  upsertRemoteLiveFeed,
  upsertRemoteStation,
  upsertRemoteStationWorkspace,
} from './lib/firebase';
import { getInstanceId, getInstanceLabel, setInstanceLabel } from './lib/instanceIdentity';
import { DriveAuthExpiredError, uploadReviewedProjectToDrive } from './lib/googleDrive';
import {
  isStationCurrentlyCutting,
  isStationPcOnline,
  mergeStationsWithLiveFeeds,
  resolveInitialMobileMode,
} from './lib/remoteStationMerge';
import type { BatchReviewedItemReport } from './components/GoogleDriveLibraryTab';
import { Canvas2DHandle, Canvas2DViewport } from './components/Canvas2DViewport';
import { Viewport3D, Viewport3DHandle } from './components/Viewport3D';
import { GCodeSimulatorViewport, GCodeSimHandle } from './components/GCodeSimulatorViewport';
import { ActiveGeneratorKind, BoxGeneratorPanel } from './components/BoxGeneratorPanel';
import { DesignStudioPanel } from './components/DesignStudioPanel';
import { VectorizerPanel } from './components/VectorizerPanel';
import { ValidatorPanel } from './components/ValidatorPanel';
import { CopilotPanel } from './components/CopilotPanel';
import { MachineControlPanel } from './components/MachineControlPanel';
import { CameraMonitorPanel } from './components/CameraMonitorPanel';
import { WebcamStudioViewport } from './components/WebcamStudioViewport';
import { CutsLayersBar } from './components/CutsLayersBar';
import { LeftToolRail } from './components/LeftToolRail';
import { ContextualTransformBar } from './components/ContextualTransformBar';
import { ObjectsBooleansPanel } from './components/ObjectsBooleansPanel';
import type { ExternalImportCommitPayload } from './components/ExternalImportModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ErrorBoundary } from './components/ErrorBoundary';

const PatternPickerModal = lazy(() =>
  import('./components/PatternPickerModal').then((m) => ({ default: m.PatternPickerModal }))
);
const RemoteMonitorStandaloneView = lazy(() =>
  import('./components/RemoteMonitorStandaloneView').then((m) => ({
    default: m.RemoteMonitorStandaloneView,
  }))
);
const FloatingMonitorPip = lazy(() =>
  import('./components/FloatingMonitorPip').then((m) => ({ default: m.FloatingMonitorPip }))
);
const AccountAuthModal = lazy(() =>
  import('./components/AccountAuthModal').then((m) => ({ default: m.AccountAuthModal }))
);
const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
);
const LoginGateScreen = lazy(() =>
  import('./components/LoginGateScreen').then((m) => ({ default: m.LoginGateScreen }))
);
const ExportModal = lazy(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal }))
);
const QuoteModal = lazy(() =>
  import('./components/QuoteModal').then((m) => ({ default: m.QuoteModal }))
);
const FirstCutSetupModal = lazy(() =>
  import('./components/FirstCutSetupModal').then((m) => ({ default: m.FirstCutSetupModal }))
);
const LibraryModal = lazy(() =>
  import('./components/LibraryModal').then((m) => ({ default: m.LibraryModal }))
);
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal }))
);
const CodeGeneratorModal = lazy(() =>
  import('./components/CodeGeneratorModal').then((m) => ({ default: m.CodeGeneratorModal }))
);
const MaterialCalibrationModal = lazy(() =>
  import('./components/MaterialCalibrationModal').then((m) => ({
    default: m.MaterialCalibrationModal,
  }))
);
const ProjectInfoModal = lazy(() =>
  import('./components/ProjectInfoModal').then((m) => ({ default: m.ProjectInfoModal }))
);
const ExternalImportModal = lazy(() =>
  import('./components/ExternalImportModal').then((m) => ({ default: m.ExternalImportModal }))
);
const IphonePairModal = lazy(() =>
  import('./components/IphonePairModal').then((m) => ({ default: m.IphonePairModal }))
);
const IphoneCompanionView = lazy(() =>
  import('./components/IphoneCompanionView').then((m) => ({ default: m.IphoneCompanionView }))
);
const RemoteStationConnectModal = lazy(() =>
  import('./components/RemoteStationConnectModal').then((m) => ({
    default: m.RemoteStationConnectModal,
  }))
);
const UnsavedProjectPromptModal = lazy(() =>
  import('./components/UnsavedProjectPromptModal').then((m) => ({
    default: m.UnsavedProjectPromptModal,
  }))
);
const AutosaveRecoveryModal = lazy(() =>
  import('./components/AutosaveRecoveryModal').then((m) => ({ default: m.AutosaveRecoveryModal }))
);
const FloatingModuleWindow = lazy(() =>
  import('./components/FloatingModuleWindow').then((m) => ({ default: m.FloatingModuleWindow }))
);
const CsvBatchModal = lazy(() =>
  import('./components/CsvBatchModal').then((m) => ({ default: m.CsvBatchModal }))
);
const SlotResizerModal = lazy(() =>
  import('./components/SlotResizerModal').then((m) => ({ default: m.SlotResizerModal }))
);
const MeshSlicerModal = lazy(() =>
  import('./components/MeshSlicerModal').then((m) => ({ default: m.MeshSlicerModal }))
);
import { DEFAULT_ROTARY_CONFIG } from './engine/rotaryEngine';
import { applyDogbonesToPanel, DEFAULT_CNC_25D_CONFIG } from './engine/cncRouter25DEngine';
import { runTrueShapeNestAsync } from './engine/cadWorkerClient';
import type { CsvBatchResult } from './engine/csvBatchEngine';
import type { MeshSliceResult } from './engine/meshSlicer3DEngine';
import type { Mesh3DData } from './engine/threeMfParser';
import type { SlotResizeResult } from './components/SlotResizerModal';
import type {
  CncRouter25DConfig,
  RotaryAxisConfig,
  ScrapFreeZone,
  VectorPath,
} from './types/cad';
const DetachedModuleScreen = lazy(() =>
  import('./components/DetachedModuleScreen').then((m) => ({ default: m.DetachedModuleScreen }))
);
import {
  buildDetachedModuleUrl,
  DETACHABLE_MODULES,
  DetachableModuleId,
  DualMonitorSnapshot,
  dualMonitorSync,
  parseDetachedModuleFromUrl,
} from './engine/dualMonitorSync';
import { vectorizeTextElementToNormalizedPaths } from './engine/textRasterVectorEngine';
import { buildTextElementPaths } from './engine/vectorFont';
import { buildArtworkElementPaths } from './engine/artworkEngine';
import {
  analyzeProjectSheetBounds,
  DEFAULT_WEBCAM_SHEET_QUAD,
} from './engine/webcamHomography';
import {
  loadShortcutMap,
  matchShortcutAction,
  saveShortcutMap,
  ShortcutActionId,
  ShortcutMap,
} from './engine/shortcuts';
import {
  buildClipboardPayload,
  CadClipboardPayload,
  materializeClipboardPaste,
  multiplyPanelsForBatch,
} from './engine/batchClipboardEngine';
import {
  appendCutErrorLog,
  buildResumeGCodeProgram,
  clearCutErrorLogs,
  deleteCutErrorLog,
  findSheetPointForGCodeLine,
  formatCutErrorLogsAsText,
  loadCutErrorLogs,
  markCutErrorLogResumed,
} from './engine/cutRecoveryEngine';

const MACHINE_SETUP_STORAGE_KEY = 'cutandgrave_machine_setup_confirmed_v1';
const HOST_STATION_STORAGE_KEY = 'cutandgrave_host_station_enabled_v1';
const LASER_ALIGNMENT_STORAGE_KEY = 'cutandgrave_laser_alignment_v1';
const WEBCAM_CALIBRATION_STORAGE_KEY = 'cutandgrave_webcam_sheet_cal_v1';

const DEFAULT_LASER_ALIGNMENT: LaserAlignmentConfig = {
  focusPowerPct: 3.0,
  frameSpeedMmMin: 1800,
  autoOffSeconds: 60,
  frameMode: 'rect',
  frameWithLaser: true,
};

const DEFAULT_WEBCAM_CALIBRATION: WebcamSheetCalibration = {
  corners: DEFAULT_WEBCAM_SHEET_QUAD,
  detected: false,
  detectionConfidence: 0,
  simulateProjectOverlay: true,
  showLaserCrosshair: true,
  overlayOpacity: 0.85,
  lockCorners: false,
};

const DEFAULT_CAMERA_OVERLAY: CameraOverlayConfig = {
  enabled: false,
  sourceType: 'webcam',
  deviceId: '',
  streamUrl: '',
  snapshotDataUrl: null,
  opacity: 0.65,
  scale: 1,
  offsetXMm: 0,
  offsetYMm: 0,
  rotationDeg: 0,
  flipX: false,
  flipY: false,
  fitToSheet: true,
};

function layerIdForRole(role: LayerRole): string {
  if (role === 'cut') return 'layer-cut';
  if (role === 'engrave') return 'layer-engrave';
  return 'layer-score';
}

interface WorkspaceSnapshot {
  panels: CadPanel[];
  textElements: CadTextElement[];
  artworkElements: CadArtworkElement[];
  patternConfig: PatternOverlayConfig;
  boxSpec: ParametricBoxSpec;
  decorativeTraySpec?: DecorativeTraySpec;
  parametricModelSpec?: ParametricModelSpec;
  sourceType: SavedLaserProject['sourceType'];
  sheetConfig: SheetConfig;
}

interface CutAndGraveWorkspaceProps {
  onEnterIphoneMode: () => void;
}

function CutAndGraveWorkspace({ onEnterIphoneMode }: CutAndGraveWorkspaceProps) {
  const canvas2DRef = useRef<Canvas2DHandle>(null);
  const viewport3DRef = useRef<Viewport3DHandle>(null);
  const gcodeSimRef = useRef<GCodeSimHandle>(null);

  // 3 Switchable Themes
  const [theme, setTheme] = useState<ThemeId>(() => loadSavedTheme());

  // Navigation & Viewport State
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('boxes');
  const [viewportMode, setViewportMode] = useState<ViewportMode>('split');
  const [lightweightMode, setLightweightMode] = useState(false);
  const [showLayersBar, setShowLayersBar] = useState(true);
  const [layersBarManualTab, setLayersBarManualTab] = useState<WorkspaceTab | null>(null);
  const lastFirestoreLivePushAtRef = useRef<number>(0);
  const lastPublishedRelayGcodeSigRef = useRef<string>('');
  const [relayLiveFeedForRemote, setRelayLiveFeedForRemote] = useState<RemoteLiveFeedDoc | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [patternPickerOpen, setPatternPickerOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shortcutMap, setShortcutMap] = useState<ShortcutMap>(() => loadShortcutMap());
  const [toast, setToast] = useState<string | null>(null);

  // Machine, Material & Cutting Sheet (default 400 x 400 mm = 40 x 40 cm)
  const [machines, setMachines] = useState<MachineProfile[]>(DEFAULT_MACHINES);
  const [machine, setMachine] = useState<MachineProfile>(DEFAULT_MACHINES[0]);
  const [materials, setMaterials] = useState<MaterialPreset[]>(() => [
    ...loadCustomMaterials(),
    ...DEFAULT_MATERIALS,
  ]);
  const [material, setMaterial] = useState<MaterialPreset>(DEFAULT_MATERIALS[0]);
  const [sheetConfig, setSheetConfig] = useState<SheetConfig>(DEFAULT_SHEET_CONFIG);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [minSheetCount, setMinSheetCount] = useState(1);

  // Project State
  const [projectId, setProjectId] = useState(() => `proj-${Date.now()}`);
  const [projectName, setProjectName] = useState(DEFAULT_BOX_SPEC.name);
  const [sourceType, setSourceType] = useState<SavedLaserProject['sourceType']>('parametric-box');
  const [boxSpec, setBoxSpec] = useState<ParametricBoxSpec>(DEFAULT_BOX_SPEC);
  const [decorativeTraySpec, setDecorativeTraySpec] = useState<DecorativeTraySpec>(
    DEFAULT_DECORATIVE_TRAY_SPEC
  );
  const [parametricModelSpec, setParametricModelSpec] = useState<ParametricModelSpec>(() =>
    getDefaultModelSpec('phone-stand')
  );
  const [trayGenerating, setTrayGenerating] = useState(false);
  const trayGenIdRef = useRef(0);
  const trayDebounceRef = useRef<number | null>(null);
  const [layers, setLayers] = useState<CutLayerConfig[]>(() => createDefaultLayers(DEFAULT_MATERIALS[0]));
  const [panels, setPanels] = useState<CadPanel[]>(() =>
    generateParametricBoxPanels(DEFAULT_BOX_SPEC, DEFAULT_MATERIALS[0], DEFAULT_MACHINES[0], DEFAULT_SHEET_CONFIG)
  );
  const [rawSvgSource, setRawSvgSource] = useState<string | undefined>(undefined);
  const [selectedPanelId, setSelectedPanelId] = useState<string | null>(null);
  const [selectedPanelIds, setSelectedPanelIds] = useState<string[]>([]);
  const [activeDrawTool, setActiveDrawTool] = useState<DrawToolMode>('edit');
  const [drawRole, setDrawRole] = useState<LayerRole>('cut');
  const [showObjectsPanel, setShowObjectsPanel] = useState(true);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [calibrationModalOpen, setCalibrationModalOpen] = useState(false);
  const [projectInfoOpen, setProjectInfoOpen] = useState(false);
  const [externalImportModalOpen, setExternalImportModalOpen] = useState(false);
  const [csvBatchModalOpen, setCsvBatchModalOpen] = useState(false);
  const [slotResizerModalOpen, setSlotResizerModalOpen] = useState(false);
  const [meshSlicerModalOpen, setMeshSlicerModalOpen] = useState(false);
  const [slicerInitialMesh, setSlicerInitialMesh] = useState<Mesh3DData | null>(null);
  const [rotaryConfig, setRotaryConfig] = useState<RotaryAxisConfig>(DEFAULT_ROTARY_CONFIG);
  const [cnc25DConfig, setCnc25DConfig] = useState<CncRouter25DConfig>(DEFAULT_CNC_25D_CONFIG);
  const [reassemblySummary, setReassemblySummary] = useState<string | null>(null);
  const [projectInfoPreview, setProjectInfoPreview] = useState<string | null>(null);
  const [projectInfoMeta, setProjectInfoMeta] = useState<ProjectInfoMetadata>({
    author: '',
    description: '',
    accessories: '',
    assemblyNotes: '',
  });
  const quickImportInputRef = useRef<HTMLInputElement>(null);

  // Patterns, Imported Photo/Drawing Artworks & Manual Text Elements
  const [patternConfig, setPatternConfig] = useState<PatternOverlayConfig>(DEFAULT_PATTERN_CONFIG);
  const [artworkElements, setArtworkElements] = useState<CadArtworkElement[]>([]);
  const [selectedArtworkId, setSelectedArtworkId] = useState<string | null>(null);
  const [textElements, setTextElements] = useState<CadTextElement[]>([]);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);

  // Laser Advisor Mode + Hardware Auto-Detection / First-Cut Setup Wizard
  const [laserPresetMode, setLaserPresetMode] = useState<LaserPresetMode>('best-for-job');
  const [machineSetupConfirmed, setMachineSetupConfirmed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MACHINE_SETUP_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [firstCutModalOpen, setFirstCutModalOpen] = useState(false);
  const [firstCutTriggerMode, setFirstCutTriggerMode] = useState(false);
  const [pendingStartCutAfterSetup, setPendingStartCutAfterSetup] = useState(false);
  const [detectedHardware, setDetectedHardware] = useState<DetectedHardwareInfo | null>(null);

  // Validation, Unified Undo/Redo History & AI Audit
  const [focusedIssueId, setFocusedIssueId] = useState<string | null>(null);
  const [focusedErrorPanelId, setFocusedErrorPanelId] = useState<string | null>(null);
  const [focusedCutStopMarker, setFocusedCutStopMarker] = useState<CutStopMarker | null>(null);
  const [manualCutOverride, setManualCutOverride] = useState<boolean>(false);
  const [cutErrorLogs, setCutErrorLogs] = useState<CutErrorLogEntry[]>(() => loadCutErrorLogs());
  const lastRecordedStopKeyRef = useRef<string>('');
  const [aiAudit, setAiAudit] = useState<AiAuditReport | null>(null);
  const [projectReferenceContext, setProjectReferenceContext] = useState<ProjectReferenceContext>(
    EMPTY_PROJECT_REFERENCE_CONTEXT
  );
  const [undoStack, setUndoStack] = useState<WorkspaceSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<WorkspaceSnapshot[]>([]);
  const [lastFixDetails, setLastFixDetails] = useState<string[]>([]);
  const [validatorAppliedLog, setValidatorAppliedLog] = useState<string[]>([]);

  // Machine & LightBurn Origin Controls
  const [startFrom, setStartFrom] = useState<StartFromMode>('absolute');
  const [jobOrigin, setJobOrigin] = useState<JobOriginAnchor>('bottom-left');
  const [machineState, setMachineState] = useState<GrblMachineState>(() => grblController.getState());
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLogEntry[]>([]);

  // Hybrid Persistence (Local + Firebase Cloud + Google Drive in-memory token + SaaS Account)
  const [user, setUser] = useState<User | null>(null);
  const [authInitialized, setAuthInitialized] = useState(false);
  const [accessConfig, setAccessConfig] = useState<AppAccessConfig>(() => {
    try {
      const raw = localStorage.getItem('cutandgrave_access_config_cache_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AppAccessConfig>;
        return { ...DEFAULT_APP_ACCESS_CONFIG, ...parsed };
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_APP_ACCESS_CONFIG;
  });
  const [accessConfigReady, setAccessConfigReady] = useState(true);
  const [userProfile, setUserProfile] = useState<SaasUserProfile | null>(null);
  const [saasPlans, setSaasPlans] = useState<SaasPlanConfig[]>(DEFAULT_SAAS_PLANS);
  const [accountOpen, setAccountOpen] = useState(false);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(() => getDriveAccessToken());
  const [localProjects, setLocalProjects] = useState<SavedLaserProject[]>(() => loadLocalProjects());
  const [cloudProjects, setCloudProjects] = useState<SavedLaserProject[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  // Multi-Instance Identity (independent per tab / computer)
  const instanceId = useMemo(() => getInstanceId(), []);
  const [instanceLabel, setInstanceLabelState] = useState(() => getInstanceLabel());
  const [myActiveSessions, setMyActiveSessions] = useState<RemoteMonitorSession[]>([]);
  const [watchingSession, setWatchingSession] = useState<RemoteMonitorSession | null>(null);

  // Webcam & Dedicated Sheet Alignment Studio State
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const cameraUrlImgRef = useRef<HTMLImageElement | null>(null);
  const [cameraOverlay, setCameraOverlay] = useState<CameraOverlayConfig>(DEFAULT_CAMERA_OVERLAY);
  const [availableCameras, setAvailableCameras] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [webcamActive, setWebcamActive] = useState(false);
  const [webcamError, setWebcamError] = useState<string | null>(null);

  // Low-Power Visual Focus Spot (with Safety Auto-Off) & Multi-Mode Laser Framing
  const [alignmentConfig, setAlignmentConfig] = useState<LaserAlignmentConfig>(() => {
    try {
      const raw = localStorage.getItem(LASER_ALIGNMENT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LaserAlignmentConfig>;
        return {
          ...DEFAULT_LASER_ALIGNMENT,
          ...parsed,
          focusPowerPct: Math.max(0.5, Math.min(10, Number(parsed.focusPowerPct ?? 3.0))),
          frameSpeedMmMin: Math.max(600, Math.min(4000, Number(parsed.frameSpeedMmMin ?? 1800))),
          autoOffSeconds:
            parsed.autoOffSeconds === 30 || parsed.autoOffSeconds === 120 ? parsed.autoOffSeconds : 60,
        };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_LASER_ALIGNMENT;
  });
  const [focusActive, setFocusActive] = useState(false);
  const [focusRemainingSec, setFocusRemainingSec] = useState<number>(DEFAULT_LASER_ALIGNMENT.autoOffSeconds);
  const [framingActive, setFramingActive] = useState(false);
  const [framingCornerIndex, setFramingCornerIndex] = useState<number | null>(null);

  const [webcamCalibration, setWebcamCalibration] = useState<WebcamSheetCalibration>(() => {
    try {
      const raw = localStorage.getItem(WEBCAM_CALIBRATION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<WebcamSheetCalibration>;
        if (parsed.corners?.topLeft && parsed.corners?.topRight && parsed.corners?.bottomRight && parsed.corners?.bottomLeft) {
          return {
            ...DEFAULT_WEBCAM_CALIBRATION,
            ...parsed,
          };
        }
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_WEBCAM_CALIBRATION;
  });

  // Live Remote Monitoring Broadcast
  const [broadcastInfo, setBroadcastInfo] = useState<{
    sessionId: string;
    shareToken: string;
    hostSecret: string;
  } | null>(null);
  const [broadcastViewers, setBroadcastViewers] = useState(0);
  const [broadcastError, setBroadcastError] = useState<string | null>(null);
  const broadcastMetaSyncRef = useRef<{ status: string; project: string; sheet: string }>({
    status: '',
    project: '',
    sheet: '',
  });
  const latestTelemetryRef = useRef({
    machineState,
    machineName: machine.name,
    projectName,
    sheetLabel: `Chapa 1`,
    instanceLabel,
  });

  // Sound alerts, Push Notifications, iPhone pairing modal, & Remote Cutting Station (Host / Client)
  const [soundMuted, setSoundMutedState] = useState<boolean>(() => isSoundMuted());
  const [pushPerm, setPushPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getPushNotificationPermission()
  );
  const [iphoneModalOpen, setIphoneModalOpen] = useState(false);
  const [hostStationEnabled, setHostStationEnabled] = useState<boolean>(() => {
    try {
      // Default to ON so any logged-in PC connected to a laser is immediately reachable remotely
      return localStorage.getItem(HOST_STATION_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [remoteStations, setRemoteStations] = useState<RemoteCutStation[]>([]);
  const [allRelayLiveFeeds, setAllRelayLiveFeeds] = useState<RemoteLiveFeedDoc[]>([]);
  const [remoteJobs, setRemoteJobs] = useState<RemoteCutJob[]>([]);
  const [remoteModalOpen, setRemoteModalOpen] = useState(false);
  const [activeRemoteStationId, setActiveRemoteStationId] = useState<string | null>(null);
  const [remoteLiveFeed, setRemoteLiveFeed] = useState<RemoteLiveFeedDoc | null>(null);

  // Immutable Active Cut Session (locks simulation onto the EXACT sheet being cut!) & Completed Sheets tracker
  const [activeCutSession, setActiveCutSession] = useState<{
    sheetIndex: number;
    sheetCount: number;
    program: GCodeProgram;
    startedAtMs: number;
    estimatedSeconds: number;
    projectName: string;
    materialName: string;
    machineName: string;
  } | null>(null);
  const activeCutSessionRef = useRef(activeCutSession);
  activeCutSessionRef.current = activeCutSession;

  const [completedSheetIndices, setCompletedSheetIndices] = useState<number[]>([]);

  // Cross-Sheet Clipboard (Ctrl+C / Ctrl+X / Ctrl+V) & Machine Batch Repeat Queue (1x..50x)
  const [cadClipboard, setCadClipboard] = useState<CadClipboardPayload | null>(null);
  const [requestedBatchCopies, setRequestedBatchCopies] = useState<number>(1);
  const [batchCutState, setBatchCutState] = useState<{
    totalCopies: number;
    completedCopies: number;
    awaitingNextCopy: boolean;
    sheetIndex: number;
    lines: string[];
    projectName: string;
  } | null>(null);
  const batchCutStateRef = useRef(batchCutState);
  batchCutStateRef.current = batchCutState;

  // Modular Workspace & Dual-Monitor Layout State
  const [sidebarWidthPx, setSidebarWidthPx] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('cag_sidebar_width_px'));
      if (Number.isFinite(saved) && saved >= 260 && saved <= 480) return saved;
    } catch {
      // ignore
    }
    return 320;
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [splitRatio, setSplitRatio] = useState<number>(0.5);
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [floatingModules, setFloatingModules] = useState<DetachableModuleId[]>([]);
  const [floatingZOrder, setFloatingZOrder] = useState<DetachableModuleId[]>([]);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState<boolean>(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);
  const [activeSplitter, setActiveSplitter] = useState<'sidebar' | 'split' | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const latestDualSnapshotRef = useRef<DualMonitorSnapshot | null>(null);
  const lastCompletedEventRef = useRef<{
    id: string;
    projectName: string;
    sheetIndex: number;
    outcome: 'completed' | 'failed' | 'cancelled';
  } | null>(null);
  const notifiedCompletionIdsRef = useRef<Set<string>>(new Set());
  const prevRemoteJobStatusesRef = useRef<Record<string, string>>({});

  // Unified list of ALL computers/stations signed into the same account (Firestore + Express Live Relay)
  const mergedRemoteStations = useMemo(
    () => mergeStationsWithLiveFeeds(remoteStations, allRelayLiveFeeds),
    [remoteStations, allRelayLiveFeeds]
  );

  // Strict remote control mode: while connected to another PC's station, 100% of machine commands
  // route to that remote Host PC. Exiting the remote station instantly restores local control.
  const isControllingRemote = Boolean(
    activeRemoteStationId && activeRemoteStationId !== instanceId
  );
  const activeRemoteStation = useMemo(
    () =>
      isControllingRemote
        ? mergedRemoteStations.find((s) => s.id === activeRemoteStationId) ?? null
        : null,
    [isControllingRemote, mergedRemoteStations, activeRemoteStationId]
  );

  // Camera ALWAYS binds to the station physically connected to the laser machine!
  // If this PC is NOT connected to a laser, automatically bind camera feeds to the laser-connected PC
  // (or, if none has USB plugged in yet, to another online PC whose webcam is actively streaming).
  const laserCameraStation = useMemo(() => {
    if (activeRemoteStation) return activeRemoteStation;
    if (!machineState.connected) {
      const now = Date.now();
      const activeCamStationIds = new Set(
        allRelayLiveFeeds.filter((f) => f.cameraActive).map((f) => f.stationId)
      );
      const otherStations = mergedRemoteStations
        .filter((s) => s.id !== instanceId && (s.connected || activeCamStationIds.has(s.id)))
        .sort((a, b) => {
          const aRun = a.machineStatus === 'Run' || a.machineStatus === 'Hold';
          const bRun = b.machineStatus === 'Run' || b.machineStatus === 'Hold';
          if (aRun !== bRun) return aRun ? -1 : 1;
          if (a.connected !== b.connected) return a.connected ? -1 : 1;
          const aCam = activeCamStationIds.has(a.id);
          const bCam = activeCamStationIds.has(b.id);
          if (aCam !== bCam) return aCam ? -1 : 1;
          const ta = Date.parse(a.updatedAt || '') || 0;
          const tb = Date.parse(b.updatedAt || '') || 0;
          return tb - ta;
        });
      const fresh = otherStations.find((s) => {
        const t = Date.parse(s.updatedAt || '') || 0;
        return now - t < 600_000;
      });
      return fresh ?? otherStations[0] ?? null;
    }
    return null;
  }, [activeRemoteStation, machineState.connected, mergedRemoteStations, allRelayLiveFeeds, instanceId]);

  const subscribedLiveFeedStationId = isControllingRemote
    ? activeRemoteStationId
    : laserCameraStation?.id ?? null;

  const effectiveRemoteLiveFeed = useMemo<RemoteLiveFeedDoc | null>(() => {
    if (!remoteLiveFeed && !relayLiveFeedForRemote) return null;
    const merged = mergeLiveFeeds(
      remoteLiveFeed ? [remoteLiveFeed] : [],
      relayLiveFeedForRemote ? [relayLiveFeedForRemote] : []
    );
    return merged[0] ?? null;
  }, [remoteLiveFeed, relayLiveFeedForRemote]);

  const remoteLiveCutMeta = useMemo(
    () => parseLiveCutMetaFromGcode(effectiveRemoteLiveFeed?.simGcodeCompact),
    [effectiveRemoteLiveFeed?.simGcodeCompact]
  );

  const effectiveMachineState: GrblMachineState = useMemo(() => {
    if (!isControllingRemote) return machineState;
    const feed = effectiveRemoteLiveFeed;
    const st = activeRemoteStation;
    const connected = Boolean(feed ? feed.machineConnected : st?.connected);
    const status: GrblMachineState['status'] =
      feed?.machineStatus ?? st?.machineStatus ?? (connected ? 'Idle' : 'Offline');
    const portLabel = st?.portLabel
      ? `Remoto · ${st.portLabel}`
      : connected
        ? `Remoto · ${st?.stationName ?? 'Estação Laser'}`
        : `Remoto (${st?.stationName ?? 'Estação'}) · Desconectada`;
    const jobRunning = Boolean(feed?.jobRunning || status === 'Run' || status === 'Hold');
    const jobPaused = Boolean(feed?.jobPaused || status === 'Hold');
    return {
      ...machineState,
      connected,
      mode: connected ? 'web-serial' : 'disconnected',
      portLabel,
      status,
      wpos: {
        x: feed?.wposX ?? 0,
        y: feed?.wposY ?? 0,
        z: feed?.wposZ ?? 0,
      },
      mpos: {
        x: feed?.wposX ?? 0,
        y: feed?.wposY ?? 0,
        z: feed?.wposZ ?? 0,
      },
      liveFeedMmMin: 0,
      liveSpindleS: feed?.liveSpindleS ?? 0,
      sMax: machine.sMax || 1000,
      laserModeEnabled: true,
      homed: connected && status !== 'Alarm',
      hardwareLimitsMm: { x: machine.bedWidthMm, y: machine.bedHeightMm, z: machine.zTravelMm },
      jobRunning,
      jobPaused,
      jobLineCurrent: feed?.jobLineCurrent ?? 0,
      jobLineTotal: feed?.jobLineTotal ?? 0,
      activeLineIndex: -1,
      activeLineText:
        jobRunning && (feed?.projectName || st?.activeProjectName)
          ? `Executando em ${st?.stationName ?? 'PC Remoto'}: ${feed?.projectName || st?.activeProjectName}`
          : '',
    };
  }, [isControllingRemote, machineState, effectiveRemoteLiveFeed, activeRemoteStation, machine]);

  // Live Bidirectional Remote Workspace Sync, Unsaved-Changes Guard & 10-Min Crash Recovery Autosave
  const [remoteSyncLastAt, setRemoteSyncLastAt] = useState<string | null>(null);
  const [remoteSyncLastBy, setRemoteSyncLastBy] = useState<string | null>(null);
  const [autosaveHistory, setAutosaveHistory] = useState<AutosaveRecoveryEntry[]>(() =>
    loadAutosaveRecoveryHistory()
  );
  const [lastAutosaveAt, setLastAutosaveAt] = useState<string | null>(
    () => loadAutosaveRecoveryHistory()[0]?.savedAt ?? null
  );
  const [nextAutosaveSeconds, setNextAutosaveSeconds] = useState<number>(
    Math.round(AUTOSAVE_INTERVAL_MS / 1000)
  );
  const [autosaveModalOpen, setAutosaveModalOpen] = useState(false);
  const [autosaveCrashPrompt, setAutosaveCrashPrompt] = useState(false);
  const [lastSavedFingerprint, setLastSavedFingerprint] = useState<string>('');
  const [unsavedPrompt, setUnsavedPrompt] = useState<{
    targetDescription: string;
    onProceed: () => void | Promise<void>;
  } | null>(null);

  const isApplyingRemoteSyncRef = useRef(false);
  const lastSyncedRevisionRef = useRef(0);
  const lastSyncedFingerprintRef = useRef('');
  const lastHandledRemoteActionIdRef = useRef('');

  const prevConnectedRef = useRef<boolean>(machineState.connected);
  const prevJobRunningRef = useRef<boolean>(machineState.jobRunning);
  const prevMachineStatusRef = useRef<GrblMachineState['status']>(machineState.status);
  const activeRemoteJobRef = useRef<{
    id: string;
    projectName: string;
    totalLines: number;
    lastSyncMs: number;
    lastStatus: string;
    cancelledByRemote: boolean;
  } | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  // Sync HTML theme attributes & Tailwind v4 .dark class
  useEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-theme', theme);
    if (theme === 'drafting-light') {
      html.classList.remove('dark');
    } else {
      html.classList.add('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  const sheetConfigRef = useRef(sheetConfig);
  sheetConfigRef.current = sheetConfig;
  const panelsRef = useRef(panels);
  panelsRef.current = panels;

  // Subscribe to GRBL Controller, Console, & Real-Hardware Auto-Sync ($I/$100/$101/$110/$130/$131/Auto-Home)
  useEffect(() => {
    const unsubState = grblController.subscribeState(setMachineState);
    const unsubLog = grblController.subscribeLog((entry) => {
      setConsoleLogs((prev) => [...prev.slice(-120), entry]);
    });
    const unsubHwSync = grblController.subscribeHardwareSync((sync) => {
      setDetectedHardware(sync.detected);
      setStartFrom('absolute');

      setMachine((prev) => {
        const nextBedW = sync.bedWidthMm && sync.bedWidthMm >= 20 ? sync.bedWidthMm : prev.bedWidthMm;
        const nextBedH = sync.bedHeightMm && sync.bedHeightMm >= 20 ? sync.bedHeightMm : prev.bedHeightMm;
        const nextZ = sync.zTravelMm !== undefined && sync.zTravelMm >= 0 ? sync.zTravelMm : prev.zTravelMm;
        const nextSMax = sync.sMax && sync.sMax > 0 ? sync.sMax : prev.sMax;
        const nextLaserMode = sync.laserModeEnabled !== undefined ? sync.laserModeEnabled : prev.laserMode;
        const nextRapid =
          sync.maxRateX && sync.maxRateY
            ? Math.min(prev.rapidSpeedMmMin, Math.round(Math.min(sync.maxRateX, sync.maxRateY)))
            : sync.maxRateX
              ? Math.min(prev.rapidSpeedMmMin, Math.round(sync.maxRateX))
              : prev.rapidSpeedMmMin;
        const nextAccel = sync.accelX && sync.accelX >= 50 ? Math.round(sync.accelX) : prev.accelMmS2;
        return {
          ...prev,
          bedWidthMm: nextBedW,
          bedHeightMm: nextBedH,
          zTravelMm: nextZ,
          sMax: nextSMax,
          laserMode: nextLaserMode,
          rapidSpeedMmMin: nextRapid,
          accelMmS2: nextAccel,
          baudRate: sync.baudRate || prev.baudRate,
        };
      });

      // Align the virtual cutting sheet directly onto the machine's Home (0,0) origin & real physical limits ($130 x $131)
      const hwW = sync.bedWidthMm && sync.bedWidthMm >= 20 ? sync.bedWidthMm : undefined;
      const hwH = sync.bedHeightMm && sync.bedHeightMm >= 20 ? sync.bedHeightMm : undefined;
      const curSheet = sheetConfigRef.current;
      const nextSheetW = hwW ? Math.min(curSheet.widthMm, hwW) : curSheet.widthMm;
      const nextSheetH = hwH ? Math.min(curSheet.heightMm, hwH) : curSheet.heightMm;

      if (nextSheetW !== curSheet.widthMm || nextSheetH !== curSheet.heightMm) {
        setSheetConfig((prevSheet) => ({
          ...prevSheet,
          widthMm: nextSheetW,
          heightMm: nextSheetH,
        }));
      }

      // Compute Home (0,0) alignment shifts synchronously across panels, texts, and artworks
      const margin = Math.max(0, Math.min(curSheet.marginMm, 10));
      const curPanels = panelsRef.current;
      const sheetShiftMap = new Map<number, { dx: number; dy: number }>();

      if (curPanels.length > 0) {
        const bySheet = new Map<number, typeof curPanels>();
        for (const p of curPanels) {
          const sIdx = p.sheetIndex ?? 0;
          const list = bySheet.get(sIdx) ?? [];
          list.push(p);
          bySheet.set(sIdx, list);
        }

        for (const [sIdx, sheetPanels] of bySheet) {
          const minX = Math.min(...sheetPanels.map((p) => p.nestedX));
          const maxX = Math.max(...sheetPanels.map((p) => p.nestedX + p.widthMm));
          const minY = Math.min(...sheetPanels.map((p) => p.nestedY));
          const maxY = Math.max(...sheetPanels.map((p) => p.nestedY + p.heightMm));
          const groupW = maxX - minX;
          const groupH = maxY - minY;

          const outOfBounds =
            minX < 0 || minY < 0 || maxX > nextSheetW + 0.1 || maxY > nextSheetH + 0.1;

          if (sync.autoHomed || outOfBounds) {
            const targetLeft = Math.max(0, Math.min(margin, Math.max(0, nextSheetW - groupW)));
            const targetTop = Math.max(0, nextSheetH - margin - groupH);
            const dx = targetLeft - minX;
            const dy = targetTop - minY;
            if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
              sheetShiftMap.set(sIdx, { dx, dy });
            }
          }
        }
      }

      if (sheetShiftMap.size > 0) {
        setPanels((prevPanels) =>
          prevPanels.map((p) => {
            const shift = sheetShiftMap.get(p.sheetIndex ?? 0);
            if (!shift) return p;
            return {
              ...p,
              nestedX: Number(Math.max(0, p.nestedX + shift.dx).toFixed(2)),
              nestedY: Number(Math.max(0, p.nestedY + shift.dy).toFixed(2)),
            };
          })
        );

        setTextElements((prevTexts) =>
          prevTexts.map((t) => {
            const shift = sheetShiftMap.get(t.sheetIndex);
            if (!shift) return t;
            return {
              ...t,
              x: Number(Math.max(0, Math.min(Math.max(0, nextSheetW - t.widthMm), t.x + shift.dx)).toFixed(2)),
              y: Number(Math.max(0, Math.min(Math.max(0, nextSheetH - t.heightMm), t.y + shift.dy)).toFixed(2)),
            };
          })
        );

        setArtworkElements((prevArts) =>
          prevArts.map((a) => {
            const shift = sheetShiftMap.get(a.sheetIndex);
            if (!shift) return a;
            return {
              ...a,
              x: Number(Math.max(0, Math.min(Math.max(0, nextSheetW - a.widthMm), a.x + shift.dx)).toFixed(2)),
              y: Number(Math.max(0, Math.min(Math.max(0, nextSheetH - a.heightMm), a.y + shift.dy)).toFixed(2)),
            };
          })
        );
      }

      window.requestAnimationFrame(() => {
        canvas2DRef.current?.fitToContent();
      });

      const details = [
        sync.firmwareName || 'GRBL',
        hwW && hwH ? `${hwW}×${hwH}mm` : null,
        sync.stepsPerMmX ? `$100=${sync.stepsPerMmX}` : null,
        sync.stepsPerMmY ? `$101=${sync.stepsPerMmY}` : null,
        sync.maxRateX ? `$110=${sync.maxRateX}` : null,
        sync.autoHomed ? 'Home (0,0) alinhado' : null,
      ].filter(Boolean);
      notify(`USB conectado (${sync.chipName}): ${details.join(' · ')}`);
    });
    return () => {
      unsubState();
      unsubLog();
      unsubHwSync();
    };
  }, []);

  // Audible Chimes on Machine Connect / Disconnect, Alarm, & Job Completion
  useEffect(() => {
    const wasConnected = prevConnectedRef.current;
    const isConnected = machineState.connected;
    if (!wasConnected && isConnected) {
      playMachineConnectSound();
      notify(`Máquina conectada (${machineState.portLabel}).`);
    } else if (wasConnected && !isConnected) {
      playMachineDisconnectSound();
      notify('Máquina de corte desconectada.');
    }
    prevConnectedRef.current = isConnected;

    const wasRunning = prevJobRunningRef.current;
    const isRunning = machineState.jobRunning;
    if (wasRunning && !isRunning) {
      const snap = activeCutSessionRef.current;
      const doneSheetIdx = snap?.sheetIndex ?? activeSheetIndex;
      const doneProject = snap?.projectName || projectName || 'Projeto Laser';
      const doneMachine = snap?.machineName || machine.name || 'Máquina Laser';
      if (
        machineState.connected &&
        machineState.status === 'Idle' &&
        machineState.jobLineTotal > 0 &&
        machineState.jobLineCurrent >= machineState.jobLineTotal
      ) {
        const eventId = `done_${Date.now()}_${doneSheetIdx}`;
        notifiedCompletionIdsRef.current.add(eventId);
        lastCompletedEventRef.current = {
          id: eventId,
          projectName: doneProject,
          sheetIndex: doneSheetIdx,
          outcome: 'completed',
        };
        setCompletedSheetIndices((prev) =>
          prev.includes(doneSheetIdx) ? prev : [...prev, doneSheetIdx]
        );
        playJobCompletedSound();

        const activeBatch = batchCutStateRef.current;
        if (activeBatch && activeBatch.totalCopies > 1) {
          const nextCompleted = activeBatch.completedCopies + 1;
          if (nextCompleted < activeBatch.totalCopies) {
            setBatchCutState({
              ...activeBatch,
              completedCopies: nextCompleted,
              awaitingNextCopy: true,
            });
            const bodyMsg = `Cópia ${nextCompleted} de ${activeBatch.totalCopies} de "${doneProject}" concluída! Troque a chapa na mesa e inicie a Cópia ${nextCompleted + 1}.`;
            void sendCutPushNotification({
              title: `Lote ${nextCompleted}/${activeBatch.totalCopies} · Troque a Chapa`,
              body: bodyMsg,
              tag: eventId,
            });
            void triggerServerWebPush({
              title: `Lote ${nextCompleted}/${activeBatch.totalCopies} · Troque a Chapa`,
              body: bodyMsg,
              tag: eventId,
              url: '/?iphone=1',
              type: 'completed',
            });
            notify(bodyMsg);
          } else {
            setBatchCutState(null);
            const bodyMsg = `Lote finalizado! Todas as ${activeBatch.totalCopies} cópias de "${doneProject}" (Chapa ${doneSheetIdx + 1}) foram concluídas em ${doneMachine}!`;
            void sendCutPushNotification({
              title: 'Lote Concluído · Cut And Grave',
              body: bodyMsg,
              tag: eventId,
            });
            void triggerServerWebPush({
              title: 'Lote Concluído · Cut And Grave',
              body: bodyMsg,
              tag: eventId,
              url: '/?iphone=1',
              type: 'completed',
            });
            notify(bodyMsg);
          }
        } else {
          void sendCutPushNotification({
            title: 'Corte Finalizado · Cut And Grave',
            body: `"${doneProject}" (Chapa ${doneSheetIdx + 1}) concluído com segurança em ${doneMachine}!`,
            tag: eventId,
          });
          void triggerServerWebPush({
            title: 'Corte Finalizado · Cut And Grave',
            body: `"${doneProject}" (Chapa ${doneSheetIdx + 1}) concluído com segurança em ${doneMachine}!`,
            tag: eventId,
            url: '/?iphone=1',
            type: 'completed',
          });
          notify(`Corte finalizado com segurança! (Chapa ${doneSheetIdx + 1})`);
        }
        setActiveCutSession(null);
        window.setTimeout(() => {
          void pushHostLiveFeedRef.current({ forceGcode: true, forceFirestore: true });
        }, 120);
      } else if (machineState.status === 'Alarm') {
        const eventId = `alarm_${Date.now()}_${doneSheetIdx}`;
        lastCompletedEventRef.current = {
          id: eventId,
          projectName: doneProject,
          sheetIndex: doneSheetIdx,
          outcome: 'failed',
        };
        playJobAlarmSound();
        void sendCutPushNotification({
          title: 'Alarme na Máquina Laser',
          body: `Alarme GRBL detectado durante "${doneProject}" (Chapa ${doneSheetIdx + 1}). Verifique a máquina.`,
          tag: eventId,
        });
        void triggerServerWebPush({
          title: 'Alarme na Máquina Laser',
          body: `Alarme GRBL detectado durante "${doneProject}" (Chapa ${doneSheetIdx + 1}). Verifique a máquina.`,
          tag: eventId,
          url: '/?iphone=1',
          type: 'alarm',
        });
        if (batchCutStateRef.current) {
          setBatchCutState((prev) => (prev ? { ...prev, awaitingNextCopy: true } : null));
        }
        recordCutInterruptionLog(
          grblController.getLastJobStopInfo()?.reason ||
            `Alarme GRBL detectado durante "${doneProject}" (Chapa ${doneSheetIdx + 1}).`,
          'alarm'
        );
        setActiveCutSession(null);
        window.setTimeout(() => {
          void pushHostLiveFeedRef.current({ forceGcode: true, forceFirestore: true });
        }, 120);
      } else {
        const stopInfo = grblController.getLastJobStopInfo();
        const incomplete =
          machineState.jobLineTotal > 0 && machineState.jobLineCurrent < machineState.jobLineTotal;
        if (stopInfo || incomplete) {
          recordCutInterruptionLog(
            stopInfo?.reason ||
              (!machineState.connected
                ? 'Conexão com a máquina perdida durante o corte.'
                : 'Corte interrompido antes da conclusão.'),
            stopInfo?.severity ?? (!machineState.connected ? 'disconnected' : 'error')
          );
        }
        setActiveCutSession(null);
      }
    } else if (prevMachineStatusRef.current !== 'Alarm' && machineState.status === 'Alarm') {
      playJobAlarmSound();
    }
    prevJobRunningRef.current = isRunning;
    prevMachineStatusRef.current = machineState.status;
  }, [
    machineState.connected,
    machineState.portLabel,
    machineState.jobRunning,
    machineState.status,
    machineState.jobLineCurrent,
    machineState.jobLineTotal,
    activeSheetIndex,
    projectName,
    machine.name,
  ]);

  // Remote Controller PC: Audible Chime + Push Notification whenever a remote cut finishes (local-started OR remote-started!)
  useEffect(() => {
    if (!user) return;
    // 1) Watch remoteJobs completion transitions
    for (const job of remoteJobs) {
      const prev = prevRemoteJobStatusesRef.current[job.id];
      prevRemoteJobStatusesRef.current[job.id] = job.status;
      // Only fire on PCs that did NOT execute it locally (Host PC already notified above!)
      if (job.targetStationId === instanceId) continue;
      if (
        (prev === 'running' || prev === 'paused' || prev === 'queued') &&
        (job.status === 'completed' || job.status === 'failed')
      ) {
        const key = `rjob_${job.id}_${job.status}`;
        if (notifiedCompletionIdsRef.current.has(key)) continue;
        notifiedCompletionIdsRef.current.add(key);
        if (job.status === 'completed') {
          playJobCompletedSound();
          const activeBatch = batchCutStateRef.current;
          if (activeBatch && activeBatch.totalCopies > 1 && job.targetStationId === activeRemoteStationId) {
            const nextCompleted = activeBatch.completedCopies + 1;
            if (nextCompleted < activeBatch.totalCopies) {
              setBatchCutState({
                ...activeBatch,
                completedCopies: nextCompleted,
                awaitingNextCopy: true,
              });
              const msg = `Cópia ${nextCompleted}/${activeBatch.totalCopies} concluída em "${job.targetStationName}"! Troque a chapa e inicie a Cópia ${nextCompleted + 1}.`;
              void sendCutPushNotification({
                title: `Lote Remoto ${nextCompleted}/${activeBatch.totalCopies}`,
                body: msg,
                tag: key,
              });
              notify(msg);
            } else {
              setBatchCutState(null);
              const msg = `Lote remoto concluído (${activeBatch.totalCopies} cópias) em "${job.targetStationName}"!`;
              void sendCutPushNotification({
                title: 'Lote Remoto Concluído · Cut And Grave',
                body: msg,
                tag: key,
              });
              notify(msg);
            }
          } else {
            void sendCutPushNotification({
              title: 'Corte Remoto Finalizado · Cut And Grave',
              body: `"${job.projectName}" concluído na estação ${job.targetStationName}!`,
              tag: key,
            });
            notify(`Corte finalizado em "${job.targetStationName}": ${job.projectName}!`);
          }
        } else {
          playJobAlarmSound();
          void sendCutPushNotification({
            title: 'Falha / Alarme no Corte Remoto',
            body: `"${job.projectName}" interrompido em ${job.targetStationName}. ${job.errorMessage ?? ''}`,
            tag: key,
          });
          notify(`Alarme/falha no corte em "${job.targetStationName}": ${job.projectName}`);
        }
      }
    }
  }, [user, remoteJobs, instanceId]);

  useEffect(() => {
    if (!isControllingRemote || !remoteLiveCutMeta?.completedEventId) return;
    const evId = remoteLiveCutMeta.completedEventId;
    if (notifiedCompletionIdsRef.current.has(evId)) return;
    notifiedCompletionIdsRef.current.add(evId);

    const sheetIdx = remoteLiveCutMeta.completedSheetIndex ?? remoteLiveCutMeta.sheetIndex ?? 0;
    const proj = remoteLiveCutMeta.completedProjectName || effectiveRemoteLiveFeed?.projectName || 'Projeto Laser';
    const stationTitle = activeRemoteStation?.stationName || effectiveRemoteLiveFeed?.stationName || 'Estação Laser';

    if (remoteLiveCutMeta.completedOutcome === 'completed') {
      setCompletedSheetIndices((prev) => (prev.includes(sheetIdx) ? prev : [...prev, sheetIdx]));
      playJobCompletedSound();
      void sendCutPushNotification({
        title: 'Corte Finalizado · Cut And Grave',
        body: `"${proj}" (Chapa ${sheetIdx + 1}) finalizado em ${stationTitle}!`,
        tag: evId,
      });
      notify(`Corte finalizado em "${stationTitle}" (Chapa ${sheetIdx + 1})!`);
    } else if (remoteLiveCutMeta.completedOutcome === 'failed') {
      playJobAlarmSound();
      void sendCutPushNotification({
        title: 'Alarme na Máquina Laser',
        body: `Alarme detectado durante "${proj}" (Chapa ${sheetIdx + 1}) em ${stationTitle}.`,
        tag: evId,
      });
      notify(`Alarme na máquina remota "${stationTitle}"!`);
    }
  }, [
    isControllingRemote,
    remoteLiveCutMeta?.completedEventId,
    remoteLiveCutMeta?.completedOutcome,
    remoteLiveCutMeta?.completedProjectName,
    remoteLiveCutMeta?.completedSheetIndex,
    remoteLiveCutMeta?.sheetIndex,
    effectiveRemoteLiveFeed?.projectName,
    effectiveRemoteLiveFeed?.stationName,
    activeRemoteStation?.stationName,
  ]);

  // Subscribe to Remote Cutting Stations & Remote Job Queue for the signed-in account
  useEffect(() => {
    if (!user) {
      setRemoteStations([]);
      setRemoteJobs([]);
      return;
    }
    const unsubStations = subscribeMyRemoteStations(user.uid, setRemoteStations);
    const unsubJobs = subscribeMyRemoteJobs(user.uid, setRemoteJobs);
    return () => {
      unsubStations();
      unsubJobs();
    };
  }, [user]);

  // Account Presence & Heartbeat Publisher (Firestore remoteStations/{instanceId})
  // Publishes EVERY logged-in desktop PC so other computers and the mobile app always see all machines in the account.
  useEffect(() => {
    if (!user) return;

    let lastPublishedSig = '';
    const publishStation = (isPeriodic = false) => {
      if (isPeriodic && document.visibilityState === 'hidden') return;
      const pct =
        machineState.jobLineTotal > 0
          ? Math.min(100, Math.round((machineState.jobLineCurrent / machineState.jobLineTotal) * 100))
          : 0;
      const activeJob = activeRemoteJobRef.current;
      const isActiveCut = Boolean(machineState.jobRunning || machineState.jobPaused);
      const effectiveStatus: GrblMachineState['status'] = machineState.jobRunning
        ? 'Run'
        : machineState.jobPaused
          ? 'Hold'
          : machineState.connected
            ? machineState.status
            : 'Idle';
      const sig = `${instanceLabel}|${machine.name}|${machineState.connected}|${hostStationEnabled}|${effectiveStatus}|${activeJob?.id ?? ''}|${projectName}|${isActiveCut ? Math.floor(pct / 10) : 0}|${material.name}`;
      if (!isPeriodic && sig === lastPublishedSig) return;
      lastPublishedSig = sig;
      void upsertRemoteStation({
        stationId: instanceId,
        stationName: instanceLabel,
        machineName: machine.name,
        portLabel: machineState.connected ? machineState.portLabel : 'Sem Laser USB',
        laserPowerWatts: machine.laserPowerWatts,
        connected: machineState.connected,
        acceptingRemoteJobs: hostStationEnabled && machineState.connected,
        machineStatus: effectiveStatus,
        activeJobId: activeJob?.id ?? null,
        activeProjectName: activeJob?.projectName ?? (projectName || null),
        progressPct: isActiveCut ? pct : 0,
        bedWidthMm: machine.bedWidthMm,
        bedHeightMm: machine.bedHeightMm,
        sMax: machine.sMax,
        postProcessor: machine.postProcessor,
        materialName: material.name,
        thicknessMm: material.thicknessMm,
        kerfMm: material.kerfMm,
      }).catch((err) => {
        console.warn('[RemoteStation] Falha ao registrar presença da estação:', err);
      });
    };

    // Debounced state-transition write + quota-safe 3-minute keepalive (down from 25s -> >85% fewer Firestore writes)
    const debounceTimer = window.setTimeout(() => publishStation(false), 1500);
    const timer = window.setInterval(() => publishStation(true), 180_000);
    return () => {
      window.clearTimeout(debounceTimer);
      window.clearInterval(timer);
    };
  }, [
    user,
    hostStationEnabled,
    instanceId,
    instanceLabel,
    machine.name,
    machine.laserPowerWatts,
    machine.bedWidthMm,
    machine.bedHeightMm,
    machine.sMax,
    machine.postProcessor,
    material.name,
    material.thicknessMm,
    material.kerfMm,
    machineState.connected,
    machineState.portLabel,
    machineState.status,
    machineState.jobRunning,
    projectName,
  ]);

  // Host Station Auto-Pickup of Queued Remote Jobs & Remote Control Commands (Pause/Resume/Cancel)
  useEffect(() => {
    if (!user || (!hostStationEnabled && !machineState.connected)) return;

    // 1. Honor remote control commands (pause / resume / cancel) for active job on this station
    const runningMeta = activeRemoteJobRef.current;
    if (runningMeta) {
      const liveDoc = remoteJobs.find((j) => j.id === runningMeta.id);
      if (liveDoc && liveDoc.controlCommand !== 'none') {
        const cmd = liveDoc.controlCommand;
        if (cmd === 'pause' && machineState.jobRunning && !machineState.jobPaused) {
          void grblController.pauseJob();
          void updateRemoteJobExecution(liveDoc.id, {
            status: 'paused',
            currentLine: machineState.jobLineCurrent,
            progressPct:
              runningMeta.totalLines > 0
                ? Math.round((machineState.jobLineCurrent / runningMeta.totalLines) * 100)
                : 0,
            controlCommand: 'none',
          }).catch(() => {});
        } else if (cmd === 'resume' && machineState.jobRunning && machineState.jobPaused) {
          void grblController.resumeJob();
          void updateRemoteJobExecution(liveDoc.id, {
            status: 'running',
            currentLine: machineState.jobLineCurrent,
            progressPct:
              runningMeta.totalLines > 0
                ? Math.round((machineState.jobLineCurrent / runningMeta.totalLines) * 100)
                : 0,
            controlCommand: 'none',
          }).catch(() => {});
        } else if (cmd === 'cancel') {
          runningMeta.cancelledByRemote = true;
          activeRemoteJobRef.current = null;
          setActiveCutSession(null);
          void grblController.cancelJob('Corte cancelado remotamente');
          void deleteRemoteCutJob(liveDoc.id).catch(() =>
            updateRemoteJobExecution(liveDoc.id, {
              status: 'cancelled',
              currentLine: machineState.jobLineCurrent,
              progressPct:
                runningMeta.totalLines > 0
                  ? Math.round((machineState.jobLineCurrent / runningMeta.totalLines) * 100)
                  : 0,
              controlCommand: 'none',
              markFinished: true,
            }).catch(() => {})
          );
          void upsertRemoteStation({
            stationId: instanceId,
            stationName: instanceLabel,
            machineName: machine.name,
            portLabel: machineState.portLabel,
            laserPowerWatts: machine.laserPowerWatts,
            connected: machineState.connected,
            acceptingRemoteJobs: hostStationEnabled && machineState.connected,
            machineStatus: 'Idle',
            activeJobId: null,
            activeProjectName: null,
            progressPct: 0,
            bedWidthMm: machine.bedWidthMm,
            bedHeightMm: machine.bedHeightMm,
            sMax: machine.sMax,
            postProcessor: machine.postProcessor,
            materialName: material.name,
            thicknessMm: material.thicknessMm,
            kerfMm: material.kerfMm,
          }).catch(() => {});
          notify('Corte remoto cancelado — laser parado e item removido da fila.');
        }
      }
      return;
    }

    // 2. Auto-remove queued jobs targeted to this station if user pressed Cancel before start
    const cancelledQueued = remoteJobs.find(
      (j) =>
        j.targetStationId === instanceId &&
        j.status === 'queued' &&
        j.controlCommand === 'cancel'
    );
    if (cancelledQueued) {
      void deleteRemoteCutJob(cancelledQueued.id).catch(() =>
        updateRemoteJobExecution(cancelledQueued.id, {
          status: 'cancelled',
          currentLine: 0,
          progressPct: 0,
          controlCommand: 'none',
          markFinished: true,
        }).catch(() => {})
      );
      return;
    }

    // 3. Pick up oldest queued remote job targeting this station when machine is connected & idle
    if (!machineState.connected || machineState.jobRunning) return;
    const queuedForMe = remoteJobs
      .filter(
        (j) =>
          j.targetStationId === instanceId &&
          j.status === 'queued' &&
          j.controlCommand !== 'cancel'
      )
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

    const nextJob = queuedForMe[0];
    if (!nextJob) return;

    const lines = nextJob.gcodeText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) {
      void updateRemoteJobExecution(nextJob.id, {
        status: 'failed',
        currentLine: 0,
        progressPct: 0,
        errorMessage: 'Arquivo G-Code vazio.',
        markFinished: true,
      }).catch(() => {});
      return;
    }

    const executableCount = lines.reduce(
      (acc, l) => acc + (l.split(';')[0].trim().length > 0 ? 1 : 0),
      0
    );

    activeRemoteJobRef.current = {
      id: nextJob.id,
      projectName: nextJob.projectName,
      totalLines: Math.max(1, executableCount),
      lastSyncMs: Date.now(),
      lastStatus: 'running',
      cancelledByRemote: false,
    };

    // Lock activeCutSession to the exact G-Code being executed on this Host PC!
    setActiveCutSession({
      sheetIndex: activeSheetIndex,
      sheetCount,
      program: buildProgramFromGcodeLines(lines, nextJob.estimatedSeconds || gcodeProgram.estimatedSeconds || 60),
      startedAtMs: Date.now(),
      estimatedSeconds: nextJob.estimatedSeconds || gcodeProgram.estimatedSeconds || 60,
      projectName: nextJob.projectName || projectName,
      materialName: nextJob.materialName || material.name,
      machineName: nextJob.machineName || machine.name,
    });

    void updateRemoteJobExecution(nextJob.id, {
      status: 'running',
      currentLine: 0,
      progressPct: 0,
      controlCommand: 'none',
    }).catch(() => {});

    notify(
      `Corte remoto recebido: "${nextJob.projectName}" (de ${nextJob.senderInstanceLabel}) — iniciando execução!`
    );
    void grblController.startJob(lines, { machine, startFrom }).then((res) => {
      if (!res.ok && res.error) notify(res.error);
    });
  }, [
    user,
    hostStationEnabled,
    remoteJobs,
    instanceId,
    machineState.connected,
    machineState.jobRunning,
    machineState.jobPaused,
    machineState.jobLineCurrent,
  ]);

  // Host Station Throttled Progress & Completion Sync back to Firestore (powers iPhone live progress + completion alert!)
  useEffect(() => {
    const active = activeRemoteJobRef.current;
    if (!active || !user) return;

    const total = Math.max(1, machineState.jobLineTotal || active.totalLines);
    const current = Math.min(total, machineState.jobLineCurrent);
    const pct = Math.min(100, Math.round((current / total) * 100));

    if (!machineState.jobRunning) {
      // Wait if startJob hasn't flipped jobRunning=true yet (within first 500ms)
      if (Date.now() - active.lastSyncMs < 500 && current === 0) {
        return;
      }
      activeRemoteJobRef.current = null;
      if (active.cancelledByRemote) return;

      const finishedCleanly =
        machineState.connected &&
        machineState.status === 'Idle' &&
        current >= total;
      void updateRemoteJobExecution(active.id, {
        status: finishedCleanly ? 'completed' : machineState.status === 'Alarm' ? 'failed' : 'cancelled',
        currentLine: finishedCleanly ? total : current,
        progressPct: finishedCleanly ? 100 : pct,
        controlCommand: 'none',
        errorMessage: finishedCleanly
          ? undefined
          : machineState.status === 'Alarm'
            ? `Alarme GRBL (${machineState.alarmCode ?? 'emergência'})`
            : 'Máquina desconectada durante o corte',
        markFinished: true,
      }).catch(() => {});

      void upsertRemoteStation({
        stationId: instanceId,
        stationName: instanceLabel,
        machineName: machine.name,
        portLabel: machineState.portLabel,
        laserPowerWatts: machine.laserPowerWatts,
        connected: machineState.connected,
        acceptingRemoteJobs: hostStationEnabled && machineState.connected,
        machineStatus: machineState.status,
        activeJobId: null,
        activeProjectName: null,
        progressPct: 0,
        bedWidthMm: machine.bedWidthMm,
        bedHeightMm: machine.bedHeightMm,
        sMax: machine.sMax,
        postProcessor: machine.postProcessor,
        materialName: material.name,
        thicknessMm: material.thicknessMm,
        kerfMm: material.kerfMm,
      }).catch(() => {});
      return;
    }

    const nextStatus = machineState.jobPaused ? 'paused' : 'running';
    const now = Date.now();
    if (nextStatus !== active.lastStatus || now - active.lastSyncMs >= 1500) {
      active.lastSyncMs = now;
      active.lastStatus = nextStatus;
      void updateRemoteJobExecution(active.id, {
        status: nextStatus,
        currentLine: current,
        progressPct: pct,
      }).catch(() => {});
      void upsertRemoteStation({
        stationId: instanceId,
        stationName: instanceLabel,
        machineName: machine.name,
        portLabel: machineState.portLabel,
        laserPowerWatts: machine.laserPowerWatts,
        connected: machineState.connected,
        acceptingRemoteJobs: hostStationEnabled && machineState.connected,
        machineStatus: machineState.status,
        activeJobId: active.id,
        activeProjectName: active.projectName,
        progressPct: pct,
        bedWidthMm: machine.bedWidthMm,
        bedHeightMm: machine.bedHeightMm,
        sMax: machine.sMax,
        postProcessor: machine.postProcessor,
        materialName: material.name,
        thicknessMm: material.thicknessMm,
        kerfMm: material.kerfMm,
      }).catch(() => {});
    }
  }, [
    user,
    hostStationEnabled,
    instanceId,
    instanceLabel,
    machine.name,
    machine.laserPowerWatts,
    machine.bedWidthMm,
    machine.bedHeightMm,
    machine.sMax,
    machine.postProcessor,
    material.name,
    material.thicknessMm,
    material.kerfMm,
    machineState.connected,
    machineState.portLabel,
    machineState.status,
    machineState.alarmCode,
    machineState.jobRunning,
    machineState.jobPaused,
    machineState.jobLineCurrent,
    machineState.jobLineTotal,
  ]);

  // Subscribe to Global Access Gate Config (Admin-controlled mandatory login)
  useEffect(() => {
    const unsub = subscribeAppAccessConfig(
      (cfg) => {
        setAccessConfig(cfg);
        try {
          localStorage.setItem('cutandgrave_access_config_cache_v1', JSON.stringify(cfg));
        } catch {
          // Ignore storage quota errors
        }
      },
      () => {
        setAccessConfigReady(true);
      }
    );
    return () => {
      unsub();
    };
  }, []);

  // Subscribe to Firebase Auth, SaaS User Profile, Plans, Cloud Projects & Active Sessions
  useEffect(() => {
    const authFallbackTimer = window.setTimeout(() => {
      setAuthInitialized(true);
    }, 2200);
    const unsub = subscribeAuth(async (nextUser) => {
      window.clearTimeout(authFallbackTimer);
      setUser(nextUser);
      setAuthInitialized(true);
      setCloudError(null);
      if (nextUser) {
        setCloudLoading(true);
        try {
          const [profile, plansList, activeSess] = await Promise.all([
            ensureUserProfile(nextUser).catch(() => null),
            listSaasPlans().catch(() => DEFAULT_SAAS_PLANS),
            listMyActiveMonitorSessions().catch(() => []),
          ]);
          setUserProfile(profile);
          setSaasPlans(plansList);
          setMyActiveSessions(activeSess);

          void logUserActivity({
            category: 'auth',
            action: 'auth.session_active',
            summary: `Sessão iniciada na estação ${instanceLabel}`,
            instanceId,
          });

          if (nextUser.emailVerified) {
            const docs = await listCloudProjects();
            setCloudProjects(docs);
          } else {
            setCloudProjects([]);
          }
        } catch (err) {
          setCloudError(err instanceof Error ? err.message : 'Erro ao listar projetos da nuvem.');
        } finally {
          setCloudLoading(false);
        }
      } else {
        setUserProfile(null);
        setCloudProjects([]);
        setMyActiveSessions([]);
        setWatchingSession(null);
        setDriveAccessToken(null);
        setActiveTab((cur) => (cur === 'admin' ? 'boxes' : cur));
      }
    });
    return () => {
      window.clearTimeout(authFallbackTimer);
      unsub();
    };
  }, []);

  // Keep latest telemetry ref synced for the remote broadcast push loop
  useEffect(() => {
    latestTelemetryRef.current = {
      machineState,
      machineName: machine.name,
      projectName,
      sheetLabel: `Chapa ${activeSheetIndex + 1} (${sheetConfig.widthMm}×${sheetConfig.heightMm}mm)`,
      instanceLabel,
    };
  }, [machineState, machine.name, projectName, activeSheetIndex, sheetConfig.widthMm, sheetConfig.heightMm, instanceLabel]);

  // Webcam & IP Camera Management
  const handleRefreshCameras = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices
        .filter((d) => d.kind === 'videoinput')
        .map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `Webcam USB ${i + 1}`,
        }));
      setAvailableCameras(cams);
    } catch {
      // ignore
    }
  };

  const handleStopWebcam = () => {
    if (webcamStreamRef.current) {
      webcamStreamRef.current.getTracks().forEach((t) => t.stop());
      webcamStreamRef.current = null;
    }
    if (webcamVideoRef.current) {
      webcamVideoRef.current.srcObject = null;
    }
    remoteCameraDemandUntilRef.current = 0;
    setRemoteCameraDemandActive(false);
    setWebcamActive(false);
  };

  const handleStartWebcam = async (requestedDeviceId?: string) => {
    setWebcamError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setWebcamError('Este navegador não oferece suporte a acesso à webcam.');
      return;
    }
    // Preserve any remote demand lease while restarting the local camera track
    const prevDemandUntil = remoteCameraDemandUntilRef.current;
    handleStopWebcam();
    if (prevDemandUntil > Date.now()) {
      remoteCameraDemandUntilRef.current = prevDemandUntil;
      setRemoteCameraDemandActive(true);
    }
    try {
      const constraints: MediaStreamConstraints = {
        video: requestedDeviceId
          ? { deviceId: { ideal: requestedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      };
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        // Fallback if previously saved USB camera deviceId changed port
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      webcamStreamRef.current = stream;
      const vid = webcamVideoRef.current;
      if (vid) {
        vid.srcObject = stream;
        await vid.play().catch(() => {});
        // Wait briefly for first decoded video frame so immediate remote snapshot is never black/empty
        if (vid.readyState < 2 || vid.videoWidth <= 0) {
          await new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              vid.removeEventListener('loadeddata', finish);
              vid.removeEventListener('playing', finish);
              resolve();
            };
            vid.addEventListener('loadeddata', finish, { once: true });
            vid.addEventListener('playing', finish, { once: true });
            window.setTimeout(finish, 800);
          });
        }
      }
      setWebcamActive(true);
      liveFeedStateRef.current.webcamActive = true;
      setCameraOverlay((prev) => ({
        ...prev,
        sourceType: 'webcam',
        enabled: true,
        deviceId: requestedDeviceId ?? prev.deviceId,
      }));
      void handleRefreshCameras();
      window.setTimeout(() => {
        void pushHostLiveFeedRef.current({ forceFrame: true });
      }, 250);
      notify('Webcam conectada na Tela Exclusiva da Webcam.');
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Permissão de câmera negada pelo navegador. Libere o acesso à webcam na barra de endereço.'
          : 'Não foi possível iniciar a webcam. Verifique se ela está conectada e livre.';
      setWebcamError(msg);
    }
  };

  const handleCaptureBedSnapshot = () => {
    const vid = webcamVideoRef.current;
    if (!vid || vid.videoWidth === 0 || vid.videoHeight === 0) {
      notify('Conecte a webcam primeiro para capturar uma foto da chapa.');
      return;
    }
    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = vid.videoWidth;
    snapCanvas.height = vid.videoHeight;
    const ctx = snapCanvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0);
    const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
    setCameraOverlay((prev) => ({
      ...prev,
      snapshotDataUrl: dataUrl,
      sourceType: 'snapshot',
      enabled: true,
    }));
    notify('Foto fixa da chapa capturada — ajuste os 4 cantos na Tela da Webcam.');
  };

  // Persist laser alignment & webcam sheet calibration
  useEffect(() => {
    try {
      localStorage.setItem(LASER_ALIGNMENT_STORAGE_KEY, JSON.stringify(alignmentConfig));
    } catch {
      // ignore storage errors
    }
  }, [alignmentConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(WEBCAM_CALIBRATION_STORAGE_KEY, JSON.stringify(webcamCalibration));
    } catch {
      // ignore storage errors
    }
  }, [webcamCalibration]);

  // Safety auto-off countdown for Low-Power Visual Focus Spot
  const machineForFocusRef = useRef(machine);
  machineForFocusRef.current = machine;
  const isControllingRemoteRef = useRef(isControllingRemote);
  isControllingRemoteRef.current = isControllingRemote;
  const activeRemoteStationIdRef = useRef(activeRemoteStationId);
  activeRemoteStationIdRef.current = activeRemoteStationId;

  const sendRemoteMachineAction = (
    payload: Omit<RemoteLiveAction, 'id' | 'requestedByInstanceId' | 'requestedByLabel' | 'issuedAt'>
  ) => {
    const targetId = activeRemoteStationIdRef.current;
    if (!targetId || targetId === instanceId) return;
    void sendRemoteWorkspaceAction(targetId, {
      ...payload,
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      requestedByInstanceId: instanceId,
      requestedByLabel: instanceLabel,
      issuedAt: new Date().toISOString(),
    }).catch(() => {
      notify('Falha ao enviar comando para a máquina remota.');
    });
  };

  const remoteLabel = activeRemoteStation?.stationName ?? 'PC Remoto';

  const handleMachineConnectUsb = async (
    forcePicker = false,
    autoHome = true
  ): Promise<{ ok: boolean; error?: string }> => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'connect_usb', autoHome });
      notify(`Solicitando conexão USB (porta padrão) na máquina remota "${remoteLabel}"...`);
      return { ok: true };
    }
    const res = await grblController.connectWebSerialAuto(machine, { forcePicker, autoHome });
    return { ok: res.ok, error: res.error };
  };

  const handleMachineConnectVirtual = () => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'connect_virtual' });
      notify(`Ativando GRBL Virtual na máquina remota "${remoteLabel}"...`);
      return;
    }
    grblController.connectVirtual(machine);
  };

  const handleMachineDisconnect = async () => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'disconnect' });
      notify(`Desconectando USB da máquina remota "${remoteLabel}"...`);
      return;
    }
    await grblController.disconnect();
  };

  const handleMachineHome = async () => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'home' });
      notify(`Home ($H) enviado para "${remoteLabel}".`);
      return;
    }
    await grblController.home();
  };

  const handleMachineJog = async (axis: 'X' | 'Y' | 'Z', distanceMm: number, feedMmMin?: number) => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'jog', axis, distanceMm, feedMmMin });
      notify(`Jog ${axis}${distanceMm >= 0 ? '+' : ''}${distanceMm}mm enviado para "${remoteLabel}".`);
      return;
    }
    await grblController.jog(axis, distanceMm, feedMmMin);
  };

  const handleMachineSetWorkOrigin = async () => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'set_work_origin' });
      notify(`Origem (G92 X0 Y0 Z0) enviada para "${remoteLabel}".`);
      return;
    }
    await grblController.setWorkOrigin();
  };

  const handleMachineGoToOrigin = async () => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'go_to_origin' });
      notify(`Ir para Origem (X0 Y0) enviado para "${remoteLabel}".`);
      return;
    }
    await grblController.goToOrigin();
  };

  const handleMachineSendCommand = async (command: string) => {
    const clean = command.trim();
    if (!clean) return;
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'send_command', command: clean });
      notify(`Comando "${clean}" enviado para "${remoteLabel}".`);
      return;
    }
    await grblController.sendCommand(clean);
  };

  const handleMachineRunMacro = async (macroName: string, macroGcode: string) => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({
        type: 'run_macro',
        macroName: macroName.slice(0, 48),
        macroGcode: macroGcode.slice(0, 1200),
      });
      notify(`Macro "${macroName}" enviada para "${remoteLabel}".`);
      return;
    }
    await grblController.runMacroLines(macroName, macroGcode);
  };

  const findActiveRemoteJobForTarget = () => {
    if (!activeRemoteStationId) return null;
    return (
      remoteJobs.find(
        (j) =>
          j.targetStationId === activeRemoteStationId &&
          (j.status === 'running' || j.status === 'paused' || j.status === 'queued')
      ) ?? null
    );
  };

  const handleMachinePause = async () => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'pause_job' });
      const activeJob = findActiveRemoteJobForTarget();
      if (activeJob) {
        void sendRemoteJobControlCommand(activeJob.id, 'pause').catch(() => {});
      }
      notify(`Pausa (!) enviada para "${remoteLabel}".`);
      return;
    }
    await grblController.pauseJob();
  };

  const handleMachineResume = async () => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'resume_job' });
      const activeJob = findActiveRemoteJobForTarget();
      if (activeJob) {
        void sendRemoteJobControlCommand(activeJob.id, 'resume').catch(() => {});
      }
      notify(`Retomada (~) enviada para "${remoteLabel}".`);
      return;
    }
    await grblController.resumeJob();
  };

  const handleMachineCancelJob = async () => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'emergency_stop' });
      const activeJob = findActiveRemoteJobForTarget();
      if (activeJob) {
        await cancelAndRemoveRemoteCutJob(
          activeJob.id,
          activeJob.status === 'running' || activeJob.status === 'paused'
        ).catch(() => {});
      }
      setActiveCutSession(null);
      setBatchCutState(null);
      notify(`Corte cancelado em "${remoteLabel}" e removido da fila.`);
      return;
    }
    const activeRemote = activeRemoteJobRef.current;
    if (activeRemote) {
      activeRemote.cancelledByRemote = true;
      activeRemoteJobRef.current = null;
      void deleteRemoteCutJob(activeRemote.id).catch(() => {});
    }
    setActiveCutSession(null);
    setBatchCutState(null);
    await grblController.cancelJob('Corte cancelado pelo operador');
    if (user && (hostStationEnabled || machineState.connected)) {
      void upsertRemoteStation({
        stationId: instanceId,
        stationName: instanceLabel,
        machineName: machine.name,
        portLabel: machineState.portLabel,
        laserPowerWatts: machine.laserPowerWatts,
        connected: machineState.connected,
        acceptingRemoteJobs: hostStationEnabled && machineState.connected,
        machineStatus: 'Idle',
        activeJobId: null,
        activeProjectName: null,
        progressPct: 0,
        bedWidthMm: machine.bedWidthMm,
        bedHeightMm: machine.bedHeightMm,
        sMax: machine.sMax,
        postProcessor: machine.postProcessor,
        materialName: material.name,
        thicknessMm: material.thicknessMm,
        kerfMm: material.kerfMm,
      }).catch(() => {});
    }
    notify('Corte cancelado — laser desligado, máquina destravada (Idle) e fila limpa.');
  };

  const handleMachineEmergencyStop = async () => {
    setBatchCutState(null);
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'emergency_stop' });
      const activeJob = findActiveRemoteJobForTarget();
      if (activeJob) {
        void cancelAndRemoveRemoteCutJob(activeJob.id, true).catch(() => {});
      }
      setActiveCutSession(null);
      notify(`PARADA DE EMERGÊNCIA enviada para "${remoteLabel}" e fila limpa!`);
      return;
    }
    const activeRemote = activeRemoteJobRef.current;
    if (activeRemote) {
      activeRemote.cancelledByRemote = true;
      activeRemoteJobRef.current = null;
      void deleteRemoteCutJob(activeRemote.id).catch(() => {});
    }
    setActiveCutSession(null);
    await grblController.emergencyStop();
    notify('PARADA DE EMERGÊNCIA acionada — laser desligado e processo encerrado.');
  };

  const handleMachineFeedOverride = async (deltaPct: number) => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'feed_override', deltaPct });
      notify(`Ajuste de velocidade (${deltaPct > 0 ? '+' : ''}${deltaPct}%) enviado para "${remoteLabel}".`);
      return;
    }
    await grblController.adjustFeedOverride(deltaPct);
  };

  const handleMachinePowerOverride = async (deltaPct: number) => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'power_override', deltaPct });
      notify(`Ajuste de potência (${deltaPct > 0 ? '+' : ''}${deltaPct}%) enviado para "${remoteLabel}".`);
      return;
    }
    await grblController.adjustPowerOverride(deltaPct);
  };

  useEffect(() => {
    if (!focusActive) return;
    if (effectiveMachineState.jobRunning) {
      setFocusActive(false);
      if (isControllingRemoteRef.current) {
        sendRemoteMachineAction({ type: 'focus_off' });
      } else {
        void grblController.toggleFocusAim(false, machineForFocusRef.current);
      }
      return;
    }
    const timer = window.setInterval(() => {
      setFocusRemainingSec((prev) => {
        if (prev <= 1) {
          setFocusActive(false);
          if (isControllingRemoteRef.current) {
            sendRemoteMachineAction({ type: 'focus_off' });
          } else {
            void grblController.toggleFocusAim(false, machineForFocusRef.current);
          }
          notify('Ponto de foco desligado automaticamente por segurança (M5).');
          return alignmentConfig.autoOffSeconds;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusActive, effectiveMachineState.jobRunning, alignmentConfig.autoOffSeconds]);

  // Shut off focus beam automatically if active machine disconnects while focus is active
  useEffect(() => {
    if (!effectiveMachineState.connected && focusActive) {
      setFocusActive(false);
    }
  }, [effectiveMachineState.connected, focusActive]);

  // Cleanup webcam tracks & laser focus/framing on unmount
  useEffect(() => {
    return () => {
      if (webcamStreamRef.current) {
        webcamStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (!isControllingRemoteRef.current) {
        grblController.stopFraming();
        void grblController.toggleFocusAim(false, machineForFocusRef.current);
      }
    };
  }, []);

  const handleChangeAlignmentConfig = (patch: Partial<LaserAlignmentConfig>) => {
    setAlignmentConfig((prev) => {
      const next: LaserAlignmentConfig = {
        ...prev,
        ...patch,
        focusPowerPct: Math.max(0.5, Math.min(10, Number((patch.focusPowerPct ?? prev.focusPowerPct).toFixed(1)))),
        frameSpeedMmMin: Math.max(600, Math.min(4000, Math.round(patch.frameSpeedMmMin ?? prev.frameSpeedMmMin))),
      };
      if (focusActive && patch.focusPowerPct !== undefined && effectiveMachineState.connected) {
        if (isControllingRemote) {
          sendRemoteMachineAction({ type: 'focus_on', powerPct: next.focusPowerPct });
        } else {
          void grblController.toggleFocusAim(true, machine, next.focusPowerPct);
        }
      }
      if (!focusActive && patch.autoOffSeconds !== undefined) {
        setFocusRemainingSec(next.autoOffSeconds);
      }
      return next;
    });
  };

  const handleToggleFocus = async () => {
    if (effectiveMachineState.jobRunning) {
      notify('Não é possível acionar o Ponto de Foco durante um corte ativo.');
      return;
    }
    if (focusActive) {
      setFocusActive(false);
      setFocusRemainingSec(alignmentConfig.autoOffSeconds);
      if (isControllingRemote && activeRemoteStationId) {
        sendRemoteMachineAction({ type: 'focus_off' });
        notify(`Comando enviado: Ponto de foco desligado em "${remoteLabel}" (M5 S0).`);
      } else {
        await grblController.toggleFocusAim(false, machine);
        notify('Ponto de foco desligado (M5 S0).');
      }
      return;
    }
    if (framingActive) {
      if (isControllingRemote) {
        sendRemoteMachineAction({ type: 'frame_stop' });
      } else {
        grblController.stopFraming();
      }
      setFramingActive(false);
      setFramingCornerIndex(null);
    }
    if (isControllingRemote && activeRemoteStationId) {
      setFocusRemainingSec(alignmentConfig.autoOffSeconds);
      setFocusActive(true);
      sendRemoteMachineAction({
        type: 'focus_on',
        powerPct: alignmentConfig.focusPowerPct,
      });
      notify(
        `Ponto de foco acionado em "${remoteLabel}" (${alignmentConfig.focusPowerPct.toFixed(1)}%) — auto-off em ${alignmentConfig.autoOffSeconds}s.`
      );
      return;
    }
    if (!machineState.connected) {
      notify(
        'Conecte a máquina USB (ou GRBL Virtual / PC Remoto) para acionar o Ponto de Foco na mesa.'
      );
      return;
    }
    const fired = await grblController.toggleFocusAim(true, machine, alignmentConfig.focusPowerPct);
    if (!fired) {
      setFocusActive(false);
      notify(
        'Não foi possível ligar o Ponto de Foco — verifique se a máquina está em Alarme ($H ou $X).'
      );
      return;
    }
    setFocusRemainingSec(alignmentConfig.autoOffSeconds);
    setFocusActive(true);
    notify(
      `Ponto de foco ligado em ${alignmentConfig.focusPowerPct.toFixed(1)}% (G1+M3) — auto-off em ${alignmentConfig.autoOffSeconds}s.`
    );
  };

  const handleStopFrame = () => {
    if (isControllingRemote && activeRemoteStationId) {
      sendRemoteMachineAction({ type: 'frame_stop' });
      setFramingActive(false);
      setFramingCornerIndex(null);
      notify(`Parada imediata de Framing enviada para "${remoteLabel}" (M5).`);
      return;
    }
    grblController.stopFraming();
    setFramingActive(false);
    setFramingCornerIndex(null);
    notify('Framing interrompido imediatamente (M5).');
  };

  const handleRunFrame = async (
    modeOverride?: LaserFrameMode,
    paramsOverride?: { powerPct?: number; speedMmMin?: number; withLaser?: boolean }
  ) => {
    if (effectiveMachineState.jobRunning) {
      notify('Aguarde o término do corte antes de iniciar o Framing.');
      return;
    }
    if (!effectiveMachineState.connected && !isControllingRemote) {
      notify('Conecte a máquina USB ou um PC Remoto para executar o Framing Laser na mesa.');
      return;
    }
    const mode = modeOverride ?? alignmentConfig.frameMode;
    const effectivePowerPct = paramsOverride?.powerPct ?? alignmentConfig.focusPowerPct;
    const effectiveSpeedMmMin = paramsOverride?.speedMmMin ?? alignmentConfig.frameSpeedMmMin;
    const effectiveWithLaser = paramsOverride?.withLaser ?? alignmentConfig.frameWithLaser;
    if (modeOverride && modeOverride !== alignmentConfig.frameMode) {
      setAlignmentConfig((prev) => ({ ...prev, frameMode: modeOverride }));
    }

    const modeLabels: Record<LaserFrameMode, string> = {
      rect: 'Retangular',
      contour: 'Contorno Real',
      corners: '4 Cantos',
    };

    if (isControllingRemote && activeRemoteStationId) {
      if (focusActive) setFocusActive(false);
      setFramingActive(true);
      sendRemoteMachineAction({
        type: 'frame_run',
        mode,
        powerPct: effectivePowerPct,
        speedMmMin: effectiveSpeedMmMin,
        withLaser: effectiveWithLaser,
      });
      notify(
        `Framing ${modeLabels[mode]} enviado para "${remoteLabel}" (${effectivePowerPct.toFixed(1)}% · ${effectiveSpeedMmMin} mm/min).`
      );
      window.setTimeout(() => setFramingActive(false), 4500);
      return;
    }

    if (focusActive) {
      setFocusActive(false);
      await grblController.toggleFocusAim(false, machine);
    }

    // Gather actual active-sheet vertices for Contorno Real (Rubber-Band) framing
    const contourPointsMm: Point2D[] = [];
    for (const p of panels) {
      if ((p.sheetIndex ?? 0) !== activeSheetIndex || p.hidden) continue;
      for (const path of p.paths) {
        const step = Math.max(1, Math.floor(path.points.length / 40));
        for (let i = 0; i < path.points.length; i += step) {
          contourPointsMm.push({
            x: p.nestedX + path.points[i].x,
            y: p.nestedY + path.points[i].y,
          });
        }
      }
    }
    for (const t of textElements) {
      if (t.sheetIndex !== activeSheetIndex || !t.enabled) continue;
      const paths = buildTextElementPaths(t);
      for (const path of paths) {
        const step = Math.max(1, Math.floor(path.points.length / 20));
        for (let i = 0; i < path.points.length; i += step) {
          contourPointsMm.push(path.points[i]);
        }
      }
    }
    for (const a of artworkElements) {
      if (a.sheetIndex !== activeSheetIndex || !a.enabled) continue;
      const paths = buildArtworkElementPaths(a);
      for (const path of paths) {
        const step = Math.max(1, Math.floor(path.points.length / 20));
        for (let i = 0; i < path.points.length; i += step) {
          contourPointsMm.push(path.points[i]);
        }
      }
    }

    setFramingActive(true);
    setFramingCornerIndex(null);
    notify(
      `Framing ${modeLabels[mode]} iniciado (${effectiveWithLaser ? `${effectivePowerPct.toFixed(1)}%` : 'laser desligado'} · ${effectiveSpeedMmMin} mm/min).`
    );
    try {
      await grblController.runFrame(gcodeProgram.boundsMm, machine, effectiveWithLaser, {
        startFrom,
        jobOrigin,
        sheetHeightMm: sheetConfig.heightMm,
        mode,
        powerPct: effectivePowerPct,
        speedMmMin: effectiveSpeedMmMin,
        contourPointsMm,
        onCornerStep: (idx) => setFramingCornerIndex(idx),
      });
    } finally {
      setFramingActive(false);
      setFramingCornerIndex(null);
    }
  };

  const handleNudgeActiveSheetProjectMm = (dxMm: number, dyMm: number) => {
    if (Math.abs(dxMm) < 0.001 && Math.abs(dyMm) < 0.001) return;
    setPanels((prev) =>
      prev.map((p) =>
        (p.sheetIndex ?? 0) === activeSheetIndex && !p.hidden && !p.locked
          ? {
              ...p,
              nestedX: Number((p.nestedX + dxMm).toFixed(2)),
              nestedY: Number((p.nestedY + dyMm).toFixed(2)),
            }
          : p
      )
    );
    setTextElements((prev) =>
      prev.map((t) =>
        t.sheetIndex === activeSheetIndex && t.enabled
          ? {
              ...t,
              x: Number((t.x + dxMm).toFixed(2)),
              y: Number((t.y + dyMm).toFixed(2)),
            }
          : t
      )
    );
    setArtworkElements((prev) =>
      prev.map((a) =>
        a.sheetIndex === activeSheetIndex && a.enabled
          ? {
              ...a,
              x: Number((a.x + dxMm).toFixed(2)),
              y: Number((a.y + dyMm).toFixed(2)),
            }
          : a
      )
    );
  };

  const handleFitProjectToSheet = () => {
    const analysis = analyzeProjectSheetBounds(
      panels,
      textElements,
      artworkElements,
      sheetConfig,
      activeSheetIndex
    );
    if (analysis.totalItems === 0) {
      notify('Nenhum elemento ativo na chapa para encaixar.');
      return;
    }
    const { minX, minY, maxX, maxY } = analysis.projectBoundsMm;
    const margin = Math.max(0, Math.min(sheetConfig.marginMm, 12));
    const usableW = Math.max(10, sheetConfig.widthMm - margin * 2);
    const usableH = Math.max(10, sheetConfig.heightMm - margin * 2);
    const projW = maxX - minX;
    const projH = maxY - minY;

    if (projW <= usableW + 0.1 && projH <= usableH + 0.1) {
      const targetMinX = margin + (usableW - projW) / 2;
      const targetMinY = margin + (usableH - projH) / 2;
      const dx = Number((targetMinX - minX).toFixed(2));
      const dy = Number((targetMinY - minY).toFixed(2));
      pushHistory();
      handleNudgeActiveSheetProjectMm(dx, dy);
      notify('Projeto centralizado e encaixado dentro dos limites seguros da chapa!');
    } else {
      handleRepackSheets();
      notify('Projeto excedia a área útil — Auto-Nesting redistribuiu as peças respeitando a chapa.');
    }
  };

  // Capture compressed frame for remote live monitoring (Webcam preferred, 2D CAD fallback)
  const captureMonitorFrameJpeg = (): string | null => {
    const vid = webcamVideoRef.current;
    const maxW = 640;

    if (webcamActive && vid && vid.readyState >= 2 && vid.videoWidth > 0) {
      const scale = Math.min(1, maxW / vid.videoWidth);
      const c = document.createElement('canvas');
      c.width = Math.round(vid.videoWidth * scale);
      c.height = Math.round(vid.videoHeight * scale);
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(vid, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.62);
      }
    }

    // Fallback: stream the live 2D CAD viewport preview if no USB webcam is attached
    const cadPngBase64 = canvas2DRef.current?.capturePngBase64();
    if (cadPngBase64) {
      const dataUrl = `data:image/png;base64,${cadPngBase64}`;
      if (dataUrl.length <= 300_000) return dataUrl;
    }
    return null;
  };

  const handleStartBroadcast = async () => {
    setBroadcastError(null);
    try {
      const latest = latestTelemetryRef.current;
      const resp = await fetch('/api/monitor/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          machineName: latest.machineName,
          projectName: latest.projectName,
          sheetLabel: latest.sheetLabel,
          instanceLabel: latest.instanceLabel,
          status: latest.machineState.status,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.sessionId) {
        throw new Error(data.error || 'Falha ao iniciar servidor de transmissão.');
      }

      setBroadcastInfo({
        sessionId: data.sessionId,
        shareToken: data.shareToken,
        hostSecret: data.hostSecret,
      });
      broadcastMetaSyncRef.current = {
        status: latest.machineState.status,
        project: latest.projectName,
        sheet: latest.sheetLabel,
      };

      if (user) {
        await publishMonitorSessionDoc({
          sessionId: data.sessionId,
          instanceId,
          instanceLabel: latest.instanceLabel,
          machineName: latest.machineName,
          projectName: latest.projectName,
          sheetLabel: latest.sheetLabel,
          status: latest.machineState.status,
          shareToken: data.shareToken,
        }).catch(() => {});
        listMyActiveMonitorSessions().then(setMyActiveSessions).catch(() => {});
      }

      notify('Transmissão ao vivo iniciada — copie o link para acompanhar de qualquer lugar.');
    } catch (err) {
      setBroadcastError(err instanceof Error ? err.message : 'Erro ao iniciar transmissão.');
    }
  };

  const handleStopBroadcast = async () => {
    if (!broadcastInfo) return;
    const current = broadcastInfo;
    setBroadcastInfo(null);
    setBroadcastViewers(0);
    await fetch(`/api/monitor/${encodeURIComponent(current.sessionId)}`, {
      method: 'DELETE',
      headers: { 'x-host-secret': current.hostSecret },
    }).catch(() => {});
    if (user) {
      await stopMonitorSessionDoc(current.sessionId);
      listMyActiveMonitorSessions().then(setMyActiveSessions).catch(() => {});
    }
    notify('Transmissão remota encerrada.');
  };

  // Broadcast live push loop (~0.5 FPS, rate-limit safe) when broadcasting is active
  useEffect(() => {
    if (!broadcastInfo) return;
    let active = true;
    let inFlight = false;
    let cooldownUntil = 0;

    const pushFrameAndTelemetry = async () => {
      if (!active || inFlight || Date.now() < cooldownUntil) return;
      inFlight = true;
      const latest = latestTelemetryRef.current;
      const ms = latest.machineState;
      const progressPct =
        ms.jobLineTotal > 0 ? Math.min(100, (ms.jobLineCurrent / ms.jobLineTotal) * 100) : 0;

      const frameDataUrl = captureMonitorFrameJpeg();
      try {
        const resp = await fetch(`/api/monitor/${encodeURIComponent(broadcastInfo.sessionId)}/push`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-host-secret': broadcastInfo.hostSecret,
          },
          body: JSON.stringify({
            frameDataUrl,
            telemetry: {
              status: ms.status,
              wpos: ms.wpos,
              progressPct,
              jobLineCurrent: ms.jobLineCurrent,
              jobLineTotal: ms.jobLineTotal,
              machineName: latest.machineName,
              projectName: latest.projectName,
              sheetLabel: latest.sheetLabel,
              instanceLabel: latest.instanceLabel,
            },
          }),
        });
        if (resp.status === 429) {
          cooldownUntil = Date.now() + 30_000;
        } else if (resp.ok) {
          const data = await resp.json();
          if (active && typeof data.viewers === 'number') {
            setBroadcastViewers(data.viewers);
          }
        }
      } catch {
        // retry on next tick
      } finally {
        inFlight = false;
      }

      // Sync lightweight Firestore metadata ONLY when status/project/sheet changes
      const prevMeta = broadcastMetaSyncRef.current;
      if (
        user &&
        (prevMeta.status !== ms.status ||
          prevMeta.project !== latest.projectName ||
          prevMeta.sheet !== latest.sheetLabel)
      ) {
        broadcastMetaSyncRef.current = {
          status: ms.status,
          project: latest.projectName,
          sheet: latest.sheetLabel,
        };
        void updateMonitorSessionStatusDoc(broadcastInfo.sessionId, {
          status: ms.status,
          projectName: latest.projectName,
          sheetLabel: latest.sheetLabel,
          machineName: latest.machineName,
        });
      }
    };

    void pushFrameAndTelemetry();
    const timer = window.setInterval(() => {
      void pushFrameAndTelemetry();
    }, 2000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [broadcastInfo, webcamActive, user]);

  // Derived Composed Panels (base geometry + patterns + manual texts + imported photos/drawings)
  const effectivePanelsFor3D = useMemo(
    () =>
      composeEffectivePanels(
        panels,
        patternConfig,
        textElements,
        { includeStandaloneTexts: false },
        artworkElements
      ),
    [panels, patternConfig, textElements, artworkElements]
  );

  const effectivePanelsFull = useMemo(
    () =>
      composeEffectivePanels(
        panels,
        patternConfig,
        textElements,
        { includeStandaloneTexts: true },
        artworkElements
      ),
    [panels, patternConfig, textElements, artworkElements]
  );

  const sheetCount = useMemo(
    () => Math.max(minSheetCount, getTotalSheetCount(panels, textElements, artworkElements)),
    [minSheetCount, panels, textElements, artworkElements]
  );

  const allPanelsCountBySheet = useMemo(() => {
    const counts = Array.from({ length: sheetCount }, () => 0);
    for (const p of panels) {
      const idx = p.sheetIndex ?? 0;
      if (idx < counts.length) counts[idx]++;
    }
    return counts;
  }, [panels, sheetCount]);

  // Panels shown in 2D Canvas (base + patterns; text & image/artwork overlays rendered natively by Canvas2DViewport for direct drag & resize)
  const activeSheetPanelsFor2D = useMemo(() => {
    const withPatternsOnly = composeEffectivePanels(
      panels,
      patternConfig,
      [],
      { includeStandaloneTexts: true },
      []
    );
    return filterPanelsBySheet(withPatternsOnly, activeSheetIndex);
  }, [panels, patternConfig, activeSheetIndex]);

  // Full panels (including texts & artworks) for active sheet G-Code & Machine execution
  const activeSheetPanelsForGCode = useMemo(
    () => filterPanelsBySheet(effectivePanelsFull, activeSheetIndex),
    [effectivePanelsFull, activeSheetIndex]
  );

  // Live Laser Configuration Advisor (4 modes: Best-for-Job, Longevity, Max Speed, Manual)
  const laserJobContext: LaserJobContext = useMemo(
    () => ({
      hasPhotoScanline: artworkElements.some((a) => a.enabled && a.mode === 'photo-scanline'),
      hasVectorArtwork: artworkElements.some((a) => a.enabled && a.mode !== 'photo-scanline'),
      hasIntricatePattern: patternConfig.enabled && patternConfig.targetPanelIds.length > 0,
      hasSmallText: textElements.some((t) => t.enabled && t.heightMm <= 12),
    }),
    [artworkElements, patternConfig.enabled, patternConfig.targetPanelIds.length, textElements]
  );

  const laserRecommendation = useMemo(
    () =>
      computeLaserRecommendation({
        machine,
        material,
        mode: laserPresetMode,
        context: laserJobContext,
      }),
    [machine, material, laserPresetMode, laserJobContext]
  );

  // Keep layers calibrated to active laser/material whenever an advisor mode (non-manual) is selected
  useEffect(() => {
    if (laserPresetMode === 'manual') return;
    setLayers((prev) => applyRecommendationToLayers(prev, laserRecommendation));
  }, [laserPresetMode, laserRecommendation]);

  // Derived Validation, Metrics, and G-Code Program
  const validationIssues = useMemo(
    () => validatePanels(effectivePanelsFull, material, machine, sheetConfig),
    [effectivePanelsFull, material, machine, sheetConfig]
  );

  const costMetrics = useMemo(
    () => calculateCostAndTime(effectivePanelsFull, layers, material, machine),
    [effectivePanelsFull, layers, material, machine]
  );

  const gcodeProgram = useMemo(
    () =>
      generateGCodeProgram(activeSheetPanelsForGCode, layers, machine, {
        startFrom,
        jobOrigin,
        sheetHeightMm: sheetConfig.heightMm,
        rotaryConfig,
        cnc25DConfig,
        materialKerfMm: material.kerfMm,
      }),
    [
      activeSheetPanelsForGCode,
      layers,
      machine,
      startFrom,
      jobOrigin,
      sheetConfig.heightMm,
      rotaryConfig,
      cnc25DConfig,
      material.kerfMm,
    ]
  );

  const preCutGate = useMemo(
    () =>
      evaluatePreCutSafetyGate({
        validationIssues,
        gcodeProgram,
        activeSheetIndex,
        material,
        machine,
      }),
    [validationIssues, gcodeProgram, activeSheetIndex, material, machine]
  );

  // Reset manual safety override whenever switching project or sheet so old overrides never leak
  useEffect(() => {
    setManualCutOverride(false);
  }, [projectId, activeSheetIndex]);

  const recordCutInterruptionLog = (
    reason: string,
    severity: CutErrorLogEntry['severity'],
    explicitStop?: ReturnType<typeof grblController.getLastJobStopInfo>
  ) => {
    const snap = activeCutSessionRef.current;
    const stop = explicitStop ?? grblController.getLastJobStopInfo();
    const lines = snap?.program?.lines ?? gcodeProgram.lines;
    const totalLines = lines.length;
    const stoppedLineIdx = Math.max(
      0,
      Math.min(
        Math.max(0, totalLines - 1),
        stop?.sourceLineIndex ??
          (machineState.activeLineIndex >= 0 ? machineState.activeLineIndex : machineState.jobLineCurrent)
      )
    );
    const dedupKey = `${snap?.startedAtMs ?? 0}:${stoppedLineIdx}:${severity}`;
    if (lastRecordedStopKeyRef.current === dedupKey) return;
    lastRecordedStopKeyRef.current = dedupKey;

    const stoppedExecIdx = stop?.execLineIndex ?? machineState.jobLineCurrent;
    const totalExec = Math.max(1, stop?.totalExecLines || machineState.jobLineTotal || totalLines);
    const progressPct = Math.max(0, Math.min(99, Math.round((stoppedExecIdx / totalExec) * 100)));
    const sheetIdx = snap?.sheetIndex ?? activeSheetIndex;
    const stoppedLineText = stop?.lineText || lines[stoppedLineIdx] || '';
    const sheetPos =
      lines.length > 0
        ? findSheetPointForGCodeLine(lines, stoppedLineIdx, sheetConfig.heightMm)
        : stop?.wposMm ?? { x: machineState.wpos.x, y: machineState.wpos.y };

    setCutErrorLogs((prev) =>
      appendCutErrorLog(prev, {
        projectName: snap?.projectName || projectName || 'Projeto Laser',
        sheetIndex: sheetIdx,
        machineName: snap?.machineName || machine.name,
        materialName: snap?.materialName || material.name,
        severity,
        reason,
        stoppedLineIndex: stoppedLineIdx,
        stoppedExecIndex: stoppedExecIdx,
        totalLines,
        progressPct,
        stoppedLineText,
        stoppedPosMm: sheetPos,
        gcodeLines: lines.length > 0 ? [...lines] : undefined,
      })
    );

    void logUserActivity({
      category: 'machine',
      action: 'machine.cut_interrupted',
      summary: `Corte interrompido na linha L${stoppedLineIdx + 1}/${totalLines} (${progressPct}%): ${reason}`,
      instanceId,
    });
  };

  const focusValidationIssueOnCanvas = (id: string) => {
    setFocusedCutStopMarker(null);
    setFocusedIssueId(id);
    const found = validationIssues.find((i) => i.id === id);
    setFocusedErrorPanelId(found?.panelId ?? null);
    if (found?.sheetIndex !== undefined) setActiveSheetIndex(found.sheetIndex);
    if (viewportMode === '3d' || viewportMode === 'gcode' || viewportMode === 'webcam') {
      setViewportMode('2d');
    }
    if (found?.locationMm) {
      const targetPt = found.locationMm;
      window.setTimeout(() => {
        canvas2DRef.current?.focusPoint(targetPt);
      }, 60);
    }
  };

  const focusAiRiskOnCanvas = (risk: AiAuditReport['mechanicalRisks'][number]) => {
    setFocusedCutStopMarker(null);
    const needle = `${risk.panelLabel ?? ''} ${risk.title} ${risk.detail}`.toLowerCase();

    // 1. Try matching an existing deterministic ValidationIssue by panel label or rule keywords
    const matchedIssue = validationIssues.find((iss) => {
      const p = effectivePanelsFull.find((pn) => pn.id === iss.panelId);
      if (risk.panelLabel && p && p.label.toLowerCase().includes(risk.panelLabel.toLowerCase())) {
        return true;
      }
      if (p && needle.includes(p.label.toLowerCase())) return true;
      if (needle.includes('aberto') && iss.ruleCode === 'OPEN_PATH') return true;
      if ((needle.includes('rasgo') || needle.includes('furo') || needle.includes('kerf')) && iss.ruleCode === 'SLOT_KERF_MISMATCH') return true;
      if ((needle.includes('ilha') || needle.includes('miolo') || needle.includes('vazado')) && iss.ruleCode === 'FLOATING_ISLAND') return true;
      if (needle.includes('sobrepost') && (iss.ruleCode === 'PANEL_OVERLAP' || iss.ruleCode === 'DUPLICATE_SEGMENT')) return true;
      return false;
    });

    if (matchedIssue) {
      focusValidationIssueOnCanvas(matchedIssue.id);
      notify(`Erro destacado no projeto 2D: ${matchedIssue.title}`);
      return;
    }

    // 2. Match panel by explicit panelLabel or substring in detail/title
    const matchedPanel =
      (risk.panelLabel
        ? effectivePanelsFull.find((p) =>
            p.label.toLowerCase().includes(risk.panelLabel!.toLowerCase())
          )
        : undefined) ??
      effectivePanelsFull.find((p) => p.label.length >= 3 && needle.includes(p.label.toLowerCase())) ??
      effectivePanelsFull.find((p) => (p.sheetIndex ?? 0) === activeSheetIndex) ??
      effectivePanelsFull[0];

    if (matchedPanel) {
      setFocusedIssueId(null);
      setFocusedErrorPanelId(matchedPanel.id);
      setActiveSheetIndex(matchedPanel.sheetIndex ?? 0);
      if (viewportMode === '3d' || viewportMode === 'gcode' || viewportMode === 'webcam') {
        setViewportMode('2d');
      }
      const centerPt = {
        x: matchedPanel.nestedX + matchedPanel.widthMm / 2,
        y: matchedPanel.nestedY + matchedPanel.heightMm / 2,
      };
      window.setTimeout(() => {
        canvas2DRef.current?.focusPoint(centerPt);
      }, 60);
      notify(`Peça "${matchedPanel.label}" destacada em magenta no projeto 2D: ${risk.title}`);
    }
  };

  const focusCutStopOnCanvas = (log: CutErrorLogEntry) => {
    setFocusedIssueId(null);
    setFocusedErrorPanelId(null);
    setActiveSheetIndex(log.sheetIndex);
    if (viewportMode === '3d' || viewportMode === 'gcode' || viewportMode === 'webcam') {
      setViewportMode('2d');
    }
    setFocusedCutStopMarker({
      x: log.stoppedPosMm.x,
      y: log.stoppedPosMm.y,
      sheetIndex: log.sheetIndex,
      lineNumber: log.stoppedLineIndex + 1,
      label: `PAROU AQUI · L${log.stoppedLineIndex + 1} (${log.progressPct}%)`,
    });
    window.setTimeout(() => {
      canvas2DRef.current?.focusPoint(log.stoppedPosMm);
    }, 60);
    notify(
      `Ponto exato da parada destacado no 2D: Linha L${log.stoppedLineIndex + 1} (X=${log.stoppedPosMm.x.toFixed(1)}, Y=${log.stoppedPosMm.y.toFixed(1)} mm).`
    );
  };

  // Build exact GCodeProgram from raw G-Code lines (used when Host runs a remote job or Remote PC renders live feed)
  const buildProgramFromGcodeLines = (
    rawLines: string[],
    fallbackEstimatedSeconds = 60
  ): GCodeProgram => {
    const segments: GCodeSegment[] = [];
    let curX = 0;
    let curY = 0;
    let curZ = 0;
    let curPower = 0;
    let curFeed = 1200;
    let laserActive = false;
    let modal: 'G0' | 'G1' = 'G0';
    let currentPart: string | undefined;
    let currentLayer: string | undefined;
    let execCount = 0;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let cutLen = 0;
    let rapidLen = 0;

    for (let i = 0; i < rawLines.length; i++) {
      const trimmed = rawLines[i].trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('; @PART:')) {
        const payload = trimmed.slice('; @PART:'.length).trim();
        const sep = payload.indexOf('|');
        if (sep >= 0) {
          currentPart = payload.slice(0, sep).trim() || undefined;
          currentLayer = payload.slice(sep + 1).trim() || undefined;
        } else {
          currentPart = payload || undefined;
        }
        continue;
      }
      const clean = trimmed.split(';')[0].trim();
      if (!clean) continue;
      execCount++;
      const upper = clean.toUpperCase();

      if (/\bM5\b|\bM107\b/.test(upper)) {
        laserActive = false;
        curPower = 0;
      } else if (/\bM3\b|\bM4\b|\bM106\b/.test(upper)) {
        laserActive = true;
      }

      const sMatch = upper.match(/\bS(-?\d+(?:\.\d+)?)/);
      if (sMatch) {
        const sVal = Number(sMatch[1]);
        curPower = sVal > 0 ? Math.min(100, Math.round((sVal / Math.max(1, machine.sMax || 1000)) * 100)) : 0;
        if (sVal > 0) laserActive = true;
      }
      const fMatch = upper.match(/\bF(-?\d+(?:\.\d+)?)/);
      if (fMatch) {
        const fVal = Number(fMatch[1]);
        if (fVal > 0) curFeed = fVal;
      }
      if (/\bG0?0\b/.test(upper)) modal = 'G0';
      else if (/\bG0?1\b/.test(upper)) modal = 'G1';

      const xMatch = upper.match(/\bX(-?\d+(?:\.\d+)?)/);
      const yMatch = upper.match(/\bY(-?\d+(?:\.\d+)?)/);
      const zMatch = upper.match(/\bZ(-?\d+(?:\.\d+)?)/);
      const nx = xMatch ? Number(xMatch[1]) : curX;
      const ny = yMatch ? Number(yMatch[1]) : curY;
      const nz = zMatch ? Number(zMatch[1]) : curZ;

      const dist = Math.hypot(nx - curX, ny - curY);
      if (dist > 0.005) {
        const isCut = modal === 'G1' && laserActive && curPower > 0;
        segments.push({
          lineIndex: i,
          execLineIndex: execCount,
          type: isCut ? (curPower >= 55 ? 'cut' : 'engrave') : 'rapid',
          from: { x: curX, y: curY },
          to: { x: nx, y: ny },
          z: nz,
          powerPct: isCut ? curPower : 0,
          feedMmMin: curFeed,
          panelLabel: currentPart,
          layerName: currentLayer,
        });
        if (isCut) {
          cutLen += dist;
          minX = Math.min(minX, curX, nx);
          minY = Math.min(minY, curY, ny);
          maxX = Math.max(maxX, curX, nx);
          maxY = Math.max(maxY, curY, ny);
        } else {
          rapidLen += dist;
        }
      }
      curX = nx;
      curY = ny;
      curZ = nz;
    }

    return {
      lines: rawLines,
      segments,
      boundsMm: Number.isFinite(minX)
        ? { minX, minY, maxX, maxY }
        : { minX: 0, minY: 0, maxX: sheetConfig.widthMm, maxY: sheetConfig.heightMm },
      cutLengthMm: Number(cutLen.toFixed(1)),
      rapidLengthMm: Number(rapidLen.toFixed(1)),
      estimatedSeconds: Math.max(1, Math.round(fallbackEstimatedSeconds)),
      lintIssues: [],
      executableLineCount: execCount,
    };
  };

  // Remote Controller PC: decode exact live cutting G-Code program from effectiveRemoteLiveFeed (ALWAYS locks onto the exact sheet being cut!)
  const remoteLiveProgram = useMemo(() => {
    if (!isControllingRemote || !effectiveRemoteLiveFeed?.simGcodeCompact) return null;
    const rawLines = effectiveRemoteLiveFeed.simGcodeCompact.split(/\r?\n/);
    return buildProgramFromGcodeLines(
      rawLines,
      remoteLiveCutMeta?.estimatedSeconds ?? gcodeProgram.estimatedSeconds
    );
  }, [
    isControllingRemote,
    effectiveRemoteLiveFeed?.simGcodeCompact,
    remoteLiveCutMeta?.estimatedSeconds,
    gcodeProgram.estimatedSeconds,
    machine.sMax,
    sheetConfig.widthMm,
    sheetConfig.heightMm,
  ]);

  // Piece count per sheet for the live all-sheets progress bar
  const sheetPanelCounts = useMemo(() => {
    const counts = Array.from({ length: Math.max(1, sheetCount) }, () => 0);
    for (const p of panels) {
      if (p.hidden) continue;
      const idx = Math.max(0, Math.min(counts.length - 1, p.sheetIndex ?? 0));
      counts[idx]++;
    }
    return counts;
  }, [panels, sheetCount]);

  // Reset completed sheet markers when switching to a brand new project name
  const prevProjectNameForSheetsRef = useRef(projectName);
  useEffect(() => {
    if (prevProjectNameForSheetsRef.current !== projectName) {
      prevProjectNameForSheetsRef.current = projectName;
      setCompletedSheetIndices([]);
    }
  }, [projectName]);

  // Compute local LiveCutMeta (for desktop GCodeSimulatorViewport + publishing to Remote PC & iPhone)
  const localLiveCutMeta: LiveCutMeta = useMemo(() => {
    const isCuttingNow = Boolean(machineState.jobRunning || machineState.jobPaused);
    const snap = activeCutSession;
    const curSheetIdx = isCuttingNow && snap ? snap.sheetIndex : activeSheetIndex;
    const totalSheets = Math.max(1, isCuttingNow && snap ? snap.sheetCount : sheetCount);
    const prog = isCuttingNow && snap ? snap.program : gcodeProgram;

    const jobTotal = Math.max(
      1,
      machineState.jobLineTotal || prog.executableLineCount || prog.lines.length
    );
    const pct = isCuttingNow
      ? Math.min(100, Math.round((machineState.jobLineCurrent / jobTotal) * 100))
      : 0;

    // Identify exact active part currently being cut from activeLineIndex or jobLineCurrent
    let activePartLabel: string | undefined;
    let activeLayerName: string | undefined;
    if (isCuttingNow && prog.segments.length > 0) {
      let segMatch: GCodeSegment | undefined;
      if (machineState.activeLineIndex >= 0) {
        for (let i = prog.segments.length - 1; i >= 0; i--) {
          if (prog.segments[i].lineIndex <= machineState.activeLineIndex) {
            segMatch = prog.segments[i];
            break;
          }
        }
      }
      if (!segMatch && machineState.jobLineCurrent > 0) {
        for (let i = prog.segments.length - 1; i >= 0; i--) {
          if ((prog.segments[i].execLineIndex ?? 0) <= machineState.jobLineCurrent) {
            segMatch = prog.segments[i];
            break;
          }
        }
      }
      if (!segMatch) segMatch = prog.segments[0];
      activePartLabel = segMatch?.panelLabel;
      activeLayerName = segMatch?.layerName;
    }

    const sheets: LiveCutSheetSummary[] = Array.from({ length: totalSheets }, (_, i) => {
      const isCurCut = isCuttingNow && i === curSheetIdx;
      const isDone = completedSheetIndices.includes(i);
      return {
        index: i,
        label: `Chapa ${i + 1}`,
        panelCount: sheetPanelCounts[i] ?? 0,
        status: isCurCut ? 'cutting' : isDone ? 'done' : 'pending',
        progressPct: isCurCut ? pct : isDone ? 100 : 0,
      };
    });

    const startedAtMs = isCuttingNow && snap ? snap.startedAtMs : undefined;
    const elapsedSeconds = startedAtMs ? Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)) : 0;
    const estimatedSeconds = Math.max(
      1,
      (isCuttingNow && snap ? snap.estimatedSeconds : prog.estimatedSeconds) || 1
    );
    const lastEv = lastCompletedEventRef.current;

    return {
      sheetIndex: curSheetIdx,
      sheetCount: totalSheets,
      sheets,
      startedAtMs,
      elapsedSeconds,
      estimatedSeconds,
      activePartLabel,
      activeLayerName,
      execLineTotal: prog.executableLineCount || jobTotal,
      completedEventId: lastEv?.id,
      completedProjectName: lastEv?.projectName,
      completedSheetIndex: lastEv?.sheetIndex,
      completedOutcome: lastEv?.outcome,
    };
  }, [
    machineState.jobRunning,
    machineState.jobPaused,
    machineState.jobLineCurrent,
    machineState.jobLineTotal,
    machineState.activeLineIndex,
    activeCutSession,
    activeSheetIndex,
    sheetCount,
    gcodeProgram,
    completedSheetIndices,
    sheetPanelCounts,
  ]);

  const captureWorkspaceSnapshot = (): WorkspaceSnapshot => ({
    panels,
    textElements,
    artworkElements,
    patternConfig,
    boxSpec,
    decorativeTraySpec,
    parametricModelSpec,
    sourceType,
    sheetConfig,
  });

  const pushHistory = () => {
    const snap = captureWorkspaceSnapshot();
    setUndoStack((prev) => [...prev.slice(-39), snap]);
    setRedoStack([]);
  };

  const restoreWorkspaceSnapshot = (snap: WorkspaceSnapshot) => {
    setPanels(snap.panels);
    setTextElements(snap.textElements);
    setArtworkElements(snap.artworkElements);
    setPatternConfig(snap.patternConfig);
    setBoxSpec(snap.boxSpec);
    if (snap.decorativeTraySpec) setDecorativeTraySpec(snap.decorativeTraySpec);
    if (snap.parametricModelSpec) setParametricModelSpec(snap.parametricModelSpec);
    setSourceType(snap.sourceType);
    setSheetConfig(snap.sheetConfig);
    setLastFixDetails([]);
  };

  const runGenerateDecorativeTray = (
    targetSpec: DecorativeTraySpec,
    targetMat: MaterialPreset,
    targetMachine: MachineProfile,
    targetSheet: SheetConfig,
    debounceMs = 0
  ) => {
    if (trayDebounceRef.current !== null) {
      window.clearTimeout(trayDebounceRef.current);
      trayDebounceRef.current = null;
    }
    const exec = async () => {
      const genId = ++trayGenIdRef.current;
      setTrayGenerating(true);
      try {
        const nextPanels = await generateDecorativeTrayPanels(
          targetSpec,
          targetMat,
          targetMachine,
          targetSheet
        );
        if (genId !== trayGenIdRef.current) return;
        setPanels(nextPanels);
        const totalSheets = getTotalSheetCount(nextPanels, textElements);
        if (activeSheetIndex >= totalSheets) setActiveSheetIndex(0);
      } finally {
        if (genId === trayGenIdRef.current) {
          setTrayGenerating(false);
        }
      }
    };
    if (debounceMs > 0) {
      trayDebounceRef.current = window.setTimeout(() => {
        trayDebounceRef.current = null;
        void exec();
      }, debounceMs);
    } else {
      void exec();
    }
  };

  const handleBoxSpecChange = (nextSpec: ParametricBoxSpec) => {
    pushHistory();
    setBoxSpec(nextSpec);
    setProjectName(nextSpec.name);
    setSourceType('parametric-box');
    setRawSvgSource(undefined);
    setAiAudit(null);
    const nextPanels = generateParametricBoxPanels(nextSpec, material, machine, sheetConfig);
    setPanels(nextPanels);
    const totalSheets = getTotalSheetCount(nextPanels, textElements);
    if (activeSheetIndex >= totalSheets) setActiveSheetIndex(0);
  };

  const handleTraySpecChange = (nextSpec: DecorativeTraySpec) => {
    const textChanged = nextSpec.frontText !== decorativeTraySpec.frontText;
    if (!textChanged) {
      pushHistory();
    }
    setDecorativeTraySpec(nextSpec);
    setProjectName(nextSpec.name);
    setSourceType('decorative-tray');
    setRawSvgSource(undefined);
    setAiAudit(null);
    runGenerateDecorativeTray(nextSpec, material, machine, sheetConfig, textChanged ? 140 : 25);
  };

  const handleModelSpecChange = (nextSpec: ParametricModelSpec) => {
    pushHistory();
    setParametricModelSpec(nextSpec);
    setProjectName(nextSpec.name);
    setSourceType('parametric-model');
    setRawSvgSource(undefined);
    setAiAudit(null);
    const nextPanels = generateParametricModelPanels(nextSpec, material, machine, sheetConfig);
    setPanels(nextPanels);
    const totalSheets = getTotalSheetCount(nextPanels, textElements);
    if (activeSheetIndex >= totalSheets) setActiveSheetIndex(0);
  };

  const handleSelectParametricModel = (modelId: ParametricModelId) => {
    const nextSpec =
      parametricModelSpec.modelId === modelId
        ? parametricModelSpec
        : getDefaultModelSpec(modelId);
    pushHistory();
    setParametricModelSpec(nextSpec);
    setProjectName(nextSpec.name);
    setSourceType('parametric-model');
    setRawSvgSource(undefined);
    setAiAudit(null);
    const nextPanels = generateParametricModelPanels(nextSpec, material, machine, sheetConfig);
    setPanels(nextPanels);
    setActiveSheetIndex(0);
    if (viewportMode === 'gcode' || viewportMode === 'webcam') {
      setViewportMode('split');
    }
  };

  const handleActivateGeneratorKind = (kind: ActiveGeneratorKind) => {
    if (kind === 'tray') {
      if (sourceType !== 'decorative-tray') {
        pushHistory();
        setSourceType('decorative-tray');
        setProjectName(decorativeTraySpec.name);
        setRawSvgSource(undefined);
        setAiAudit(null);
        runGenerateDecorativeTray(decorativeTraySpec, material, machine, sheetConfig, 0);
        if (viewportMode === 'gcode' || viewportMode === 'webcam') {
          setViewportMode('split');
        }
      }
    } else if (kind === 'model') {
      if (sourceType !== 'parametric-model') {
        handleSelectParametricModel(parametricModelSpec.modelId);
      }
    } else if (sourceType !== 'parametric-box') {
      pushHistory();
      setSourceType('parametric-box');
      setProjectName(boxSpec.name);
      setRawSvgSource(undefined);
      setAiAudit(null);
      const nextPanels = generateParametricBoxPanels(boxSpec, material, machine, sheetConfig);
      setPanels(nextPanels);
      if (viewportMode === 'gcode' || viewportMode === 'webcam') {
        setViewportMode('split');
      }
    }
  };

  const handleSelectMaterial = (mat: MaterialPreset) => {
    pushHistory();
    setMaterial(mat);
    if (laserPresetMode === 'manual') {
      setLayers(createDefaultLayers(mat));
    }
    if (sourceType === 'parametric-box') {
      setPanels(generateParametricBoxPanels(boxSpec, mat, machine, sheetConfig));
    } else if (sourceType === 'decorative-tray') {
      runGenerateDecorativeTray(decorativeTraySpec, mat, machine, sheetConfig, 0);
    } else if (sourceType === 'parametric-model') {
      setPanels(generateParametricModelPanels(parametricModelSpec, mat, machine, sheetConfig));
    }
    notify(`Material alterado para ${mat.name} (Kerf ${mat.kerfMm} mm)`);
  };

  const handleSelectMachine = (nextMachine: MachineProfile) => {
    setMachine(nextMachine);
    if (sourceType === 'parametric-box') {
      setPanels(generateParametricBoxPanels(boxSpec, material, nextMachine, sheetConfig));
    } else if (sourceType === 'decorative-tray') {
      runGenerateDecorativeTray(decorativeTraySpec, material, nextMachine, sheetConfig, 0);
    } else if (sourceType === 'parametric-model') {
      setPanels(generateParametricModelPanels(parametricModelSpec, material, nextMachine, sheetConfig));
    }
    notify(`Perfil de máquina: ${nextMachine.name} (${nextMachine.laserPowerWatts}W)`);
  };

  const handleChangeSheetConfig = (nextSheet: SheetConfig) => {
    pushHistory();
    setSheetConfig(nextSheet);
    const repacked = packPanelsIntoSheets(panels, nextSheet);
    setPanels(repacked);
    setMinSheetCount(1);
    const total = getTotalSheetCount(repacked, textElements);
    if (activeSheetIndex >= total) setActiveSheetIndex(0);
    notify(`Chapa ajustada para ${nextSheet.widthMm}×${nextSheet.heightMm} mm (${total} chapa${total > 1 ? 's' : ''}).`);
  };

  const handleRepackSheets = () => {
    pushHistory();
    const res = packPanelsWithRotation(panels, sheetConfig, { allowRotation: true });
    setPanels(res.panels);
    setMinSheetCount(1);
    const total = getTotalSheetCount(res.panels, textElements, artworkElements);
    if (activeSheetIndex >= total) setActiveSheetIndex(0);
    const rotNote = res.rotatedCount > 0 ? ` · ${res.rotatedCount} rotacionada(s) 90°` : '';
    notify(
      `Auto-Nesting: ${total} chapa${total > 1 ? 's' : ''} · ${res.utilizationPct.toFixed(1)}% de aproveitamento${rotNote}.`
    );
  };

  const handleTrueShapeNest = async () => {
    pushHistory();
    const res = await runTrueShapeNestAsync(panels, sheetConfig);
    setPanels(res.panels);
    setMinSheetCount(1);
    const total = getTotalSheetCount(res.panels, textElements, artworkElements);
    if (activeSheetIndex >= total) setActiveSheetIndex(0);
    const saved = res.savedAreaPct > 0 ? ` · ${res.savedAreaPct.toFixed(1)}% menor área` : '';
    const nested = res.nestedInHolesCount > 0 ? ` · ${res.nestedInHolesCount} em furo interno` : '';
    notify(
      `True-Shape Nesting: ${total} chapa${total > 1 ? 's' : ''} · ${res.utilizationPct.toFixed(1)}%${saved}${nested}.`
    );
  };

  const handleUpdatePanelPaths = (panelId: string, nextPaths: VectorPath[]) => {
    setPanels((prev) =>
      prev.map((p) => (p.id === panelId ? { ...p, paths: nextPaths } : p))
    );
  };

  const handleApplyCsvBatch = (result: CsvBatchResult) => {
    pushHistory();
    setPanels(result.panels);
    setTextElements([]);
    setSelectedTextId(null);
    setSourceType('imported-cad');
    setActiveSheetIndex(0);
    setProjectName(`${projectName} (Lote ${result.copiesCreated}x)`);
    notify(
      `Lote CSV gerado: ${result.copiesCreated} cópia(s) distribuída(s) em ${result.sheetsUsed} chapa(s).`
    );
  };

  const handleApplySlotResize = (result: SlotResizeResult, targetThicknessMm: number) => {
    pushHistory();
    setPanels(result.panels);
    const matchedMat = materials.find(
      (m) =>
        m.category === material.category &&
        Math.abs(m.thicknessMm - targetThicknessMm) < 0.08
    );
    if (matchedMat) {
      handleSelectMaterial(matchedMat);
    }
    notify(`${result.summary}`);
  };

  const handleApplySlicedMesh3D = (result: MeshSliceResult, label: string) => {
    pushHistory();
    setPanels(result.panels);
    setTextElements([]);
    setArtworkElements([]);
    setSourceType('imported-cad');
    setActiveSheetIndex(0);
    setProjectName(label);
    setViewportMode('split');
    notify(
      `Fatiador 3D: ${result.slicesCount} peça(s) gerada(s) em modo ${result.mode === 'waffle' ? 'Waffle' : 'Camadas'}.`
    );
  };

  const handleApplyDogbonesSelected = () => {
    const ids = activeSelectedIds.length > 0 ? activeSelectedIds : selectedPanelId ? [selectedPanelId] : [];
    if (ids.length === 0) return;
    pushHistory();
    let totalAdded = 0;
    setPanels((prev) =>
      prev.map((p) => {
        if (!ids.includes(p.id)) return p;
        const res = applyDogbonesToPanel(p, cnc25DConfig.toolDiameterMm);
        totalAdded += res.reliefsAdded;
        return res.panel;
      })
    );
    notify(
      totalAdded > 0
        ? `CNC Dogbones: ${totalAdded} alívio(s) inserido(s) p/ fresa Ø${cnc25DConfig.toolDiameterMm}mm.`
        : 'Nenhum canto interno 90° elegível encontrado na peça selecionada.'
    );
  };

  const handleNestIntoScrapZones = async (zones: ScrapFreeZone[]) => {
    if (zones.length === 0) return;
    pushHistory();
    const res = await runTrueShapeNestAsync(panels, sheetConfig, zones);
    setPanels(res.panels);
    setActiveSheetIndex(0);
    notify(`Modo Retalho: peças encaixadas nas ${zones.length} zona(s) livres detectadas.`);
  };

  const handleAddTextToFace3D = (panelId: string) => {
    const panel = panels.find((p) => p.id === panelId);
    setSelectedPanelId(panelId);
    setSelectedPanelIds([panelId]);
    setActiveTab('studio');
    if (panel) {
      const tw = Math.min(Math.max(20, panel.widthMm * 0.65), 80);
      const th = Math.min(Math.max(8, panel.heightMm * 0.25), 18);
      const nextText: CadTextElement = {
        id: `txt-${Date.now()}`,
        text: 'TEXTO',
        x: Number((panel.nestedX + (panel.widthMm - tw) * 0.5).toFixed(1)),
        y: Number((panel.nestedY + (panel.heightMm - th) * 0.5).toFixed(1)),
        widthMm: Number(tw.toFixed(1)),
        heightMm: Number(th.toFixed(1)),
        rotationDeg: 0,
        role: 'engrave',
        fontStyle: 'single-stroke',
        enabled: true,
        sheetIndex: panel.sheetIndex ?? activeSheetIndex,
      };
      setTextElements((prev) => [...prev, nextText]);
      setSelectedTextId(nextText.id);
      setViewportMode('split');
    } else {
      handleAddText();
    }
  };

  const handleAddSheet = () => {
    const nextTotal = sheetCount + 1;
    setMinSheetCount(nextTotal);
    setActiveSheetIndex(nextTotal - 1);
    notify(`Chapa ${nextTotal} criada.`);
  };

  const handleMovePanel = (panelId: string, nextX: number, nextY: number) => {
    setPanels((prev) =>
      prev.map((p) => (p.id === panelId ? { ...p, nestedX: nextX, nestedY: nextY } : p))
    );
  };

  const handleResizePanel = (panelId: string, nextX: number, nextY: number, nextW: number, nextH: number) => {
    setPanels((prev) =>
      prev.map((p) => {
        if (p.id !== panelId) return p;
        const scaled = scalePanelGeometry(p, nextW, nextH);
        return { ...scaled, nestedX: nextX, nestedY: nextY };
      })
    );
  };

  const handleSelectPanelMulti = (panelId: string | null, additive = false) => {
    if (!panelId) {
      setSelectedPanelId(null);
      setSelectedPanelIds([]);
      return;
    }
    const target = panels.find((p) => p.id === panelId);
    const groupSiblings =
      target?.groupId
        ? panels.filter((p) => p.groupId === target.groupId).map((p) => p.id)
        : [panelId];

    if (additive) {
      setSelectedPanelIds((prev) => {
        const set = new Set(prev);
        if (set.has(panelId)) {
          groupSiblings.forEach((id) => set.delete(id));
        } else {
          groupSiblings.forEach((id) => set.add(id));
        }
        const next = Array.from(set);
        setSelectedPanelId(next[next.length - 1] ?? null);
        return next;
      });
    } else {
      setSelectedPanelId(panelId);
      setSelectedPanelIds(groupSiblings);
    }
  };

  const handleMovePanelsMulti = (moves: Array<{ id: string; nextX: number; nextY: number }>) => {
    const map = new Map(moves.map((m) => [m.id, m]));
    setPanels((prev) =>
      prev.map((p) => {
        const mv = map.get(p.id);
        return mv ? { ...p, nestedX: mv.nextX, nestedY: mv.nextY } : p;
      })
    );
  };

  const activeSelectedIds = selectedPanelIds.length > 0 ? selectedPanelIds : selectedPanelId ? [selectedPanelId] : [];
  const activeSelectedPanels = panels.filter((p) => activeSelectedIds.includes(p.id));

  const handleInsertStudioPanel = (newPanel: CadPanel, toastMsg?: string) => {
    pushHistory();
    setPanels((prev) => [...prev, newPanel]);
    setSelectedPanelId(newPanel.id);
    setSelectedPanelIds([newPanel.id]);
    setSelectedTextId(null);
    if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
    notify(toastMsg || `"${newPanel.label}" adicionado na chapa.`);
  };

  const handleInsertShapePreset = (preset: ShapePresetDef, role: LayerRole) => {
    const offset = (panels.length % 6) * 8;
    const x = Math.min(sheetConfig.widthMm - preset.defaultSizeMm - 8, 20 + offset);
    const y = Math.min(sheetConfig.heightMm - preset.defaultSizeMm - 8, 20 + offset);
    const panel = instantiateShapePanel(preset, Math.max(8, x), Math.max(8, y), activeSheetIndex, role);
    handleInsertStudioPanel(panel, `Forma "${preset.name}" inserida na chapa.`);
  };

  const handleQuickImportFile = async (file: File) => {
    try {
      if (file.type.startsWith('image/')) {
        setActiveTab('vectorizer');
        notify('Imagem detectada — use o Vetorizador ou Padrões, Foto & Texto para ajustar o contraste.');
        return;
      }
      if (file.name.toLowerCase().endsWith('.json')) {
        const txt = await file.text();
        try {
          const parsed = JSON.parse(txt) as Record<string, unknown>;
          if (parsed && (parsed.parametricSpec || parsed.svgSource || parsed.format === 'cut-and-grave-project')) {
            handleImportEditableJson(txt);
            return;
          }
        } catch {
          // Fall through to universal importer
        }
      }
      const res = await importExternalProjectFile(file);
      handleImportUniversalResult(res, res.panels.length > 1 ? 'split' : '2d');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao importar arquivo.');
    }
  };

  const handleMirrorSelected = (axis: 'h' | 'v') => {
    if (activeSelectedIds.length === 0) return;
    pushHistory();
    const idSet = new Set(activeSelectedIds);
    setPanels((prev) =>
      prev.map((p) => {
        if (!idSet.has(p.id) || p.locked) return p;
        return axis === 'h' ? mirrorPanelHorizontal(p) : mirrorPanelVertical(p);
      })
    );
    notify(axis === 'h' ? 'Objeto(s) espelhado(s) horizontalmente.' : 'Objeto(s) espelhado(s) verticalmente.');
  };

  const handleAlignSelected = (mode: AlignMode) => {
    if (activeSelectedIds.length === 0) return;
    pushHistory();
    setPanels((prev) => alignPanels(prev, activeSelectedIds, mode, sheetConfig));
    notify('Alinhamento aplicado.');
  };

  const handleDistributeSelected = (axis: 'horizontal' | 'vertical') => {
    if (activeSelectedIds.length < 3) return;
    pushHistory();
    setPanels((prev) => distributePanels(prev, activeSelectedIds, axis));
    notify(axis === 'horizontal' ? 'Objetos distribuídos horizontalmente.' : 'Objetos distribuídos verticalmente.');
  };

  const handleZOrderSelected = (action: ZOrderAction) => {
    if (activeSelectedIds.length === 0) return;
    pushHistory();
    setPanels((prev) => reorderPanelsZ(prev, activeSelectedIds, action));
    notify('Ordem das camadas atualizada.');
  };

  const handleCreateGridArrayAction = (rows: number, cols: number, gapX: number, gapY: number) => {
    if (activeSelectedPanels.length === 0) return;
    const copies = createGridArray(activeSelectedPanels, rows, cols, gapX, gapY);
    if (copies.length === 0) return;
    pushHistory();
    setPanels((prev) => [...prev, ...copies]);
    notify(`Matriz de grade criada (+${copies.length} cópias).`);
  };

  const handleCreateCircularArrayAction = (
    count: number,
    radiusMm: number,
    totalAngleDeg: number,
    rotateCopies: boolean
  ) => {
    if (activeSelectedPanels.length === 0) return;
    const copies = createCircularArray(activeSelectedPanels, count, radiusMm, totalAngleDeg, rotateCopies);
    if (copies.length === 0) return;
    pushHistory();
    setPanels((prev) => [...prev, ...copies]);
    notify(`Matriz circular criada (+${copies.length} cópias).`);
  };

  const handleCreateOutlineAction = (offsetMm: number, role: LayerRole) => {
    if (activeSelectedPanels.length === 0) return;
    const created: CadPanel[] = [];
    for (const pnl of activeSelectedPanels) {
      const outline = createOffsetOutlinePanel(pnl, offsetMm, role);
      if (outline) created.push(outline);
    }
    if (created.length === 0) {
      notify('Selecione um contorno fechado para gerar deslocamento.');
      return;
    }
    pushHistory();
    setPanels((prev) => [...prev, ...created]);
    setSelectedPanelId(created[0].id);
    setSelectedPanelIds(created.map((c) => c.id));
    notify(`Contorno (${offsetMm >= 0 ? '+' : ''}${offsetMm} mm) criado.`);
  };

  const handleSimplifySelectedPaths = (toleranceMm: number) => {
    if (activeSelectedIds.length === 0) return;
    const idSet = new Set(activeSelectedIds);
    let totalBefore = 0;
    let totalAfter = 0;
    pushHistory();
    setPanels((prev) =>
      prev.map((p) => {
        if (!idSet.has(p.id) || p.locked) return p;
        const res = simplifyPanelPaths(p, toleranceMm);
        totalBefore += res.beforeNodes;
        totalAfter += res.afterNodes;
        return res.panel;
      })
    );
    notify(`Caminho simplificado: ${totalBefore} → ${totalAfter} nós.`);
  };

  const handleResizeSelectedNumeric = (nextW: number, nextH: number) => {
    if (activeSelectedPanels.length !== 1) return;
    const p = activeSelectedPanels[0];
    if (p.locked) return;
    pushHistory();
    handleResizePanel(p.id, p.nestedX, p.nestedY, nextW, nextH);
  };

  const handleMoveSelectedNumeric = (nextX: number, nextY: number) => {
    if (activeSelectedPanels.length !== 1) return;
    const p = activeSelectedPanels[0];
    if (p.locked) return;
    pushHistory();
    handleMovePanel(p.id, nextX, nextY);
  };

  const handleRotateSelectedAction = (deltaDeg: number) => {
    if (activeSelectedIds.length === 0) return;
    const idSet = new Set(activeSelectedIds);
    pushHistory();
    setPanels((prev) =>
      prev.map((p) => (!idSet.has(p.id) || p.locked ? p : rotatePanelByDegrees(p, deltaDeg)))
    );
  };

  const handleRotateSinglePanel = (panelId: string, deltaDeg: number) => {
    pushHistory();
    setPanels((prev) =>
      prev.map((p) => (p.id === panelId && !p.locked ? rotatePanelByDegrees(p, deltaDeg) : p))
    );
  };

  const handleTogglePatternOnPanel = (panelId: string) => {
    const target = panels.find((p) => p.id === panelId);
    if (!target || target.locked) return;
    setSelectedPanelId(panelId);
    setSelectedPanelIds([panelId]);
    setPatternConfig((prev) => {
      const has = prev.enabled && prev.targetPanelIds.includes(panelId);
      if (has) {
        const nextTargets = prev.targetPanelIds.filter((id) => id !== panelId);
        notify(`Pattern removido de "${target.label}".`);
        return {
          ...prev,
          enabled: nextTargets.length > 0,
          targetPanelIds: nextTargets,
        };
      }
      const nextTargets = prev.enabled
        ? Array.from(new Set([...prev.targetPanelIds, panelId]))
        : [panelId];
      notify(`Pattern ativado em "${target.label}" — ajuste o estilo na aba Estúdio.`);
      return {
        ...prev,
        enabled: true,
        targetPanelIds: nextTargets,
      };
    });
  };

  const handleSplitPanelIntoParts = (panelId?: string) => {
    const targetId = panelId ?? activeSelectedPanels[0]?.id;
    if (!targetId) return;
    const target = panels.find((p) => p.id === targetId);
    if (!target || target.locked) return;
    const parts = splitPanelIntoSeparateParts(target);
    if (parts.length <= 1) {
      notify('Esta peça não possui múltiplos contornos independentes para separar.');
      return;
    }
    pushHistory();
    setPanels((prev) => {
      const idx = prev.findIndex((p) => p.id === targetId);
      if (idx === -1) return prev;
      return [...prev.slice(0, idx), ...parts, ...prev.slice(idx + 1)];
    });
    setSelectedPanelId(parts[0].id);
    setSelectedPanelIds(parts.map((p) => p.id));
    notify(`Peça separada em ${parts.length} objetos individuais!`);
  };

  const handleApplyCornerRadiusAction = (radiusMm: number) => {
    if (activeSelectedIds.length === 0) return;
    const idSet = new Set(activeSelectedIds);
    pushHistory();
    setPanels((prev) =>
      prev.map((p) => (!idSet.has(p.id) || p.locked ? p : applyCornerRadiusToPanel(p, radiusMm)))
    );
    notify(`Raio de canto ${radiusMm} mm aplicado.`);
  };

  const handleTogglePanelHidden = (panelId: string) => {
    pushHistory();
    setPanels((prev) => prev.map((p) => (p.id === panelId ? { ...p, hidden: !p.hidden } : p)));
  };

  const handleTogglePanelLocked = (panelId: string) => {
    setPanels((prev) => prev.map((p) => (p.id === panelId ? { ...p, locked: !p.locked } : p)));
  };

  const handleChangeSinglePanelRole = (panelId: string, role: LayerRole) => {
    pushHistory();
    const lid = layerIdForRole(role);
    setPanels((prev) =>
      prev.map((p) =>
        p.id === panelId
          ? { ...p, paths: p.paths.map((pt) => ({ ...pt, role, layerId: lid })) }
          : p
      )
    );
  };

  const handleDeletePanelById = (panelId: string) => {
    if (panels.length <= 1) {
      notify('Não é possível remover o último objeto do projeto.');
      return;
    }
    pushHistory();
    setPanels((prev) => prev.filter((p) => p.id !== panelId));
    setSelectedPanelIds((prev) => prev.filter((id) => id !== panelId));
    if (selectedPanelId === panelId) setSelectedPanelId(null);
    notify('Objeto removido (Ctrl+Z para desfazer).');
  };

  const handleGroupSelected = () => {
    if (activeSelectedIds.length < 2) {
      notify('Selecione 2 ou mais objetos (Shift+Clique) para agrupar.');
      return;
    }
    const gid = `grp-${Date.now()}`;
    const idSet = new Set(activeSelectedIds);
    pushHistory();
    setPanels((prev) => prev.map((p) => (idSet.has(p.id) ? { ...p, groupId: gid } : p)));
    notify(`${activeSelectedIds.length} objetos agrupados.`);
  };

  const handleUngroupSelected = () => {
    if (activeSelectedIds.length === 0) return;
    const idSet = new Set(activeSelectedIds);
    pushHistory();
    setPanels((prev) =>
      prev.map((p) => (idSet.has(p.id) ? { ...p, groupId: undefined } : p))
    );
    notify('Objetos desagrupados.');
  };

  const handleBooleanOperationAction = (op: BooleanOpType) => {
    if (activeSelectedPanels.length < 2) {
      notify('Selecione 2 ou mais objetos fechados (Shift+Clique) para operações booleanas.');
      return;
    }
    const resultPanel = applyBooleanOperation(activeSelectedPanels, op);
    if (!resultPanel) {
      notify('Não foi possível calcular essa operação booleana (verifique se as formas estão fechadas e se sobrepõem).');
      return;
    }
    const removeSet = new Set(activeSelectedPanels.map((p) => p.id));
    pushHistory();
    setPanels((prev) => [...prev.filter((p) => !removeSet.has(p.id)), resultPanel]);
    setSelectedPanelId(resultPanel.id);
    setSelectedPanelIds([resultPanel.id]);
    notify(`Operação booleana "${resultPanel.label}" aplicada.`);
  };

  const handleOpenProjectInfoModal = () => {
    const snap = canvas2DRef.current?.captureDataUrl() ?? null;
    if (snap) setProjectInfoPreview(snap);
    setProjectInfoOpen(true);
  };

  const handleMovePanelToSheet = (panelId: string, targetSheetIdx: number) => {
    pushHistory();
    setPanels((prev) =>
      prev.map((p) =>
        p.id === panelId
          ? { ...p, sheetIndex: targetSheetIdx, nestedX: sheetConfig.marginMm, nestedY: sheetConfig.marginMm }
          : p
      )
    );
    setActiveSheetIndex(targetSheetIdx);
    notify(`Peça movida para a Chapa ${targetSheetIdx + 1}.`);
  };

  const handleChangePanelGroupRole = (
    panelId: string,
    group: 'outer' | 'holes' | 'engrave',
    action: LayerRole | 'ignore'
  ) => {
    pushHistory();
    setPanels((prev) =>
      prev.map((p) => {
        if (p.id !== panelId) return p;
        return {
          ...p,
          paths: p.paths.map((path, idx) => {
            const isOuter = idx === 0 && !path.isHole;
            const isHolePath = Boolean(path.isHole);
            const isEngraveDetail = !isOuter && !isHolePath;

            const matches =
              (group === 'outer' && isOuter) ||
              (group === 'holes' && isHolePath) ||
              (group === 'engrave' && isEngraveDetail);
            if (!matches) return path;

            if (action === 'ignore') {
              return { ...path, ignored: true };
            }
            return {
              ...path,
              ignored: false,
              role: action,
              layerId: layerIdForRole(action),
            };
          }),
        };
      })
    );
    notify('Roteiro de corte/gravação atualizado.');
  };

  // Manual Text Handlers
  const handleAddText = () => {
    pushHistory();
    const targetPanel =
      panels.find((p) => p.id === selectedPanelId && (p.sheetIndex ?? 0) === activeSheetIndex) ??
      panels.find((p) => (p.sheetIndex ?? 0) === activeSheetIndex);

    const w = targetPanel ? Math.min(80, Math.max(32, targetPanel.widthMm * 0.65)) : 70;
    const h = 14;
    const x = targetPanel ? targetPanel.nestedX + (targetPanel.widthMm - w) / 2 : 24;
    const y = targetPanel ? targetPanel.nestedY + (targetPanel.heightMm - h) / 2 : 24;

    const newTxt: CadTextElement = {
      id: `txt-${Date.now()}`,
      text: 'SEU NOME',
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      widthMm: Number(w.toFixed(1)),
      heightMm: h,
      rotationDeg: 0,
      fontStyle: 'block-outline',
      fontSource: 'curated',
      fontFamily: 'Black Ops One',
      fontWeight: 700,
      italic: false,
      strokeWeightMm: 0.35,
      fillMode: 'filled-and-outline',
      hatchSpacingMm: 0.45,
      role: 'engrave',
      sheetIndex: activeSheetIndex,
      attachedPanelId: targetPanel?.id,
      enabled: true,
    };
    setTextElements((prev) => [...prev, newTxt]);
    setSelectedTextId(newTxt.id);
    setSelectedPanelId(null);
    void vectorizeTextElementToNormalizedPaths(newTxt)
      .then((res) => {
        setTextElements((prev) =>
          prev.map((t) =>
            t.id === newTxt.id ? { ...t, cachedNormalizedPaths: res.normalizedPaths } : t
          )
        );
      })
      .catch(() => {});
    notify('Texto adicionado — escolha qualquer fonte pública ou do seu PC, engrosse o traço ou converta em foto/vetor.');
  };

  const handleUpdateText = (id: string, patch: Partial<CadTextElement>) => {
    setTextElements((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const handleDeleteText = (id: string) => {
    pushHistory();
    setTextElements((prev) => prev.filter((t) => t.id !== id));
    if (selectedTextId === id) setSelectedTextId(null);
  };

  const handleDuplicateText = (id: string) => {
    const src = textElements.find((t) => t.id === id);
    if (!src) return;
    pushHistory();
    const copy: CadTextElement = {
      ...src,
      id: `txt-${Date.now()}`,
      x: Number((src.x + 8).toFixed(1)),
      y: Number((src.y + 12).toFixed(1)),
    };
    setTextElements((prev) => [...prev, copy]);
    setSelectedTextId(copy.id);
  };

  const handleCenterTextOnSelectedPanel = (id: string) => {
    const txt = textElements.find((t) => t.id === id);
    if (!txt) return;
    const panel =
      panels.find((p) => p.id === selectedPanelId) ??
      panels.find((p) => (p.sheetIndex ?? 0) === txt.sheetIndex) ??
      panels[0];
    if (!panel) return;
    pushHistory();
    handleUpdateText(id, {
      sheetIndex: panel.sheetIndex ?? 0,
      attachedPanelId: panel.id,
      x: Number((panel.nestedX + (panel.widthMm - txt.widthMm) / 2).toFixed(1)),
      y: Number((panel.nestedY + (panel.heightMm - txt.heightMm) / 2).toFixed(1)),
    });
    setActiveSheetIndex(panel.sheetIndex ?? 0);
    notify(`Texto centralizado em "${panel.label}".`);
  };

  // Imported Photo / Drawing Artwork Handlers
  const handleAddArtwork = (art: CadArtworkElement) => {
    pushHistory();
    setArtworkElements((prev) => [...prev, art]);
    setSelectedArtworkId(art.id);
    setSelectedTextId(null);
    setActiveSheetIndex(art.sheetIndex);
    notify(`"${art.name}" aplicado como ${art.role === 'cut' ? 'Corte Vazado' : 'Gravação'} no modelo.`);
    void logUserActivity({
      category: 'pattern',
      action: 'artwork.import',
      summary: `Foto/desenho "${art.name}" (${art.mode}) aplicado em "${projectName}"`,
      instanceId,
    });
  };

  const handleUpdateArtwork = (id: string, patch: Partial<CadArtworkElement>) => {
    setArtworkElements((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const handleDeleteArtwork = (id: string) => {
    pushHistory();
    setArtworkElements((prev) => prev.filter((a) => a.id !== id));
    if (selectedArtworkId === id) setSelectedArtworkId(null);
  };

  const handleCenterArtworkOnSelectedPanel = (id: string) => {
    const art = artworkElements.find((a) => a.id === id);
    if (!art) return;
    const panel =
      panels.find((p) => p.id === selectedPanelId) ??
      panels.find((p) => p.id === art.attachedPanelId) ??
      panels.find((p) => (p.sheetIndex ?? 0) === art.sheetIndex) ??
      panels[0];
    if (!panel) return;
    const maxW = Math.max(16, panel.widthMm - 8);
    const maxH = Math.max(16, panel.heightMm - 8);
    let nextW = Math.min(art.widthMm, maxW);
    let nextH = nextW / Math.max(0.15, art.aspectRatio);
    if (nextH > maxH) {
      nextH = maxH;
      nextW = nextH * Math.max(0.15, art.aspectRatio);
    }
    handleUpdateArtwork(id, {
      sheetIndex: panel.sheetIndex ?? 0,
      attachedPanelId: panel.id,
      widthMm: Number(nextW.toFixed(1)),
      heightMm: Number(nextH.toFixed(1)),
      x: Number((panel.nestedX + (panel.widthMm - nextW) / 2).toFixed(1)),
      y: Number((panel.nestedY + (panel.heightMm - nextH) / 2).toFixed(1)),
    });
    setActiveSheetIndex(panel.sheetIndex ?? 0);
    notify(`Arte centralizada em "${panel.label}".`);
  };

  const handleSelectLaserPresetMode = (mode: LaserPresetMode) => {
    setLaserPresetMode(mode);
    if (mode !== 'manual') {
      const rec = computeLaserRecommendation({
        machine,
        material,
        mode,
        context: laserJobContext,
      });
      setLayers((prev) => applyRecommendationToLayers(prev, rec));
      notify(`Sugestão aplicada: ${rec.title} (${rec.badge}).`);
    } else {
      notify('Modo Manual ativado — edite qualquer parâmetro livremente.');
    }
  };

  const handleUpdateLayer = (id: string, patch: Partial<CutLayerConfig>) => {
    const isManualNumericEdit =
      patch.speedMmMin !== undefined ||
      patch.powerPct !== undefined ||
      patch.passes !== undefined ||
      patch.zStepMm !== undefined ||
      patch.airAssist !== undefined;
    if (isManualNumericEdit && laserPresetMode !== 'manual') {
      setLaserPresetMode('manual');
    }
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const handleApplyPhotoEngraveLayerParams = (
    speedMmMin: number,
    powerPct: number,
    overscanMm?: number
  ) => {
    const engraveLayer = layers.find((l) => l.role === 'engrave') ?? layers.find((l) => l.id === 'layer-engrave');
    if (engraveLayer) {
      handleUpdateLayer(engraveLayer.id, {
        speedMmMin,
        powerPct,
        ...(overscanMm !== undefined ? { overscanMm } : {}),
        enabled: true,
        visible: true,
      });
      notify(
        `Camada Gravação calibrada: ${speedMmMin} mm/min · ${powerPct}%${
          overscanMm !== undefined ? ` · Overscan ${overscanMm.toFixed(1)}mm` : ''
        } (${material.name})`
      );
    }
  };

  const handleOpenMachineSetupModal = (fromFirstCut = false) => {
    setFirstCutTriggerMode(fromFirstCut);
    setPendingStartCutAfterSetup(fromFirstCut);
    setFirstCutModalOpen(true);
  };

  const handleToggleHostStation = (enabled: boolean) => {
    setHostStationEnabled(enabled);
    try {
      localStorage.setItem(HOST_STATION_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      // ignore
    }
    if (user) {
      void upsertRemoteStation({
        stationId: instanceId,
        stationName: instanceLabel,
        machineName: machine.name,
        portLabel: machineState.portLabel,
        laserPowerWatts: machine.laserPowerWatts,
        connected: machineState.connected,
        acceptingRemoteJobs: enabled && machineState.connected,
        machineStatus: machineState.status,
        activeJobId: activeRemoteJobRef.current?.id ?? null,
        activeProjectName: activeRemoteJobRef.current?.projectName ?? null,
        progressPct: 0,
        bedWidthMm: machine.bedWidthMm,
        bedHeightMm: machine.bedHeightMm,
        sMax: machine.sMax,
        postProcessor: machine.postProcessor,
        materialName: material.name,
        thicknessMm: material.thicknessMm,
        kerfMm: material.kerfMm,
      }).catch(() => {});
    }
    notify(
      enabled
        ? `Modo Estação Remota ATIVO ("${instanceLabel}") — pronto para receber cortes de outros PCs e reportar ao iPhone.`
        : 'Modo Estação Remota desativado neste computador.'
    );
  };

  const executeConnectAndSyncRemoteStation = async (station: RemoteCutStation) => {
    // Always store a local pre-switch safety backup before replacing local workspace
    createRecoveryBackup('pre-remote-switch', true);

    setActiveRemoteStationId(station.id);
    setRemoteModalOpen(false);

    // 1. Try pulling the full live workspace currently open & configured on the remote PC
    let pulledFullWorkspace = false;
    try {
      const remoteDoc = await getRemoteStationWorkspace(station.id);
      if (remoteDoc && remoteDoc.workspaceJson && remoteDoc.workspaceJson.length > 2) {
        const parsed = JSON.parse(remoteDoc.workspaceJson) as RemoteWorkspaceSnapshotData;
        if (parsed && Array.isArray(parsed.panels) && parsed.machine && parsed.material) {
          isApplyingRemoteSyncRef.current = true;
          applyFullWorkspaceSnapshotData(parsed);
          const nextFp = computeSnapshotFingerprint(parsed);
          lastSyncedRevisionRef.current = remoteDoc.revision;
          lastSyncedFingerprintRef.current = nextFp;
          setLastSavedFingerprint(nextFp);
          markSessionDirtyState(false, nextFp);
          setRemoteSyncLastBy(remoteDoc.updatedByLabel || station.stationName);
          setRemoteSyncLastAt(
            new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          );
          pulledFullWorkspace = true;
          window.setTimeout(() => {
            isApplyingRemoteSyncRef.current = false;
          }, 250);
        }
      }
    } catch {
      // Fallback to applying station hardware/material summary below
    }

    if (!pulledFullWorkspace) {
      const nextBedW = station.bedWidthMm ?? machine.bedWidthMm;
      const nextBedH = station.bedHeightMm ?? machine.bedHeightMm;
      const nextMachine: MachineProfile = {
        ...machine,
        name: station.machineName || machine.name,
        laserPowerWatts: station.laserPowerWatts || machine.laserPowerWatts,
        bedWidthMm: nextBedW,
        bedHeightMm: nextBedH,
        sMax: station.sMax ?? machine.sMax,
        postProcessor: station.postProcessor ?? machine.postProcessor,
      };
      setMachine(nextMachine);
      if (station.bedWidthMm && station.bedHeightMm) {
        setSheetConfig((prev) => ({
          ...prev,
          widthMm: Math.min(prev.widthMm, station.bedWidthMm!),
          heightMm: Math.min(prev.heightMm, station.bedHeightMm!),
        }));
      }
      if (station.materialName) {
        const matchedMat = materials.find(
          (m) => m.name.toLowerCase() === station.materialName!.toLowerCase()
        );
        if (matchedMat) {
          handleSelectMaterial(matchedMat);
        } else {
          setMaterial((prev) => ({
            ...prev,
            name: station.materialName!,
            thicknessMm: station.thicknessMm ?? prev.thicknessMm,
            kerfMm: station.kerfMm ?? prev.kerfMm,
          }));
        }
      }
    }

    notify(
      pulledFullWorkspace
        ? `Conectado ao PC remoto "${station.stationName}" — projeto e configurações sincronizados ao vivo!`
        : `Conectado ao PC remoto "${station.stationName}" — sincronização bidirecional ativada!`
    );
    void logUserActivity({
      category: 'machine',
      action: 'machine.remote_assume',
      summary: `Conectou e sincronizou ao vivo com estação remota "${station.stationName}" (${station.machineName})`,
      instanceId,
    });
  };

  const handleAssumeRemoteStation = (station: RemoteCutStation) => {
    if (station.id === instanceId) {
      notify('Esta já é a estação local deste computador.');
      return;
    }
    if (hasUnsavedChanges) {
      setUnsavedPrompt({
        targetDescription: `Ao conectar em "${station.stationName}", o sistema irá carregar e sincronizar em tempo real o projeto e todas as configurações que estão abertos lá. Salve seu projeto local agora para não perder nada.`,
        onProceed: () => {
          void executeConnectAndSyncRemoteStation(station);
        },
      });
      return;
    }
    void executeConnectAndSyncRemoteStation(station);
  };

  const handleDispatchRemoteJob = async (targetStation: RemoteCutStation) => {
    if (!preCutGate.canCut) {
      const firstBlocker = preCutGate.blockers[0];
      if (firstBlocker?.issueId) focusValidationIssueOnCanvas(firstBlocker.issueId);
      setActiveTab('validator');
      const msg = `Corte remoto bloqueado: ${firstBlocker?.title || 'falha crítica de geometria'}. ${firstBlocker?.suggestedFix || 'Corrija no Validador antes de enviar.'}`;
      notify(msg);
      throw new Error(msg);
    }
    if (!user) {
      setAccountOpen(true);
      throw new Error('Faça login para enviar cortes remotos.');
    }
    const created = await dispatchRemoteCutJob({
      targetStationId: targetStation.id,
      targetStationName: targetStation.stationName,
      senderInstanceLabel: instanceLabel,
      projectName,
      materialName: material.name,
      machineName: targetStation.machineName,
      gcodeLines: gcodeProgram.lines,
      estimatedSeconds: gcodeProgram.estimatedSeconds || costMetrics.estimatedSeconds,
    });
    notify(
      `Projeto "${created.projectName}" enviado para "${targetStation.stationName}"! Você já pode sair deste PC.`
    );
    void logUserActivity({
      category: 'machine',
      action: 'machine.remote_dispatch',
      summary: `Corte remoto "${created.projectName}" enviado para estação "${targetStation.stationName}" (${created.totalLines} linhas)`,
      instanceId,
    });
  };

  const handleSendRemoteJobCommand = async (jobId: string, command: RemoteControlCommand) => {
    const job = remoteJobs.find((j) => j.id === jobId);
    if (command === 'cancel') {
      // If this exact job is running locally on this PC, stop & unlock GRBL immediately
      if (activeRemoteJobRef.current?.id === jobId || job?.targetStationId === instanceId) {
        if (activeRemoteJobRef.current?.id === jobId) {
          activeRemoteJobRef.current.cancelledByRemote = true;
          activeRemoteJobRef.current = null;
        }
        setActiveCutSession(null);
        if (machineState.jobRunning || machineState.jobPaused) {
          void grblController.cancelJob('Corte cancelado na fila');
        }
      }
      const isRunningOrPaused = job?.status === 'running' || job?.status === 'paused';
      await cancelAndRemoveRemoteCutJob(jobId, isRunningOrPaused);
      notify('Corte cancelado e removido da fila com sucesso.');
      return;
    }
    await sendRemoteJobControlCommand(jobId, command);
    notify(
      command === 'pause'
        ? 'Comando remoto de pausa enviado.'
        : 'Comando remoto para retomar corte enviado.'
    );
  };

  const handleDeleteRemoteJob = async (jobId: string) => {
    if (activeRemoteJobRef.current?.id === jobId) {
      activeRemoteJobRef.current.cancelledByRemote = true;
      activeRemoteJobRef.current = null;
      setActiveCutSession(null);
      if (machineState.jobRunning || machineState.jobPaused) {
        void grblController.cancelJob('Corte excluído da fila');
      }
    }
    await deleteRemoteCutJob(jobId);
    notify('Item removido da fila de corte.');
  };

  const handleClearFinishedRemoteJobs = async () => {
    const finished = remoteJobs.filter(
      (j) => j.status === 'completed' || j.status === 'cancelled' || j.status === 'failed'
    );
    if (finished.length === 0) return;
    await Promise.all(finished.map((j) => deleteRemoteCutJob(j.id).catch(() => {})));
    notify(`${finished.length} registro(s) concluído(s)/cancelado(s) removidos da fila.`);
  };

  const handleDeleteRemoteStation = async (stationId: string) => {
    if (stationId === instanceId) {
      notify('Não é possível excluir a estação do computador atual.');
      return;
    }
    const target = mergedRemoteStations.find((s) => s.id === stationId);
    if (activeRemoteStationId === stationId) {
      setActiveRemoteStationId(null);
      lastSyncedRevisionRef.current = 0;
      lastSyncedFingerprintRef.current = '';
    }
    await deleteRemoteCutStation(stationId);
    void deleteStationFromRelay(stationId);
    notify(`Estação "${target?.stationName || 'remota'}" removida da lista.`);
  };

  const handleCleanupOfflineStations = async () => {
    const now = Date.now();
    const offline = mergedRemoteStations.filter((st) => {
      if (st.id === instanceId) return false;
      return !isStationPcOnline(st, now);
    });
    if (offline.length === 0) {
      notify('Nenhuma estação offline para remover.');
      return;
    }
    if (activeRemoteStationId && offline.some((s) => s.id === activeRemoteStationId)) {
      setActiveRemoteStationId(null);
      lastSyncedRevisionRef.current = 0;
      lastSyncedFingerprintRef.current = '';
    }
    await Promise.all(
      offline.map((s) =>
        Promise.all([
          deleteRemoteCutStation(s.id).catch(() => {}),
          deleteStationFromRelay(s.id).catch(() => {}),
        ])
      )
    );
    notify(`${offline.length} estação(ões) offline removida(s) da lista.`);
  };

  const handleToggleSoundMuted = () => {
    const next = !soundMuted;
    setSoundMutedState(next);
    setSoundMuted(next);
    if (!next) {
      unlockAudioEngine();
      playMachineConnectSound();
      notify('Sinais sonoros da máquina ativados.');
    } else {
      notify('Sinais sonoros da máquina silenciados.');
    }
  };

  const handleRequestPushNotifications = async () => {
    unlockAudioEngine();
    const res = await requestPushNotificationPermission();
    setPushPerm(res);
    if (res === 'granted') {
      const webPushRes = await subscribeDeviceToWebPush(instanceLabel);
      if (webPushRes.ok) {
        notify('Notificações Push (inclusive tela bloqueada) ativadas com sucesso!');
      } else {
        notify(
          webPushRes.reason ||
            'Notificações Push ativadas! Você será avisado assim que o corte finalizar.'
        );
      }
      void sendCutPushNotification({
        title: 'Alertas Ativados · Cut And Grave',
        body: 'Você receberá uma notificação Push e sinal sonoro quando cada corte terminar.',
        tag: 'cag-push-test',
      });
    } else if (res === 'denied') {
      notify('Notificações bloqueadas pelo navegador — libere nas configurações do site.');
    } else {
      notify('Notificações Push não suportadas neste navegador.');
    }
  };

  const handleRequestStartCut = (
    linesToRun: string[],
    opts?: {
      batchCopies?: number;
      resumeBatch?: boolean;
      bypassPreCutGate?: boolean;
      customProjectLabel?: string;
    }
  ) => {
    const canBypass = Boolean(opts?.bypassPreCutGate || manualCutOverride);
    if (!preCutGate.canCut && !canBypass) {
      const firstBlocker = preCutGate.blockers[0];
      if (firstBlocker?.issueId) focusValidationIssueOnCanvas(firstBlocker.issueId);
      setActiveTab('validator');
      notify(
        `Corte bloqueado pelo Escudo Pré-Corte (${preCutGate.blockers.length} falha(s) crítica(s)): ${firstBlocker?.title || 'verifique fechamentos e encaixes'}. Você pode clicar em Auto-Corrigir ou liberar o corte manualmente.`
      );
      return;
    }
    if (!preCutGate.canCut && manualCutOverride && !opts?.bypassPreCutGate) {
      void logUserActivity({
        category: 'machine',
        action: 'machine.manual_override_cut',
        summary: `Operador liberou corte manualmente ignorando ${preCutGate.blockers.length} alerta(s) em "${projectName}"`,
        instanceId,
      });
    }
    const existingBatch = batchCutStateRef.current;
    const totalCopies = opts?.resumeBatch && existingBatch
      ? existingBatch.totalCopies
      : Math.max(1, Math.min(50, Math.round(opts?.batchCopies ?? requestedBatchCopies)));
    const completedBefore = opts?.resumeBatch && existingBatch ? existingBatch.completedCopies : 0;
    const copyNumber = completedBefore + 1;
    const copyLabelSuffix = totalCopies > 1 ? ` [Lote ${copyNumber}/${totalCopies}]` : '';
    const batchTargetSheet = opts?.resumeBatch && existingBatch ? existingBatch.sheetIndex : activeSheetIndex;
    const batchProjectName =
      opts?.customProjectLabel ?? (opts?.resumeBatch && existingBatch ? existingBatch.projectName : projectName);

    const activateBatchIfNeeded = () => {
      if (totalCopies > 1) {
        setBatchCutState({
          totalCopies,
          completedCopies: completedBefore,
          awaitingNextCopy: false,
          sheetIndex: batchTargetSheet,
          lines: linesToRun,
          projectName: batchProjectName,
        });
      } else {
        setBatchCutState(null);
      }
    };

    if (isControllingRemote && activeRemoteStation) {
      if (!user) {
        setAccountOpen(true);
        notify('Faça login para enviar o corte à máquina remota.');
        return;
      }
      activateBatchIfNeeded();
      void dispatchRemoteCutJob({
        targetStationId: activeRemoteStation.id,
        targetStationName: activeRemoteStation.stationName,
        senderInstanceLabel: instanceLabel,
        projectName: `${batchProjectName}${copyLabelSuffix}`,
        materialName: material.name,
        machineName: activeRemoteStation.machineName || machine.name,
        gcodeLines: linesToRun,
        estimatedSeconds: gcodeProgram.estimatedSeconds || costMetrics.estimatedSeconds,
      })
        .then((created) => {
          notify(
            `Corte "${created.projectName}" iniciado na máquina remota "${activeRemoteStation.stationName}" (${created.totalLines} linhas)!`
          );
        })
        .catch((err) => {
          notify(
            err instanceof Error
              ? err.message
              : `Erro ao enviar corte para "${activeRemoteStation.stationName}".`
          );
        });
      void logUserActivity({
        category: 'machine',
        action: 'machine.remote_dispatch',
        summary: `Corte remoto iniciado em "${activeRemoteStation.stationName}"${copyLabelSuffix} · ${linesToRun.length} linhas`,
        instanceId,
      });
      return;
    }
    if (!machineSetupConfirmed) {
      handleOpenMachineSetupModal(true);
      return;
    }
    activateBatchIfNeeded();
    const lockedProgram =
      linesToRun === gcodeProgram.lines
        ? gcodeProgram
        : buildProgramFromGcodeLines(
            linesToRun,
            gcodeProgram.estimatedSeconds || costMetrics.estimatedSeconds || 60
          );
    const runDirect = () => {
      setActiveCutSession({
        sheetIndex: batchTargetSheet,
        sheetCount,
        program: lockedProgram,
        startedAtMs: Date.now(),
        estimatedSeconds: lockedProgram.estimatedSeconds || costMetrics.estimatedSeconds || 60,
        projectName: `${batchProjectName}${copyLabelSuffix}`,
        materialName: material.name,
        machineName: machine.name,
      });
      void grblController
        .startJob(linesToRun, {
          machine,
          startFrom,
          allowOutOfBounds: canBypass,
        })
        .then((res) => {
          if (!res.ok && res.error) {
            if (res.stopInfo) {
              recordCutInterruptionLog(res.error, res.stopInfo.severity, res.stopInfo);
            }
            setActiveCutSession(null);
            if (totalCopies > 1) {
              setBatchCutState((prev) => (prev ? { ...prev, awaitingNextCopy: true } : null));
            }
            notify(res.error);
          }
        });
    };
    // If logged in and Host Station mode is active, queue via remoteJobs so the iPhone app tracks progress & alerts on completion automatically!
    if (user && hostStationEnabled && machineState.connected && !activeRemoteJobRef.current) {
      void dispatchRemoteCutJob({
        targetStationId: instanceId,
        targetStationName: instanceLabel,
        senderInstanceLabel: `${instanceLabel} (Local)`,
        projectName: `${batchProjectName}${copyLabelSuffix}`,
        materialName: material.name,
        machineName: machine.name,
        gcodeLines: linesToRun,
        estimatedSeconds: lockedProgram.estimatedSeconds || costMetrics.estimatedSeconds,
      }).catch(() => {
        runDirect();
      });
    } else {
      runDirect();
    }
    void logUserActivity({
      category: 'machine',
      action: 'machine.start_cut',
      summary: `Corte iniciado em ${machine.name} (${machine.laserPowerWatts}W)${copyLabelSuffix} · ${linesToRun.length} linhas`,
      instanceId,
    });
  };

  const handleConfirmMachineSetup = (result: {
    machine: MachineProfile;
    presetMode: LaserPresetMode;
    detectedHardware: DetectedHardwareInfo | null;
  }) => {
    const nextMachine = result.machine;
    setMachine(nextMachine);
    setMachines((prev) => {
      const exists = prev.some((m) => m.id === nextMachine.id);
      return exists
        ? prev.map((m) => (m.id === nextMachine.id ? nextMachine : m))
        : [nextMachine, ...prev];
    });
    if (result.detectedHardware) {
      setDetectedHardware(result.detectedHardware);
    }
    setLaserPresetMode(result.presetMode);

    const rec = computeLaserRecommendation({
      machine: nextMachine,
      material,
      mode: result.presetMode,
      context: laserJobContext,
    });
    const nextLayers =
      result.presetMode === 'manual' ? layers : applyRecommendationToLayers(layers, rec);
    setLayers(nextLayers);

    setMachineSetupConfirmed(true);
    try {
      localStorage.setItem(MACHINE_SETUP_STORAGE_KEY, 'true');
    } catch {
      // ignore storage failure
    }
    setFirstCutModalOpen(false);

    void logUserActivity({
      category: 'machine',
      action: 'machine.setup_confirmed',
      summary: `Máquina configurada: ${nextMachine.name} (${nextMachine.laserPowerWatts}W · ${result.presetMode})`,
      details: result.detectedHardware?.summary,
      instanceId,
    });

    if (pendingStartCutAfterSetup) {
      setPendingStartCutAfterSetup(false);
      const freshProgram = generateGCodeProgram(activeSheetPanelsForGCode, nextLayers, nextMachine, {
        startFrom,
        jobOrigin,
        sheetHeightMm: sheetConfig.heightMm,
        rotaryConfig,
        cnc25DConfig,
        materialKerfMm: material.kerfMm,
      });
      const freshGate = evaluatePreCutSafetyGate({
        validationIssues: validatePanels(effectivePanelsFull, material, nextMachine, sheetConfig),
        gcodeProgram: freshProgram,
        activeSheetIndex,
        material,
        machine: nextMachine,
      });
      if (!freshGate.canCut) {
        const firstBlocker = freshGate.blockers[0];
        if (firstBlocker?.issueId) focusValidationIssueOnCanvas(firstBlocker.issueId);
        setActiveTab('validator');
        notify(
          `Máquina salva, mas o corte foi bloqueado (${freshGate.blockers.length} falha(s) crítica(s)): ${firstBlocker?.title || 'corrija fechamentos e encaixes'}.`
        );
        return;
      }
      if (isControllingRemote && activeRemoteStation) {
        void dispatchRemoteCutJob({
          targetStationId: activeRemoteStation.id,
          targetStationName: activeRemoteStation.stationName,
          senderInstanceLabel: instanceLabel,
          projectName,
          materialName: material.name,
          machineName: nextMachine.name,
          gcodeLines: freshProgram.lines,
          estimatedSeconds: freshProgram.estimatedSeconds || costMetrics.estimatedSeconds,
        });
        notify(`Máquina confirmada (${nextMachine.laserPowerWatts}W) — enviando corte para "${activeRemoteStation.stationName}"!`);
      } else {
        setActiveCutSession({
          sheetIndex: activeSheetIndex,
          sheetCount,
          program: freshProgram,
          startedAtMs: Date.now(),
          estimatedSeconds: freshProgram.estimatedSeconds || costMetrics.estimatedSeconds || 60,
          projectName,
          materialName: material.name,
          machineName: nextMachine.name,
        });
        void grblController.startJob(freshProgram.lines, { machine: nextMachine, startFrom }).then((res) => {
          if (!res.ok && res.error) {
            setActiveCutSession(null);
            notify(res.error);
          }
        });
        notify(`Máquina confirmada (${nextMachine.laserPowerWatts}W) — iniciando gravação seguida de corte!`);
      }
    } else {
      notify(`Máquina salva: ${nextMachine.name} (${nextMachine.laserPowerWatts}W) · ${rec.shortLabel}.`);
    }
  };

  const handleGenerateCalibration = (calSpec: CalibrationSpec) => {
    pushHistory();
    const generated = generateCalibrationPanels(calSpec, material, machine, sheetConfig);
    setPanels(generated);
    setTextElements([]);
    setArtworkElements([]);
    setPatternConfig(DEFAULT_PATTERN_CONFIG);
    setSelectedTextId(null);
    setSelectedArtworkId(null);
    setSelectedPanelId(generated[0]?.id ?? null);
    setSelectedPanelIds(generated[0] ? [generated[0].id] : []);
    setProjectReferenceContext(EMPTY_PROJECT_REFERENCE_CONTEXT);
    setLastFixDetails([]);
    setValidatorAppliedLog([]);
    setCompletedSheetIndices([]);
    setMinSheetCount(1);
    setSourceType('calibration-test');
    setProjectName(
      calSpec.kind === 'kerf-comb'
        ? `Pente Kerf · ${material.name}`
        : `Grade Teste ${machine.laserPowerWatts}W · ${material.name}`
    );
    setAiAudit(null);
    setFocusedIssueId(null);
    setFocusedErrorPanelId(null);
    setActiveSheetIndex(0);
    setViewportMode('2d');
    notify('Gabarito de calibração gerado na chapa.');
  };

  const handleApplyVectorPanel = (panel: CadPanel, name: string) => {
    pushHistory();
    const packed = packPanelsIntoSheets([panel], sheetConfig);
    setPanels(packed);
    setTextElements([]);
    setArtworkElements([]);
    setPatternConfig(DEFAULT_PATTERN_CONFIG);
    setSelectedTextId(null);
    setSelectedArtworkId(null);
    setSelectedPanelId(packed[0]?.id ?? null);
    setSelectedPanelIds(packed[0] ? [packed[0].id] : []);
    setProjectReferenceContext(EMPTY_PROJECT_REFERENCE_CONTEXT);
    setLastFixDetails([]);
    setValidatorAppliedLog([]);
    setCompletedSheetIndices([]);
    setMinSheetCount(1);
    setSourceType('vectorized-image');
    setProjectName(name);
    setRawSvgSource(exportToSvg(packed, layers));
    setAiAudit(null);
    setFocusedIssueId(null);
    setFocusedErrorPanelId(null);
    setActiveSheetIndex(0);
    setViewportMode('2d');
    notify(`Vetor "${name}" carregado na chapa.`);
  };

  const handleImportPanels = (imported: CadPanel[], name: string, rawSvg?: string) => {
    pushHistory();
    const expanded =
      imported.length === 1 ? splitPanelIntoSeparateParts(imported[0]) : imported;
    const { panels: assembled, report } = autoReassemblePanels3D(
      expanded,
      material.thicknessMm,
      'auto'
    );
    const packed = packPanelsIntoSheets(assembled, sheetConfig);
    setPanels(packed);
    setShowObjectsPanel(true);
    setTextElements([]);
    setArtworkElements([]);
    setPatternConfig(DEFAULT_PATTERN_CONFIG);
    setSelectedTextId(null);
    setSelectedArtworkId(null);
    setSelectedPanelId(packed[0]?.id ?? null);
    setSelectedPanelIds(packed[0] ? [packed[0].id] : []);
    setProjectReferenceContext(EMPTY_PROJECT_REFERENCE_CONTEXT);
    setLastFixDetails([]);
    setValidatorAppliedLog([]);
    setCompletedSheetIndices([]);
    setMinSheetCount(1);
    setSourceType('imported-cad');
    setProjectName(name);
    setRawSvgSource(rawSvg ?? exportToSvg(packed, layers));
    setReassemblySummary(report.summary);
    setAiAudit(null);
    setFocusedIssueId(null);
    setFocusedErrorPanelId(null);
    setActiveSheetIndex(0);
    const total = getTotalSheetCount(packed, [], []);
    notify(`Projeto "${name}" importado (${packed.length} peça(s) em ${total} chapa(s)) — ${report.summary}`);
  };

  const handleImportUniversalResult = (
    res: UniversalImportResult,
    targetViewport: '2d' | '3d' | 'split' = 'split'
  ) => {
    pushHistory();
    const targetSheet = res.sheetConfig ?? sheetConfig;
    if (res.sheetConfig) setSheetConfig(res.sheetConfig);
    const effectiveThickness = res.material?.thicknessMm ?? res.detectedThicknessMm ?? material.thicknessMm;
    if (res.material) {
      setMaterial(res.material);
    } else if (res.detectedThicknessMm && Math.abs(res.detectedThicknessMm - material.thicknessMm) >= 0.3) {
      const matchedPreset = materials.find(
        (m) => m.category === material.category && Math.abs(m.thicknessMm - res.detectedThicknessMm!) < 0.25
      );
      if (matchedPreset) setMaterial(matchedPreset);
    }
    if (res.machine) setMachine(res.machine);
    if (res.layers && res.layers.length > 0) {
      setLaserPresetMode('manual');
      setLayers(res.layers);
    }
    // Always replace (never merge/leak) old project texts, artworks, patterns, and reference context
    setPatternConfig(res.patternConfig ?? DEFAULT_PATTERN_CONFIG);
    setTextElements(res.textElements ?? []);
    setArtworkElements(res.artworkElements ?? []);
    setSelectedTextId(null);
    setSelectedArtworkId(null);
    setProjectReferenceContext(EMPTY_PROJECT_REFERENCE_CONTEXT);
    setCompletedSheetIndices([]);
    setMinSheetCount(1);
    if (res.boxSpec) {
      setBoxSpec(res.boxSpec);
      setSourceType('parametric-box');
    } else {
      setSourceType('imported-cad');
    }

    const basePanels =
      !res.preserveExisting3D && res.panels.length === 1
        ? splitPanelIntoSeparateParts(res.panels[0])
        : res.panels;

    let assembledPanels = basePanels;
    let summaryText = res.summary;
    if (!res.preserveExisting3D) {
      const auto = autoReassemblePanels3D(basePanels, effectiveThickness, 'auto');
      assembledPanels = auto.panels;
      summaryText = auto.report.summary;
    }

    const nextPanels = res.preserveExisting3D
      ? assembledPanels
      : packPanelsIntoSheets(assembledPanels, targetSheet);

    setPanels(nextPanels);
    setShowObjectsPanel(true);
    setSelectedPanelId(nextPanels[0]?.id ?? null);
    setSelectedPanelIds(nextPanels[0] ? [nextPanels[0].id] : []);
    setLastFixDetails([]);
    setValidatorAppliedLog([]);
    setProjectName(res.name);
    setRawSvgSource(res.rawSvg ?? exportToSvg(nextPanels, res.layers ?? layers));
    setReassemblySummary(summaryText);
    setAiAudit(null);
    setFocusedIssueId(null);
    setFocusedErrorPanelId(null);
    setActiveSheetIndex(0);
    setViewportMode(targetViewport);
    notify(`${res.formatLabel}: ${res.name} (${nextPanels.length} peça(s)) · ${summaryText}`);
    void logUserActivity({
      category: 'project',
      action: `project.import_${res.formatId}`,
      summary: `Projeto externo "${res.name}" (${res.formatLabel}) importado com ${nextPanels.length} peça(s)`,
      instanceId,
    });
  };

  const handleCommitExternalImport = (payload: ExternalImportCommitPayload) => {
    pushHistory();
    const {
      result,
      panels: importedPanels,
      projectName: nextName,
      reassemblyReport,
      applyDetectedThicknessMm,
      autoNest2D,
      targetViewport,
      referenceContext,
      appliedCamParams,
    } = payload;
    const targetSheet = result.sheetConfig ?? sheetConfig;
    if (result.sheetConfig) setSheetConfig(result.sheetConfig);

    let nextMat: MaterialPreset = result.material ?? material;
    if (!result.material && applyDetectedThicknessMm) {
      const matchingPreset = materials.find(
        (m) =>
          m.category === material.category &&
          Math.abs(m.thicknessMm - applyDetectedThicknessMm) < 0.04
      );
      if (matchingPreset) {
        nextMat = matchingPreset;
      } else {
        nextMat = {
          ...material,
          thicknessMm: Number(applyDetectedThicknessMm.toFixed(2)),
          name: `${material.name.replace(/\s*\d+(\.\d+)?\s*mm/i, '')} ${applyDetectedThicknessMm.toFixed(2)}mm`,
        };
      }
    }

    if (appliedCamParams) {
      nextMat = {
        ...nextMat,
        kerfMm:
          typeof appliedCamParams.kerfMm === 'number' && appliedCamParams.kerfMm > 0
            ? Number(Math.max(0.05, Math.min(0.5, appliedCamParams.kerfMm)).toFixed(3))
            : nextMat.kerfMm,
        cutSpeedMmMin:
          typeof appliedCamParams.cutSpeedMmMin === 'number' && appliedCamParams.cutSpeedMmMin > 0
            ? Math.round(Math.max(60, Math.min(6000, appliedCamParams.cutSpeedMmMin)))
            : nextMat.cutSpeedMmMin,
        cutPowerPct:
          typeof appliedCamParams.cutPowerPct === 'number' && appliedCamParams.cutPowerPct > 0
            ? Math.round(Math.max(10, Math.min(100, appliedCamParams.cutPowerPct)))
            : nextMat.cutPowerPct,
        cutPasses:
          typeof appliedCamParams.cutPasses === 'number' && appliedCamParams.cutPasses > 0
            ? Math.round(Math.max(1, Math.min(10, appliedCamParams.cutPasses)))
            : nextMat.cutPasses,
      };
    }

    if (result.material || applyDetectedThicknessMm || appliedCamParams) {
      setMaterial(nextMat);
    }
    if (result.machine) setMachine(result.machine);

    const baseLayers = result.layers && result.layers.length > 0 ? result.layers : layers;
    if (appliedCamParams) {
      setLaserPresetMode('manual');
      setLayers(
        baseLayers.map((l) =>
          l.role === 'cut'
            ? {
                ...l,
                kerfOffsetMm: nextMat.kerfMm,
                speedMmMin: nextMat.cutSpeedMmMin,
                powerPct: nextMat.cutPowerPct,
                passes: nextMat.cutPasses,
              }
            : l
        )
      );
    } else if (result.layers && result.layers.length > 0) {
      setLaserPresetMode('manual');
      setLayers(result.layers);
    }

    // Always replace (never merge/leak) old project texts, artworks, patterns, and reference context
    setPatternConfig(result.patternConfig ?? DEFAULT_PATTERN_CONFIG);
    setTextElements(result.textElements ?? []);
    setArtworkElements(result.artworkElements ?? []);
    setSelectedTextId(null);
    setSelectedArtworkId(null);
    setCompletedSheetIndices([]);
    setMinSheetCount(1);
    if (result.boxSpec) {
      setBoxSpec(result.boxSpec);
      setSourceType('parametric-box');
    } else {
      setSourceType('imported-cad');
    }

    setProjectReferenceContext(referenceContext ?? EMPTY_PROJECT_REFERENCE_CONTEXT);

    const expandedImported =
      !result.preserveExisting3D && importedPanels.length === 1
        ? splitPanelIntoSeparateParts(importedPanels[0])
        : importedPanels;

    const finalPanels = autoNest2D
      ? packPanelsIntoSheets(expandedImported, targetSheet)
      : expandedImported;

    setPanels(finalPanels);
    setShowObjectsPanel(true);
    setSelectedPanelId(finalPanels[0]?.id ?? null);
    setSelectedPanelIds(finalPanels[0] ? [finalPanels[0].id] : []);
    setLastFixDetails([]);
    setValidatorAppliedLog([]);
    setProjectName(nextName);
    setRawSvgSource(result.rawSvg ?? exportToSvg(finalPanels, result.layers ?? layers));
    setReassemblySummary(reassemblyReport.summary);
    setAiAudit(null);
    setFocusedIssueId(null);
    setFocusedErrorPanelId(null);
    setActiveSheetIndex(0);
    setViewportMode(targetViewport);
    notify(`${result.formatLabel} importado: ${finalPanels.length} peça(s) · ${reassemblyReport.summary}`);
    void logUserActivity({
      category: 'project',
      action: `project.import_${result.formatId}`,
      summary: `Projeto "${nextName}" (${result.formatLabel}) importado e remontado (${reassemblyReport.modeUsed})`,
      instanceId,
    });
  };

  const handleUpdatePanel3D = (panelId: string, transform3D: PanelTransform3D) => {
    pushHistory();
    setPanels((prev) =>
      prev.map((p) => (p.id === panelId ? { ...p, transform3D } : p))
    );
  };

  const handleAutoReassemble3D = (mode: ReassemblyMode) => {
    pushHistory();
    const { panels: assembled, report } = autoReassemblePanels3D(
      panels,
      material.thicknessMm,
      mode
    );
    setPanels(assembled);
    setReassemblySummary(report.summary);
    notify(report.summary);
  };

  const handleImportLacProject = (res: LacImportResult) => {
    pushHistory();
    const targetSheet = res.sheetConfig ?? sheetConfig;
    if (res.sheetConfig) setSheetConfig(res.sheetConfig);
    if (res.material) setMaterial(res.material);
    if (res.machine) setMachine(res.machine);
    if (res.layers && res.layers.length > 0) {
      setLaserPresetMode('manual');
      setLayers(res.layers);
    }
    setPatternConfig(res.patternConfig ?? DEFAULT_PATTERN_CONFIG);
    setTextElements(res.textElements ?? []);
    setArtworkElements(res.artworkElements ?? []);
    setSelectedTextId(null);
    setSelectedArtworkId(null);
    setProjectReferenceContext(EMPTY_PROJECT_REFERENCE_CONTEXT);
    setCompletedSheetIndices([]);
    setMinSheetCount(1);
    if (res.boxSpec) {
      setBoxSpec(res.boxSpec);
      setSourceType('parametric-box');
    } else {
      setSourceType('imported-cad');
    }

    const nextPanels =
      res.sourceFormat === 'cutandgrave-lac'
        ? res.panels
        : packPanelsIntoSheets(
            res.panels.length === 1 ? splitPanelIntoSeparateParts(res.panels[0]) : res.panels,
            targetSheet
          );

    setPanels(nextPanels);
    setShowObjectsPanel(true);
    setSelectedPanelId(nextPanels[0]?.id ?? null);
    setSelectedPanelIds(nextPanels[0] ? [nextPanels[0].id] : []);
    setLastFixDetails([]);
    setValidatorAppliedLog([]);
    setProjectName(res.name);
    setRawSvgSource(res.rawSvg ?? exportToSvg(nextPanels, res.layers ?? layers));
    setAiAudit(null);
    setFocusedIssueId(null);
    setFocusedErrorPanelId(null);
    setActiveSheetIndex(0);
    setViewportMode('2d');
    notify(res.summary);
    void logUserActivity({
      category: 'project',
      action: 'project.import_lac',
      summary: `Arquivo .LAC "${res.name}" importado (${nextPanels.length} peça(s))`,
      instanceId,
    });
  };

  const handleCreateStandalonePatternPanel = (
    preset: StandalonePanelPreset,
    widthMm: number,
    heightMm: number,
    suggestedPatternId?: string
  ) => {
    const newPanel = createStandalonePatternPanel(preset, widthMm, heightMm);
    const chosenPatternId = suggestedPatternId ?? patternConfig.patternId;
    const patDef = PATTERN_CATALOG.find((p) => p.id === chosenPatternId);
    setSourceType('imported-cad');
    setProjectName(newPanel.label);
    setRawSvgSource(undefined);
    setPanels([newPanel]);
    setSelectedPanelId(newPanel.id);
    setActiveSheetIndex(0);
    setPatternConfig((prev) => ({
      ...prev,
      enabled: true,
      patternId: chosenPatternId,
      targetPanelIds: [newPanel.id],
      role: patDef?.styleKind === 'lines' ? 'cut' : prev.role,
      marginMm: Math.min(prev.marginMm, 10),
    }));
    setViewportMode('2d');
    notify(`Peça livre "${newPanel.label}" criada com padrão "${patDef?.name ?? chosenPatternId}".`);
    void logUserActivity({
      category: 'pattern',
      action: 'pattern.create_standalone',
      summary: `Peça livre "${newPanel.label}" criada com padrão ${patDef?.name ?? chosenPatternId}`,
      instanceId,
    });
  };

  const handleBatchCatalogReviewed = (reports: BatchReviewedItemReport[]) => {
    let latestLocal = localProjects;
    let added = 0;
    for (const r of reports) {
      if (r.status === 'erro' || !r.correctedSvgContent) continue;
      const snap: SavedLaserProject = {
        id: `rev-drive-${r.driveFileId.slice(0, 16)}`,
        name: r.fileName.replace(/\.(svg|dxf|lasercraft\.json|json)$/i, ''),
        sourceType: 'imported-cad',
        updatedAt: new Date().toISOString(),
        storage: 'local',
        materialId: material.id,
        materialName: material.name,
        thicknessMm: material.thicknessMm,
        kerfMm: material.kerfMm,
        layers,
        sheetConfig,
        sheetCount: Math.max(1, r.sheetCount),
        svgSource: r.correctedSvgContent,
        catalogStatus: 'reviewed',
        category: 'Decoração & Luminárias',
        tags: ['Drive Lote', r.status === 'corrigido' ? 'Corrigido Auto' : 'Aprovado'],
        reviewNotes: r.summary,
      };
      latestLocal = saveLocalProject(snap);
      added++;
    }
    if (added > 0) {
      setLocalProjects(latestLocal);
    }
  };

  const handleResumeFromCutLog = (log: CutErrorLogEntry, rewindLines: number) => {
    if (!log.gcodeLines || log.gcodeLines.length === 0) {
      notify('Este registro antigo não possui o G-Code completo salvo — gere o corte novamente.');
      return;
    }
    if (!effectiveMachineState.connected) {
      notify('Conecte a máquina laser (USB ou GRBL Virtual) antes de continuar o corte.');
      return;
    }
    if (effectiveMachineState.status === 'Alarm') {
      notify('A máquina está em ALARME — clique em "Destravar Alarme ($X)" antes de continuar o corte.');
      return;
    }
    const plan = buildResumeGCodeProgram({
      originalLines: log.gcodeLines,
      stoppedLineIndex: log.stoppedLineIndex,
      rewindLines,
      machine,
      sheetHeightMm: sheetConfig.heightMm,
    });
    if (plan.resumedCommandCount === 0) {
      notify('Não há comandos restantes após essa linha.');
      return;
    }
    setCutErrorLogs((prev) => markCutErrorLogResumed(prev, log.id));
    setFocusedCutStopMarker(null);
    notify(
      `Retomando "${log.projectName}" a partir da linha L${plan.resumeSourceLineNumber}${
        plan.actualRewindCommands > 0 ? ` (voltou ${plan.actualRewindCommands} linha(s) atrás)` : ''
      } com posicionamento seguro (M5 → G0).`
    );
    handleRequestStartCut(plan.lines, {
      batchCopies: 1,
      bypassPreCutGate: true,
      customProjectLabel: `${log.projectName} [Retomada L${plan.resumeSourceLineNumber}]`,
    });
  };

  const handleExportCutErrorLogs = () => {
    if (cutErrorLogs.length === 0) {
      notify('Nenhum log de erro de corte gravado.');
      return;
    }
    const text = formatCutErrorLogsAsText(cutErrorLogs);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `logs-erros-corte-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Logs de erros de corte exportados (.txt).');
  };

  const handleAutoFix = () => {
    try {
      const { panels: fixed, fixedCount, fixDetails, resolvedCount, remainingCount } = autoFixPanels(
        panels,
        machine,
        sheetConfig,
        material
      );
      if (fixedCount > 0 || resolvedCount > 0) {
        pushHistory();
        setPanels(fixed);
        const totalBefore = resolvedCount + remainingCount;
        const summaryLine =
          totalBefore > 0
            ? `${resolvedCount} de ${totalBefore} problema(s) resolvido(s)`
            : `${fixedCount} ajuste(s) geométrico(s) aplicado(s)`;
        setLastFixDetails(
          fixDetails.length > 0 ? [summaryLine, ...fixDetails] : [summaryLine]
        );
        setFocusedIssueId(null);
        setFocusedErrorPanelId(null);
        notify(
          remainingCount === 0
            ? `Auto-Corrigir: ${summaryLine}! Tudo pronto para o corte.`
            : `Auto-Corrigir: ${summaryLine} · ${remainingCount} pendente(s) para revisão.`
        );
        void logUserActivity({
          category: 'validator',
          action: 'validator.auto_fix',
          summary: `Auto-correção resolveu ${resolvedCount} problema(s) (${fixedCount} ajuste(s)) em "${projectName}"`,
          details: fixDetails.join('; '),
          instanceId,
        });
      } else {
        notify(
          'Os alertas restantes exigem ajuste manual (ou você pode liberar o corte manualmente na aba Máquina/Validador).'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha inesperada na correção automática.';
      notify(`Erro ao auto-corrigir: ${msg} — você pode corrigir manualmente ou liberar o corte mesmo assim.`);
    }
  };

  const handleFixSingleIssue = (issue: ValidationIssue) => {
    try {
      const { panels: fixed, fixedCount, fixDetails, resolvedCount, remainingCount } =
        autoFixSingleIssue(panels, issue, machine, sheetConfig, material);
      if (fixedCount > 0 || resolvedCount > 0) {
        pushHistory();
        setPanels(fixed);
        setLastFixDetails(
          fixDetails.length > 0
            ? fixDetails
            : [`"${issue.title}" corrigido (${remainingCount} pendente(s)).`]
        );
        if (focusedIssueId === issue.id) {
          setFocusedIssueId(null);
          setFocusedErrorPanelId(null);
        }
        notify(
          fixDetails[0] ?? `Correção aplicada (${resolvedCount} resolvido(s), ${remainingCount} pendente(s)).`
        );
      } else {
        notify('Este alerta não pôde ser corrigido automaticamente. Tente ajustar manualmente no 2D.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao corrigir este item.';
      notify(`Erro ao corrigir alerta: ${msg}`);
    }
  };

  const handleApplyDetectedThickness = (thicknessMm: number) => {
    const safeT = Math.max(0.5, Math.min(25, Number(thicknessMm.toFixed(2))));
    const exactPreset = materials.find(
      (m) => m.category === material.category && Math.abs(m.thicknessMm - safeT) < 0.08
    );
    const nextMat: MaterialPreset = exactPreset
      ? exactPreset
      : {
          ...material,
          thicknessMm: safeT,
          name: `${material.name.replace(/\s*\d+([.,]\d+)?\s*mm/i, '').trim()} ${safeT.toFixed(1)}mm`,
        };
    setMaterial(nextMat);
    setLastFixDetails([`Espessura do material ajustada para ${safeT.toFixed(2)} mm (${nextMat.name}).`]);
    notify(`Material ajustado para ${safeT.toFixed(2)} mm (${nextMat.name}).`);
  };

  const handleLassoWeld = (lassoPolygonMm: Point2D[]) => {
    const res = weldOpenVectorsInLasso(panels, activeSheetIndex, lassoPolygonMm);
    if (res.weldedConnections > 0) {
      pushHistory();
      setPanels(res.panels);
      setLastFixDetails([res.summary]);
      void logUserActivity({
        category: 'validator',
        action: 'validator.lasso_weld',
        summary: `Laço manual uniu ${res.weldedConnections} vetor(es) aberto(s) em "${projectName}"`,
        instanceId,
      });
    }
    notify(res.summary);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) {
      notify('Nada para desfazer.');
      return;
    }
    const previous = undoStack[undoStack.length - 1];
    const current = captureWorkspaceSnapshot();
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-39), current]);
    restoreWorkspaceSnapshot(previous);
    notify('Alteração desfeita.');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) {
      notify('Nada para refazer.');
      return;
    }
    const next = redoStack[redoStack.length - 1];
    const current = captureWorkspaceSnapshot();
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-39), current]);
    restoreWorkspaceSnapshot(next);
    notify('Alteração refeita.');
  };

  const handleStartNextBatchCopy = () => {
    const batch = batchCutStateRef.current;
    if (!batch || !batch.awaitingNextCopy) return;
    handleRequestStartCut(batch.lines, { resumeBatch: true });
  };

  const handleCancelBatchQueue = () => {
    setBatchCutState(null);
    notify('Fila de corte em lote encerrada.');
  };

  const handleCopySelected = () => {
    const payload = buildClipboardPayload({
      mode: 'copy',
      sourceSheetIndex: activeSheetIndex,
      allPanels: panels,
      allTexts: textElements,
      allArtworks: artworkElements,
      selectedPanelIds: activeSelectedIds,
      selectedTextId,
      selectedArtworkId,
    });
    if (!payload) {
      notify('Selecione uma ou mais peças, textos ou artes para copiar (Ctrl+C).');
      return;
    }
    setCadClipboard(payload);
    const totalCount = payload.panels.length + (payload.panels.length === 0 ? payload.texts.length + payload.artworks.length : 0);
    notify(
      `${totalCount} item(ns) copiado(s)! Use Ctrl+V (ou "Colar") nesta ou em outra chapa.`
    );
  };

  const handleCutSelected = () => {
    const payload = buildClipboardPayload({
      mode: 'cut',
      sourceSheetIndex: activeSheetIndex,
      allPanels: panels,
      allTexts: textElements,
      allArtworks: artworkElements,
      selectedPanelIds: activeSelectedIds,
      selectedTextId,
      selectedArtworkId,
    });
    if (!payload) {
      notify('Selecione uma ou mais peças, textos ou artes para recortar (Ctrl+X).');
      return;
    }
    pushHistory();
    if (payload.panels.length > 0) {
      const cutPanelIds = new Set(payload.panels.map((p) => p.id));
      const cutTextIds = new Set(payload.texts.map((t) => t.id));
      const cutArtIds = new Set(payload.artworks.map((a) => a.id));
      setPanels((prev) => prev.filter((p) => !cutPanelIds.has(p.id)));
      if (cutTextIds.size > 0) setTextElements((prev) => prev.filter((t) => !cutTextIds.has(t.id)));
      if (cutArtIds.size > 0) setArtworkElements((prev) => prev.filter((a) => !cutArtIds.has(a.id)));
      setSelectedPanelId(null);
      setSelectedPanelIds([]);
    } else if (payload.texts.length > 0) {
      const cutTextIds = new Set(payload.texts.map((t) => t.id));
      setTextElements((prev) => prev.filter((t) => !cutTextIds.has(t.id)));
      setSelectedTextId(null);
    } else if (payload.artworks.length > 0) {
      const cutArtIds = new Set(payload.artworks.map((a) => a.id));
      setArtworkElements((prev) => prev.filter((a) => !cutArtIds.has(a.id)));
      setSelectedArtworkId(null);
    }
    setCadClipboard(payload);
    const totalCount = payload.panels.length + (payload.panels.length === 0 ? payload.texts.length + payload.artworks.length : 0);
    notify(
      `${totalCount} item(ns) recortado(s)! Selecione a chapa de destino e pressione Ctrl+V (ou clique em "Colar aqui").`
    );
  };

  const handlePasteClipboard = () => {
    if (!cadClipboard) {
      notify('Área de transferência vazia — selecione uma peça e pressione Ctrl+C ou Ctrl+X primeiro.');
      return;
    }
    const { newPanels, newTexts, newArtworks, nextPasteCount } = materializeClipboardPaste({
      clipboard: cadClipboard,
      targetSheetIndex: activeSheetIndex,
      sheetConfig,
    });
    if (newPanels.length === 0 && newTexts.length === 0 && newArtworks.length === 0) return;

    pushHistory();
    if (newPanels.length > 0) {
      setPanels((prev) => [...prev, ...newPanels]);
      setSelectedPanelId(newPanels[0].id);
      setSelectedPanelIds(newPanels.map((p) => p.id));
      setSelectedTextId(null);
      setSelectedArtworkId(null);
    }
    if (newTexts.length > 0) {
      setTextElements((prev) => [...prev, ...newTexts]);
      if (newPanels.length === 0) {
        setSelectedTextId(newTexts[0].id);
        setSelectedPanelId(null);
        setSelectedPanelIds([]);
      }
    }
    if (newArtworks.length > 0) {
      setArtworkElements((prev) => [...prev, ...newArtworks]);
      if (newPanels.length === 0) {
        setSelectedArtworkId(newArtworks[0].id);
        setSelectedPanelId(null);
        setSelectedPanelIds([]);
      }
    }

    // After first paste of a 'cut' operation, promote clipboard to 'copy' mode so additional Ctrl+V pastes cleanly!
    setCadClipboard((prev) =>
      prev
        ? {
            ...prev,
            mode: 'copy',
            sourceSheetIndex: prev.mode === 'cut' ? activeSheetIndex : prev.sourceSheetIndex,
            pasteCount: prev.mode === 'cut' ? 1 : nextPasteCount,
          }
        : null
    );
    const pastedCount = newPanels.length || newTexts.length || newArtworks.length;
    notify(`${pastedCount} item(ns) colado(s) na Chapa ${activeSheetIndex + 1} (Ctrl+Z para desfazer).`);
  };

  const handleSelectAllOnActiveSheet = () => {
    const sheetPanelIds = panels
      .filter((p) => !p.hidden && (p.sheetIndex ?? 0) === activeSheetIndex)
      .map((p) => p.id);
    if (sheetPanelIds.length === 0) {
      notify(`Nenhuma peça visível na Chapa ${activeSheetIndex + 1}.`);
      return;
    }
    setSelectedPanelIds(sheetPanelIds);
    setSelectedPanelId(sheetPanelIds[0]);
    setSelectedTextId(null);
    setSelectedArtworkId(null);
    notify(`${sheetPanelIds.length} peça(s) selecionada(s) na Chapa ${activeSheetIndex + 1}.`);
  };

  const handleSendSelectedToSheet = (targetSheetIdx: number, mode: 'move' | 'copy') => {
    const payload = buildClipboardPayload({
      mode: mode === 'move' ? 'cut' : 'copy',
      sourceSheetIndex: activeSheetIndex,
      allPanels: panels,
      allTexts: textElements,
      allArtworks: artworkElements,
      selectedPanelIds: activeSelectedIds,
      selectedTextId,
      selectedArtworkId,
    });
    if (!payload) {
      notify('Selecione uma ou mais peças para enviar para outra chapa.');
      return;
    }
    if (targetSheetIdx >= sheetCount) {
      setMinSheetCount(targetSheetIdx + 1);
    }
    pushHistory();
    const { newPanels, newTexts, newArtworks } = materializeClipboardPaste({
      clipboard: payload,
      targetSheetIndex: targetSheetIdx,
      sheetConfig,
    });

    if (mode === 'move') {
      const movedPanelIds = new Set(payload.panels.map((p) => p.id));
      const movedTextIds = new Set(payload.texts.map((t) => t.id));
      const movedArtIds = new Set(payload.artworks.map((a) => a.id));
      setPanels((prev) => [...prev.filter((p) => !movedPanelIds.has(p.id)), ...newPanels]);
      setTextElements((prev) => [...prev.filter((t) => !movedTextIds.has(t.id)), ...newTexts]);
      setArtworkElements((prev) => [...prev.filter((a) => !movedArtIds.has(a.id)), ...newArtworks]);
    } else {
      setPanels((prev) => [...prev, ...newPanels]);
      if (newTexts.length > 0) setTextElements((prev) => [...prev, ...newTexts]);
      if (newArtworks.length > 0) setArtworkElements((prev) => [...prev, ...newArtworks]);
    }

    setActiveSheetIndex(targetSheetIdx);
    if (newPanels.length > 0) {
      setSelectedPanelId(newPanels[0].id);
      setSelectedPanelIds(newPanels.map((p) => p.id));
    } else if (newTexts.length > 0) {
      setSelectedTextId(newTexts[0].id);
    } else if (newArtworks.length > 0) {
      setSelectedArtworkId(newArtworks[0].id);
    }
    const count = newPanels.length || newTexts.length || newArtworks.length;
    notify(
      `${count} item(ns) ${mode === 'move' ? 'movido(s)' : 'copiado(s)'} para a Chapa ${targetSheetIdx + 1}.`
    );
  };

  const handleMultiplyBatch = (copiesCount: number, scope: 'all-project' | 'active-sheet') => {
    const safeCopies = Math.max(2, Math.min(50, Math.round(copiesCount)));
    const result = multiplyPanelsForBatch({
      sourcePanels: panels,
      sourceTexts: textElements,
      sourceArtworks: artworkElements,
      copiesCount: safeCopies,
      scope,
      activeSheetIndex,
      sheetConfig,
    });
    if (result.addedCopies === 0) {
      notify('Nenhuma peça disponível para multiplicar em lote.');
      return;
    }
    pushHistory();
    setPanels(result.panels);
    setTextElements(result.texts);
    setArtworkElements(result.artworks);
    setMinSheetCount((prev) => Math.max(prev, result.sheetCount));
    setSelectedPanelId(null);
    setSelectedPanelIds([]);
    notify(
      `Lote ×${safeCopies} gerado: ${result.panels.length} peça(s) organizadas em ${result.sheetCount} chapa(s) (${result.utilizationPct}% aproveitamento). Pressione Ctrl+Z para desfazer.`
    );
  };

  const handleDuplicateSelected = () => {
    if (selectedTextId) {
      handleDuplicateText(selectedTextId);
      notify('Texto duplicado na chapa.');
      return;
    }
    if (activeSelectedIds.length > 0) {
      const payload = buildClipboardPayload({
        mode: 'copy',
        sourceSheetIndex: activeSheetIndex,
        allPanels: panels,
        allTexts: textElements,
        allArtworks: artworkElements,
        selectedPanelIds: activeSelectedIds,
        selectedTextId: null,
        selectedArtworkId: null,
      });
      if (!payload) return;
      const { newPanels, newTexts, newArtworks } = materializeClipboardPaste({
        clipboard: payload,
        targetSheetIndex: activeSheetIndex,
        sheetConfig,
      });
      pushHistory();
      setPanels((prev) => [...prev, ...newPanels]);
      if (newTexts.length > 0) setTextElements((prev) => [...prev, ...newTexts]);
      if (newArtworks.length > 0) setArtworkElements((prev) => [...prev, ...newArtworks]);
      setSelectedPanelId(newPanels[0]?.id ?? null);
      setSelectedPanelIds(newPanels.map((p) => p.id));
      notify(
        newPanels.length === 1
          ? `Peça "${payload.panels[0].label}" duplicada na chapa.`
          : `${newPanels.length} peças duplicadas na chapa.`
      );
      return;
    }
    notify('Selecione uma peça ou texto no Canvas 2D para duplicar.');
  };

  const handleDeleteSelected = () => {
    if (selectedTextId) {
      handleDeleteText(selectedTextId);
      notify('Texto removido.');
      return;
    }
    if (selectedArtworkId) {
      handleDeleteArtwork(selectedArtworkId);
      notify('Arte removida.');
      return;
    }
    if (activeSelectedIds.length > 0) {
      const removeSet = new Set(activeSelectedIds);
      if (panels.length - removeSet.size < 1 && (!cadClipboard || cadClipboard.panels.length === 0)) {
        notify('Não é possível remover a última peça do projeto (use Recortar Ctrl+X para mover para outra chapa).');
        return;
      }
      pushHistory();
      setPanels((prev) => prev.filter((p) => !removeSet.has(p.id)));
      setSelectedPanelId(null);
      setSelectedPanelIds([]);
      notify(
        removeSet.size === 1
          ? 'Peça removida (pressione Ctrl+Z para desfazer).'
          : `${removeSet.size} peças removidas (pressione Ctrl+Z para desfazer).`
      );
      return;
    }
    notify('Selecione um elemento para excluir.');
  };

  const handleUpdateShortcutMap = (next: ShortcutMap) => {
    setShortcutMap(next);
    saveShortcutMap(next);
  };

  const executeShortcutAction = (actionId: ShortcutActionId) => {
    switch (actionId) {
      case 'undo':
        handleUndo();
        break;
      case 'redo':
        handleRedo();
        break;
      case 'copySelected':
        handleCopySelected();
        break;
      case 'cutSelected':
        handleCutSelected();
        break;
      case 'pasteClipboard':
        handlePasteClipboard();
        break;
      case 'selectAllSheet':
        handleSelectAllOnActiveSheet();
        break;
      case 'duplicate':
        handleDuplicateSelected();
        break;
      case 'deleteSelected':
        handleDeleteSelected();
        break;
      case 'autoFix':
        handleAutoFix();
        break;
      case 'repackSheets':
        handleRepackSheets();
        break;
      case 'zoomIn':
        if (viewportMode === '2d' || viewportMode === 'split') canvas2DRef.current?.zoomIn();
        if (viewportMode === '3d' || viewportMode === 'split') viewport3DRef.current?.zoomIn();
        if (viewportMode === 'gcode') gcodeSimRef.current?.zoomIn();
        break;
      case 'zoomOut':
        if (viewportMode === '2d' || viewportMode === 'split') canvas2DRef.current?.zoomOut();
        if (viewportMode === '3d' || viewportMode === 'split') viewport3DRef.current?.zoomOut();
        if (viewportMode === 'gcode') gcodeSimRef.current?.zoomOut();
        break;
      case 'zoomFit':
        if (viewportMode === '2d' || viewportMode === 'split') canvas2DRef.current?.fitToContent();
        if (viewportMode === '3d' || viewportMode === 'split') viewport3DRef.current?.resetView();
        if (viewportMode === 'gcode') gcodeSimRef.current?.resetZoom();
        break;
      case 'view2d':
        setViewportMode('2d');
        break;
      case 'view3d':
        setViewportMode('3d');
        break;
      case 'viewGcode':
        setViewportMode('gcode');
        break;
      case 'viewSplit':
        setViewportMode('split');
        break;
      case 'toggleLayers':
        setShowLayersBar((v) => !v);
        break;
      case 'toolEdit':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.setToolMode('edit'), 20);
        break;
      case 'toolPan':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.setToolMode('pan'), 20);
        break;
      case 'toolMeasure':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.setToolMode('measure'), 20);
        break;
      case 'toolLasso':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.activateLassoMode(), 20);
        break;
      case 'toolRect':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.setToolMode('rect'), 20);
        break;
      case 'toolEllipse':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.setToolMode('ellipse'), 20);
        break;
      case 'toolArc3pt':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.setToolMode('arc-3pt'), 20);
        break;
      case 'toolArcCenter':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.setToolMode('arc-center'), 20);
        break;
      case 'toolPen':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.setToolMode('pen'), 20);
        break;
      case 'toolPencil':
        if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
        window.setTimeout(() => canvas2DRef.current?.setToolMode('pencil'), 20);
        break;
      case 'groupSelected':
        handleGroupSelected();
        break;
      case 'ungroupSelected':
        handleUngroupSelected();
        break;
      case 'addText':
        setActiveTab('studio');
        handleAddText();
        break;
      case 'openQrCode':
        setQrModalOpen(true);
        break;
      case 'openCalibration':
        setCalibrationModalOpen(true);
        break;
      case 'openProjectInfo':
        handleOpenProjectInfoModal();
        break;
      case 'toggleLid3d':
        if (viewportMode === '2d' || viewportMode === 'gcode') {
          setViewportMode('split');
          window.setTimeout(() => viewport3DRef.current?.toggleLidOpen(), 80);
        } else {
          viewport3DRef.current?.toggleLidOpen();
        }
        break;
      case 'toggleExplode3d':
        if (viewportMode === '2d' || viewportMode === 'gcode') {
          setViewportMode('split');
          window.setTimeout(() => viewport3DRef.current?.toggleExplode(), 80);
        } else {
          viewport3DRef.current?.toggleExplode();
        }
        break;
      case 'saveProject':
        handleSaveLocal();
        break;
      case 'openExport':
        setExportOpen(true);
        break;
      case 'openLibrary':
        setLibraryOpen(true);
        break;
      case 'openShortcuts':
        setShortcutsOpen(true);
        break;
    }
  };

  const shortcutDispatchRef = useRef<{
    execute: (id: ShortcutActionId) => void;
    shortcutMap: ShortcutMap;
    shortcutsOpen: boolean;
    anyModalOpen: boolean;
    closeModals: () => void;
    nudgeSelected: (dx: number, dy: number) => void;
  }>({
    execute: executeShortcutAction,
    shortcutMap,
    shortcutsOpen,
    anyModalOpen: false,
    closeModals: () => {},
    nudgeSelected: () => {},
  });

  shortcutDispatchRef.current = {
    execute: executeShortcutAction,
    shortcutMap,
    shortcutsOpen,
    anyModalOpen:
      shortcutsOpen ||
      exportOpen ||
      libraryOpen ||
      patternPickerOpen ||
      firstCutModalOpen ||
      accountOpen ||
      qrModalOpen ||
      calibrationModalOpen ||
      projectInfoOpen,
    closeModals: () => {
      if (shortcutsOpen) setShortcutsOpen(false);
      else if (qrModalOpen) setQrModalOpen(false);
      else if (calibrationModalOpen) setCalibrationModalOpen(false);
      else if (projectInfoOpen) setProjectInfoOpen(false);
      else if (patternPickerOpen) setPatternPickerOpen(false);
      else if (firstCutModalOpen) setFirstCutModalOpen(false);
      else if (quoteOpen) setQuoteOpen(false);
      else if (exportOpen) setExportOpen(false);
      else if (libraryOpen) setLibraryOpen(false);
      else if (accountOpen) setAccountOpen(false);
      else {
        setSelectedPanelId(null);
        setSelectedPanelIds([]);
        setSelectedTextId(null);
      }
    },
    nudgeSelected: (dx, dy) => {
      if (selectedTextId) {
        const txt = textElements.find((t) => t.id === selectedTextId);
        if (!txt) return;
        pushHistory();
        handleUpdateText(selectedTextId, {
          x: Number((txt.x + dx).toFixed(1)),
          y: Number((txt.y + dy).toFixed(1)),
        });
      } else if (selectedPanelId) {
        const pnl = panels.find((p) => p.id === selectedPanelId);
        if (!pnl) return;
        pushHistory();
        handleMovePanel(
          selectedPanelId,
          Number((pnl.nestedX + dx).toFixed(1)),
          Number((pnl.nestedY + dy).toFixed(1))
        );
      }
    },
  };

  // Global Keyboard Shortcuts & Precision Arrow Nudge Listener
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const ctx = shortcutDispatchRef.current;

      // While the ShortcutsModal is recording a new binding, let the modal capture keystrokes exclusively
      if (ctx.shortcutsOpen) {
        if (e.key === 'Escape') {
          ctx.closeModals();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (ctx.anyModalOpen) {
          e.preventDefault();
          ctx.closeModals();
        }
        return;
      }

      const editingText = isEditableTarget(e.target);

      // Precision arrow nudge (1 mm, or 5 mm with Shift) when a panel or text is selected
      if (
        !editingText &&
        !ctx.anyModalOpen &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        const step = e.shiftKey ? 5 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        e.preventDefault();
        ctx.nudgeSelected(dx, dy);
        return;
      }

      const matched = matchShortcutAction(e, ctx.shortcutMap);
      if (!matched) return;

      // Never hijack typing inside text fields, except Ctrl+S (save) and Ctrl+K (command panel)
      if (editingText && matched !== 'saveProject' && matched !== 'openShortcuts') {
        return;
      }

      e.preventDefault();
      ctx.execute(matched);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleOpenLassoAtIssue = (issue: ValidationIssue) => {
    setFocusedIssueId(issue.id);
    if (issue.sheetIndex !== undefined) setActiveSheetIndex(issue.sheetIndex);
    if (viewportMode === '3d' || viewportMode === 'gcode') setViewportMode('2d');
    window.setTimeout(() => {
      canvas2DRef.current?.activateLassoMode(issue.locationMm);
    }, 60);
    notify('Modo Laço ativado — contorne as pontas abertas no canvas para unir.');
  };

  const handleRunAiAudit = async () => {
    const pngBase64 = canvas2DRef.current?.capturePngBase64() ?? undefined;
    const parsedRefPhoto = parseDataUrl(projectReferenceContext.referencePhotoDataUrl);
    const resp = await fetch('/api/ai/validate-audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectSummary: {
          name: projectName,
          sourceType,
          sheetConfig,
          sheetCount,
          panelCount: effectivePanelsFull.length,
          panels: effectivePanelsFull.map((p) => ({
            label: p.label,
            widthMm: p.widthMm,
            heightMm: p.heightMm,
            sheetIndex: p.sheetIndex ?? 0,
            pathCount: p.paths.length,
          })),
          metrics: costMetrics,
          boxSpec: sourceType === 'parametric-box' ? boxSpec : undefined,
        },
        deterministicIssues: validationIssues,
        material,
        machine: {
          name: machine.name,
          bed: `${machine.bedWidthMm}x${machine.bedHeightMm}x${machine.zTravelMm}mm`,
          laserWatts: machine.laserPowerWatts,
          spotSizeMm: machine.spotSizeMm,
          focalLengthMm: machine.focalLengthMm,
        },
        canvasImageBase64: pngBase64,
        referenceContext: {
          description: projectReferenceContext.description,
          caliperThicknessMm: projectReferenceContext.caliperThicknessMm,
          targetWidthMm: projectReferenceContext.targetWidthMm,
          targetDepthMm: projectReferenceContext.targetDepthMm,
          targetHeightMm: projectReferenceContext.targetHeightMm,
          mechanicalNotes: projectReferenceContext.mechanicalNotes,
        },
        referencePhotoBase64: parsedRefPhoto?.base64,
        referencePhotoMimeType: parsedRefPhoto?.mimeType,
      }),
    });
    const rawText = await resp.text();
    let data: any = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = {};
    }
    if (resp.status === 429) {
      throw new Error(
        'Muitas requisições simultâneas no servidor (limite temporário). Aguarde 10 segundos e clique em tentar novamente.'
      );
    }
    if (!resp.ok) {
      throw new Error(data.error || 'Erro ao executar auditoria IA.');
    }
    setAiAudit(data);
    notify('Auditoria híbrida IA concluída.');
    void logUserActivity({
      category: 'validator',
      action: 'validator.ai_audit',
      summary: `Auditoria IA executada em "${projectName}"`,
      instanceId,
    });
  };

  const handleApplyAuditProposals = (proposals: AiChangeProposal[]): string[] => {
    const selected = proposals.filter((p) => p.selected);
    if (selected.length === 0) return [];

    pushHistory();
    let workingPanels = panels;
    let nextMat: MaterialPreset = { ...material };
    let panelsChanged = false;
    let matChanged = false;
    const appliedLog: string[] = [];

    // 1. Deterministic geometric auto-fix
    if (selected.some((p) => p.category === 'geometry_fix' && p.payload?.runAutoFix)) {
      const { panels: fixed, fixedCount, fixDetails } = autoFixPanels(
        workingPanels,
        machine,
        sheetConfig,
        nextMat
      );
      if (fixedCount > 0) {
        workingPanels = fixed;
        panelsChanged = true;
        setLastFixDetails(fixDetails);
        appliedLog.push(
          fixDetails.length > 0
            ? `Motor CAD corrigiu: ${fixDetails.join(' · ')}`
            : `Motor CAD corrigiu ${fixedCount} falha(s) geométrica(s).`
        );
      }
    }

    // 2. Layer reclassifications
    const layerProps = selected.filter((p) => p.category === 'layers');
    if (layerProps.length > 0) {
      const res = applySelectedImportProposals(workingPanels, layerProps, nextMat.thicknessMm);
      workingPanels = res.panels;
      panelsChanged = true;
      appliedLog.push(...res.appliedLog);
    }

    // 3. Caliper thickness & safe positive slot fit (never shrinks holes below caliper + clearance)
    for (const prop of selected) {
      if (prop.category === 'thickness_fit' && prop.payload?.caliperThicknessMm) {
        const caliperMm = prop.payload.caliperThicknessMm;
        const clearanceMm = prop.payload.extraClearanceMm ?? 0.08;
        const { panels: fitted, adjustedSlotCount, targetSlotMm } = adjustSlotsForCaliperThickness(
          workingPanels,
          nextMat.thicknessMm,
          caliperMm,
          clearanceMm
        );
        workingPanels = fitted;
        panelsChanged = true;
        nextMat = {
          ...nextMat,
          thicknessMm: Number(caliperMm.toFixed(2)),
          name: `${nextMat.name.replace(/\s*\d+(\.\d+)?\s*mm/i, '')} ${caliperMm.toFixed(2)}mm`,
        };
        matChanged = true;
        appliedLog.push(
          adjustedSlotCount > 0
            ? `${adjustedSlotCount} rasgo(s) calibrado(s) >= ${targetSlotMm.toFixed(2)} mm (madeira ${caliperMm.toFixed(2)} mm).`
            : `Espessura real ${caliperMm.toFixed(2)} mm aplicada (rasgos já respeitam folga segura >= ${targetSlotMm.toFixed(2)} mm).`
        );
      }
    }

    // 4. CAM parameters
    for (const prop of selected) {
      if (prop.category === 'cam_params' && prop.payload) {
        if (typeof prop.payload.kerfMm === 'number' && prop.payload.kerfMm > 0) {
          nextMat.kerfMm = Number(Math.max(0.05, Math.min(0.5, prop.payload.kerfMm)).toFixed(3));
          matChanged = true;
        }
        if (typeof prop.payload.cutSpeedMmMin === 'number' && prop.payload.cutSpeedMmMin > 0) {
          nextMat.cutSpeedMmMin = Math.round(Math.max(60, Math.min(6000, prop.payload.cutSpeedMmMin)));
          matChanged = true;
        }
        if (typeof prop.payload.cutPowerPct === 'number' && prop.payload.cutPowerPct > 0) {
          nextMat.cutPowerPct = Math.round(Math.max(10, Math.min(100, prop.payload.cutPowerPct)));
          matChanged = true;
        }
        if (typeof prop.payload.cutPasses === 'number' && prop.payload.cutPasses > 0) {
          nextMat.cutPasses = Math.round(Math.max(1, Math.min(10, prop.payload.cutPasses)));
          matChanged = true;
        }
        appliedLog.push(
          `CAM calibrado: Kerf ${nextMat.kerfMm}mm · ${nextMat.cutSpeedMmMin}mm/min · ${nextMat.cutPowerPct}% · ${nextMat.cutPasses}x.`
        );
      }
    }

    if (matChanged) {
      setLaserPresetMode('manual');
      setMaterial(nextMat);
      setLayers((prev) =>
        prev.map((l) =>
          l.role === 'cut'
            ? {
                ...l,
                kerfOffsetMm: nextMat.kerfMm,
                speedMmMin: nextMat.cutSpeedMmMin,
                powerPct: nextMat.cutPowerPct,
                passes: nextMat.cutPasses,
              }
            : l
        )
      );
      if (sourceType === 'parametric-box' && !panelsChanged) {
        workingPanels = generateParametricBoxPanels(boxSpec, nextMat, machine, sheetConfig);
        panelsChanged = true;
      }
    }

    if (panelsChanged) {
      setPanels(workingPanels);
      setFocusedIssueId(null);
      setFocusedErrorPanelId(null);
    }

    notify(
      appliedLog.length > 0
        ? `Mudanças aplicadas: ${appliedLog[0]}`
        : 'Ajustes selecionados aplicados com sucesso.'
    );
    void logUserActivity({
      category: 'validator',
      action: 'validator.apply_proposals',
      summary: `${selected.length} ajuste(s) híbrido(s) aplicados em "${projectName}"`,
      details: appliedLog.join('; '),
      instanceId,
    });
    return appliedLog;
  };

  const handleApplyCalibrationNumbers = (
    kerf?: number,
    speed?: number,
    power?: number,
    passes?: number,
    zStep?: number
  ) => {
    try {
      const safeNum = (val: unknown, fallback: number, min: number, max: number): number => {
        const n = typeof val === 'number' ? val : typeof val === 'string' ? parseFloat(val) : NaN;
        if (!Number.isFinite(n) || n <= 0) return fallback;
        return Number(Math.max(min, Math.min(max, n)).toFixed(3));
      };
      const nextMat: MaterialPreset = {
        ...material,
        kerfMm: safeNum(kerf, material.kerfMm, 0.05, 0.5),
        cutSpeedMmMin: Math.round(safeNum(speed, material.cutSpeedMmMin, 60, 6000)),
        cutPowerPct: Math.round(safeNum(power, material.cutPowerPct, 10, 100)),
        cutPasses: Math.round(safeNum(passes, material.cutPasses, 1, 10)),
        zStepMm: zStep !== undefined && Number.isFinite(Number(zStep)) ? Math.max(0, Math.min(10, Number(zStep))) : material.zStepMm,
      };
      pushHistory();
      setLaserPresetMode('manual');
      setMaterial(nextMat);
      setLayers((prev) =>
        prev.map((l) =>
          l.role === 'cut'
            ? {
                ...l,
                kerfOffsetMm: nextMat.kerfMm,
                speedMmMin: nextMat.cutSpeedMmMin,
                powerPct: nextMat.cutPowerPct,
                passes: nextMat.cutPasses,
                zStepMm: nextMat.zStepMm,
              }
            : l
        )
      );
      if (sourceType === 'parametric-box') {
        setPanels(generateParametricBoxPanels(boxSpec, nextMat, machine, sheetConfig));
      } else if (sourceType === 'decorative-tray') {
        runGenerateDecorativeTray(decorativeTraySpec, nextMat, machine, sheetConfig, 0);
      } else if (sourceType === 'parametric-model') {
        setPanels(generateParametricModelPanels(parametricModelSpec, nextMat, machine, sheetConfig));
      } else {
        // For imported SVG/DXF/AI projects, also auto-calibrate slots & fixable vector issues safely!
        const { panels: fixed, fixedCount } = autoFixPanels(panels, machine, sheetConfig, nextMat);
        if (fixedCount > 0) {
          setPanels(fixed);
        }
      }
      notify(
        `Calibração aplicada com sucesso: Kerf ${nextMat.kerfMm} mm · ${nextMat.cutSpeedMmMin} mm/min · ${nextMat.cutPowerPct}% (Ctrl+Z para desfazer).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao aplicar calibração sugerida.';
      notify(`Não foi possível aplicar calibração: ${msg}`);
    }
  };

  const buildCurrentSavedSnapshot = (
    storage: 'local' | 'cloud',
    reviewMeta?: {
      catalogStatus: 'draft' | 'reviewed';
      category?: CatalogCategory;
      tags?: string[];
      reviewNotes?: string;
    }
  ): SavedLaserProject => ({
    id: reviewMeta?.catalogStatus === 'reviewed' ? `rev-${Date.now()}` : projectId,
    name: projectName,
    sourceType,
    updatedAt: new Date().toISOString(),
    storage,
    materialId: material.id,
    materialName: material.name,
    thicknessMm: material.thicknessMm,
    kerfMm: material.kerfMm,
    parametricSpec: sourceType === 'parametric-box' ? boxSpec : undefined,
    decorativeTraySpec: sourceType === 'decorative-tray' ? decorativeTraySpec : undefined,
    parametricModelSpec: sourceType === 'parametric-model' ? parametricModelSpec : undefined,
    layers,
    sheetConfig,
    sheetCount,
    patternConfig,
    textElements,
    artworkElements,
    svgSource: sourceType !== 'parametric-box' ? rawSvgSource ?? exportToSvg(effectivePanelsFull, layers) : undefined,
    catalogStatus: reviewMeta?.catalogStatus ?? 'draft',
    category: reviewMeta?.category,
    tags: reviewMeta?.tags,
    reviewNotes: reviewMeta?.reviewNotes,
  });

  const computeSnapshotFingerprint = (data: RemoteWorkspaceSnapshotData): string => {
    try {
      return JSON.stringify({
        projectName: data.projectName,
        sourceType: data.sourceType,
        boxSpec: data.boxSpec,
        parametricModelSpec: data.parametricModelSpec,
        panels: data.panels.map((p) => ({
          id: p.id,
          x: Math.round(p.nestedX * 100),
          y: Math.round(p.nestedY * 100),
          w: Math.round(p.widthMm * 100),
          h: Math.round(p.heightMm * 100),
          s: p.sheetIndex ?? 0,
          hd: Boolean(p.hidden),
          lk: Boolean(p.locked),
          pc: p.paths.length,
          pt0: p.paths[0]?.points[0],
        })),
        texts: data.textElements.map((t) => ({
          id: t.id,
          t: t.text,
          x: Math.round(t.x * 10),
          y: Math.round(t.y * 10),
          w: Math.round(t.widthMm * 10),
          h: Math.round(t.heightMm * 10),
          fs: t.fontStyle,
          ff: t.fontFamily,
          sw: t.strokeWeightMm,
          fm: t.fillMode,
          en: t.enabled,
          sh: t.sheetIndex,
        })),
        arts: data.artworkElements.map((a) => ({
          id: a.id,
          x: Math.round(a.x * 10),
          y: Math.round(a.y * 10),
          w: Math.round(a.widthMm * 10),
          h: Math.round(a.heightMm * 10),
          en: a.enabled,
          sh: a.sheetIndex,
        })),
        patternConfig: data.patternConfig,
        sheetConfig: data.sheetConfig,
        activeSheetIndex: data.activeSheetIndex,
        material: {
          id: data.material.id,
          name: data.material.name,
          t: data.material.thicknessMm,
          k: data.material.kerfMm,
        },
        machine: {
          id: data.machine.id,
          name: data.machine.name,
          w: data.machine.bedWidthMm,
          h: data.machine.bedHeightMm,
          p: data.machine.laserPowerWatts,
          pp: data.machine.postProcessor,
          sMax: data.machine.sMax,
        },
        layers: data.layers,
        laserPresetMode: data.laserPresetMode,
        startFrom: data.startFrom,
        jobOrigin: data.jobOrigin,
        alignmentConfig: data.alignmentConfig,
      });
    } catch {
      return `${data.projectName}_${data.panels.length}_${Date.now()}`;
    }
  };

  const currentWorkspaceSnapshot: RemoteWorkspaceSnapshotData = useMemo(
    () => ({
      projectName,
      sourceType,
      boxSpec,
      decorativeTraySpec,
      parametricModelSpec,
      panels,
      textElements,
      artworkElements,
      patternConfig,
      sheetConfig,
      activeSheetIndex,
      material,
      machine,
      layers,
      laserPresetMode,
      startFrom,
      jobOrigin,
      alignmentConfig,
      webcamCalibration,
    }),
    [
      projectName,
      sourceType,
      boxSpec,
      decorativeTraySpec,
      parametricModelSpec,
      panels,
      textElements,
      artworkElements,
      patternConfig,
      sheetConfig,
      activeSheetIndex,
      material,
      machine,
      layers,
      laserPresetMode,
      startFrom,
      jobOrigin,
      alignmentConfig,
      webcamCalibration,
    ]
  );

  const currentWorkspaceFingerprint = useMemo(
    () => computeSnapshotFingerprint(currentWorkspaceSnapshot),
    [currentWorkspaceSnapshot]
  );

  // Initialize baseline clean fingerprint once initial mount calibration settles
  const baselineLockedRef = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      baselineLockedRef.current = true;
      setLastSavedFingerprint(latestFingerprintRef.current);
    }, 600);
    return () => window.clearTimeout(timer);
  }, []);

  const hasUnsavedChanges =
    baselineLockedRef.current &&
    Boolean(lastSavedFingerprint) &&
    currentWorkspaceFingerprint !== lastSavedFingerprint;

  const latestWorkspaceSnapshotRef = useRef(currentWorkspaceSnapshot);
  latestWorkspaceSnapshotRef.current = currentWorkspaceSnapshot;
  const latestFingerprintRef = useRef(currentWorkspaceFingerprint);
  latestFingerprintRef.current = currentWorkspaceFingerprint;
  const hasUnsavedChangesRef = useRef(hasUnsavedChanges);
  hasUnsavedChangesRef.current = hasUnsavedChanges;
  const latestSheetCountRef = useRef(sheetCount);
  latestSheetCountRef.current = sheetCount;

  const applyFullWorkspaceSnapshotData = (data: RemoteWorkspaceSnapshotData) => {
    const nextMat = data.material ?? material;
    const nextMach = data.machine ?? machine;
    const nextSheet = data.sheetConfig ?? sheetConfig;
    const nextSourceType = data.sourceType ?? sourceType;

    if (data.projectName) setProjectName(data.projectName);
    if (data.sourceType) setSourceType(data.sourceType);
    if (data.boxSpec) setBoxSpec(data.boxSpec);
    if (data.decorativeTraySpec) setDecorativeTraySpec(data.decorativeTraySpec);
    if (data.parametricModelSpec) setParametricModelSpec(data.parametricModelSpec);
    if (Array.isArray(data.panels)) {
      const hasLegacyFlatDivider =
        nextSourceType === 'parametric-box' &&
        Boolean(data.boxSpec) &&
        data.boxSpec?.dividerJoints !== false &&
        ((data.boxSpec?.dividersX ?? 0) > 0 || (data.boxSpec?.dividersY ?? 0) > 0) &&
        data.panels.some(
          (p) =>
            p.id.startsWith('panel-div-') &&
            (p.paths[0]?.points.length ?? 0) <= 6
        );

      if (hasLegacyFlatDivider && data.boxSpec) {
        setPanels(generateParametricBoxPanels(data.boxSpec, nextMat, nextMach, nextSheet));
      } else {
        setPanels(data.panels);
      }
    }
    if (Array.isArray(data.textElements)) setTextElements(data.textElements);
    if (Array.isArray(data.artworkElements)) setArtworkElements(data.artworkElements);
    if (data.patternConfig) setPatternConfig(data.patternConfig);
    if (data.sheetConfig) setSheetConfig(data.sheetConfig);
    if (typeof data.activeSheetIndex === 'number') setActiveSheetIndex(data.activeSheetIndex);
    if (data.material) setMaterial(data.material);
    if (data.machine) setMachine(data.machine);
    if (Array.isArray(data.layers) && data.layers.length > 0) setLayers(data.layers);
    if (data.laserPresetMode) setLaserPresetMode(data.laserPresetMode);
    if (data.startFrom) setStartFrom(data.startFrom);
    if (data.jobOrigin) setJobOrigin(data.jobOrigin);
    if (data.alignmentConfig) setAlignmentConfig(data.alignmentConfig);
    if (data.webcamCalibration) setWebcamCalibration(data.webcamCalibration);
  };

  const createRecoveryBackup = (
    reason: AutosaveRecoveryEntry['reason'],
    silent = false
  ): AutosaveRecoveryEntry => {
    const snap = latestWorkspaceSnapshotRef.current;
    const fp = latestFingerprintRef.current;
    const entry: AutosaveRecoveryEntry = {
      id: `as_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      savedAt: new Date().toISOString(),
      reason,
      projectName: snap.projectName || 'Projeto Laser',
      panelCount: snap.panels.length,
      sheetCount: latestSheetCountRef.current,
      materialName: snap.material.name,
      fingerprint: fp,
      data: snap,
    };
    const updated = saveAutosaveRecoverySnapshot(entry);
    setAutosaveHistory(updated);
    setLastAutosaveAt(entry.savedAt);
    setNextAutosaveSeconds(Math.round(AUTOSAVE_INTERVAL_MS / 1000));
    if (!silent) {
      notify(
        reason === 'interval-10m'
          ? `Backup automático salvo (${entry.projectName}) — proteção contra queda de energia.`
          : `Backup de segurança criado para "${entry.projectName}".`
      );
    }
    return entry;
  };

  // 1. Track dirty state for crash detection
  useEffect(() => {
    if (!lastSavedFingerprint) return;
    markSessionDirtyState(hasUnsavedChanges, hasUnsavedChanges ? undefined : lastSavedFingerprint);
  }, [hasUnsavedChanges, lastSavedFingerprint]);

  // 2. Startup check: offer automatic recovery if previous session closed unexpectedly or had unsaved autosave
  useEffect(() => {
    const recovery = getPendingCrashRecovery();
    if (recovery.shouldPrompt && recovery.latest) {
      setAutosaveHistory(recovery.history);
      setLastAutosaveAt(recovery.latest.savedAt);
      setAutosaveCrashPrompt(true);
      setAutosaveModalOpen(true);
    }
  }, []);

  // 3. Automatic 10-minute rolling backup timer (protects against crashes & power loss)
  useEffect(() => {
    const intervalSec = Math.round(AUTOSAVE_INTERVAL_MS / 1000);
    const timer = window.setInterval(() => {
      setNextAutosaveSeconds((prev) => {
        if (prev <= 1) {
          createRecoveryBackup('interval-10m', !hasUnsavedChangesRef.current);
          return intervalSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 4. Ask to save before closing browser tab & persist emergency backup on pagehide / hidden
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChangesRef.current) {
        createRecoveryBackup('page-hide', true);
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const onVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden' && hasUnsavedChangesRef.current) {
        createRecoveryBackup('page-hide', true);
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onVisibilityOrHide);
    document.addEventListener('visibilitychange', onVisibilityOrHide);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onVisibilityOrHide);
      document.removeEventListener('visibilitychange', onVisibilityOrHide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 5. Live Bidirectional Remote Workspace Sync (Firestore remoteWorkspaces/{syncStationId})
  const remoteActionExecutorsRef = useRef({
    toggleFocusOn: async (_powerPct?: number) => {},
    toggleFocusOff: async () => {},
    runFrame: async (_action: RemoteLiveAction) => {},
    stopFrame: () => {},
    home: async () => {},
    connectUsb: async (_autoHome?: boolean) => {},
    connectVirtual: () => {},
    disconnect: async () => {},
    jog: async (_axis: 'X' | 'Y' | 'Z', _distanceMm: number, _feedMmMin?: number) => {},
    setWorkOrigin: async () => {},
    goToOrigin: async () => {},
    sendCommand: async (_command: string) => {},
    runMacro: async (_macroName: string, _macroGcode: string) => {},
    pauseJob: async () => {},
    resumeJob: async () => {},
    emergencyStop: async () => {},
    feedOverride: async (_deltaPct: number) => {},
    powerOverride: async (_deltaPct: number) => {},
  });
  remoteActionExecutorsRef.current = {
    toggleFocusOn: async (powerPct?: number) => {
      const p = powerPct ?? alignmentConfig.focusPowerPct;
      setFocusRemainingSec(alignmentConfig.autoOffSeconds);
      setFocusActive(true);
      await grblController.toggleFocusAim(true, machine, p);
    },
    toggleFocusOff: async () => {
      setFocusActive(false);
      await grblController.toggleFocusAim(false, machine);
    },
    runFrame: async (action: RemoteLiveAction) => {
      if (action.powerPct !== undefined || action.speedMmMin !== undefined || action.mode || action.withLaser !== undefined) {
        handleChangeAlignmentConfig({
          ...(action.powerPct !== undefined ? { focusPowerPct: action.powerPct } : {}),
          ...(action.speedMmMin !== undefined ? { frameSpeedMmMin: action.speedMmMin } : {}),
          ...(action.mode ? { frameMode: action.mode } : {}),
          ...(action.withLaser !== undefined ? { frameWithLaser: action.withLaser } : {}),
        });
      }
      await handleRunFrame(action.mode, {
        powerPct: action.powerPct,
        speedMmMin: action.speedMmMin,
        withLaser: action.withLaser,
      });
    },
    stopFrame: () => handleStopFrame(),
    home: async () => {
      await grblController.home();
    },
    connectUsb: async (autoHome = true) => {
      if (machineState.connected) {
        notify('Máquina USB já está conectada nesta estação.');
        void pushHostLiveFeedRef.current();
        return;
      }
      const res = await grblController.connectWebSerialAuto(machine, {
        autoHome,
        silentOnly: true,
      });
      if (!res.ok && res.error) {
        notify(res.error);
      } else {
        notify('Porta USB padrão conectada automaticamente via comando remoto!');
      }
      window.setTimeout(() => void pushHostLiveFeedRef.current(), 350);
    },
    connectVirtual: () => {
      grblController.connectVirtual(machine);
      window.setTimeout(() => void pushHostLiveFeedRef.current(), 250);
    },
    disconnect: async () => {
      await grblController.disconnect();
      window.setTimeout(() => void pushHostLiveFeedRef.current(), 250);
    },
    jog: async (axis, distanceMm, feedMmMin) => {
      await grblController.jog(axis, distanceMm, feedMmMin);
    },
    setWorkOrigin: async () => {
      await grblController.setWorkOrigin();
    },
    goToOrigin: async () => {
      await grblController.goToOrigin();
    },
    sendCommand: async (command) => {
      await grblController.sendCommand(command);
    },
    runMacro: async (macroName, macroGcode) => {
      await grblController.runMacroLines(macroName, macroGcode);
    },
    pauseJob: async () => {
      await grblController.pauseJob();
    },
    resumeJob: async () => {
      await grblController.resumeJob();
    },
    emergencyStop: async () => {
      await grblController.emergencyStop();
    },
    feedOverride: async (deltaPct) => {
      await grblController.adjustFeedOverride(deltaPct);
    },
    powerOverride: async (deltaPct) => {
      await grblController.adjustPowerOverride(deltaPct);
    },
  };

  const syncStationId =
    activeRemoteStationId && activeRemoteStationId !== instanceId
      ? activeRemoteStationId
      : hostStationEnabled || machineState.connected
        ? instanceId
        : null;

  // Incoming live listener (both Controller PC & Host PC receive real-time mutations from the other side)
  useEffect(() => {
    if (!user || !syncStationId) return;
    const unsub = subscribeRemoteStationWorkspace(syncStationId, (docState) => {
      if (!docState) return;

      // Host PC: execute ALL live remote hardware actions sent by a remote Controller PC
      if (syncStationId === instanceId && docState.pendingActionJson) {
        try {
          const action = JSON.parse(docState.pendingActionJson) as RemoteLiveAction;
          if (
            action?.id &&
            action.requestedByInstanceId !== instanceId &&
            action.id !== lastHandledRemoteActionIdRef.current
          ) {
            lastHandledRemoteActionIdRef.current = action.id;
            void acknowledgeRemoteWorkspaceAction(instanceId, action.id).catch(() => {});
            const exec = remoteActionExecutorsRef.current;
            const from = action.requestedByLabel || 'PC Remoto';
            switch (action.type) {
              case 'focus_on':
                void exec.toggleFocusOn(action.powerPct);
                notify(`Comando remoto (${from}): Ponto de Foco ligado.`);
                break;
              case 'focus_off':
                void exec.toggleFocusOff();
                notify(`Comando remoto (${from}): Ponto de Foco desligado.`);
                break;
              case 'frame_run':
                void exec.runFrame(action);
                notify(`Comando remoto (${from}): Framing iniciado.`);
                break;
              case 'frame_stop':
                exec.stopFrame();
                notify(`Comando remoto (${from}): Framing parado (M5).`);
                break;
              case 'home':
                void exec.home();
                notify(`Comando remoto (${from}): Home ($H) iniciado.`);
                break;
              case 'connect_usb':
                notify(`Comando remoto (${from}): Conectando à porta USB padrão...`);
                void exec.connectUsb(action.autoHome ?? true);
                break;
              case 'connect_virtual':
                exec.connectVirtual();
                notify(`Comando remoto (${from}): GRBL Virtual ativado.`);
                break;
              case 'disconnect':
                void exec.disconnect();
                notify(`Comando remoto (${from}): Máquina USB desconectada.`);
                break;
              case 'jog':
                if (action.axis && typeof action.distanceMm === 'number') {
                  void exec.jog(action.axis, action.distanceMm, action.feedMmMin);
                  notify(`Comando remoto (${from}): Jog ${action.axis}${action.distanceMm >= 0 ? '+' : ''}${action.distanceMm}mm.`);
                }
                break;
              case 'set_work_origin':
                void exec.setWorkOrigin();
                notify(`Comando remoto (${from}): Origem G92 definida.`);
                break;
              case 'go_to_origin':
                void exec.goToOrigin();
                notify(`Comando remoto (${from}): Retornando à origem (X0 Y0).`);
                break;
              case 'send_command':
                if (action.command) {
                  void exec.sendCommand(action.command);
                  notify(`Comando remoto (${from}): ${action.command}`);
                }
                break;
              case 'run_macro':
                if (action.macroGcode) {
                  void exec.runMacro(action.macroName || 'Macro Remota', action.macroGcode);
                  notify(`Comando remoto (${from}): Macro "${action.macroName || 'Remota'}" executada.`);
                }
                break;
              case 'pause_job':
                void exec.pauseJob();
                notify(`Comando remoto (${from}): Corte pausado (!).`);
                break;
              case 'resume_job':
                void exec.resumeJob();
                notify(`Comando remoto (${from}): Corte retomado (~).`);
                break;
              case 'emergency_stop':
                void exec.emergencyStop();
                notify(`Comando remoto (${from}): PARADA DE EMERGÊNCIA acionada!`);
                break;
              case 'feed_override':
                if (typeof action.deltaPct === 'number') {
                  void exec.feedOverride(action.deltaPct);
                  notify(`Comando remoto (${from}): Velocidade ${action.deltaPct > 0 ? '+' : ''}${action.deltaPct}%.`);
                }
                break;
              case 'power_override':
                if (typeof action.deltaPct === 'number') {
                  void exec.powerOverride(action.deltaPct);
                  notify(`Comando remoto (${from}): Potência ${action.deltaPct > 0 ? '+' : ''}${action.deltaPct}%.`);
                }
                break;
            }
          }
        } catch {
          // ignore malformed action json
        }
      }

      // Skip own echoes
      if (docState.updatedByInstanceId === instanceId) {
        lastSyncedRevisionRef.current = Math.max(lastSyncedRevisionRef.current, docState.revision);
        return;
      }

      if (docState.revision <= lastSyncedRevisionRef.current) return;

      try {
        const parsed = JSON.parse(docState.workspaceJson) as RemoteWorkspaceSnapshotData;
        if (!parsed || !Array.isArray(parsed.panels)) return;
        const incomingFp = computeSnapshotFingerprint(parsed);
        lastSyncedRevisionRef.current = docState.revision;
        if (incomingFp === latestFingerprintRef.current) {
          lastSyncedFingerprintRef.current = incomingFp;
          return;
        }
        isApplyingRemoteSyncRef.current = true;
        lastSyncedFingerprintRef.current = incomingFp;
        applyFullWorkspaceSnapshotData(parsed);
        setRemoteSyncLastBy(docState.updatedByLabel || 'PC Remoto');
        setRemoteSyncLastAt(
          new Date().toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
        window.setTimeout(() => {
          isApplyingRemoteSyncRef.current = false;
        }, 250);
      } catch {
        // ignore invalid json
      }
    });
    return () => unsub();
  }, [user, syncStationId, instanceId]);

  const [remoteRelayViewerCount, setRemoteRelayViewerCount] = useState<number>(0);
  const remoteRelayViewerCountRef = useRef<number>(0);
  const remoteCameraDemandUntilRef = useRef<number>(0);
  const [remoteCameraDemandActive, setRemoteCameraDemandActive] = useState<boolean>(false);
  const lastFirestoreFramePushAtRef = useRef<number>(0);

  // Outgoing live debounced push — ONLY writes large workspace docs to Firestore when another device is actively connected/controlling (cuts DB writes >95%)
  useEffect(() => {
    if (!user || !syncStationId) return;
    if (!isControllingRemote && remoteRelayViewerCount === 0) return;
    if (isApplyingRemoteSyncRef.current) return;
    if (currentWorkspaceFingerprint === lastSyncedFingerprintRef.current) return;

    const timer = window.setTimeout(() => {
      if (isApplyingRemoteSyncRef.current) return;
      const fp = latestFingerprintRef.current;
      if (fp === lastSyncedFingerprintRef.current) return;
      lastSyncedFingerprintRef.current = fp;
      const nextRev = lastSyncedRevisionRef.current + 1;
      lastSyncedRevisionRef.current = nextRev;
      void upsertRemoteStationWorkspace({
        stationId: syncStationId,
        updatedByInstanceId: instanceId,
        updatedByLabel: instanceLabel,
        revision: nextRev,
        data: latestWorkspaceSnapshotRef.current,
      })
        .then(() => {
          setRemoteSyncLastBy(instanceLabel);
          setRemoteSyncLastAt(
            new Date().toLocaleTimeString('pt-BR', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          );
        })
        .catch(() => {});
    }, 4500);

    return () => window.clearTimeout(timer);
  }, [user, syncStationId, isControllingRemote, remoteRelayViewerCount, instanceId, instanceLabel, currentWorkspaceFingerprint]);

  // ============================================================================
  // Cloud-Relayed Live Remote Webcam & Real-Time Cut Simulation Feed
  // (Works seamlessly on Desktop Remote Control, iPhone Safari, and Vercel!)
  // ============================================================================
  const liveFeedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapshotImgCacheRef = useRef<{ url: string; img: HTMLImageElement } | null>(null);
  const lastPublishedLiveGcodeSigRef = useRef<string>('');
  const liveFeedStateRef = useRef({
    instanceLabel,
    webcamActive,
    machineState,
    machine,
    material,
    projectName,
    sheetConfig,
    gcodeLines: gcodeProgram.lines,
    activeCutSession,
    liveCutMeta: localLiveCutMeta,
    cameraDeviceId: cameraOverlay.deviceId,
    cameraSourceType: cameraOverlay.sourceType,
    cameraStreamUrl: cameraOverlay.streamUrl,
    cameraSnapshotDataUrl: cameraOverlay.snapshotDataUrl,
  });
  liveFeedStateRef.current = {
    instanceLabel,
    webcamActive,
    machineState,
    machine,
    material,
    projectName,
    sheetConfig,
    gcodeLines: gcodeProgram.lines,
    activeCutSession,
    liveCutMeta: localLiveCutMeta,
    cameraDeviceId: cameraOverlay.deviceId,
    cameraSourceType: cameraOverlay.sourceType,
    cameraStreamUrl: cameraOverlay.streamUrl,
    cameraSnapshotDataUrl: cameraOverlay.snapshotDataUrl,
  };

  useEffect(() => {
    const url = cameraOverlay.snapshotDataUrl;
    if (!url) {
      snapshotImgCacheRef.current = null;
      return;
    }
    if (snapshotImgCacheRef.current?.url === url) return;
    const img = new Image();
    img.onload = () => {
      snapshotImgCacheRef.current = { url, img };
    };
    img.src = url;
  }, [cameraOverlay.snapshotDataUrl]);

  const captureCompactWebcamFrame = (
    maxW = 640,
    quality = 0.58,
    maxBytes = 160_000,
    allowVirtualFallback = false
  ): string | undefined => {
    const s = liveFeedStateRef.current;
    const isCutting = Boolean(s.machineState.jobRunning || s.machineState.jobPaused);
    const sourceLines =
      isCutting && s.activeCutSession ? s.activeCutSession.program.lines : s.gcodeLines;
    const liveProject =
      isCutting && s.activeCutSession ? s.activeCutSession.projectName : s.projectName;
    const liveMaterial =
      isCutting && s.activeCutSession ? s.activeCutSession.materialName : s.material.name;
    const progressPct =
      s.machineState.jobLineTotal > 0
        ? Math.min(100, Math.round((s.machineState.jobLineCurrent / s.machineState.jobLineTotal) * 100))
        : 0;

    if (!liveFeedCanvasRef.current) {
      liveFeedCanvasRef.current = document.createElement('canvas');
    }
    const cachedSnapImg =
      s.cameraSnapshotDataUrl && snapshotImgCacheRef.current?.url === s.cameraSnapshotDataUrl
        ? snapshotImgCacheRef.current.img
        : null;

    return renderProcessInspectionFrameSync(
      {
        videoEl: webcamVideoRef.current,
        webcamActive: s.webcamActive,
        urlImgEl:
          s.cameraSourceType === 'url' && s.cameraStreamUrl ? cameraUrlImgRef.current : null,
        snapshotImgEl: cachedSnapImg,
        gcodeLines: sourceLines,
        sheetWidthMm: s.sheetConfig.widthMm,
        sheetHeightMm: s.sheetConfig.heightMm,
        wposX: s.machineState.wpos.x,
        wposY: s.machineState.wpos.y,
        liveSpindleS: s.machineState.liveSpindleS,
        jobRunning: s.machineState.jobRunning,
        jobPaused: s.machineState.jobPaused,
        status: s.machineState.status,
        progressPct,
        jobLineCurrent: s.machineState.jobLineCurrent,
        jobLineTotal: s.machineState.jobLineTotal,
        stationName: s.instanceLabel,
        projectName: liveProject || 'Projeto Laser',
        materialName: liveMaterial || 'MDF 3mm',
        maxW,
        quality,
        maxBytes,
        canvas: liveFeedCanvasRef.current,
      },
      allowVirtualFallback
    );
  };

  const resolveActiveGcodeLineText = (
    lines: string[],
    rawActiveIndex: number,
    activeText: string,
    execLineCurrent: number
  ): string => {
    const trimmed = (activeText || '').trim();
    if (trimmed) return trimmed;
    if (rawActiveIndex >= 0 && rawActiveIndex < lines.length) {
      const clean = lines[rawActiveIndex].split(';')[0].trim();
      if (clean) return clean;
    }
    if (execLineCurrent > 0 && lines.length > 0) {
      let seen = 0;
      for (let i = 0; i < lines.length; i++) {
        const clean = lines[i].split(';')[0].replace(/\(.*?\)/g, '').trim();
        if (!clean) continue;
        seen += 1;
        if (seen >= execLineCurrent) return clean;
      }
    }
    return '';
  };

  const buildLocalCompanionFeedSnapshot = (opts?: {
    includeFrame?: boolean;
    maxGcodeChars?: number;
  }) => {
    const s = liveFeedStateRef.current;
    const isCutting = Boolean(s.machineState.jobRunning || s.machineState.jobPaused);
    const sourceLines =
      isCutting && s.activeCutSession ? s.activeCutSession.program.lines : s.gcodeLines;
    const liveProject =
      isCutting && s.activeCutSession ? s.activeCutSession.projectName : s.projectName;
    const liveMaterial =
      isCutting && s.activeCutSession ? s.activeCutSession.materialName : s.material.name;
    const liveMachine =
      isCutting && s.activeCutSession ? s.activeCutSession.machineName : s.machine.name;
    const freshMeta: LiveCutMeta = {
      ...s.liveCutMeta,
      elapsedSeconds: s.liveCutMeta.startedAtMs
        ? Math.max(0, Math.floor((Date.now() - s.liveCutMeta.startedAtMs) / 1000))
        : s.liveCutMeta.elapsedSeconds,
    };
    const progressPct =
      s.machineState.jobLineTotal > 0
        ? Math.min(100, Math.round((s.machineState.jobLineCurrent / s.machineState.jobLineTotal) * 100))
        : 0;
    const activeLineText = isCutting
      ? resolveActiveGcodeLineText(
          sourceLines,
          s.machineState.activeLineIndex,
          s.machineState.activeLineText,
          s.machineState.jobLineCurrent
        )
      : '';
    const hasCameraSource = Boolean(
      s.webcamActive || (s.cameraSourceType === 'url' && s.cameraStreamUrl)
    );
    const demandActive = Date.now() < remoteCameraDemandUntilRef.current;
    const frameDataUrl = opts?.includeFrame
      ? captureCompactWebcamFrame(560, 0.56, 150_000, true)
      : undefined;
    const nowIso = new Date().toISOString();
    return {
      stationId: instanceId,
      ownerId: user?.uid || 'local-station',
      stationName: s.instanceLabel,
      cameraActive: hasCameraSource || demandActive,
      frameDataUrl,
      cameraCommand: 'none' as const,
      machineConnected: s.machineState.connected,
      machineStatus: s.machineState.status,
      laserPowerWatts: s.machine.laserPowerWatts,
      wposX: s.machineState.wpos.x,
      wposY: s.machineState.wpos.y,
      wposZ: s.machineState.wpos.z,
      liveSpindleS: s.machineState.liveSpindleS,
      jobRunning: s.machineState.jobRunning,
      jobPaused: s.machineState.jobPaused,
      jobLineCurrent: s.machineState.jobLineCurrent,
      jobLineTotal: s.machineState.jobLineTotal,
      activeLineIndex: isCutting ? s.machineState.activeLineIndex : -1,
      activeLineText,
      progressPct,
      projectName: liveProject || 'Projeto Laser',
      materialName: liveMaterial || 'MDF 3mm',
      machineName: liveMachine || 'Laser GRBL',
      sheetWidthMm: s.sheetConfig.widthMm,
      sheetHeightMm: s.sheetConfig.heightMm,
      simGcodeCompact: compactGcodeForLiveFeed(
        sourceLines,
        freshMeta,
        opts?.maxGcodeChars ?? 280_000
      ),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  };

  const pushHostLiveFeedNow = async (opts?: {
    forceGcode?: boolean;
    forceFrame?: boolean;
    clearCameraCommand?: boolean;
    forceFirestore?: boolean;
  }) => {
    const s = liveFeedStateRef.current;
    const isCutting = Boolean(s.machineState.jobRunning || s.machineState.jobPaused);
    // CRITICAL: While cutting, ALWAYS stream the immutable activeCutSession's exact sheet G-Code (never the wrong sheet!)
    const sourceLines =
      isCutting && s.activeCutSession
        ? s.activeCutSession.program.lines
        : s.gcodeLines;
    const liveProject =
      isCutting && s.activeCutSession ? s.activeCutSession.projectName : s.projectName;
    const liveMaterial =
      isCutting && s.activeCutSession ? s.activeCutSession.materialName : s.material.name;
    const liveMachine =
      isCutting && s.activeCutSession ? s.activeCutSession.machineName : s.machine.name;

    const freshMeta: LiveCutMeta = {
      ...s.liveCutMeta,
      elapsedSeconds: s.liveCutMeta.startedAtMs
        ? Math.max(0, Math.floor((Date.now() - s.liveCutMeta.startedAtMs) / 1000))
        : s.liveCutMeta.elapsedSeconds,
    };

    const gcodeSig = [
      liveProject,
      isCutting ? 'run' : 'idle',
      freshMeta.startedAtMs ?? 0,
      sourceLines.length,
      freshMeta.sheetIndex,
      freshMeta.sheetCount,
      freshMeta.activePartLabel ?? '',
      freshMeta.activeLayerName ?? '',
      freshMeta.completedEventId ?? '',
      freshMeta.sheets.map((sh) => `${sh.index}:${sh.status}`).join(','),
      sourceLines[0] ?? '',
      sourceLines[sourceLines.length - 1] ?? '',
    ].join('|');

    const progressPct =
      s.machineState.jobLineTotal > 0
        ? Math.min(100, Math.round((s.machineState.jobLineCurrent / s.machineState.jobLineTotal) * 100))
        : 0;

    const activeLineText = isCutting
      ? resolveActiveGcodeLineText(
          sourceLines,
          s.machineState.activeLineIndex,
          s.machineState.activeLineText,
          s.machineState.jobLineCurrent
        )
      : '';

    // 1) PRIMARY: Push real-time stream (full 1.1MB G-Code + exact active line + on-demand 1 FPS webcam/process frame) to Express SSE Relay (0 KB in Firestore!)
    let relayGcode: string | undefined;
    if (opts?.forceGcode || gcodeSig !== lastPublishedRelayGcodeSigRef.current) {
      relayGcode = compactGcodeForLiveFeed(sourceLines, freshMeta, MAX_RELAY_GCODE_CHARS);
      lastPublishedRelayGcodeSigRef.current = gcodeSig;
    }

    // Viewer-Aware Optimization: capture webcam OR virtual inspection frames when >=1 remote viewer is connected OR when a remote start/snapshot demand lease is active!
    const nowMs = Date.now();
    const demandActive = nowMs < remoteCameraDemandUntilRef.current;
    if (!demandActive && remoteCameraDemandUntilRef.current > 0) {
      remoteCameraDemandUntilRef.current = 0;
      setRemoteCameraDemandActive(false);
    }
    const hasCameraSource = Boolean(
      s.webcamActive || (s.cameraSourceType === 'url' && s.cameraStreamUrl)
    );
    const shouldCaptureFrame = Boolean(
      opts?.forceFrame ||
        demandActive ||
        (hasCameraSource && remoteRelayViewerCountRef.current > 0)
    );
    const allowVirtualFallback = Boolean(opts?.forceFrame || demandActive);
    const relayFrame = shouldCaptureFrame
      ? captureCompactWebcamFrame(640, 0.58, 160_000, allowVirtualFallback)
      : undefined;

    const basePayload = {
      stationId: instanceId,
      stationName: s.instanceLabel,
      cameraActive: hasCameraSource || demandActive,
      clearCameraCommand: opts?.clearCameraCommand,
      machineConnected: s.machineState.connected,
      machineStatus: s.machineState.status,
      laserPowerWatts: s.machine.laserPowerWatts,
      wposX: s.machineState.wpos.x,
      wposY: s.machineState.wpos.y,
      wposZ: s.machineState.wpos.z,
      liveSpindleS: s.machineState.liveSpindleS,
      jobRunning: s.machineState.jobRunning,
      jobPaused: s.machineState.jobPaused,
      jobLineCurrent: s.machineState.jobLineCurrent,
      jobLineTotal: s.machineState.jobLineTotal,
      activeLineIndex: isCutting ? s.machineState.activeLineIndex : -1,
      activeLineText,
      progressPct,
      projectName: liveProject || 'Projeto Laser',
      materialName: liveMaterial || 'MDF 3mm',
      machineName: liveMachine || 'Laser GRBL',
      sheetWidthMm: s.sheetConfig.widthMm,
      sheetHeightMm: s.sheetConfig.heightMm,
    };

    // Always update browser-local companion bridge (?iphone=1 in same browser) even before cloud login!
    publishLocalCompanionFeed({
      ...basePayload,
      ownerId: user?.uid || 'local-station',
      cameraCommand: 'none',
      frameDataUrl: relayFrame,
      simGcodeCompact:
        relayGcode ?? compactGcodeForLiveFeed(sourceLines, freshMeta, 240_000),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    if (!user) return;

    void pushStationLiveRelay({
      ...basePayload,
      frameDataUrl: !hasCameraSource && !demandActive && !opts?.forceFrame ? null : relayFrame,
      simGcodeCompact: relayGcode,
    }).then((res) => {
      if (typeof res.remoteViewerCount === 'number' && res.remoteViewerCount !== remoteRelayViewerCountRef.current) {
        remoteRelayViewerCountRef.current = res.remoteViewerCount;
        setRemoteRelayViewerCount(res.remoteViewerCount);
      }
    });

    // 2) SECONDARY METADATA CHECKPOINT + CROSS-URL/REPLICA FALLBACK:
    const crossReplicaFrameDue =
      shouldCaptureFrame &&
      remoteRelayViewerCountRef.current === 0 &&
      (demandActive || Boolean(opts?.forceFrame)) &&
      (Boolean(opts?.forceFrame) || nowMs - lastFirestoreFramePushAtRef.current >= 5000);
    const activeCutCheckpointDue =
      (s.machineState.jobRunning || s.machineState.jobPaused) &&
      nowMs - lastFirestoreLivePushAtRef.current >= 25_000;
    const initialCheckpointDue = lastFirestoreLivePushAtRef.current === 0;
    const shouldWriteFirestore = Boolean(
      opts?.forceFirestore ||
        opts?.clearCameraCommand ||
        activeCutCheckpointDue ||
        initialCheckpointDue ||
        crossReplicaFrameDue
    );
    if (!shouldWriteFirestore) return;
    lastFirestoreLivePushAtRef.current = nowMs;

    let firestoreFrame: string | null | undefined =
      !hasCameraSource && !demandActive && !opts?.forceFrame ? null : undefined;
    if (crossReplicaFrameDue) {
      const tiny = captureCompactWebcamFrame(360, 0.44, 48_000, allowVirtualFallback);
      if (tiny) {
        firestoreFrame = tiny;
        lastFirestoreFramePushAtRef.current = nowMs;
      }
    } else if (remoteRelayViewerCountRef.current > 0) {
      // Viewer is receiving full 640px video via Express SSE Relay — keep Firestore 100% free of image bytes!
      firestoreFrame = null;
    }

    // Only write compact G-Code to Firestore on project/sheet change
    let simGcodeCompact: string | undefined;
    if (opts?.forceGcode || gcodeSig !== lastPublishedLiveGcodeSigRef.current) {
      simGcodeCompact = compactGcodeForLiveFeed(sourceLines, freshMeta);
      lastPublishedLiveGcodeSigRef.current = gcodeSig;
    }

    try {
      await upsertRemoteLiveFeed({
        ...basePayload,
        frameDataUrl: firestoreFrame,
        simGcodeCompact,
      });
    } catch {
      // ignore transient offline or quota errors (Express live relay already delivered the update)
    }
  };

  const pushHostLiveFeedRef = useRef(pushHostLiveFeedNow);
  pushHostLiveFeedRef.current = pushHostLiveFeedNow;

  const handleIncomingCameraCommand = (cmd: RemoteCameraCommand) => {
    if (cmd === 'start') {
      remoteCameraDemandUntilRef.current = Date.now() + 10 * 60_000;
      setRemoteCameraDemandActive(true);
      if (!liveFeedStateRef.current.webcamActive) {
        notify('Solicitação remota: iniciando câmera ao vivo (ou quadro de inspeção se sem webcam USB)...');
        void handleStartWebcam(liveFeedStateRef.current.cameraDeviceId || undefined).finally(() => {
          window.setTimeout(() => {
            void pushHostLiveFeedRef.current({
              clearCameraCommand: true,
              forceFrame: true,
              forceFirestore: Boolean(user),
            });
          }, 350);
        });
      } else {
        void pushHostLiveFeedRef.current({
          clearCameraCommand: true,
          forceFrame: true,
          forceFirestore: Boolean(user),
        });
      }
    } else if (cmd === 'stop') {
      remoteCameraDemandUntilRef.current = 0;
      setRemoteCameraDemandActive(false);
      handleStopWebcam();
      notify('Solicitação remota: câmera desta estação desligada.');
      void pushHostLiveFeedRef.current({
        clearCameraCommand: true,
        forceFirestore: Boolean(user),
      });
    } else if (cmd === 'snapshot') {
      // Capture 1 fresh frame immediately (USB webcam -> IP cam -> bed snapshot -> virtual inspection frame)
      // WITHOUT forcing a 10-minute webcam lease if the webcam was off!
      if (liveFeedStateRef.current.webcamActive) {
        handleCaptureBedSnapshot();
      }
      void pushHostLiveFeedRef.current({
        clearCameraCommand: true,
        forceFrame: true,
        forceFirestore: Boolean(user),
      });
    }
  };
  const handleIncomingCameraCommandRef = useRef(handleIncomingCameraCommand);
  handleIncomingCameraCommandRef.current = handleIncomingCameraCommand;

  // Remote Controller PC (or any PC not connected to a laser): subscribe to the laser-connected Host PC's live feed (Firestore + Express Live Relay merged)
  useEffect(() => {
    if (!user || !subscribedLiveFeedStationId || subscribedLiveFeedStationId === instanceId) {
      setRemoteLiveFeed(null);
      return;
    }
    const unsub = subscribeRemoteLiveFeed(subscribedLiveFeedStationId, (feed) => {
      setRemoteLiveFeed(feed);
    });
    return () => unsub();
  }, [user, subscribedLiveFeedStationId, instanceId]);

  // Desktop Remote Camera Viewer Safety Net: poll Express Relay every 2.5s while viewing the Camera tab if SSE hasn't delivered a frame recently
  useEffect(() => {
    const viewingRemoteCam = Boolean(
      user &&
        subscribedLiveFeedStationId &&
        subscribedLiveFeedStationId !== instanceId &&
        (activeTab === 'camera' || viewportMode === 'webcam')
    );
    if (!viewingRemoteCam) return;
    const poll = () => {
      if (document.visibilityState === 'hidden') return;
      void fetchStationLiveRelayList().then((feeds) => {
        if (feeds.length > 0) {
          setAllRelayLiveFeeds(feeds);
          const match = feeds.find((f) => f.stationId === subscribedLiveFeedStationId) ?? null;
          if (match) setRelayLiveFeedForRemote(match);
        }
      });
    };
    poll();
    const id = window.setInterval(poll, 2500);
    return () => window.clearInterval(id);
  }, [user, subscribedLiveFeedStationId, instanceId, activeTab, viewportMode]);

  // Subscribe to Express High-Capacity Live Relay SSE for instant webcam frames, G-Code, viewer counts & camera commands (zero Firestore read cost)
  useEffect(() => {
    if (!user) {
      setAllRelayLiveFeeds([]);
      setRelayLiveFeedForRemote(null);
      remoteRelayViewerCountRef.current = 0;
      setRemoteRelayViewerCount(0);
      return;
    }
    const unsub = subscribeLiveRelayFeeds(
      (feeds) => {
        setAllRelayLiveFeeds(feeds);
        if (subscribedLiveFeedStationId && subscribedLiveFeedStationId !== instanceId) {
          const match = feeds.find((f) => f.stationId === subscribedLiveFeedStationId) ?? null;
          setRelayLiveFeedForRemote(match);
        } else {
          setRelayLiveFeedForRemote(null);
        }

        // Host PC: handle instant remote camera commands arriving through Express SSE
        const selfFeed = feeds.find((f) => f.stationId === instanceId);
        if (selfFeed && selfFeed.cameraCommand !== 'none') {
          handleIncomingCameraCommandRef.current(selfFeed.cameraCommand);
        }
      },
      {
        role: 'desktop',
        clientStationId: instanceId,
        onViewerCountChange: (count) => {
          const prev = remoteRelayViewerCountRef.current;
          remoteRelayViewerCountRef.current = count;
          setRemoteRelayViewerCount(count);
          // Immediately push real project, G-Code & first webcam frame as soon as a mobile/remote viewer connects!
          if (count > 0 && count > prev) {
            void pushHostLiveFeedRef.current({ forceGcode: true, forceFrame: true });
          }
        },
      }
    );
    return () => unsub();
  }, [user, subscribedLiveFeedStationId, instanceId]);

  // Every logged-in desktop PC publishes its real project & machine status to Express Relay so mobile can list & pick ANY PC with the same login!
  const isPublishingDesktopStation = Boolean(
    user && (!activeRemoteStationId || activeRemoteStationId === instanceId)
  );
  const isActingAsLiveHost = Boolean(
    isPublishingDesktopStation && (hostStationEnabled || machineState.connected)
  );

  // Auto-sync Web Push subscription on sign-in when browser permission is already granted
  useEffect(() => {
    if (!user) return;
    if (getPushNotificationPermission() === 'granted') {
      void subscribeDeviceToWebPush(instanceLabel);
    }
  }, [user, instanceLabel]);

  // Host PC: listen for remote camera start/stop/snapshot commands from Remote PC or iPhone (Firestore fallback across different URLs/replicas)
  useEffect(() => {
    if (!isPublishingDesktopStation) return;
    const unsub = subscribeRemoteLiveFeed(instanceId, (feed) => {
      if (!feed || feed.cameraCommand === 'none') return;
      handleIncomingCameraCommandRef.current(feed.cameraCommand);
    });
    return () => unsub();
  }, [isPublishingDesktopStation, instanceId]);

  // Same-browser Local Companion Bridge (?iphone=1 in another tab) — works even without Firebase login!
  useEffect(() => {
    const unsubCam = subscribeLocalCompanionCameraCommands((ev) => {
      if (ev.stationId && ev.stationId !== instanceId && ev.stationId !== '*') return;
      handleIncomingCameraCommandRef.current(ev.command);
    });
    const unsubJob = subscribeLocalCompanionJobCommands((ev) => {
      if (ev.stationId && ev.stationId !== instanceId && ev.stationId !== '*') return;
      if (ev.command === 'pause') {
        void grblController.pauseJob();
      } else if (ev.command === 'resume') {
        void grblController.resumeJob();
      } else if (ev.command === 'cancel') {
        void grblController.cancelJob('Corte cancelado pelo Companion Local.');
      }
    });
    return () => {
      unsubCam();
      unsubJob();
    };
  }, [instanceId]);

  // Lightweight browser-local telemetry publisher (700ms while cutting/camera-demand, immediate on key transitions)
  useEffect(() => {
    const publishLocal = (withFrame: boolean) => {
      publishLocalCompanionFeed(buildLocalCompanionFeedSnapshot({ includeFrame: withFrame }));
    };
    const isActive = Boolean(
      machineState.jobRunning || machineState.jobPaused || remoteCameraDemandActive
    );
    publishLocal(remoteCameraDemandActive);
    if (!isActive) return;
    const id = window.setInterval(() => {
      publishLocal(remoteCameraDemandActive || Date.now() < remoteCameraDemandUntilRef.current);
    }, 700);
    return () => window.clearInterval(id);
  }, [
    instanceId,
    instanceLabel,
    user?.uid,
    webcamActive,
    remoteCameraDemandActive,
    machineState.connected,
    machineState.status,
    machineState.jobRunning,
    machineState.jobPaused,
    machineState.jobLineCurrent,
    machineState.jobLineTotal,
    projectName,
    material.name,
    machine.name,
    sheetConfig.widthMm,
    sheetConfig.heightMm,
    gcodeProgram.lines.length,
    localLiveCutMeta.sheetIndex,
  ]);

  // Desktop Station: publish state transitions (Express Relay immediately; Firestore only on real status/webcam/host transitions)
  useEffect(() => {
    if (!isPublishingDesktopStation) return;
    const t = window.setTimeout(() => {
      void pushHostLiveFeedRef.current({
        forceGcode: true,
        forceFrame:
          remoteCameraDemandActive ||
          (webcamActive &&
            (remoteRelayViewerCountRef.current > 0 ||
              Date.now() < remoteCameraDemandUntilRef.current)),
        forceFirestore: isActingAsLiveHost || webcamActive,
      });
    }, 2200);
    return () => window.clearTimeout(t);
  }, [
    isPublishingDesktopStation,
    isActingAsLiveHost,
    instanceLabel,
    webcamActive,
    remoteCameraDemandActive,
    machineState.connected,
    machineState.status,
    machineState.jobRunning,
    machineState.jobPaused,
    projectName,
    material.name,
    machine.name,
    sheetConfig.widthMm,
    sheetConfig.heightMm,
    localLiveCutMeta.sheetIndex,
    completedSheetIndices.length,
  ]);

  // Desktop Station: rate-limit-safe live relay loop (1.5s) ONLY while cutting OR while webcam/demand is ON with >=1 remote viewer
  useEffect(() => {
    if (!isPublishingDesktopStation) return;
    const activeCut = Boolean(machineState.jobRunning || machineState.jobPaused);
    const activeWatchedWebcam = Boolean(
      remoteCameraDemandActive ||
        ((webcamActive || (cameraOverlay.sourceType === 'url' && cameraOverlay.streamUrl)) &&
          remoteRelayViewerCount > 0)
    );
    if (!activeCut && !activeWatchedWebcam) {
      // Gentle 45s presence keepalive on Express Relay (0 Firestore writes) so mobile sees this PC online
      const keepalive = window.setInterval(() => {
        if (document.visibilityState === 'hidden') return;
        void pushHostLiveFeedRef.current();
      }, 45_000);
      return () => window.clearInterval(keepalive);
    }
    const timer = window.setInterval(() => {
      void pushHostLiveFeedRef.current();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [
    isPublishingDesktopStation,
    webcamActive,
    cameraOverlay.sourceType,
    cameraOverlay.streamUrl,
    remoteRelayViewerCount,
    remoteCameraDemandActive,
    machineState.jobRunning,
    machineState.jobPaused,
  ]);

  const markWorkspaceClean = () => {
    const fp = latestFingerprintRef.current;
    setLastSavedFingerprint(fp);
    markSessionDirtyState(false, fp);
  };

  const handleSaveLocal = () => {
    const snap = buildCurrentSavedSnapshot('local');
    setLocalProjects(saveLocalProject(snap));
    markWorkspaceClean();
    notify(`"${snap.name}" salvo localmente.`);
    void logUserActivity({
      category: 'project',
      action: 'project.save_local',
      summary: `Projeto "${snap.name}" salvo localmente (${sheetCount} chapa(s))`,
      instanceId,
    });
  };

  const handleSaveCloud = async () => {
    setCloudError(null);
    const snap = buildCurrentSavedSnapshot('cloud');
    try {
      const saved = await saveCloudProject(snap);
      setProjectId(saved.id);
      const updated = await listCloudProjects();
      setCloudProjects(updated);
      markWorkspaceClean();
      notify(`"${saved.name}" sincronizado na nuvem Firebase.`);
      void logUserActivity({
        category: 'project',
        action: 'project.save_cloud',
        summary: `Projeto "${saved.name}" salvo na nuvem Firebase (${sheetCount} chapa(s))`,
        instanceId,
      });
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Erro ao salvar na nuvem.');
    }
  };

  const handleCatalogReviewed = async (meta: {
    category: CatalogCategory;
    tags: string[];
    reviewNotes: string;
    storage: 'local' | 'cloud';
  }) => {
    const snap = buildCurrentSavedSnapshot(meta.storage, {
      catalogStatus: 'reviewed',
      category: meta.category,
      tags: meta.tags,
      reviewNotes: meta.reviewNotes,
    });
    if (meta.storage === 'local') {
      setLocalProjects(saveLocalProject(snap));
      notify(`"${snap.name}" catalogado na Biblioteca Revisada local.`);
    } else {
      setCloudError(null);
      try {
        await saveCloudProject(snap);
        const updated = await listCloudProjects();
        setCloudProjects(updated);
        notify(`"${snap.name}" catalogado na Biblioteca Revisada Firebase.`);
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : 'Erro ao catalogar na nuvem.');
      }
    }
  };

  const handleUploadReviewedToDrive = async (meta: {
    category: CatalogCategory;
    tags: string[];
    reviewNotes: string;
  }) => {
    if (!driveAccessToken) {
      throw new Error('Conecte o Google Drive primeiro.');
    }
    const safeBase =
      (projectName || 'projeto')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'projeto';

    const svgFiles =
      sheetCount > 1
        ? Array.from({ length: sheetCount }).map((_, idx) => ({
            filename: `${safeBase}_revisado_chapa${idx + 1}.svg`,
            content: exportToSvg(filterPanelsBySheet(effectivePanelsFull, idx), layers),
          }))
        : [
            {
              filename: `${safeBase}_revisado.svg`,
              content: exportToSvg(effectivePanelsFull, layers),
            },
          ];

    const jsonContent = buildEditableProjectJson({
      name: projectName,
      material,
      machine,
      layers,
      boxSpec: sourceType === 'parametric-box' ? boxSpec : undefined,
      sheetConfig,
      patternConfig,
      textElements,
      artworkElements,
      panels: effectivePanelsFull,
    });

    const desc = [
      `Categoria: ${meta.category}`,
      `Material: ${material.name} (${material.thicknessMm}mm, Kerf ${material.kerfMm}mm)`,
      `Chapas: ${sheetCount} (${sheetConfig.widthMm}x${sheetConfig.heightMm}mm)`,
      meta.tags.length > 0 ? `Tags: ${meta.tags.join(', ')}` : '',
      meta.reviewNotes ? `Revisão: ${meta.reviewNotes}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    try {
      const res = await uploadReviewedProjectToDrive(driveAccessToken, {
        baseFileName: safeBase,
        category: meta.category,
        materialFolder: `${material.name} (${material.thicknessMm}mm)`,
        description: desc,
        svgFiles,
        projectJsonFilename: `${safeBase}_revisado.lasercraft.json`,
        projectJsonContent: jsonContent,
      });
      // Also index in local reviewed library for quick lookup
      const snap = buildCurrentSavedSnapshot(user ? 'cloud' : 'local', {
        catalogStatus: 'reviewed',
        category: meta.category,
        tags: meta.tags,
        reviewNotes: `${meta.reviewNotes ? `${meta.reviewNotes} · ` : ''}Drive: ${res.folderPath}`,
      });
      if (user) {
        await saveCloudProject(snap);
        setCloudProjects(await listCloudProjects());
      } else {
        setLocalProjects(saveLocalProject(snap));
      }
      notify(`${res.uploadedCount} arquivo(s) salvos em "${res.folderPath}" no Google Drive.`);
      void logUserActivity({
        category: 'drive',
        action: 'drive.upload_reviewed',
        summary: `Projeto "${projectName}" catalogado no Google Drive (${res.folderPath})`,
        instanceId,
      });
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveAccessToken();
        setDriveAccessToken(null);
      }
      throw err;
    }
  };

  const handleOpenDriveFile = (file: {
    fileName: string;
    fileExt: 'svg' | 'dxf' | 'json';
    content: string;
    driveFileId: string;
  }) => {
    const cleanTitle = file.fileName.replace(/\.(svg|dxf|lasercraft\.json|json)$/i, '');
    void logUserActivity({
      category: 'drive',
      action: 'drive.open_file',
      summary: `Arquivo "${file.fileName}" aberto do Google Drive para validação`,
      instanceId,
    });
    if (file.fileExt === 'json') {
      handleImportEditableJson(file.content);
      setActiveTab('validator');
      return;
    }
    const parsed =
      file.fileExt === 'dxf'
        ? parseDxfToPanels(file.content, cleanTitle)
        : parseSvgToPanels(file.content, cleanTitle);

    if (parsed.length === 0) {
      notify(`Não foram encontrados vetores válidos em "${file.fileName}".`);
      return;
    }
    handleImportPanels(parsed, cleanTitle, file.fileExt === 'svg' ? file.content : undefined);
    setActiveTab('validator');
    setViewportMode('2d');
  };

  const applyLoadedProject = (proj: SavedLaserProject) => {
    setProjectId(proj.id);
    setProjectName(proj.name);
    setSourceType(proj.sourceType);
    const nextSheet = proj.sheetConfig ?? DEFAULT_SHEET_CONFIG;
    setSheetConfig(nextSheet);
    setPatternConfig(proj.patternConfig ?? DEFAULT_PATTERN_CONFIG);
    setTextElements(proj.textElements ?? []);
    setArtworkElements(proj.artworkElements ?? []);
    setSelectedTextId(null);
    setSelectedArtworkId(null);
    setProjectReferenceContext(EMPTY_PROJECT_REFERENCE_CONTEXT);
    setAiAudit(null);
    setLastFixDetails([]);
    setValidatorAppliedLog([]);
    setFocusedIssueId(null);
    setFocusedErrorPanelId(null);
    setCompletedSheetIndices([]);
    setMinSheetCount(1);
    const matchedMat =
      materials.find((m) => m.name === proj.materialName) || {
        ...material,
        name: proj.materialName,
        thicknessMm: proj.thicknessMm,
        kerfMm: proj.kerfMm,
      };
    setMaterial(matchedMat);
    if (proj.layers && proj.layers.length > 0) {
      setLaserPresetMode('manual');
      setLayers(proj.layers);
    }
    if (proj.sourceType === 'decorative-tray' && proj.decorativeTraySpec) {
      setDecorativeTraySpec(proj.decorativeTraySpec);
      runGenerateDecorativeTray(proj.decorativeTraySpec, matchedMat, machine, nextSheet, 0);
    } else if (proj.sourceType === 'parametric-model' && proj.parametricModelSpec) {
      setParametricModelSpec(proj.parametricModelSpec);
      setPanels(
        generateParametricModelPanels(proj.parametricModelSpec, matchedMat, machine, nextSheet)
      );
    } else if (proj.parametricSpec) {
      setBoxSpec(proj.parametricSpec);
      setPanels(generateParametricBoxPanels(proj.parametricSpec, matchedMat, machine, nextSheet));
    } else if (proj.svgSource) {
      const parsed = parseSvgToPanels(proj.svgSource, proj.name);
      if (parsed.length > 0) setPanels(packPanelsIntoSheets(parsed, nextSheet));
      setRawSvgSource(proj.svgSource);
    }
    setActiveSheetIndex(0);
    window.setTimeout(() => markWorkspaceClean(), 50);
    notify(`Projeto "${proj.name}" carregado.`);
  };

  const handleLoadProject = (proj: SavedLaserProject) => {
    if (hasUnsavedChanges) {
      setUnsavedPrompt({
        targetDescription: `Ao abrir o projeto "${proj.name}", as alterações não salvas do projeto atual serão substituídas.`,
        onProceed: () => applyLoadedProject(proj),
      });
      return;
    }
    applyLoadedProject(proj);
  };

  const handleDeleteProject = async (proj: SavedLaserProject) => {
    if (proj.storage === 'local') {
      setLocalProjects(deleteLocalProject(proj.id));
      notify('Projeto removido do armazenamento local.');
    } else {
      await deleteCloudProject(proj.id);
      setCloudProjects((prev) => prev.filter((p) => p.id !== proj.id));
      notify('Projeto removido da nuvem Firebase.');
    }
  };

  const handleImportEditableJson = (rawJson: string) => {
    try {
      const parsed = JSON.parse(rawJson);
      pushHistory();
      if (parsed.material) setMaterial(parsed.material);
      if (parsed.machine) setMachine(parsed.machine);
      if (Array.isArray(parsed.layers) && parsed.layers.length > 0) {
        setLaserPresetMode('manual');
        setLayers(parsed.layers);
      }
      if (parsed.sheetConfig) setSheetConfig(parsed.sheetConfig);
      setPatternConfig(parsed.patternConfig ?? DEFAULT_PATTERN_CONFIG);
      setTextElements(Array.isArray(parsed.textElements) ? parsed.textElements : []);
      setArtworkElements(Array.isArray(parsed.artworkElements) ? parsed.artworkElements : []);
      setSelectedTextId(null);
      setSelectedArtworkId(null);
      setProjectReferenceContext(EMPTY_PROJECT_REFERENCE_CONTEXT);
      setAiAudit(null);
      setLastFixDetails([]);
      setValidatorAppliedLog([]);
      setFocusedIssueId(null);
      setFocusedErrorPanelId(null);
      setCompletedSheetIndices([]);
      setMinSheetCount(1);
      if (parsed.boxSpec) {
        setBoxSpec(parsed.boxSpec);
        setSourceType('parametric-box');
      } else {
        setSourceType('imported-cad');
      }
      if (Array.isArray(parsed.panels)) {
        const hasLegacyFlatDivider =
          Boolean(parsed.boxSpec) &&
          parsed.boxSpec.dividerJoints !== false &&
          ((parsed.boxSpec.dividersX ?? 0) > 0 || (parsed.boxSpec.dividersY ?? 0) > 0) &&
          parsed.panels.some(
            (p: CadPanel) =>
              p.id.startsWith('panel-div-') &&
              (p.paths[0]?.points.length ?? 0) <= 6
          );
        if (hasLegacyFlatDivider) {
          setPanels(
            generateParametricBoxPanels(
              parsed.boxSpec,
              parsed.material ?? material,
              parsed.machine ?? machine,
              parsed.sheetConfig ?? sheetConfig
            )
          );
        } else {
          setPanels(parsed.panels);
        }
      }
      setProjectName(parsed.name || 'Projeto Importado');
      setActiveSheetIndex(0);
      notify('Arquivo .lasercraft.json carregado com sucesso.');
    } catch {
      notify('Arquivo JSON inválido.');
    }
  };

  const handleChangePostProcessor = (pp: PostProcessorId) => {
    const updated = { ...machine, postProcessor: pp };
    setMachine(updated);
    setMachines((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  };

  // Modular Layout: Draggable Sidebar & 2D/3D Split Resizers
  useEffect(() => {
    if (!activeSplitter) return;
    const onPointerMove = (e: PointerEvent) => {
      if (activeSplitter === 'sidebar') {
        const clamped = Math.max(260, Math.min(460, Math.round(e.clientX)));
        setSidebarWidthPx(clamped);
        try {
          localStorage.setItem('cag_sidebar_width_px', String(clamped));
        } catch {
          // ignore
        }
      } else if (activeSplitter === 'split' && splitContainerRef.current) {
        const rect = splitContainerRef.current.getBoundingClientRect();
        if (rect.width > 120) {
          const ratio = Math.max(0.25, Math.min(0.75, (e.clientX - rect.left) / rect.width));
          setSplitRatio(ratio);
        }
      }
    };
    const onPointerUp = () => setActiveSplitter(null);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [activeSplitter]);

  // Close top popovers on Escape
  useEffect(() => {
    if (!layoutMenuOpen && !moreMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLayoutMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [layoutMenuOpen, moreMenuOpen]);

  const bringFloatingToFront = (moduleId: DetachableModuleId) => {
    setFloatingZOrder((prev) => [...prev.filter((id) => id !== moduleId), moduleId]);
  };

  const toggleFloatingModule = (moduleId: DetachableModuleId) => {
    setFloatingModules((prev) => {
      if (prev.includes(moduleId)) {
        return prev.filter((id) => id !== moduleId);
      }
      bringFloatingToFront(moduleId);
      return [...prev, moduleId];
    });
  };

  const applyWorkspacePreset = (
    preset: 'studio' | 'focus-2d' | 'cut-station' | 'dual-monitor' | 'zen'
  ) => {
    setLayoutMenuOpen(false);
    if (preset === 'studio') {
      setZenMode(false);
      setSidebarCollapsed(false);
      setSidebarWidthPx(320);
      setSplitRatio(0.5);
      setViewportMode('split');
      setShowLayersBar(true);
      setFloatingModules([]);
      notify('Layout "Estúdio Completo" aplicado.');
    } else if (preset === 'focus-2d') {
      setZenMode(false);
      setSidebarCollapsed(false);
      setViewportMode('2d');
      setShowLayersBar(false);
      setFloatingModules([]);
      notify('Layout "Foco 2D CAD" aplicado.');
    } else if (preset === 'cut-station') {
      setZenMode(false);
      setSidebarCollapsed(false);
      setActiveTab('machine');
      setViewportMode('gcode');
      setShowLayersBar(true);
      setFloatingModules(['camera']);
      setFloatingZOrder(['camera']);
      notify('Layout "Estação de Corte" aplicado com Câmera flutuante.');
    } else if (preset === 'dual-monitor') {
      setZenMode(false);
      setSidebarCollapsed(false);
      setViewportMode('2d');
      setShowLayersBar(true);
      setFloatingModules([]);
      notify('Monitor 1 configurado para 2D CAD — abra 3D, Simulador ou Câmera no 2º Monitor pelo menu Layout.');
    } else if (preset === 'zen') {
      setZenMode(true);
      setSidebarCollapsed(true);
      setShowLayersBar(false);
      notify('Modo Tela Limpa (Zen) ativado — clique em Zen para restaurar os painéis.');
    }
  };

  // Dual-Monitor Live Snapshot Publisher (Monitor 1 -> Monitor 2 via BroadcastChannel + localStorage)
  const dualMonitorBoxDims = useMemo(
    () =>
      sourceType === 'decorative-tray'
        ? {
            widthMm: decorativeTraySpec.widthMm,
            depthMm: decorativeTraySpec.depthMm,
            heightMm: decorativeTraySpec.sideHeightMm + decorativeTraySpec.frontTextExtraHeightMm,
          }
        : sourceType === 'parametric-model'
          ? {
              widthMm: parametricModelSpec.widthMm,
              depthMm: parametricModelSpec.depthMm,
              heightMm: parametricModelSpec.heightMm,
            }
          : {
              widthMm: boxSpec.widthMm,
              depthMm: boxSpec.depthMm,
              heightMm: boxSpec.heightMm,
            },
    [
      sourceType,
      decorativeTraySpec,
      parametricModelSpec.widthMm,
      parametricModelSpec.depthMm,
      parametricModelSpec.heightMm,
      boxSpec.widthMm,
      boxSpec.depthMm,
      boxSpec.heightMm,
    ]
  );

  const activeFitMode =
    sourceType === 'decorative-tray'
      ? decorativeTraySpec.fitMode
      : sourceType === 'parametric-model'
        ? parametricModelSpec.fitMode
        : boxSpec.fitMode;

  const activeKerfCompensation =
    sourceType === 'decorative-tray'
      ? decorativeTraySpec.kerfCompensation
      : sourceType === 'parametric-model'
        ? parametricModelSpec.kerfCompensation
        : boxSpec.kerfCompensation;

  useEffect(() => {
    const snap: DualMonitorSnapshot = {
      version: 1,
      updatedAt: Date.now(),
      projectName,
      theme,
      panels: effectivePanelsFor3D,
      activeSheetPanels: activeSheetPanelsFor2D,
      allPanelsCountBySheet,
      textElements,
      artworkElements,
      material,
      machine,
      sheetConfig,
      activeSheetIndex,
      sheetCount,
      completedSheetIndices,
      layers,
      laserPresetMode,
      boxDims: dualMonitorBoxDims,
      fitMode: activeFitMode,
      kerfCompensation: activeKerfCompensation,
      selectedPanelId,
      gcodeProgram,
      activeCutProgram: isControllingRemote
        ? remoteLiveProgram
        : activeCutSession?.program ?? null,
      activeCutSheetIndex: isControllingRemote
        ? remoteLiveCutMeta?.sheetIndex ?? null
        : activeCutSession?.sheetIndex ?? null,
      liveCutMeta: isControllingRemote ? remoteLiveCutMeta : localLiveCutMeta,
      machineState: effectiveMachineState,
      remoteStationName: isControllingRemote ? activeRemoteStation?.stationName ?? null : null,
      cameraFrameDataUrl:
        effectiveRemoteLiveFeed?.frameDataUrl || cameraOverlay.snapshotDataUrl || null,
      cameraSourceLabel: laserCameraStation
        ? `Câmera da Laser · ${laserCameraStation.stationName}`
        : webcamActive
          ? `Câmera Local · ${instanceLabel}`
          : null,
    };
    latestDualSnapshotRef.current = snap;
    const timer = window.setTimeout(() => {
      dualMonitorSync.publishSnapshot(snap);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [
    projectName,
    theme,
    effectivePanelsFor3D,
    activeSheetPanelsFor2D,
    allPanelsCountBySheet,
    textElements,
    artworkElements,
    material,
    machine,
    sheetConfig,
    activeSheetIndex,
    sheetCount,
    completedSheetIndices,
    layers,
    laserPresetMode,
    dualMonitorBoxDims,
    sourceType,
    activeFitMode,
    activeKerfCompensation,
    selectedPanelId,
    gcodeProgram,
    isControllingRemote,
    remoteLiveProgram,
    activeCutSession,
    remoteLiveCutMeta,
    localLiveCutMeta,
    effectiveMachineState,
    activeRemoteStation?.stationName,
    effectiveRemoteLiveFeed?.frameDataUrl,
    cameraOverlay.snapshotDataUrl,
    laserCameraStation,
    webcamActive,
    instanceLabel,
  ]);

  // Listen for interactive actions coming back from Monitor 2 windows
  const dualActionHandlersRef = useRef({
    handleUpdatePanel3D,
    handleUpdateLayer,
    handleSelectLaserPresetMode,
    handleMachinePause,
    handleMachineResume,
    handleMachineCancelJob,
    handleMachineEmergencyStop,
  });
  dualActionHandlersRef.current = {
    handleUpdatePanel3D,
    handleUpdateLayer,
    handleSelectLaserPresetMode,
    handleMachinePause,
    handleMachineResume,
    handleMachineCancelJob,
    handleMachineEmergencyStop,
  };

  useEffect(() => {
    return dualMonitorSync.subscribeActions((action) => {
      const h = dualActionHandlersRef.current;
      switch (action.type) {
        case 'sync_request':
          if (latestDualSnapshotRef.current) {
            dualMonitorSync.publishSnapshot(latestDualSnapshotRef.current);
          }
          break;
        case 'select_panel':
          setSelectedPanelId(action.panelId);
          setSelectedPanelIds(action.panelId ? [action.panelId] : []);
          break;
        case 'update_panel_3d':
          h.handleUpdatePanel3D(action.panelId, action.transform3D);
          break;
        case 'select_sheet':
          setActiveSheetIndex(action.sheetIndex);
          break;
        case 'update_layer':
          h.handleUpdateLayer(action.layerId, action.patch);
          break;
        case 'select_preset_mode':
          h.handleSelectLaserPresetMode(action.mode);
          break;
        case 'pause_job':
          void h.handleMachinePause();
          break;
        case 'resume_job':
          void h.handleMachineResume();
          break;
        case 'cancel_job':
          void h.handleMachineCancelJob();
          break;
        case 'emergency_stop':
          void h.handleMachineEmergencyStop();
          break;
      }
    });
  }, []);

  const criticalIssuesCount = validationIssues.filter((i) => i.severity === 'critical').length;
  const isAdmin = isStrictGoogleAdminUser(user);
  const activePlan =
    saasPlans.find((p) => p.id === (userProfile?.planId ?? 'free')) ?? saasPlans[0];
  const broadcastShareUrl = broadcastInfo
    ? `${window.location.origin}/?monitor=${encodeURIComponent(
        broadcastInfo.sessionId
      )}&k=${encodeURIComponent(broadcastInfo.shareToken)}`
    : null;

  const navTabs: Array<[WorkspaceTab, string]> = [
    ['boxes', 'Modelos'],
    ['studio', 'Padrões, Foto & Texto'],
    ['vectorizer', 'Vetorizador'],
    ['validator', 'Validador'],
    ['copilot', 'Co-Piloto IA'],
    ['machine', 'Máquina'],
    ['camera', 'Câmera'],
    ...(isAdmin ? ([['admin', 'Admin']] as Array<[WorkspaceTab, string]>) : []),
  ];

  // Only block rendering while verifying auth if mandatory login gate is active
  if (accessConfig.requireLoginToOpen && (!authInitialized || !accessConfigReady)) {
    return (
      <div className="h-screen w-screen surface-app flex flex-col items-center justify-center gap-3 p-6">
        <div className="font-display font-bold text-lg tracking-tight">Cut And Grave</div>
        <div className="flex items-center gap-2 text-xs text-muted">
          <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-pulse" />
          <span>Verificando acesso...</span>
        </div>
      </div>
    );
  }

  // Enforce Admin-configured mandatory login before opening the program
  if (accessConfig.requireLoginToOpen && !user) {
    return (
      <Suspense fallback={<div className="h-screen w-screen surface-app flex items-center justify-center text-xs text-muted">Carregando...</div>}>
        <LoginGateScreen accessConfig={accessConfig} onAuthSuccess={notify} />
        {toast && (
          <div className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg border border-[var(--accent)] surface-panel shadow-lg text-xs flex items-center gap-2">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{toast}</span>
          </div>
        )}
      </Suspense>
    );
  }

  // Block suspended accounts when mandatory login gate is active (never blocks admin)
  if (accessConfig.requireLoginToOpen && user && !isAdmin && userProfile?.accountStatus === 'suspended') {
    return (
      <Suspense fallback={<div className="h-screen w-screen surface-app flex items-center justify-center text-xs text-muted">Carregando...</div>}>
        <LoginGateScreen
          accessConfig={accessConfig}
          suspendedUserEmail={user.email || userProfile.email}
          onAuthSuccess={notify}
          onSignOut={async () => {
            await signOutGoogle();
            setDriveAccessToken(null);
            notify('Sessão encerrada.');
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden surface-app">
      {/* Offscreen (never display:none!) media elements so Chrome/Edge keep decoding webcam frames even outside the Camera tab */}
      <video
        ref={webcamVideoRef}
        autoPlay
        playsInline
        muted
        className="fixed -left-[9999px] -top-[9999px] w-[320px] h-[180px] opacity-0 pointer-events-none"
      />
      {cameraOverlay.sourceType === 'url' && cameraOverlay.streamUrl && (
        <img
          ref={cameraUrlImgRef}
          src={cameraOverlay.streamUrl}
          alt=""
          className="fixed -left-[9999px] -top-[9999px] w-[320px] h-[180px] opacity-0 pointer-events-none"
          crossOrigin="anonymous"
        />
      )}

      {/* Standardized 3-Zone Pro-CAD Header */}
      <header className="h-12 shrink-0 flex items-center justify-between gap-4 px-3.5 border-b border-hairline surface-panel relative z-30">
        {/* Zone 1: Sidebar Toggle + Brand Wordmark */}
        <div className="flex items-center gap-2 shrink-0">
          {activeTab !== 'admin' && (
            <button
              type="button"
              onClick={() => {
                setZenMode(false);
                setSidebarCollapsed((v) => !v);
              }}
              title={sidebarCollapsed ? 'Mostrar painel lateral' : 'Recolher painel lateral'}
              className="h-8 w-8 rounded-lg border border-hairline surface-elevated hover:border-[var(--border-strong)] text-muted hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
          <div className="font-display font-bold text-[15px] tracking-tight whitespace-nowrap shrink-0">
            Cut And Grave
          </div>
        </div>

        {/* Zone 2: Clean Single-Line Navigation */}
        <nav className="flex items-center gap-4 text-[13px] font-medium overflow-x-auto min-w-0">
          {navTabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setActiveTab(id);
                if (sidebarCollapsed && id !== 'admin') {
                  setSidebarCollapsed(false);
                  setZenMode(false);
                }
                if (id === 'camera') {
                  setViewportMode('webcam');
                } else if (viewportMode === 'webcam') {
                  setViewportMode('2d');
                }
              }}
              className={`h-12 border-b-2 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                activeTab === id
                  ? 'border-[var(--accent)] text-[var(--text-primary)] font-semibold'
                  : 'border-transparent text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              {id === 'admin' && <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />}
              <span>{label}</span>
              {id === 'validator' && criticalIssuesCount > 0 && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-red-500/15 text-red-400">
                  {criticalIssuesCount}
                </span>
              )}
              {id === 'camera' && broadcastInfo && (
                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
              )}
            </button>
          ))}
        </nav>

        {/* Zone 3: Disciplined Operational Controls + Single Primary Accent CTA */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Machine Connection Status / Quick USB Connect */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('machine');
              setSidebarCollapsed(false);
              if (!effectiveMachineState.connected) {
                void handleMachineConnectUsb(false, true).then((res) => {
                  if (!res.ok && res.error) notify(res.error);
                });
              }
            }}
            className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
              effectiveMachineState.connected
                ? effectiveMachineState.status === 'Alarm'
                  ? 'border-red-500/50 bg-red-500/12 text-red-300'
                  : effectiveMachineState.status === 'Hold'
                    ? 'border-amber-500/50 bg-amber-500/12 text-amber-300'
                    : isControllingRemote
                      ? 'border-cyan-500/45 bg-cyan-500/12 text-cyan-200'
                      : 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
                : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
            }`}
            title={
              effectiveMachineState.connected
                ? `Máquina conectada (${effectiveMachineState.portLabel}) — clique para abrir o controle`
                : isControllingRemote
                  ? `Conectar porta USB padrão na máquina remota "${remoteLabel}"`
                  : 'Conectar máquina laser USB e alinhar chapa em (0,0)'
            }
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                effectiveMachineState.connected
                  ? effectiveMachineState.status === 'Alarm'
                    ? 'bg-red-500'
                    : effectiveMachineState.status === 'Hold'
                      ? 'bg-amber-400'
                      : isControllingRemote
                        ? 'bg-cyan-400'
                        : 'bg-emerald-400'
                  : 'bg-slate-500'
              }`}
            />
            <span className="font-mono text-[11px] font-semibold">
              {effectiveMachineState.connected
                ? effectiveMachineState.jobRunning && effectiveMachineState.jobLineTotal > 0
                  ? `Cortando ${Math.round((effectiveMachineState.jobLineCurrent / effectiveMachineState.jobLineTotal) * 100)}%`
                  : effectiveMachineState.status === 'Alarm'
                    ? 'Alarme'
                    : effectiveMachineState.status === 'Hold'
                      ? 'Pausada'
                      : isControllingRemote
                        ? 'Remoto OK'
                        : 'Laser OK'
                : isControllingRemote
                  ? 'USB Remoto'
                  : 'Conectar USB'}
            </span>
          </button>

          {/* Remote PC Trigger */}
          {(() => {
            const activeRemote =
              mergedRemoteStations.find((s) => s.id === activeRemoteStationId) ?? null;
            const now = Date.now();
            const otherOnlineStations = mergedRemoteStations.filter(
              (s) => s.id !== instanceId && isStationPcOnline(s, now)
            );
            const cuttingOther = otherOnlineStations.find((s) =>
              isStationCurrentlyCutting(s, now)
            );
            const onlineOtherCount = otherOnlineStations.length;
            return (
              <button
                type="button"
                onClick={() => setRemoteModalOpen(true)}
                className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  cuttingOther
                    ? 'border-orange-500/60 bg-orange-500/15 text-orange-200'
                    : activeRemote
                      ? 'border-cyan-500/50 bg-cyan-500/12 text-cyan-200'
                      : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                }`}
                title="Gerenciar PCs remotos na mesma conta, acompanhar cortes ativos ou assumir controle"
              >
                <Laptop
                  className={`w-3.5 h-3.5 shrink-0 ${
                    cuttingOther
                      ? 'text-orange-400 animate-pulse'
                      : activeRemote || onlineOtherCount > 0
                        ? 'text-cyan-400'
                        : 'text-muted'
                  }`}
                />
                <span className="text-[11px] font-semibold max-w-[140px] truncate hidden sm:inline">
                  {cuttingOther
                    ? `Cortando · ${cuttingOther.stationName}`
                    : activeRemote
                      ? activeRemote.stationName
                      : onlineOtherCount > 0
                        ? `Remoto (${onlineOtherCount})`
                        : 'Remoto'}
                </span>
              </button>
            );
          })()}

          {/* Modular Workspace & Dual-Monitor Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setLayoutMenuOpen((v) => !v);
                setMoreMenuOpen(false);
              }}
              data-active={layoutMenuOpen || floatingModules.length > 0 ? 'true' : 'false'}
              className="cad-toolbar-btn"
              title="Layout modular, painéis flutuantes e modo 2º Monitor"
            >
              <Monitor className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="hidden md:inline">Layout</span>
              {floatingModules.length > 0 && (
                <span className="px-1 rounded text-[10px] font-mono font-semibold bg-[var(--accent)] text-[var(--accent-fg)]">
                  {floatingModules.length}
                </span>
              )}
            </button>

            {layoutMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setLayoutMenuOpen(false)}
                />
                <div className="absolute right-0 mt-1.5 w-80 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl p-3 z-50 space-y-3">
                  <div className="flex items-center justify-between border-b border-hairline pb-2">
                    <div className="flex items-center gap-1.5">
                      <LayoutGrid className="w-4 h-4 text-[var(--accent)]" />
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Layout Modular &amp; 2º Monitor
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLayoutMenuOpen(false)}
                      className="p-1 rounded text-muted hover:text-[var(--text-primary)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Quick Workspace Presets */}
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-subtle">
                      Predefinições de Tela
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyWorkspacePreset('studio')}
                        className="px-2.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-left transition-colors"
                      >
                        <div className="text-[11px] font-semibold text-[var(--text-primary)]">Estúdio Completo</div>
                        <div className="text-[10px] text-subtle">2D + 3D + Camadas</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => applyWorkspacePreset('focus-2d')}
                        className="px-2.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-left transition-colors"
                      >
                        <div className="text-[11px] font-semibold text-[var(--text-primary)]">Foco 2D CAD</div>
                        <div className="text-[10px] text-subtle">Chapa limpa em tela cheia</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => applyWorkspacePreset('cut-station')}
                        className="px-2.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-left transition-colors"
                      >
                        <div className="text-[11px] font-semibold text-[var(--text-primary)]">Estação de Corte</div>
                        <div className="text-[10px] text-subtle">Simulador + Câmera</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => applyWorkspacePreset('dual-monitor')}
                        className="px-2.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-left transition-colors"
                      >
                        <div className="text-[11px] font-semibold text-[var(--text-primary)]">Dual Monitor</div>
                        <div className="text-[10px] text-subtle">2D aqui + módulos fora</div>
                      </button>
                    </div>
                  </div>

                  {/* Detachable Modules: Float inside OR Pop out to Monitor 2 */}
                  <div className="space-y-1.5 border-t border-hairline pt-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-subtle">
                        Destacar Módulos
                      </span>
                      {floatingModules.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setFloatingModules([])}
                          className="text-[10px] font-medium text-[var(--accent)] hover:underline"
                        >
                          Acoplar todos
                        </button>
                      )}
                    </div>
                    <p className="text-[10px] text-subtle leading-relaxed">
                      Use <strong>Flutuar</strong> na mesma tela ou <strong>2º Monitor</strong> para abrir em nova janela sincronizada em tempo real.
                    </p>
                    <div className="space-y-1.5 pt-1">
                      {DETACHABLE_MODULES.map((mod) => {
                        const isFloating = floatingModules.includes(mod.id);
                        return (
                          <div
                            key={mod.id}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border border-hairline surface-elevated"
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                                {mod.label}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleFloatingModule(mod.id)}
                                className={`h-6 px-2 rounded text-[10px] font-semibold border transition-colors inline-flex items-center gap-1 ${
                                  isFloating
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                    : 'border-hairline bg-[var(--bg-panel)] text-muted hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <PictureInPicture2 className="w-3 h-3" />
                                {isFloating ? 'Acoplar' : 'Flutuar'}
                              </button>
                              <a
                                href={buildDetachedModuleUrl(mod.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => setLayoutMenuOpen(false)}
                                className="h-6 px-2 rounded text-[10px] font-semibold border border-hairline bg-[var(--bg-panel)] hover:border-[var(--accent)] text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors"
                                title={`Abrir ${mod.label} em nova janela para arrastar ao 2º monitor`}
                              >
                                <ExternalLink className="w-3 h-3 text-[var(--accent)]" />
                                2º Mon
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Import Secondary Action */}
          <button
            type="button"
            onClick={() => setExternalImportModalOpen(true)}
            className="cad-toolbar-btn"
            title="Importar e remontar projetos externos (SVG, DXF, LightBurn, xTool, PDF, AI, EPS, 3MF, STL, OBJ, LAC, G-Code, ZIP)"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Importar</span>
          </button>

          {/* Single Primary Accent CTA */}
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="h-8 px-3.5 rounded-lg btn-accent text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar</span>
          </button>

          {/* Consolidated More / Tools & Preferences Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen((v) => !v);
                setLayoutMenuOpen(false);
              }}
              data-active={moreMenuOpen ? 'true' : 'false'}
              className="h-8 w-8 rounded-lg border border-hairline surface-elevated hover:border-[var(--border-strong)] text-muted hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors shrink-0"
              title="Mais ferramentas, conta, tema, biblioteca, orçamento e alertas"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {moreMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setMoreMenuOpen(false)}
                />
                <div className="absolute right-0 mt-1.5 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl p-2.5 z-50 space-y-2 text-xs">
                  {/* Account Summary Row */}
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setAccountOpen(true);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--border-strong)] flex items-center justify-between gap-2 text-left transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isAdmin ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <UserIcon className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text-primary)] truncate">
                          {user
                            ? userProfile?.displayName || user.displayName || 'Minha Conta'
                            : 'Entrar na Conta'}
                        </div>
                        <div className="text-[10px] text-subtle truncate">
                          {user ? `Plano ${(activePlan?.id || 'free').toUpperCase()}` : 'Sincronize nuvem e PC remoto'}
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Quick Actions Grid */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setLibraryOpen(true);
                      }}
                      className="px-2.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--border-strong)] flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]"
                    >
                      <FolderKanban className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      <span className="truncate">Biblioteca</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setQuoteOpen(true);
                      }}
                      className="px-2.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--border-strong)] flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]"
                    >
                      <Receipt className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">Orçamento PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setAutosaveCrashPrompt(false);
                        setAutosaveModalOpen(true);
                      }}
                      className="px-2.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--border-strong)] flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]"
                    >
                      <History className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">Backups ({Math.ceil(nextAutosaveSeconds / 60)}m)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setShortcutsOpen(true);
                      }}
                      className="px-2.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--border-strong)] flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]"
                    >
                      <Keyboard className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      <span className="truncate">Atalhos</span>
                    </button>
                  </div>

                  {/* Hardware & App Mobile */}
                  <div className="space-y-1 border-t border-hairline pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        handleOpenMachineSetupModal(false);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] flex items-center justify-between text-[11px] text-[var(--text-primary)]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                        Configurar / Detectar Laser
                      </span>
                      <span className="font-mono text-[10px] text-subtle">{machine.laserPowerWatts}W</span>
                    </button>

                    <div className="px-1 pt-0.5">
                      <PWAInstallButton
                        onOpenIphoneGuide={() => {
                          setMoreMenuOpen(false);
                          setIphoneModalOpen(true);
                        }}
                      />
                    </div>
                  </div>

                  {/* Sound, Push & Performance Toggles */}
                  <div className="space-y-1 border-t border-hairline pt-2">
                    <button
                      type="button"
                      onClick={handleToggleSoundMuted}
                      className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] flex items-center justify-between text-[11px]"
                    >
                      <span className="inline-flex items-center gap-2 text-[var(--text-primary)]">
                        {soundMuted ? <VolumeX className="w-3.5 h-3.5 text-subtle" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
                        Sinais Sonoros
                      </span>
                      <span className="text-[10px] font-mono text-subtle">{soundMuted ? 'Mudo' : 'Ativo'}</span>
                    </button>

                    {pushPerm !== 'unsupported' && (
                      <button
                        type="button"
                        onClick={() => void handleRequestPushNotifications()}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] flex items-center justify-between text-[11px]"
                      >
                        <span className="inline-flex items-center gap-2 text-[var(--text-primary)]">
                          {pushPerm === 'granted' ? <Bell className="w-3.5 h-3.5 text-emerald-400" /> : <BellOff className="w-3.5 h-3.5 text-subtle" />}
                          Notificações Push
                        </span>
                        <span className="text-[10px] font-mono text-subtle">
                          {pushPerm === 'granted' ? 'Ativo' : 'Ativar'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setLightweightMode((v) => !v)}
                      className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] flex items-center justify-between text-[11px]"
                    >
                      <span className="inline-flex items-center gap-2 text-[var(--text-primary)]">
                        <Gauge className="w-3.5 h-3.5 text-muted" />
                        Modo Leve (vetores densos)
                      </span>
                      <span className="text-[10px] font-mono text-subtle">{lightweightMode ? 'Ligado' : 'Off'}</span>
                    </button>
                  </div>

                  {/* Theme Selector */}
                  <div className="border-t border-hairline pt-2 px-1">
                    <label className="flex items-center justify-between gap-2 text-[11px] text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <Palette className="w-3.5 h-3.5" />
                        Tema
                      </span>
                      <select
                        aria-label="Tema visual"
                        value={theme}
                        onChange={(e) => setTheme(e.target.value as ThemeId)}
                        className="px-2 py-1 rounded border border-hairline surface-elevated text-[11px] text-[var(--text-primary)] focus:outline-none cursor-pointer"
                      >
                        <option value="cad-dark" className="bg-[#131924] text-white">Estúdio Escuro</option>
                        <option value="drafting-light" className="bg-white text-slate-900">Prancheta Clara</option>
                        <option value="minimal-dark" className="bg-[#141414] text-zinc-100">Minimalista</option>
                      </select>
                    </label>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Clean Standardized Secondary Workspace Toolbar */}
      <div className="h-10 shrink-0 flex items-center justify-between gap-3 px-3.5 border-b border-hairline surface-elevated text-xs overflow-x-auto">
        {/* Left: Viewport Segmented Switcher + Active Material */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg surface-panel border border-hairline shrink-0">
            {(
              [
                ['2d', '2D CAD'],
                ['3d', '3D'],
                ['split', '2D+3D'],
                ['gcode', 'Simulador'],
                ['webcam', 'Câmera'],
              ] as Array<[ViewportMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewportMode(mode)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
                  viewportMode === mode
                    ? 'btn-accent'
                    : 'text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                {mode === 'webcam' && <Camera className="w-3 h-3" />}
                {mode === 'split' && <Columns2 className="w-3 h-3" />}
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Material ativo"
            value={material.id}
            onChange={(e) => {
              const found = materials.find((m) => m.id === e.target.value);
              if (found) handleSelectMaterial(found);
            }}
            className="h-7 px-2 rounded-md border border-hairline surface-panel text-[11px] font-medium text-[var(--text-primary)] max-w-[190px] truncate"
            title="Material ativo e calibração de kerf"
          >
            {materials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.thicknessMm}mm
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className="hidden xl:inline-flex items-center gap-1 h-7 px-2 rounded-md border border-hairline surface-panel font-mono text-[11px] text-muted hover:text-[var(--text-primary)] whitespace-nowrap"
            title="Tamanho da chapa e quantidade de folhas"
          >
            {sheetConfig.widthMm / 10}×{sheetConfig.heightMm / 10}cm · {sheetCount}x
          </button>
        </div>

        {/* Center: Compact Optical Alignment (Focus & Laser Framing) */}
        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-lg border border-hairline surface-panel shrink-0">
          <button
            type="button"
            disabled={effectiveMachineState.jobRunning}
            onClick={() => void handleToggleFocus()}
            className={`px-2 py-0.5 rounded text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap disabled:opacity-40 ${
              focusActive
                ? 'bg-amber-500 text-slate-950'
                : 'text-muted hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
            }`}
            title={`Ponto de foco visual (${alignmentConfig.focusPowerPct.toFixed(1)}%) com auto-off em ${alignmentConfig.autoOffSeconds}s`}
          >
            <Target className="w-3 h-3 text-amber-400" />
            <span>
              {focusActive
                ? `Foco ${String(Math.floor(focusRemainingSec / 60)).padStart(2, '0')}:${String(
                    focusRemainingSec % 60
                  ).padStart(2, '0')}`
                : 'Foco'}
            </span>
          </button>

          <span className="h-3.5 w-px bg-[var(--border-hairline)]" />

          <select
            aria-label="Modo de Framing Laser"
            value={alignmentConfig.frameMode}
            onChange={(e) => handleChangeAlignmentConfig({ frameMode: e.target.value as LaserFrameMode })}
            className="bg-transparent text-[11px] text-muted hover:text-[var(--text-primary)] focus:outline-none cursor-pointer"
            title="Modo de Framing antes de cortar"
          >
            <option value="rect" className="bg-[#131924] text-white">Retangular</option>
            <option value="contour" className="bg-[#131924] text-white">Contorno</option>
            <option value="corners" className="bg-[#131924] text-white">4 Cantos</option>
          </select>

          {framingActive ? (
            <button
              type="button"
              onClick={handleStopFrame}
              className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              title="Parar Framing imediatamente (M5)"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              Parar
            </button>
          ) : (
            <button
              type="button"
              disabled={(!effectiveMachineState.connected && !isControllingRemote) || effectiveMachineState.jobRunning}
              onClick={() => void handleRunFrame()}
              className="px-2 py-0.5 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-primary)] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-40 transition-colors"
              title="Executar Framing em baixa potência na chapa"
            >
              <Frame className="w-3 h-3 text-cyan-400" />
              Framing
            </button>
          )}
        </div>

        {/* Right: Save, Undo/Redo, Layers & Zen Fullscreen */}
        <div className="flex items-center gap-1.5 shrink-0">
          {broadcastInfo && (
            <button
              type="button"
              onClick={() => setActiveTab('camera')}
              className="h-7 px-2 rounded-md border border-red-500/40 bg-red-500/12 text-red-300 text-[11px] font-mono inline-flex items-center gap-1 whitespace-nowrap"
              title="Transmissão remota de câmera ativa"
            >
              <Radio className="w-3 h-3" />
              Ao Vivo ({broadcastViewers})
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              handleSaveLocal();
              if (user) void handleSaveCloud();
            }}
            className={`h-7 px-2.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
              hasUnsavedChanges
                ? 'border-amber-500/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                : 'border-hairline surface-panel text-muted hover:text-[var(--text-primary)]'
            }`}
            title={hasUnsavedChanges ? 'Salvar alterações (Ctrl+S)' : 'Projeto salvo (Ctrl+S)'}
          >
            <Save className="w-3 h-3" />
            <span>{hasUnsavedChanges ? 'Salvar*' : 'Salvo'}</span>
          </button>

          <div className="flex items-center p-0.5 rounded-md border border-hairline surface-panel">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              className="p-1 rounded text-muted hover:text-[var(--text-primary)] disabled:opacity-30 transition-colors"
              title="Desfazer (Ctrl+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              className="p-1 rounded text-muted hover:text-[var(--text-primary)] disabled:opacity-30 transition-colors"
              title="Refazer (Ctrl+Y)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {viewportMode !== 'webcam' && activeTab !== 'camera' && (
            <button
              type="button"
              onClick={() => {
                if (activeTab === 'machine') {
                  setShowLayersBar((v) => !v);
                } else {
                  setLayersBarManualTab((cur) => (cur === activeTab ? null : activeTab));
                  setShowLayersBar(true);
                }
              }}
              className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                showLayersBar && (activeTab === 'machine' || layersBarManualTab === activeTab)
                  ? 'border-[var(--accent)]/60 text-[var(--text-primary)] bg-[var(--accent-soft)]'
                  : 'border-hairline surface-panel text-muted hover:text-[var(--text-primary)]'
              }`}
              title="Mostrar/ocultar tabela Cortes & Camadas (aparece automaticamente na aba Máquina)"
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Camadas</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (zenMode) {
                setZenMode(false);
                setSidebarCollapsed(false);
              } else {
                setZenMode(true);
                setSidebarCollapsed(true);
                setShowLayersBar(false);
              }
            }}
            className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
              zenMode
                ? 'border-[var(--accent)]/60 text-[var(--text-primary)] bg-[var(--accent-soft)]'
                : 'border-hairline surface-panel text-muted hover:text-[var(--text-primary)]'
            }`}
            title={zenMode ? 'Sair do modo Tela Limpa (Zen)' : 'Tela Limpa (Zen): esconde painéis laterais para área máxima'}
          >
            {zenMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">{zenMode ? 'Restaurar' : 'Tela Limpa'}</span>
          </button>
        </div>
      </div>

      {activeRemoteStationId && (() => {
        const activeSt = mergedRemoteStations.find((s) => s.id === activeRemoteStationId);
        return (
          <div className="px-4 py-1.5 bg-cyan-500/12 border-b border-cyan-500/35 text-cyan-100 text-[11px] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" style={{ animationDuration: '6s' }} />
              <span className="font-semibold truncate">
                Sincronização ao vivo com {activeSt?.stationName || 'PC Remoto'}
              </span>
              <span className="hidden md:inline text-cyan-200/75">
                — Toda alteração feita aqui (peças, camadas, material, foco, framing) atualiza o PC remoto automaticamente.
              </span>
              {remoteSyncLastAt && (
                <span className="font-mono text-[10px] text-cyan-300/80 shrink-0">
                  Último sync: {remoteSyncLastAt} ({remoteSyncLastBy})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setRemoteModalOpen(true)}
                className="px-2 py-0.5 rounded border border-cyan-400/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-100 font-medium"
              >
                Painel Remoto
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveRemoteStationId(null);
                  lastSyncedRevisionRef.current = 0;
                  lastSyncedFingerprintRef.current = '';
                  notify('Sincronização remota encerrada — trabalhando localmente.');
                }}
                className="px-2 py-0.5 rounded border border-hairline surface-panel text-muted hover:text-white"
              >
                Desconectar
              </button>
            </div>
          </div>
        );
      })()}

      {userProfile?.accountStatus === 'suspended' && (
        <div className="px-4 py-2 bg-red-500/15 border-b border-red-500/30 text-red-200 text-xs flex items-center justify-between">
          <span>
            Sua conta está temporariamente suspensa pelo administrador. O modo local continua disponível.
          </span>
          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            className="underline font-semibold"
          >
            Ver detalhes
          </button>
        </div>
      )}

      {/* Main Workspace: Full-Width Admin Dashboard OR Split CAD Workspace */}
      {activeTab === 'admin' && isAdmin && user ? (
        <Suspense fallback={<div className="flex-1 flex items-center justify-center text-xs text-muted">Carregando painel administrativo...</div>}>
          <AdminDashboardView
            currentAdminUid={user.uid}
            instanceId={instanceId}
            plans={saasPlans}
            onPlansUpdated={setSaasPlans}
            accessConfig={accessConfig}
            onSaveAccessConfig={saveAppAccessConfig}
            onNotify={notify}
          />
        </Suspense>
      ) : (
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Resizable & Collapsible Left Inspector Sidebar */}
        {!sidebarCollapsed && !zenMode && (
          <aside
            style={{ width: `${sidebarWidthPx}px` }}
            className="shrink-0 surface-panel flex flex-col min-h-0"
          >
          {activeTab === 'boxes' && (
            <BoxGeneratorPanel
              spec={boxSpec}
              traySpec={decorativeTraySpec}
              modelSpec={parametricModelSpec}
              activeGeneratorKind={
                sourceType === 'decorative-tray'
                  ? 'tray'
                  : sourceType === 'parametric-model'
                    ? 'model'
                    : 'box'
              }
              trayGenerating={trayGenerating}
              material={material}
              machine={machine}
              onChangeSpec={handleBoxSpecChange}
              onChangeTraySpec={handleTraySpecChange}
              onChangeModelSpec={handleModelSpecChange}
              onSelectModel={handleSelectParametricModel}
              onActivateGeneratorKind={handleActivateGeneratorKind}
              onGenerateCalibration={handleGenerateCalibration}
              onOpenMeshSlicer={() => {
                setSlicerInitialMesh(null);
                setMeshSlicerModalOpen(true);
              }}
            />
          )}
          {activeTab === 'studio' && (
            <DesignStudioPanel
              panels={panels}
              selectedPanelId={selectedPanelId}
              onSelectPanel={(id) => {
                setSelectedPanelId(id);
                if (id) {
                  const found = panels.find((p) => p.id === id);
                  if (found) setActiveSheetIndex(found.sheetIndex ?? 0);
                }
              }}
              patternConfig={patternConfig}
              onChangePatternConfig={setPatternConfig}
              onOpenPatternPicker={() => setPatternPickerOpen(true)}
              textElements={textElements}
              selectedTextId={selectedTextId}
              onSelectText={(id) => {
                setSelectedTextId(id);
                if (id) {
                  const found = textElements.find((t) => t.id === id);
                  if (found) setActiveSheetIndex(found.sheetIndex);
                }
              }}
              onAddText={handleAddText}
              onUpdateText={handleUpdateText}
              onDeleteText={handleDeleteText}
              onDuplicateText={handleDuplicateText}
              onCenterTextOnSelectedPanel={handleCenterTextOnSelectedPanel}
              sheetConfig={sheetConfig}
              activeSheetIndex={activeSheetIndex}
              sheetCount={sheetCount}
              machine={machine}
              material={material}
              onChangeSheetConfig={handleChangeSheetConfig}
              onRepackSheets={handleRepackSheets}
              onMovePanelToSheet={handleMovePanelToSheet}
              onChangePanelGroupRole={handleChangePanelGroupRole}
              onCreateStandalonePatternPanel={handleCreateStandalonePatternPanel}
              artworkElements={artworkElements}
              selectedArtworkId={selectedArtworkId}
              onSelectArtwork={(id) => {
                setSelectedArtworkId(id);
                if (id) {
                  const found = artworkElements.find((a) => a.id === id);
                  if (found) setActiveSheetIndex(found.sheetIndex);
                }
              }}
              onAddArtwork={handleAddArtwork}
              onUpdateArtwork={handleUpdateArtwork}
              onDeleteArtwork={handleDeleteArtwork}
              onCenterArtworkOnSelectedPanel={handleCenterArtworkOnSelectedPanel}
              onApplyEngraveLayerParams={handleApplyPhotoEngraveLayerParams}
              onOpenCsvBatch={() => setCsvBatchModalOpen(true)}
            />
          )}
          {activeTab === 'vectorizer' && (
            <VectorizerPanel
              material={material}
              machine={machine}
              onApplyVectorPanel={handleApplyVectorPanel}
              onApplyEngraveLayerParams={handleApplyPhotoEngraveLayerParams}
            />
          )}
          {activeTab === 'validator' && (
            <ValidatorPanel
              panels={effectivePanelsFull}
              issues={validationIssues}
              focusedIssueId={focusedIssueId}
              material={material}
              machine={machine}
              metrics={costMetrics}
              aiAudit={aiAudit}
              preCutGate={preCutGate}
              lastFixDetails={lastFixDetails}
              referenceContext={projectReferenceContext}
              onChangeReferenceContext={setProjectReferenceContext}
              onFocusIssue={focusValidationIssueOnCanvas}
              onAutoFix={handleAutoFix}
              onFixSingleIssue={handleFixSingleIssue}
              onApplyDetectedThickness={handleApplyDetectedThickness}
              onImportPanels={handleImportPanels}
              onImportLacProject={handleImportLacProject}
              onImportUniversalProject={(res) => handleImportUniversalResult(res, 'split')}
              onOpenExternalImportModal={() => setExternalImportModalOpen(true)}
              onOpenLassoAtIssue={handleOpenLassoAtIssue}
              onRunAiAudit={handleRunAiAudit}
              onApplyAiParams={(k, s, p, passes) => handleApplyCalibrationNumbers(k, s, p, passes)}
              onApplyAuditProposals={handleApplyAuditProposals}
              onFocusAiRisk={focusAiRiskOnCanvas}
              manualCutOverride={manualCutOverride}
              onToggleManualCutOverride={(next) => {
                setManualCutOverride(next);
                notify(
                  next
                    ? 'Corte liberado manualmente (atenção: erros críticos ignorados por sua conta e risco).'
                    : 'Bloqueio de segurança pré-corte reativado.'
                );
              }}
              appliedAuditLog={validatorAppliedLog}
              onChangeAppliedAuditLog={setValidatorAppliedLog}
            />
          )}
          {activeTab === 'copilot' && (
            <CopilotPanel
              material={material}
              machine={machine}
              boxSpec={boxSpec}
              onApplyBoxSpec={(partial) => {
                const merged: ParametricBoxSpec = { ...boxSpec, ...partial };
                handleBoxSpecChange(merged);
                setActiveTab('boxes');
                setViewportMode('split');
                notify('Especificações da IA aplicadas à caixa paramétrica.');
              }}
              onApplySvgPanels={(nextPanels, name, svg) => {
                handleImportPanels(nextPanels, name, svg);
                setViewportMode('2d');
              }}
              onApplyRecommendedParams={(p) =>
                handleApplyCalibrationNumbers(p.kerfMm, p.cutSpeedMmMin, p.cutPowerPct, p.cutPasses, p.zStepMm)
              }
            />
          )}
          {activeTab === 'machine' && (
            <MachineControlPanel
              machine={machine}
              machines={machines}
              material={material}
              sheetConfig={sheetConfig}
              onSelectMachine={handleSelectMachine}
              machineState={effectiveMachineState}
              remoteTargetStation={activeRemoteStation}
              onConnectUsb={handleMachineConnectUsb}
              onConnectVirtual={handleMachineConnectVirtual}
              onDisconnect={handleMachineDisconnect}
              onHome={handleMachineHome}
              onJog={handleMachineJog}
              onSetWorkOrigin={handleMachineSetWorkOrigin}
              onGoToOrigin={handleMachineGoToOrigin}
              onSendCommand={handleMachineSendCommand}
              onRunMacro={handleMachineRunMacro}
              onPauseJob={handleMachinePause}
              onResumeJob={handleMachineResume}
              onCancelJob={handleMachineCancelJob}
              onEmergencyStop={handleMachineEmergencyStop}
              onAdjustFeedOverride={handleMachineFeedOverride}
              onAdjustPowerOverride={handleMachinePowerOverride}
              consoleLogs={consoleLogs}
              gcodeProgram={gcodeProgram}
              startFrom={startFrom}
              jobOrigin={jobOrigin}
              onChangeStartFrom={setStartFrom}
              onChangeJobOrigin={setJobOrigin}
              laserPresetMode={laserPresetMode}
              recommendation={laserRecommendation}
              onSelectPresetMode={handleSelectLaserPresetMode}
              detectedHardware={detectedHardware}
              machineSetupConfirmed={machineSetupConfirmed}
              onOpenMachineSetup={() => handleOpenMachineSetupModal(false)}
              onRequestStartCut={handleRequestStartCut}
              preCutGate={preCutGate}
              onAutoFixIssues={handleAutoFix}
              onFocusValidationIssue={focusValidationIssueOnCanvas}
              onOpenValidatorTab={() => setActiveTab('validator')}
              onOpenLassoForOpenVectors={() => {
                const firstOpen = validationIssues.find((i) => i.ruleCode === 'OPEN_PATH');
                if (firstOpen) {
                  handleOpenLassoAtIssue(firstOpen);
                } else {
                  setViewportMode('2d');
                  window.setTimeout(() => {
                    canvas2DRef.current?.activateLassoMode();
                  }, 60);
                }
              }}
              isSignedIn={Boolean(user)}
              onOpenAccountModal={() => setAccountOpen(true)}
              onOpenIphoneModal={() => setIphoneModalOpen(true)}
              stationId={instanceId}
              stationName={instanceLabel}
              onChangeStationName={(next) => setInstanceLabelState(setInstanceLabel(next))}
              hostStationEnabled={hostStationEnabled}
              onToggleHostStation={handleToggleHostStation}
              remoteStations={mergedRemoteStations}
              remoteJobs={remoteJobs}
              onDispatchRemoteJob={handleDispatchRemoteJob}
              onSendRemoteJobCommand={handleSendRemoteJobCommand}
              onDeleteRemoteStation={handleDeleteRemoteStation}
              onCleanupOfflineStations={handleCleanupOfflineStations}
              onDeleteRemoteJob={handleDeleteRemoteJob}
              onClearFinishedRemoteJobs={handleClearFinishedRemoteJobs}
              alignmentConfig={alignmentConfig}
              onChangeAlignmentConfig={handleChangeAlignmentConfig}
              focusActive={focusActive}
              focusRemainingSec={focusRemainingSec}
              framingActive={framingActive}
              framingCornerIndex={framingCornerIndex}
              onToggleFocus={() => void handleToggleFocus()}
              onRunFrame={(mode) => void handleRunFrame(mode)}
              onStopFrame={handleStopFrame}
              requestedBatchCopies={requestedBatchCopies}
              onChangeRequestedBatchCopies={setRequestedBatchCopies}
              batchCutState={batchCutState}
              onStartNextBatchCopy={handleStartNextBatchCopy}
              onCancelBatchQueue={handleCancelBatchQueue}
              manualCutOverride={manualCutOverride}
              onToggleManualCutOverride={(next) => {
                setManualCutOverride(next);
                notify(
                  next
                    ? 'Corte liberado manualmente — você assumiu o risco e pode iniciar mesmo com alertas.'
                    : 'Bloqueio de segurança pré-corte reativado.'
                );
              }}
              cutErrorLogs={cutErrorLogs}
              onResumeFromCutLog={handleResumeFromCutLog}
              onFocusCutStopOnCanvas={focusCutStopOnCanvas}
              onDeleteCutErrorLog={(id) => setCutErrorLogs((prev) => deleteCutErrorLog(prev, id))}
              onClearCutErrorLogs={() => {
                setCutErrorLogs(clearCutErrorLogs());
                setFocusedCutStopMarker(null);
                notify('Histórico de logs de erro de corte limpo.');
              }}
              onExportCutErrorLogs={handleExportCutErrorLogs}
              rotaryConfig={rotaryConfig}
              onChangeRotaryConfig={setRotaryConfig}
              cnc25DConfig={cnc25DConfig}
              onChangeCnc25DConfig={setCnc25DConfig}
              lightweightMode={lightweightMode}
              onToggleLightweightMode={setLightweightMode}
            />
          )}
          {activeTab === 'camera' && (
            <CameraMonitorPanel
              cameraOverlay={cameraOverlay}
              onChangeCameraOverlay={(patch) =>
                setCameraOverlay((prev) => ({ ...prev, ...patch }))
              }
              onResetCameraCalibration={() =>
                setCameraOverlay((prev) => ({
                  ...prev,
                  opacity: 0.65,
                  scale: 1,
                  offsetXMm: 0,
                  offsetYMm: 0,
                  rotationDeg: 0,
                  flipX: false,
                  flipY: false,
                  fitToSheet: true,
                }))
              }
              webcamActive={
                laserCameraStation
                  ? Boolean(effectiveRemoteLiveFeed?.cameraActive)
                  : webcamActive
              }
              webcamError={webcamError}
              availableCameras={availableCameras}
              onRefreshCameras={() => void handleRefreshCameras()}
              onStartWebcam={(devId) => {
                if (laserCameraStation) {
                  setViewportMode('webcam');
                  void sendRelayCameraCommand(laserCameraStation.id, 'start');
                  void sendRemoteCameraCommand(laserCameraStation.id, 'start', {
                    stationName: laserCameraStation.stationName,
                    machineName: laserCameraStation.machineName,
                    projectName,
                    materialName: material.name,
                  });
                  notify(`Solicitando câmera da máquina laser em "${laserCameraStation.stationName}"...`);
                  return;
                }
                void handleStartWebcam(devId);
              }}
              onStopWebcam={() => {
                if (laserCameraStation) {
                  void sendRelayCameraCommand(laserCameraStation.id, 'stop');
                  void sendRemoteCameraCommand(laserCameraStation.id, 'stop');
                  notify(`Desligando câmera da máquina laser em "${laserCameraStation.stationName}"...`);
                  return;
                }
                handleStopWebcam();
              }}
              onCaptureBedSnapshot={() => {
                if (laserCameraStation) {
                  void sendRelayCameraCommand(laserCameraStation.id, 'snapshot');
                  void sendRemoteCameraCommand(laserCameraStation.id, 'snapshot');
                  notify(`Capturando quadro da máquina laser em "${laserCameraStation.stationName}"...`);
                  return;
                }
                handleCaptureBedSnapshot();
              }}
              isBroadcasting={Boolean(broadcastInfo)}
              broadcastError={broadcastError}
              broadcastShareUrl={broadcastShareUrl}
              broadcastViewers={broadcastViewers}
              onStartBroadcast={() => void handleStartBroadcast()}
              onStopBroadcast={() => void handleStopBroadcast()}
              instanceId={instanceId}
              instanceLabel={instanceLabel}
              onChangeInstanceLabel={(next) => setInstanceLabelState(setInstanceLabel(next))}
              isSignedIn={Boolean(user)}
              myActiveSessions={myActiveSessions}
              onRefreshMySessions={() => {
                listMyActiveMonitorSessions().then(setMyActiveSessions).catch(() => {});
              }}
              watchingSessionId={watchingSession?.id ?? null}
              onWatchSession={(sess) => setWatchingSession(sess)}
              onStopWatchingSession={() => setWatchingSession(null)}
              sheetConfig={sheetConfig}
              activeSheetIndex={activeSheetIndex}
              webcamVideoElement={webcamVideoRef.current}
              onApplyPrintCutPanels={(detectedPanels, snapshotUrl) => {
                pushHistory();
                setPanels(detectedPanels);
                setTextElements([]);
                setArtworkElements([]);
                setPatternConfig(DEFAULT_PATTERN_CONFIG);
                setSelectedTextId(null);
                setSelectedArtworkId(null);
                setProjectReferenceContext(EMPTY_PROJECT_REFERENCE_CONTEXT);
                setLastFixDetails([]);
                setValidatorAppliedLog([]);
                setCompletedSheetIndices([]);
                setMinSheetCount(1);
                setSourceType('imported-cad');
                setProjectName(`Print & Cut (${detectedPanels.length} adesivos)`);
                setRawSvgSource(exportToSvg(detectedPanels, layers));
                setAiAudit(null);
                setFocusedIssueId(null);
                setFocusedErrorPanelId(null);
                setCameraOverlay((prev) => ({
                  ...prev,
                  enabled: true,
                  sourceType: 'snapshot',
                  snapshotDataUrl: snapshotUrl,
                  fitToSheet: true,
                  opacity: 0.72,
                  scale: 1,
                  offsetXMm: 0,
                  offsetYMm: 0,
                  rotationDeg: 0,
                }));
                setStartFrom('absolute');
                setViewportMode('2d');
                notify(
                  `Print & Cut pronto: ${detectedPanels.length} contorno(s) de corte gerados exatamente sobre a folha!`
                );
                void logUserActivity({
                  category: 'camera',
                  action: 'camera.print_and_cut',
                  summary: `Print & Cut detectou ${detectedPanels.length} contorno(s) de adesivos via câmera`,
                  instanceId,
                });
              }}
            />
          )}
        </aside>
        )}

        {/* Draggable Sidebar Width Divider */}
        {!sidebarCollapsed && !zenMode && (
          <div
            role="separator"
            aria-orientation="vertical"
            title="Arraste para redimensionar o painel lateral"
            data-dragging={activeSplitter === 'sidebar' ? 'true' : 'false'}
            onPointerDown={() => setActiveSplitter('sidebar')}
            className="cad-splitter-v"
          />
        )}

        {/* Central Studio Area: Contextual Transform Bar + Left Tool Rail + Viewports + Objects/Booleans Panel + Cuts/Layers */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <input
            ref={quickImportInputRef}
            type="file"
            accept={`${SUPPORTED_IMPORT_ACCEPT},image/*`}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleQuickImportFile(f);
              e.target.value = '';
            }}
          />

          {viewportMode !== 'webcam' && !zenMode && (
            <ContextualTransformBar
              selectedPanels={activeSelectedPanels}
              hasAnySelection={
                activeSelectedPanels.length > 0 || Boolean(selectedTextId) || Boolean(selectedArtworkId)
              }
              clipboardCount={
                cadClipboard
                  ? cadClipboard.panels.length ||
                    cadClipboard.texts.length ||
                    cadClipboard.artworks.length
                  : 0
              }
              clipboardMode={cadClipboard?.mode ?? null}
              sheetCount={sheetCount}
              activeSheetIndex={activeSheetIndex}
              onCopySelected={handleCopySelected}
              onCutSelected={handleCutSelected}
              onPasteClipboard={handlePasteClipboard}
              onSendSelectedToSheet={handleSendSelectedToSheet}
              onMultiplyBatch={handleMultiplyBatch}
              onMirror={handleMirrorSelected}
              onAlign={handleAlignSelected}
              onDistribute={handleDistributeSelected}
              onZOrder={handleZOrderSelected}
              onCreateGridArray={handleCreateGridArrayAction}
              onCreateCircularArray={handleCreateCircularArrayAction}
              onCreateOutline={handleCreateOutlineAction}
              onSimplifyPaths={handleSimplifySelectedPaths}
              onResizeSelectedNumeric={handleResizeSelectedNumeric}
              onMoveSelectedNumeric={handleMoveSelectedNumeric}
              onRotateSelected={handleRotateSelectedAction}
              onApplyCornerRadius={handleApplyCornerRadiusAction}
              onTrueShapeNest={() => void handleTrueShapeNest()}
              onOpenSlotResizer={() => setSlotResizerModalOpen(true)}
              onOpenCsvBatch={() => setCsvBatchModalOpen(true)}
              onApplyDogbones={handleApplyDogbonesSelected}
              onOpenProjectInfo={handleOpenProjectInfoModal}
              showObjectsPanel={showObjectsPanel}
              onToggleObjectsPanel={() => setShowObjectsPanel((v) => !v)}
            />
          )}

          <div className="flex-1 min-h-0 flex overflow-hidden">
            {(viewportMode === '2d' || viewportMode === 'split') && (
              <LeftToolRail
                activeTool={activeDrawTool}
                drawRole={drawRole}
                onChangeDrawRole={setDrawRole}
                onSelectTool={(tool) => {
                  setActiveDrawTool(tool);
                  canvas2DRef.current?.setToolMode(tool);
                }}
                onTriggerImport={() => setExternalImportModalOpen(true)}
                onInsertShape={handleInsertShapePreset}
                onAddText={() => {
                  setActiveTab('studio');
                  handleAddText();
                }}
                onOpenQrModal={() => setQrModalOpen(true)}
                onOpenCalibrationModal={() => setCalibrationModalOpen(true)}
              />
            )}

            <div ref={splitContainerRef} className="flex-1 min-w-0 flex overflow-hidden">
              {(viewportMode === '2d' || viewportMode === 'split') && (
                <div
                  style={
                    viewportMode === 'split'
                      ? { width: `${Math.round(splitRatio * 100)}%` }
                      : undefined
                  }
                  className={
                    viewportMode === 'split'
                      ? 'h-full min-w-0 shrink-0'
                      : 'w-full h-full min-w-0'
                  }
                >
                  <Canvas2DViewport
                    ref={canvas2DRef}
                    panels={activeSheetPanelsFor2D}
                    allPanelsCountBySheet={allPanelsCountBySheet}
                    textElements={textElements}
                    artworkElements={artworkElements}
                    layers={layers}
                    machine={machine}
                    sheetConfig={sheetConfig}
                    activeSheetIndex={activeSheetIndex}
                    sheetCount={sheetCount}
                    onSelectSheet={setActiveSheetIndex}
                    onAddSheet={handleAddSheet}
                    onRepackSheets={handleRepackSheets}
                    issues={validationIssues}
                    focusedIssueId={focusedIssueId}
                    focusedErrorPanelId={focusedErrorPanelId}
                    cutStopMarker={focusedCutStopMarker}
                    lightweightMode={lightweightMode}
                    theme={theme}
                    machineState={effectiveMachineState}
                    selectedPanelId={selectedPanelId}
                    selectedPanelIds={activeSelectedIds}
                    selectedTextId={selectedTextId}
                    selectedArtworkId={selectedArtworkId}
                    onSelectPanel={handleSelectPanelMulti}
                    onSelectText={(id) => {
                      setSelectedTextId(id);
                      if (id && activeTab !== 'studio') setActiveTab('studio');
                    }}
                    onSelectArtwork={(id) => {
                      setSelectedArtworkId(id);
                      if (id && activeTab !== 'studio') setActiveTab('studio');
                    }}
                    onMovePanel={handleMovePanel}
                    onMovePanelsMulti={handleMovePanelsMulti}
                    onResizePanel={handleResizePanel}
                    onUpdateText={handleUpdateText}
                    onUpdateArtwork={handleUpdateArtwork}
                    cameraOverlay={{ ...cameraOverlay, enabled: false }}
                    cameraVideoElement={webcamVideoRef.current}
                    cameraUrlImageElement={cameraUrlImgRef.current}
                    onLassoWeld={handleLassoWeld}
                    canUndo={undoStack.length > 0}
                    onUndo={handleUndo}
                    canRedo={redoStack.length > 0}
                    onRedo={handleRedo}
                    onBeginTransform={pushHistory}
                    drawRole={drawRole}
                    onToolModeChange={setActiveDrawTool}
                    onAddDrawnPanel={(p) => handleInsertStudioPanel(p)}
                    gcodeProgram={gcodeProgram}
                    clipboardCount={
                      cadClipboard
                        ? cadClipboard.panels.length ||
                          cadClipboard.texts.length ||
                          cadClipboard.artworks.length
                        : 0
                    }
                    clipboardMode={cadClipboard?.mode ?? null}
                    onPasteClipboard={handlePasteClipboard}
                    onUpdatePanelPaths={handleUpdatePanelPaths}
                  />
                </div>
              )}

              {viewportMode === 'split' && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  title="Arraste para ajustar a proporção 2D / 3D"
                  data-dragging={activeSplitter === 'split' ? 'true' : 'false'}
                  onPointerDown={() => setActiveSplitter('split')}
                  className="cad-splitter-v"
                />
              )}

              {(viewportMode === '3d' || viewportMode === 'split') && (
                <div className={viewportMode === 'split' ? 'flex-1 h-full min-w-0' : 'w-full h-full min-w-0'}>
                  <Viewport3D
                    ref={viewport3DRef}
                    panels={effectivePanelsFor3D}
                    material={material}
                    fitMode={activeFitMode}
                    kerfCompensation={activeKerfCompensation}
                    theme={theme}
                    boxDims={
                      sourceType === 'parametric-box' ||
                      sourceType === 'decorative-tray' ||
                      sourceType === 'parametric-model'
                        ? dualMonitorBoxDims
                        : undefined
                    }
                    selectedPanelId={selectedPanelId}
                    onSelectPanel={(id) => {
                      setSelectedPanelId(id);
                      setSelectedPanelIds(id ? [id] : []);
                    }}
                    onUpdatePanel3D={handleUpdatePanel3D}
                    onAutoReassemble3D={handleAutoReassemble3D}
                    onAutoNest2D={handleRepackSheets}
                    reassemblySummary={reassemblySummary}
                    onApplyPatternToFace={(panelId) => {
                      setSelectedPanelId(panelId);
                      setSelectedPanelIds([panelId]);
                      setActiveTab('studio');
                      setPatternPickerOpen(true);
                    }}
                    onAddTextToFace={handleAddTextToFace3D}
                    onRotateFace2D={(panelId) => {
                      setSelectedPanelId(panelId);
                      setSelectedPanelIds([panelId]);
                      handleRotateSelectedAction(90);
                    }}
                    onOpenSlotResizer={() => setSlotResizerModalOpen(true)}
                  />
                </div>
              )}

              {viewportMode === 'gcode' && (
                <div className="w-full h-full min-w-0">
                  <GCodeSimulatorViewport
                    ref={gcodeSimRef}
                    program={gcodeProgram}
                    machine={machine}
                    theme={theme}
                    machineState={effectiveMachineState}
                    activeCutProgram={
                      isControllingRemote
                        ? remoteLiveProgram
                        : activeCutSession?.program ?? null
                    }
                    activeCutSheetIndex={
                      isControllingRemote
                        ? remoteLiveCutMeta?.sheetIndex ?? null
                        : activeCutSession?.sheetIndex ?? null
                    }
                    liveCutMeta={isControllingRemote ? remoteLiveCutMeta : localLiveCutMeta}
                    sheetCount={sheetCount}
                    activeSheetIndex={activeSheetIndex}
                    sheetPanelCounts={sheetPanelCounts}
                    completedSheetIndices={completedSheetIndices}
                    onSelectSheet={(idx) => setActiveSheetIndex(idx)}
                    remoteStationName={isControllingRemote ? activeRemoteStation?.stationName ?? null : null}
                  />
                </div>
              )}

              {viewportMode === 'webcam' && (
                <div className="w-full h-full min-w-0">
                  <WebcamStudioViewport
                    webcamActive={webcamActive}
                    webcamError={webcamError}
                    webcamVideoElement={webcamVideoRef.current}
                    cameraUrlImageElement={cameraUrlImgRef.current}
                    cameraStreamUrl={cameraOverlay.streamUrl}
                    cameraSourceType={cameraOverlay.sourceType}
                    snapshotDataUrl={cameraOverlay.snapshotDataUrl ?? undefined}
                    onStartWebcam={() => void handleStartWebcam(cameraOverlay.deviceId || undefined)}
                    onStopWebcam={handleStopWebcam}
                    onCaptureSnapshot={handleCaptureBedSnapshot}
                    onUploadBedPhoto={(dataUrl) => {
                      setCameraOverlay((prev) => ({
                        ...prev,
                        sourceType: 'snapshot',
                        snapshotDataUrl: dataUrl,
                        enabled: true,
                      }));
                      notify('Foto da mesa carregada — clique em Auto-Detectar Chapa ou ajuste os pinos.');
                    }}
                    activeRemoteStation={laserCameraStation}
                    remoteLiveFeed={effectiveRemoteLiveFeed}
                    onRequestRemoteCamera={(cmd: RemoteCameraCommand) => {
                      if (!laserCameraStation) return;
                      void sendRelayCameraCommand(laserCameraStation.id, cmd);
                      void sendRemoteCameraCommand(laserCameraStation.id, cmd, {
                        stationName: laserCameraStation.stationName,
                        machineName: laserCameraStation.machineName,
                        projectName,
                        materialName: material.name,
                      });
                      notify(
                        cmd === 'start'
                          ? `Solicitando câmera da máquina laser em "${laserCameraStation.stationName}"...`
                          : cmd === 'stop'
                            ? `Desligando câmera da máquina laser em "${laserCameraStation.stationName}"...`
                            : `Capturando quadro da máquina laser em "${laserCameraStation.stationName}"...`
                      );
                    }}
                    panels={panels}
                    textElements={textElements}
                    artworkElements={artworkElements}
                    layers={layers}
                    sheetConfig={sheetConfig}
                    activeSheetIndex={activeSheetIndex}
                    machine={machine}
                    calibration={webcamCalibration}
                    onChangeCalibration={(patch) =>
                      setWebcamCalibration((prev) => ({ ...prev, ...patch }))
                    }
                    onBeginDragTransform={pushHistory}
                    onNudgeProjectMm={handleNudgeActiveSheetProjectMm}
                    onFitProjectToSheet={handleFitProjectToSheet}
                    machineState={effectiveMachineState}
                    alignmentConfig={alignmentConfig}
                    focusActive={focusActive}
                    focusRemainingSec={focusRemainingSec}
                    framingActive={framingActive}
                    onToggleFocus={() => void handleToggleFocus()}
                    onRunFrame={(mode) => void handleRunFrame(mode)}
                    onStopFrame={handleStopFrame}
                    onBackToCad={() => setViewportMode('2d')}
                    onNestIntoScrapZones={(zones) => void handleNestIntoScrapZones(zones)}
                  />
                </div>
              )}
            </div>

            {showObjectsPanel && (viewportMode === '2d' || viewportMode === 'split') && (
              <ObjectsBooleansPanel
                panels={panels.filter((p) => (p.sheetIndex ?? 0) === activeSheetIndex)}
                allPanels={panels}
                activeSheetIndex={activeSheetIndex}
                onSelectSheet={(idx) => setActiveSheetIndex(idx)}
                patternTargetIds={patternConfig.enabled ? patternConfig.targetPanelIds : []}
                textElements={textElements.filter((t) => t.sheetIndex === activeSheetIndex && t.enabled)}
                selectedPanelIds={activeSelectedIds}
                selectedTextId={selectedTextId}
                onSelectPanel={(id, additive) => handleSelectPanelMulti(id, additive)}
                onSelectText={(id) => {
                  setSelectedTextId(id);
                  if (id && activeTab !== 'studio') setActiveTab('studio');
                }}
                onToggleHidden={handleTogglePanelHidden}
                onToggleLocked={handleTogglePanelLocked}
                onChangePanelRole={handleChangeSinglePanelRole}
                onDeletePanel={handleDeletePanelById}
                onRotatePanel={handleRotateSinglePanel}
                onTogglePatternForPanel={handleTogglePatternOnPanel}
                onSplitSelectedPanel={() => handleSplitPanelIntoParts()}
                canSplitSelected={
                  activeSelectedPanels.length === 1 &&
                  !activeSelectedPanels[0].locked &&
                  canSplitPanelIntoParts(activeSelectedPanels[0])
                }
                onGroupSelected={handleGroupSelected}
                onUngroupSelected={handleUngroupSelected}
                onBooleanOp={handleBooleanOperationAction}
              />
            )}
          </div>

          {showLayersBar &&
            !zenMode &&
            !floatingModules.includes('layers') &&
            viewportMode !== 'webcam' &&
            activeTab !== 'camera' &&
            (activeTab === 'machine' || layersBarManualTab === activeTab) && (
            <CutsLayersBar
              layers={layers}
              machine={machine}
              material={material}
              laserPresetMode={laserPresetMode}
              recommendation={laserRecommendation}
              onSelectPresetMode={handleSelectLaserPresetMode}
              onOpenMachineSetup={() => handleOpenMachineSetupModal(false)}
              onUpdateLayer={handleUpdateLayer}
            />
          )}
        </main>
      </div>
      )}

      {/* Modals (lazy-loaded & mounted ONLY when open to minimize initial HTTP requests) */}
      <Suspense fallback={null}>
      {patternPickerOpen && <PatternPickerModal
        open={patternPickerOpen}
        selectedPatternId={patternConfig.patternId}
        onSelect={(patId) => {
          pushHistory();
          const defaultTargets =
            patternConfig.targetPanelIds.length > 0
              ? patternConfig.targetPanelIds
              : panels.some((p) => p.id === 'panel-lid')
              ? ['panel-lid']
              : panels[0]
              ? [panels[0].id]
              : [];
          setPatternConfig((prev) => ({
            ...prev,
            enabled: true,
            patternId: patId,
            targetPanelIds: defaultTargets,
          }));
          const patDef = PATTERN_CATALOG.find((p) => p.id === patId);
          notify(`Padrão "${patDef?.name ?? patId}" aplicado às peças selecionadas.`);
          void logUserActivity({
            category: 'pattern',
            action: 'pattern.apply',
            summary: `Padrão "${patDef?.name ?? patId}" aplicado em "${projectName}"`,
            instanceId,
          });
        }}
        onClose={() => setPatternPickerOpen(false)}
      />}

      {shortcutsOpen && <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        shortcutMap={shortcutMap}
        onUpdateShortcutMap={handleUpdateShortcutMap}
        onExecuteAction={executeShortcutAction}
      />}

      {qrModalOpen && <CodeGeneratorModal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        activeSheetIndex={activeSheetIndex}
        defaultX={Math.max(12, Math.min(sheetConfig.widthMm - 60, 24 + (panels.length % 5) * 10))}
        defaultY={Math.max(12, Math.min(sheetConfig.heightMm - 60, 24 + (panels.length % 5) * 10))}
        onInsertPanel={(pnl) => handleInsertStudioPanel(pnl, `${pnl.label} adicionado na chapa.`)}
      />}

      {calibrationModalOpen && <MaterialCalibrationModal
        open={calibrationModalOpen}
        onClose={() => setCalibrationModalOpen(false)}
        activeMaterial={material}
        materials={materials}
        activeSheetIndex={activeSheetIndex}
        defaultX={14}
        defaultY={14}
        onGenerateMatrix={(pnl) => {
          handleInsertStudioPanel(
            pnl,
            `Matriz "${pnl.label}" gerada com potência e velocidade individuais no G-Code!`
          );
        }}
      />}

      {projectInfoOpen && <ProjectInfoModal
        open={projectInfoOpen}
        onClose={() => setProjectInfoOpen(false)}
        projectName={projectName}
        onChangeProjectName={setProjectName}
        info={projectInfoMeta}
        onChangeInfo={setProjectInfoMeta}
        material={material}
        machine={machine}
        sheetConfig={sheetConfig}
        metrics={costMetrics}
        panelLabels={panels.map((p) => p.label)}
        previewDataUrl={projectInfoPreview}
      />}

      {firstCutModalOpen && <FirstCutSetupModal
        open={firstCutModalOpen}
        isFirstCutTrigger={firstCutTriggerMode}
        currentMachine={machine}
        currentMaterial={material}
        currentPresetMode={laserPresetMode}
        jobContext={laserJobContext}
        initialDetectedHardware={detectedHardware}
        remoteTargetStation={activeRemoteStation}
        onRequestRemoteConnectUsb={() => void handleMachineConnectUsb(false, true)}
        onClose={() => {
          setFirstCutModalOpen(false);
          setPendingStartCutAfterSetup(false);
        }}
        onConfirm={handleConfirmMachineSetup}
      />}

      {exportOpen && <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        projectName={projectName}
        panels={effectivePanelsFull}
        layers={layers}
        material={material}
        machine={machine}
        boxSpec={sourceType === 'parametric-box' ? boxSpec : undefined}
        sheetConfig={sheetConfig}
        sheetCount={sheetCount}
        activeSheetIndex={activeSheetIndex}
        patternConfig={patternConfig}
        textElements={textElements}
        artworkElements={artworkElements}
        metrics={costMetrics}
        startFrom={startFrom}
        jobOrigin={jobOrigin}
        onChangePostProcessor={handleChangePostProcessor}
        onOpenQuoteModal={() => setQuoteOpen(true)}
        validationIssues={validationIssues}
        onAutoFixIssues={handleAutoFix}
        onFocusIssue={focusValidationIssueOnCanvas}
      />}

      {quoteOpen && <QuoteModal
        open={quoteOpen}
        projectName={projectName}
        material={material}
        machine={machine}
        sheet={sheetConfig}
        metrics={costMetrics}
        onClose={() => setQuoteOpen(false)}
      />}

      {libraryOpen && <LibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        user={user}
        driveAccessToken={driveAccessToken}
        projectName={projectName}
        sheetCount={sheetCount}
        localProjects={localProjects}
        cloudProjects={cloudProjects}
        cloudLoading={cloudLoading}
        cloudError={cloudError}
        materials={materials}
        activeMaterial={material}
        activeMachine={machine}
        layers={layers}
        sheetConfig={sheetConfig}
        criticalIssuesCount={criticalIssuesCount}
        onSignIn={async () => {
          setCloudError(null);
          try {
            const res = await signInWithGoogle();
            setDriveAccessToken(res.accessToken);
            notify(
              res.accessToken
                ? 'Google Drive e nuvem Firebase conectados com sucesso.'
                : 'Login Google concluído — nuvem Firebase pronta.'
            );
          } catch (err) {
            setCloudError(err instanceof Error ? err.message : 'Falha no login Google.');
            throw err;
          }
        }}
        onSignOut={async () => {
          await signOutGoogle();
          setDriveAccessToken(null);
          notify('Sessão Google encerrada (modo local mantido).');
        }}
        onDriveTokenExpired={() => {
          clearDriveAccessToken();
          setDriveAccessToken(null);
        }}
        onSaveLocal={handleSaveLocal}
        onSaveCloud={handleSaveCloud}
        onCatalogReviewed={handleCatalogReviewed}
        onUploadReviewedToDrive={handleUploadReviewedToDrive}
        onOpenDriveFile={handleOpenDriveFile}
        onBatchCatalogReviewed={handleBatchCatalogReviewed}
        onLogDriveActivity={(action, summary, details) => {
          void logUserActivity({
            category: 'drive',
            action,
            summary,
            details,
            instanceId,
          });
        }}
        onLoadProject={handleLoadProject}
        onDeleteProject={handleDeleteProject}
        onImportEditableJson={handleImportEditableJson}
        onImportLacFile={async (buf, fileName) => {
          try {
            const res = await importExternalProjectBuffer(buf, fileName);
            handleImportUniversalResult(res, res.panels.length > 1 ? 'split' : '2d');
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Erro ao abrir projeto externo.');
          }
        }}
        onSaveCustomMaterial={(newMat) => {
          const updatedCustom = saveCustomMaterial(newMat);
          setMaterials([...updatedCustom, ...DEFAULT_MATERIALS]);
          handleSelectMaterial(newMat);
        }}
      />}

      {externalImportModalOpen && <ExternalImportModal
        open={externalImportModalOpen}
        currentThicknessMm={material.thicknessMm}
        material={material}
        machine={machine}
        onClose={() => setExternalImportModalOpen(false)}
        onCommitImport={handleCommitExternalImport}
        onOpenMeshSlicer={() => {
          setSlicerInitialMesh(null);
          setMeshSlicerModalOpen(true);
        }}
      />}

      {csvBatchModalOpen && (
        <Suspense fallback={null}>
          <CsvBatchModal
            open={csvBatchModalOpen}
            onClose={() => setCsvBatchModalOpen(false)}
            panels={panels}
            textElements={textElements}
            sheetConfig={sheetConfig}
            onApplyBatch={handleApplyCsvBatch}
          />
        </Suspense>
      )}

      {slotResizerModalOpen && (
        <Suspense fallback={null}>
          <SlotResizerModal
            open={slotResizerModalOpen}
            onClose={() => setSlotResizerModalOpen(false)}
            panels={panels}
            currentMaterialThicknessMm={material.thicknessMm}
            onApplyResize={handleApplySlotResize}
          />
        </Suspense>
      )}

      {meshSlicerModalOpen && (
        <Suspense fallback={null}>
          <MeshSlicerModal
            open={meshSlicerModalOpen}
            onClose={() => setMeshSlicerModalOpen(false)}
            initialMesh={slicerInitialMesh}
            materialThicknessMm={material.thicknessMm}
            sheetConfig={sheetConfig}
            onApplySlicedPanels={handleApplySlicedMesh3D}
          />
        </Suspense>
      )}

      {accountOpen && <AccountAuthModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        user={user}
        userProfile={userProfile}
        plans={saasPlans}
        cloudProjectsCount={cloudProjects.length}
        instanceLabel={instanceLabel}
        instanceId={instanceId}
        onAuthSuccess={notify}
        onSignOut={async () => {
          await signOutGoogle();
          setDriveAccessToken(null);
          notify('Sessão encerrada.');
        }}
        onOpenAdminPanel={() => setActiveTab('admin')}
      />}

      {iphoneModalOpen && <IphonePairModal
        open={iphoneModalOpen}
        onClose={() => setIphoneModalOpen(false)}
        onOpenIphonePreviewHere={() => {
          setIphoneModalOpen(false);
          onEnterIphoneMode();
        }}
      />}

      {remoteModalOpen && <RemoteStationConnectModal
        open={remoteModalOpen}
        onClose={() => setRemoteModalOpen(false)}
        isLoggedIn={Boolean(user)}
        userEmail={user?.email}
        onOpenAccountLogin={() => setAccountOpen(true)}
        currentInstanceId={instanceId}
        currentInstanceLabel={instanceLabel}
        onChangeInstanceLabel={(next) => setInstanceLabelState(setInstanceLabel(next))}
        localMachineConnected={machineState.connected}
        hostStationEnabled={hostStationEnabled}
        onToggleHostStation={handleToggleHostStation}
        remoteStations={mergedRemoteStations}
        remoteJobs={remoteJobs}
        activeRemoteStationId={activeRemoteStationId}
        onAssumeRemoteStation={handleAssumeRemoteStation}
        onDisconnectRemoteStation={() => {
          setActiveRemoteStationId(null);
          lastSyncedRevisionRef.current = 0;
          lastSyncedFingerprintRef.current = '';
          notify('Desvinculado do computador remoto.');
        }}
        onSendCurrentProjectToStation={handleDispatchRemoteJob}
        onSendRemoteJobCommand={handleSendRemoteJobCommand}
        onDeleteRemoteStation={handleDeleteRemoteStation}
        onCleanupOfflineStations={handleCleanupOfflineStations}
        onDeleteRemoteJob={handleDeleteRemoteJob}
        projectName={projectName}
        gcodeLineCount={gcodeProgram.lines.length}
      />}

      {Boolean(unsavedPrompt) && <UnsavedProjectPromptModal
        open={Boolean(unsavedPrompt)}
        projectName={projectName}
        panelCount={panels.length}
        sheetCount={sheetCount}
        targetDescription={unsavedPrompt?.targetDescription ?? ''}
        isSignedIn={Boolean(user)}
        onSaveAndContinue={async (alsoCloud) => {
          handleSaveLocal();
          if (alsoCloud && user) {
            await handleSaveCloud();
          }
          const proceed = unsavedPrompt?.onProceed;
          setUnsavedPrompt(null);
          if (proceed) await proceed();
        }}
        onDiscardAndContinue={() => {
          const proceed = unsavedPrompt?.onProceed;
          setUnsavedPrompt(null);
          if (proceed) void proceed();
        }}
        onCancel={() => setUnsavedPrompt(null)}
      />}

      {autosaveModalOpen && <AutosaveRecoveryModal
        open={autosaveModalOpen}
        isCrashPrompt={autosaveCrashPrompt}
        entries={autosaveHistory}
        lastAutosaveAt={lastAutosaveAt}
        nextAutosaveSeconds={nextAutosaveSeconds}
        onRestoreEntry={(entry) => {
          pushHistory();
          applyFullWorkspaceSnapshotData(entry.data);
          dismissPendingCrashRecovery(entry.fingerprint);
          setLastSavedFingerprint(entry.fingerprint);
          setAutosaveModalOpen(false);
          setAutosaveCrashPrompt(false);
          notify(`Backup "${entry.projectName}" restaurado com sucesso!`);
        }}
        onCreateManualBackupNow={() => {
          createRecoveryBackup('manual-backup', false);
        }}
        onClearHistory={() => {
          clearAllAutosaveHistory();
          setAutosaveHistory([]);
          setLastAutosaveAt(null);
          notify('Histórico local de backups automáticos limpo.');
        }}
        onDismiss={() => {
          dismissPendingCrashRecovery(latestFingerprintRef.current);
          setAutosaveModalOpen(false);
          setAutosaveCrashPrompt(false);
        }}
      />}
      </Suspense>

      {/* Modular Floating Panels (draggable, resizable, or pop-out to 2nd Monitor) */}
      <Suspense fallback={null}>
      {floatingModules.map((modId, idx) => {
        const zRank = Math.max(0, floatingZOrder.indexOf(modId));
        return (
          <FloatingModuleWindow
            key={modId}
            moduleId={modId}
            zIndex={40 + zRank}
            initialX={Math.max(80, window.innerWidth - 610 - idx * 36)}
            initialY={88 + idx * 32}
            onFocus={() => bringFloatingToFront(modId)}
            onDockBack={() => toggleFloatingModule(modId)}
          >
            {modId === '3d' && (
              <Viewport3D
                panels={effectivePanelsFor3D}
                material={material}
                fitMode={activeFitMode}
                kerfCompensation={activeKerfCompensation}
                theme={theme}
                boxDims={dualMonitorBoxDims}
                selectedPanelId={selectedPanelId}
                onSelectPanel={(id) => {
                  setSelectedPanelId(id);
                  setSelectedPanelIds(id ? [id] : []);
                }}
                onUpdatePanel3D={handleUpdatePanel3D}
                onAutoReassemble3D={handleAutoReassemble3D}
                onAutoNest2D={handleRepackSheets}
                reassemblySummary={reassemblySummary}
                onApplyPatternToFace={(panelId) => {
                  setSelectedPanelId(panelId);
                  setSelectedPanelIds([panelId]);
                  setActiveTab('studio');
                  setPatternPickerOpen(true);
                }}
                onAddTextToFace={handleAddTextToFace3D}
                onRotateFace2D={(panelId) => {
                  setSelectedPanelId(panelId);
                  setSelectedPanelIds([panelId]);
                  handleRotateSelectedAction(90);
                }}
                onOpenSlotResizer={() => setSlotResizerModalOpen(true)}
              />
            )}
            {modId === '2d' && (
              <Canvas2DViewport
                panels={activeSheetPanelsFor2D}
                allPanelsCountBySheet={allPanelsCountBySheet}
                textElements={textElements}
                artworkElements={artworkElements}
                layers={layers}
                machine={machine}
                sheetConfig={sheetConfig}
                activeSheetIndex={activeSheetIndex}
                sheetCount={sheetCount}
                onSelectSheet={setActiveSheetIndex}
                onAddSheet={handleAddSheet}
                onRepackSheets={handleRepackSheets}
                issues={validationIssues}
                focusedIssueId={focusedIssueId}
                lightweightMode={lightweightMode}
                theme={theme}
                machineState={effectiveMachineState}
                selectedPanelId={selectedPanelId}
                selectedPanelIds={activeSelectedIds}
                onSelectPanel={handleSelectPanelMulti}
                onUpdatePanelPaths={handleUpdatePanelPaths}
                gcodeProgram={gcodeProgram}
              />
            )}
            {modId === 'gcode' && (
              <GCodeSimulatorViewport
                program={gcodeProgram}
                machine={machine}
                theme={theme}
                machineState={effectiveMachineState}
                activeCutProgram={
                  isControllingRemote ? remoteLiveProgram : activeCutSession?.program ?? null
                }
                activeCutSheetIndex={
                  isControllingRemote
                    ? remoteLiveCutMeta?.sheetIndex ?? null
                    : activeCutSession?.sheetIndex ?? null
                }
                liveCutMeta={isControllingRemote ? remoteLiveCutMeta : localLiveCutMeta}
                sheetCount={sheetCount}
                activeSheetIndex={activeSheetIndex}
                sheetPanelCounts={sheetPanelCounts}
                completedSheetIndices={completedSheetIndices}
                onSelectSheet={(idxSheet) => setActiveSheetIndex(idxSheet)}
                remoteStationName={isControllingRemote ? activeRemoteStation?.stationName ?? null : null}
              />
            )}
            {modId === 'camera' && (
              <div className="h-full w-full flex flex-col items-center justify-center p-3 bg-black/95">
                {effectiveRemoteLiveFeed?.frameDataUrl || cameraOverlay.snapshotDataUrl ? (
                  <img
                    src={effectiveRemoteLiveFeed?.frameDataUrl || cameraOverlay.snapshotDataUrl || ''}
                    alt="Câmera da máquina laser"
                    className="max-w-full max-h-full object-contain rounded"
                  />
                ) : (
                  <div className="text-center space-y-2 p-4">
                    <Camera className="w-8 h-8 text-zinc-500 mx-auto" />
                    <p className="text-xs text-zinc-300 font-medium">
                      Câmera da máquina sem transmissão ativa
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('camera');
                        setSidebarCollapsed(false);
                      }}
                      className="px-3 py-1.5 rounded-md btn-accent text-xs font-semibold"
                    >
                      Abrir Controle de Câmera
                    </button>
                  </div>
                )}
              </div>
            )}
            {modId === 'layers' && (
              <div className="p-2">
                <CutsLayersBar
                  layers={layers}
                  machine={machine}
                  material={material}
                  laserPresetMode={laserPresetMode}
                  recommendation={laserRecommendation}
                  onSelectPresetMode={handleSelectLaserPresetMode}
                  onOpenMachineSetup={() => handleOpenMachineSetupModal(false)}
                  onUpdateLayer={handleUpdateLayer}
                />
              </div>
            )}
          </FloatingModuleWindow>
        );
      })}

      {/* Floating PiP monitor when watching another computer on the same account */}
      {watchingSession && (
        <FloatingMonitorPip
          session={watchingSession}
          onClose={() => setWatchingSession(null)}
        />
      )}
      </Suspense>

      {/* Quiet completion toast */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg border border-[var(--accent)] surface-panel shadow-lg text-xs flex items-center gap-2">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [detachedModule] = useState<DetachableModuleId | null>(() =>
    parseDetachedModuleFromUrl()
  );

  const [remoteMonitorParams, setRemoteMonitorParams] = useState<{
    sessionId: string;
    shareToken: string;
  } | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const monitor = params.get('monitor');
    const k = params.get('k');
    if (monitor && k) {
      return { sessionId: monitor, shareToken: k };
    }
    return null;
  });

  const [iphoneMode, setIphoneMode] = useState<boolean>(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    const hasCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
    let storedPref: string | null = null;
    try {
      storedPref = localStorage.getItem('cag_preferred_view_mode');
    } catch {
      storedPref = null;
    }
    const resolved = resolveInitialMobileMode({
      search: window.location.search,
      innerWidth: window.innerWidth,
      isStandalone,
      hasCoarsePointer,
      userAgent: window.navigator.userAgent || '',
      storedPreference: storedPref,
    });
    if (resolved && (isStandalone || hasCoarsePointer || window.innerWidth < 900)) {
      try {
        localStorage.setItem('cag_preferred_view_mode', 'mobile');
      } catch {
        // ignore storage errors
      }
    }
    return resolved;
  });

  if (detachedModule) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div className="h-screen w-screen surface-app flex items-center justify-center text-xs text-muted">Carregando módulo...</div>}>
          <DetachedModuleScreen moduleId={detachedModule} />
        </Suspense>
        <OfflineIndicator />
      </ErrorBoundary>
    );
  }

  if (remoteMonitorParams) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div className="h-screen w-screen surface-app flex items-center justify-center text-xs text-muted">Carregando monitor remoto...</div>}>
          <RemoteMonitorStandaloneView
            sessionId={remoteMonitorParams.sessionId}
            shareToken={remoteMonitorParams.shareToken}
            onExitMonitor={() => {
              window.history.replaceState({}, '', window.location.pathname);
              setRemoteMonitorParams(null);
            }}
          />
        </Suspense>
        <OfflineIndicator />
      </ErrorBoundary>
    );
  }

  if (iphoneMode) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div className="h-screen w-screen surface-app flex items-center justify-center text-xs text-muted">Carregando modo mobile...</div>}>
          <IphoneCompanionView
            onOpenDesktopStudio={() => {
              try {
                localStorage.setItem('cag_preferred_view_mode', 'desktop');
              } catch {
                // ignore
              }
              window.history.replaceState({}, '', window.location.pathname);
              setIphoneMode(false);
            }}
          />
        </Suspense>
        <OfflineIndicator />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <CutAndGraveWorkspace
        onEnterIphoneMode={() => {
          try {
            localStorage.setItem('cag_preferred_view_mode', 'mobile');
          } catch {
            // ignore
          }
          window.history.replaceState({}, '', `${window.location.pathname}?iphone=1`);
          setIphoneMode(true);
        }}
      />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
