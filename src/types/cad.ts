export type ThemeId = 'cad-dark' | 'drafting-light' | 'minimal-dark';

export type WorkspaceTab =
  | 'boxes'
  | 'studio'
  | 'vectorizer'
  | 'validator'
  | 'copilot'
  | 'machine'
  | 'camera'
  | 'admin';

export type ViewportMode = '2d' | '3d' | 'gcode' | 'split' | 'webcam';

export type LaserFrameMode = 'rect' | 'contour' | 'corners';

export interface LaserAlignmentConfig {
  focusPowerPct: number; // Safe clamped 0.5..5.0%
  frameSpeedMmMin: number; // 600..4000 mm/min
  autoOffSeconds: 30 | 60 | 120;
  frameMode: LaserFrameMode;
  frameWithLaser: boolean;
}

export interface WebcamSheetQuad {
  topLeft: Point2D; // normalized 0..1 image coords
  topRight: Point2D;
  bottomRight: Point2D;
  bottomLeft: Point2D;
}

export interface WebcamSheetCalibration {
  corners: WebcamSheetQuad;
  bedCorners?: WebcamSheetQuad; // Machine bed outer boundary on camera (normalized 0..1)
  calibrationTarget?: 'sheet' | 'bed'; // Active quad being edited/pinned
  detected: boolean;
  detectionConfidence: number; // 0..100
  simulateProjectOverlay: boolean;
  showLaserCrosshair: boolean;
  overlayOpacity: number; // 0.25..1.0
  lockCorners: boolean;
  // Optical camera adjustments
  flipX?: boolean; // Mirror horizontally
  flipY?: boolean; // Flip vertically
  zoom?: number; // 0.5..3.0
  rotationDeg?: number; // -180..180
  panX?: number; // -0.5..0.5 normalized
  panY?: number; // -0.5..0.5 normalized
}

export type LayerRole = 'cut' | 'engrave' | 'score';

export type FitMode = 'press' | 'slip' | 'glue';

export type JointStyle = 'fingers' | 'flex-tabs' | 'chamfered' | 't-slot';

export type LidType = 'open' | 'finger' | 'sliding' | 'hinged' | 'living-hinge';

export type PostProcessorId = 'grbl-laser' | 'grblhal' | 'fluidnc' | 'marlin';

export type JobOriginAnchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export type StartFromMode = 'absolute' | 'current-position' | 'user-origin';

export interface Point2D {
  x: number;
  y: number;
}

export interface VectorPath {
  id: string;
  layerId: string;
  role: LayerRole;
  points: Point2D[];
  closed: boolean;
  isHole?: boolean;
  label?: string;
  source?: 'geometry' | 'pattern' | 'text' | 'artwork' | 'calibration' | 'qrcode' | 'shape' | 'draw';
  ignored?: boolean;
  powerPctOverride?: number;
  speedMmMinOverride?: number;
  passesOverride?: number;
  /** Manual clickable holding-tab positions along path arc-length (0..1) */
  manualTabFractions?: number[];
}

export interface PanelLidAnimation3D {
  kind: 'hinged' | 'sliding' | 'lift';
  pivotWorld?: [number, number, number]; // World-space hinge axis point (mm)
  openAngleRad?: number; // Rotation around X axis in radians (negative opens backward)
  openSlideVec?: [number, number, number]; // World translation when opened (mm)
}

export interface PanelTransform3D {
  position: [number, number, number]; // x, y, z in mm (center of panel)
  rotation: [number, number, number]; // Euler XYZ in radians
  explodeVector: [number, number, number]; // Direction to explode outward
  lidAnimation?: PanelLidAnimation3D;
}

export interface PanelSheetTransform2D {
  /** 2x2 orthogonal matrix [a, b, c, d] mapping canonical centered point (u, v) -> local 2D (x, y) via p_local = M * p_canon + center */
  m: [number, number, number, number];
  /** Position of canonical panel center (origW/2, origH/2) in current local (0..widthMm, 0..heightMm) coordinates */
  centerX: number;
  centerY: number;
  /** Canonical unrotated width/height (mm) before 2D sheet rotations/mirrors */
  origW: number;
  origH: number;
}

export interface CadPanel {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  nestedX: number; // Position on active sheet (mm)
  nestedY: number;
  sheetIndex?: number; // 0 = Chapa 1, 1 = Chapa 2, ...
  paths: VectorPath[]; // Local coordinates (0..widthMm, 0..heightMm)
  transform3D?: PanelTransform3D;
  hidden?: boolean;
  locked?: boolean;
  groupId?: string;
  rotationDeg?: number;
  sheetTransform?: PanelSheetTransform2D;
  cornerRadiusMm?: number;
  processTag?: string; // e.g. 'Imprimir e depois cortar', 'Calibração', 'QR Code'
}

export interface ProjectInfoMetadata {
  author: string;
  description: string;
  accessories: string;
  assemblyNotes: string;
  coverDataUrl?: string;
}

export type DrawToolMode =
  | 'edit'
  | 'pan'
  | 'measure'
  | 'lasso'
  | 'node-edit'
  | 'tabs-edit'
  | 'rect'
  | 'ellipse'
  | 'arc-3pt'
  | 'arc-center'
  | 'pen'
  | 'pencil';

export interface SheetConfig {
  widthMm: number; // Default 400mm (40cm)
  heightMm: number; // Default 400mm (40cm)
  marginMm: number;
  spacingMm: number;
}

export type PatternCategory =
  | 'Todos'
  | 'Geométrico'
  | 'Japonês & Chinês'
  | 'Islâmico & Étnico'
  | 'Hexágonos & Triângulos'
  | 'Círculos & Pontos'
  | 'Ondas & Escamas'
  | 'Linhas & Têxtil'
  | 'Dobradiças Flexíveis'
  | 'Radial & Orgânico'
  | 'Folhas, Flores & Estrelas'
  | 'Datas & Especiais';

export interface PatternDefinition {
  id: string;
  name: string;
  category: Exclude<PatternCategory, 'Todos'>;
  description: string;
  defaultZoomPct: number;
  defaultWebMm: number;
  styleKind?: 'fill' | 'lines';
}

export interface PatternOverlayConfig {
  enabled: boolean;
  patternId: string;
  targetPanelIds: string[]; // e.g. ['panel-lid'] or ['panel-front']
  zoomPct: number; // 40..240
  angleDeg: number; // 0..180
  role: LayerRole; // 'cut' (vazado), 'engrave', 'score'
  webMm: number; // 0.8..6.0 structural bridge thickness
  marginMm: number; // 4..30 inset from panel edges
}

export type TextFontStyle = 'single-stroke' | 'block-outline' | 'stencil';

export type TextFontSource = 'cnc' | 'curated' | 'system' | 'uploaded';

export type TextFillMode = 'outline' | 'filled-hatch' | 'filled-and-outline';

export interface CadTextElement {
  id: string;
  text: string;
  x: number; // mm on active sheet (top-left of text box)
  y: number; // mm on active sheet
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
  fontStyle: TextFontStyle;
  role: LayerRole;
  sheetIndex: number;
  attachedPanelId?: string; // Optional link so text also renders on 3D panel face
  enabled: boolean;
  // Advanced TrueType / System / Curated Laser Font options
  fontSource?: TextFontSource;
  fontFamily?: string;
  fontWeight?: number; // 300..900
  italic?: boolean;
  strokeWeightMm?: number; // 0..3.0 extra stroke thickness for bold/thick filled letters
  fillMode?: TextFillMode;
  hatchSpacingMm?: number; // 0.15..1.5 mm spacing between engraving fill scanlines
  cachedNormalizedPaths?: NormalizedArtworkPath[]; // Live vectorized paths in 0..1 space
  arcBendDeg?: number; // -360..360 curve bending angle (0 = straight)
  arcRadiusMm?: number; // Optional explicit bend radius (mm)
}

export type ArtworkImportMode = 'photo-scanline' | 'contour' | 'svg-vector';

export interface NormalizedArtworkPath {
  points: Point2D[]; // Normalized 0..1 coordinates
  closed: boolean;
  isHole?: boolean;
}

export type PhotoDitheringAlgorithm =
  | 'jarvis'
  | 'stucki'
  | 'floyd-steinberg'
  | 'atkinson'
  | 'halftone'
  | 'threshold';

export type WoodPhotoPresetId =
  | 'auto-wood'
  | 'mdf-portrait'
  | 'plywood-high-clarity'
  | 'hardwood-bamboo'
  | 'wood-logo-lineart';

export interface CadArtworkElement {
  id: string;
  name: string;
  sourceKind: 'image' | 'svg';
  mode: ArtworkImportMode;
  role: LayerRole;
  x: number; // mm on active sheet (top-left)
  y: number; // mm on active sheet (top-left)
  widthMm: number;
  heightMm: number;
  aspectRatio: number; // width / height
  rotationDeg: number;
  sheetIndex: number;
  attachedPanelId?: string;
  enabled: boolean;
  threshold: number; // 40..220
  invert: boolean;
  scanlineDensity: number; // 40..240 rows
  contrast?: number; // -60..+80
  brightness?: number; // -60..+60
  gamma?: number; // 0.5..2.2
  sharpen?: number; // 0..100
  dithering?: PhotoDitheringAlgorithm;
  woodPresetId?: WoodPhotoPresetId;
  dotGainCompPct?: number; // 0..100 anti-charring thermal dot-gain compensation
  localDetailPct?: number; // 0..100 local micro-contrast boost
  recommendedDpi?: number;
  recommendedSpeedMmMin?: number;
  recommendedPowerPct?: number;
  analysisSummary?: string;
  optimizedForKey?: string;
  materialPreviewDataUrl?: string;
  previewDataUrl?: string;
  sourceDataUrl?: string;
  normalizedPaths: NormalizedArtworkPath[];
}

export type EquipmentType = 'diode' | 'co2' | 'cnc-spindle' | 'hybrid';

export type LaserPresetMode = 'best-for-job' | 'longevity' | 'speed' | 'manual';

export interface DetectedHardwareInfo {
  status: 'detected' | 'partial' | 'unavailable' | 'not-found' | 'error';
  detectedAt: string;
  portLabel: string;
  usbVendorId?: number;
  usbProductId?: number;
  usbChipName?: string;
  firmwareName?: string;
  firmwareVersion?: string;
  buildInfoRaw?: string;
  detectedModelName?: string;
  matchedPresetId?: string;
  equipmentType: EquipmentType;
  laserModeEnabled?: boolean; // GRBL $32=1
  sMax?: number; // GRBL $30
  bedWidthMm?: number; // GRBL $130
  bedHeightMm?: number; // GRBL $131
  zTravelMm?: number; // GRBL $132
  needsWattageConfirmation: boolean;
  summary: string;
  rawLines: string[];
}

export interface CutLayerConfig {
  id: string;
  name: string;
  role: LayerRole;
  color: string;
  enabled: boolean;
  visible: boolean;
  speedMmMin: number;
  powerPct: number;
  minPowerPct: number;
  passes: number;
  zStepMm: number; // Negative value moves Z down per pass (TTC 450 Pro 80mm Z axis)
  airAssist: boolean;
  kerfOffsetMm: number;
  order: number;
  tabsEnabled?: boolean; // Holding tabs / bridges to prevent small parts falling out
  tabsCount?: number; // Number of holding tabs per closed outer contour (2..12)
  tabWidthMm?: number; // Width of each uncut bridge in mm (0.8..5.0)
  overscanMm?: number; // Lead-in/lead-out accel ramp for raster engraving (0..6mm)
  optimizePaths?: boolean; // Bidirectional G0 travel minimizer + inner-before-outer
  applyKerfOffset?: boolean; // Real directional kerf offset (+kerf/2 outer, -kerf/2 non-slot holes)
  leadInMm?: number; // Lead-in/lead-out distance for closed cut loops (0..5 mm)
  overcutMm?: number; // Loop closure overcut distance (0..2 mm)
  commonLineCutting?: boolean; // Deduplicate shared cut segments between touching parts
  cncOperation?: 'profile-outside' | 'profile-inside' | 'pocket';
  toolDiameterMm?: number;
  stepoverPct?: number;
  cutDepthMm?: number;
  stepdownMm?: number;
  safeZMm?: number;
  plungeFeedMmMin?: number;
}

export interface MaterialPreset {
  id: string;
  name: string;
  category: 'mdf' | 'plywood' | 'acrylic' | 'leather' | 'cardboard' | 'metal-mark' | 'custom';
  thicknessMm: number;
  kerfMm: number;
  cutSpeedMmMin: number;
  cutPowerPct: number;
  cutPasses: number;
  zStepMm: number;
  engraveSpeedMmMin: number;
  engravePowerPct: number;
  sheetCostPerM2: number;
  colorHex: string;
  edgeBurnHex: string;
  opacity?: number;
  isCustom?: boolean;
}

export interface MachineProfile {
  id: string;
  name: string;
  manufacturer: string;
  moduleName: string;
  bedWidthMm: number;
  bedHeightMm: number;
  zTravelMm: number;
  baudRate: number;
  postProcessor: PostProcessorId;
  sMax: number; // GRBL $30
  laserMode: boolean; // GRBL $32=1
  accelMmS2: number; // GRBL $120/$121 for realistic time estimation
  rapidSpeedMmMin: number;
  laserPowerWatts: number;
  spotSizeMm: number;
  focalLengthMm: number;
  airAssist: boolean;
  frameMacroPowerPct: number;
  equipmentType?: EquipmentType;
  isCustom?: boolean;
}

export interface ParametricBoxSpec {
  name: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  dimensionMode?: 'external' | 'internal';
  lidType: LidType;
  jointStyle?: JointStyle;
  autoTabWidth?: boolean;
  fingerWidthMm: number;
  dividersX: number;
  dividersY: number;
  dividerJoints?: boolean;
  fitMode: FitMode;
  fitStrength?: number; // -1.0 (Folgado) .. 0 (Padrão) .. +1.0 (Mais Apertado)
  engraveLabel: string;
  kerfCompensation: boolean;
  partSpacingMm: number;
}

export type DecorativeTrayOrnament =
  | 'balloons-hearts'
  | 'hearts'
  | 'christmas'
  | 'stars'
  | 'flowers'
  | 'none';

export interface DecorativeTraySpec {
  name: string;
  frontText: string;
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  ornament: DecorativeTrayOrnament;
  widthMm: number;
  depthMm: number;
  sideHeightMm: number;
  frontTextExtraHeightMm: number;
  bottomRailHeightMm: number;
  strokeBoostMm: number;
  includeSideHandles: boolean;
  handleWidthPct: number;
  fitMode: FitMode;
  kerfCompensation: boolean;
  partSpacingMm: number;
}

export type CoreParametricModelId =
  | 'phone-stand'
  | 'headphone-stand'
  | 'desk-organizer'
  | 'table-lamp'
  | 'key-holder'
  | 'coffee-dispenser'
  | 'wine-bottle-carrier'
  | 'laptop-stand'
  | 'coaster-set'
  | 'photo-frame'
  | 'drawer-organizer';

export type ExtendedParametricModelId =
  // 1. Tiered Risers (5)
  | 'cupcake-riser-3tier'
  | 'perfume-display-riser'
  | 'miniature-display-stand'
  | 'spice-rack-3tier'
  | 'craft-fair-display'
  // 2. Angled Cradles (5)
  | 'tablet-easel-stand'
  | 'cookbook-stand'
  | 'vinyl-now-playing-stand'
  | 'plate-display-easel'
  | 'switch-console-stand'
  // 3. Slot Racks (5)
  | 'vertical-laptop-dock'
  | 'game-controller-rack'
  | 'paint-bottle-rack'
  | 'nail-polish-rack'
  | 'eyeglass-display-rack'
  // 4. Compartment Caddies (6)
  | 'remote-control-caddy'
  | 'cutlery-picnic-caddy'
  | 'makeup-brush-caddy'
  | 'tool-screwdriver-caddy'
  | 'art-marker-organizer'
  | 'tea-chest-6comp'
  // 5. Countertop Signs & Clocks (5)
  | 'qr-pix-counter-stand'
  | 'menu-table-tent'
  | 'desk-nameplate-stand'
  | 'perpetual-desk-calendar'
  | 'minimalist-desk-clock'
  // 6. Openwork Lanterns (5)
  | 'moroccan-candle-lantern'
  | 'christmas-star-lantern'
  | 'japanese-kumiko-lamp'
  | 'ambient-bedside-cube'
  | 'incense-aroma-box'
  // 7. Cross-Slot 3D Sculptures (4)
  | 'christmas-tree-3d'
  | 'reindeer-trophy-stand'
  | 'geometric-star-topper'
  | 'botanical-cactus-3d'
  // 8. Wall Shelves & Holders (4)
  | 'wall-floating-shelf'
  | 'wall-mail-key-station'
  | 'medal-display-hanger'
  | 'jewelry-earring-stand'
  // 9. Specialty Gift Boxes & Crates (5)
  | 'beer-6pack-carrier'
  | 'mini-wooden-crate'
  | 'keepsake-treasure-box'
  | 'watch-valet-box'
  | 'pencil-case-box'
  // 10. Kitchen & Coffee Station (4)
  | 'napkin-holder-modern'
  | 'coffee-filter-v60-holder'
  | 'coffee-station-tray'
  | 'tissue-box-cover'
  // 11. Gaming & Tabletop (2)
  | 'rpg-dice-tower'
  | 'card-deck-box'
  // 12. Planters & Shadow Boxes (2)
  | 'succulent-planter-box'
  | 'deep-shadow-frame';

export type ParametricModelId = CoreParametricModelId | ExtendedParametricModelId;

export type LampPatternStyle = 'snowflakes' | 'diamonds' | 'stars' | 'arches' | 'slats';
export type CoffeePodKind = 'nespresso' | 'dolce-gusto' | 'tea-bags';

export interface ParametricModelSpec {
  modelId: ParametricModelId;
  name: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  frontHeightMm: number;
  tiltAngleDeg: number;
  compartments: number;
  hookCount: number;
  socketDiameterMm: number;
  lampPattern: LampPatternStyle;
  coffeePodKind: CoffeePodKind;
  coasterShape?: 'circle' | 'hexagon' | 'rounded-square';
  frameOrientation?: 'portrait' | 'landscape';
  cableSlot: boolean;
  engraveText: string;
  fitMode: FitMode;
  kerfCompensation: boolean;
  partSpacingMm: number;
}

export interface CalibrationSpec {
  kind: 'kerf-comb' | 'power-speed-grid';
  kerfStartMm: number;
  kerfStepMm: number;
  kerfSlots: number;
  speedMin: number;
  speedMax: number;
  powerMin: number;
  powerMax: number;
  gridCols: number;
  gridRows: number;
}

export interface ValidationIssue {
  id: string;
  ruleCode:
    | 'OPEN_PATH'
    | 'FLOATING_ISLAND'
    | 'OVERLAPPING_CUTOUTS'
    | 'DUPLICATE_SEGMENT'
    | 'MICRO_SEGMENT'
    | 'THIN_WALL'
    | 'SLOT_KERF_MISMATCH'
    | 'JOINT_MISMATCH'
    | 'PANEL_OVERLAP'
    | 'OUT_OF_BED'
    | 'OUT_OF_SHEET'
    | 'TINY_HOLE';
  severity: 'critical' | 'warning' | 'info';
  title: string;
  message: string;
  suggestedFix?: string;
  locationMm?: Point2D;
  panelId?: string;
  pathId?: string;
  detectedThicknessMm?: number;
  sheetIndex?: number;
  autoFixable: boolean;
}

export interface PreCutGatePillar {
  id: 'closure' | 'joints' | 'structure' | 'machine';
  label: string;
  status: 'pass' | 'warning' | 'fail';
  detail: string;
  issueCount: number;
}

export interface PreCutGateBlocker {
  id: string;
  source: 'cad' | 'gcode';
  code: string;
  title: string;
  message: string;
  suggestedFix: string;
  autoFixable: boolean;
  issueId?: string;
  panelId?: string;
  sheetIndex?: number;
}

export interface PreCutGateReport {
  status: 'approved' | 'warnings' | 'blocked';
  canCut: boolean;
  pillars: PreCutGatePillar[];
  blockers: PreCutGateBlocker[];
  warnings: PreCutGateBlocker[];
  autoFixableCount: number;
  openVectorCount: number;
  jointIssueCount: number;
  summary: string;
}

export interface GCodeSegment {
  lineIndex: number;
  execLineIndex?: number;
  type: 'rapid' | 'cut' | 'engrave' | 'score';
  from: Point2D;
  to: Point2D;
  z: number;
  powerPct: number;
  feedMmMin: number;
  layerId?: string;
  panelLabel?: string;
  layerName?: string;
  effectiveSpeedMmMin?: number;
  heatIntensity?: number; // 0..1 normalized M4 thermal burn risk
}

export interface GCodeLintIssue {
  lineNumber: number;
  severity: 'critical' | 'warning' | 'info';
  code: string;
  message: string;
}

export interface GCodeProgram {
  lines: string[];
  segments: GCodeSegment[];
  boundsMm: { minX: number; minY: number; maxX: number; maxY: number };
  cutLengthMm: number;
  rapidLengthMm: number;
  estimatedSeconds: number;
  lintIssues: GCodeLintIssue[];
  tabsInserted?: number;
  overscanLines?: number;
  rapidSavedMm?: number;
  executableLineCount?: number;
  commonLinesMerged?: number;
  kerfCompensatedCount?: number;
  overcutAppliedCount?: number;
  rotaryEnabled?: boolean;
  cnc25DEnabled?: boolean;
  kinematicSeconds?: number;
}

export interface RotaryAxisConfig {
  enabled: boolean;
  mode: 'chuck' | 'roller';
  objectDiameterMm: number;
  rollerDiameterMm: number;
  stepsPerRotationMm: number;
  axis: 'Y' | 'A';
  splitWidthMm: number;
  invertDirection: boolean;
}

export interface CncRouter25DConfig {
  enabled: boolean;
  toolDiameterMm: number;
  cutDepthMm: number;
  stepdownMm: number;
  safeZMm: number;
  plungeFeedMmMin: number;
  stepoverPct: number;
  autoDogbones: boolean;
  rampEntry: boolean;
}

export interface WifiControllerConfig {
  host: string;
  wsPort: number;
  protocol: 'fluidnc' | 'esp3d';
}

export interface ScrapFreeZone {
  id: string;
  x: number;
  y: number;
  widthMm: number;
  heightMm: number;
  areaMm2: number;
  confidence: number;
}

export interface GrblMacro {
  id: string;
  name: string;
  gcode: string;
  description?: string;
  color?: 'accent' | 'emerald' | 'sky' | 'amber' | 'rose';
  builtin?: boolean;
}

export interface CostAndTimeMetrics {
  totalCutLengthMm: number;
  totalEngraveLengthMm: number;
  totalRapidLengthMm: number;
  estimatedSeconds: number;
  boundingWidthMm: number;
  boundingHeightMm: number;
  sheetAreaM2: number;
  sheetUtilizationPct: number;
  estimatedMaterialCostBRL: number;
  estimatedMachineCostBRL: number;
  totalCostBRL: number;
  nodeCount: number;
  panelCount: number;
  sheetCount: number;
}

export interface ProjectReferenceContext {
  referencePhotoDataUrl?: string;
  referencePhotoName?: string;
  description: string;
  caliperThicknessMm: number | null;
  targetWidthMm?: number | null;
  targetDepthMm?: number | null;
  targetHeightMm?: number | null;
  mechanicalNotes: string;
}

export type AiChangeProposalCategory =
  | 'pieces_3d'
  | 'layers'
  | 'scale'
  | 'thickness_fit'
  | 'geometry_fix'
  | 'cam_params';

export interface AiChangeProposal {
  id: string;
  category: AiChangeProposalCategory;
  title: string;
  beforeLabel: string;
  afterLabel: string;
  reason: string;
  selected: boolean;
  impactLevel: 'safe' | 'review';
  payload?: {
    scaleFactor?: number;
    reassemblyMode?: 'auto' | 'box' | 'slotted' | 'stacked' | 'flat';
    pieceNames?: Array<{ pieceIndex: number; newLabel: string }>;
    layerReclassifications?: Array<{
      pieceIndex?: number;
      panelLabel?: string;
      targetScope: 'internal_paths' | 'all_paths' | 'non_cut_detail' | 'open_paths';
      fromRole?: LayerRole | 'any';
      toRole: LayerRole;
      reason?: string;
    }>;
    caliperThicknessMm?: number;
    extraClearanceMm?: number;
    kerfMm?: number;
    cutSpeedMmMin?: number;
    cutPowerPct?: number;
    cutPasses?: number;
    runAutoFix?: boolean;
  };
}

export interface AiPhotoCheckItem {
  status: 'ok' | 'missing_part' | 'extra_part' | 'fit_mismatch' | 'orientation_warning';
  title: string;
  detail: string;
  panelLabel?: string;
}

export interface AiImportAnalysisResult {
  projectSummary: string;
  recommendedReassemblyMode: 'box' | 'slotted' | 'stacked' | 'flat';
  reassemblyReason: string;
  pieceAssignments: Array<{
    pieceIndex: number;
    suggestedName: string;
    structuralRole: string;
  }>;
  photoComparisonChecks: AiPhotoCheckItem[];
  layerReclassifications: Array<{
    pieceIndex?: number;
    panelLabel?: string;
    targetScope: 'internal_paths' | 'all_paths' | 'non_cut_detail' | 'open_paths';
    fromRole?: LayerRole | 'any';
    toRole: LayerRole;
    reason: string;
  }>;
  scaleCorrection?: {
    needed: boolean;
    factor: number;
    reason: string;
  };
  slotFitAdjustment?: {
    needed: boolean;
    caliperThicknessMm: number;
    recommendedClearanceMm: number;
    reason: string;
  };
  camRecommendations?: {
    kerfMm?: number;
    cutSpeedMmMin?: number;
    cutPowerPct?: number;
    cutPasses?: number;
    cutOrderNotes?: string;
  };
}

export interface AiAuditReport {
  verdict: 'approved' | 'caution' | 'blocked';
  summary: string;
  fitAnalysis: string;
  photoAlignmentSummary?: string;
  missingOrMismatchAlerts?: AiPhotoCheckItem[];
  mechanicalRisks: Array<{
    title: string;
    severity: 'critical' | 'warning' | 'info';
    detail: string;
    fix: string;
    panelLabel?: string;
  }>;
  recommendations: string[];
  suggestedKerfMm?: number;
  suggestedCutSpeedMmMin?: number;
  suggestedCutPowerPct?: number;
  suggestedCutPasses?: number;
  cutOrderNotes?: string;
  slotFitNote?: string;
  recommendedClearanceMm?: number;
  layerReclassifications?: AiImportAnalysisResult['layerReclassifications'];
  actionableProposals?: AiChangeProposal[];
}

export interface CutErrorLogEntry {
  id: string;
  timestampIso: string;
  projectName: string;
  sheetIndex: number;
  machineName: string;
  materialName: string;
  severity: 'alarm' | 'error' | 'cancelled' | 'disconnected';
  reason: string;
  stoppedLineIndex: number; // 0-based index into gcodeLines
  stoppedExecIndex: number;
  totalLines: number;
  progressPct: number;
  stoppedLineText: string;
  stoppedPosMm: Point2D;
  gcodeLines?: string[];
  resumedAtIso?: string;
}

export interface CutStopMarker {
  x: number;
  y: number;
  sheetIndex: number;
  lineNumber: number; // 1-based line number for display
  label: string;
}

export type CatalogCategory =
  | 'Caixas & Embalagens'
  | 'Decoração & Luminárias'
  | 'Organizadores'
  | 'Personalizados & Brindes'
  | 'Peças Técnicas'
  | 'Gabaritos & Calibração';

export interface SavedLaserProject {
  id: string;
  name: string;
  sourceType:
    | 'parametric-box'
    | 'decorative-tray'
    | 'parametric-model'
    | 'calibration-test'
    | 'vectorized-image'
    | 'imported-cad'
    | 'ai-generated';
  updatedAt: string;
  storage: 'local' | 'cloud';
  materialId: string;
  materialName: string;
  thicknessMm: number;
  kerfMm: number;
  parametricSpec?: ParametricBoxSpec;
  decorativeTraySpec?: DecorativeTraySpec;
  parametricModelSpec?: ParametricModelSpec;
  layers: CutLayerConfig[];
  svgSource?: string;
  sheetConfig?: SheetConfig;
  sheetCount?: number;
  patternConfig?: PatternOverlayConfig;
  textElements?: CadTextElement[];
  artworkElements?: CadArtworkElement[];
  catalogStatus?: 'draft' | 'reviewed';
  category?: CatalogCategory;
  tags?: string[];
  reviewNotes?: string;
}

export interface GrblMachineState {
  connected: boolean;
  mode: 'disconnected' | 'web-serial' | 'virtual';
  portLabel: string;
  status: 'Idle' | 'Run' | 'Hold' | 'Home' | 'Alarm' | 'Check' | 'Offline';
  mpos: { x: number; y: number; z: number };
  wpos: { x: number; y: number; z: number };
  feedOverridePct: number;
  powerOverridePct: number;
  laserModeEnabled: boolean; // $32=1
  sMax: number; // $30
  jobRunning: boolean;
  jobPaused: boolean;
  jobLineCurrent: number;
  jobLineTotal: number;
  activeLineIndex: number; // Exact 0-based index into gcodeProgram.lines (-1 when idle)
  activeLineText: string;
  liveFeedMmMin: number;
  liveSpindleS: number;
  homed: boolean;
  hardwareLimitsMm?: { x: number; y: number; z: number };
  hardwareProfile?: {
    firmwareName?: string;
    stepsPerMmX?: number; // $100
    stepsPerMmY?: number; // $101
    maxRateX?: number; // $110
    maxRateY?: number; // $111
  };
  alarmCode: number | null;
}

export interface ConsoleLogEntry {
  id: string;
  timestamp: string;
  direction: 'tx' | 'rx' | 'sys' | 'err';
  text: string;
  translation?: string;
}

export type CameraSourceType = 'webcam' | 'url' | 'snapshot';

export interface CameraOverlayConfig {
  enabled: boolean;
  sourceType: CameraSourceType;
  deviceId: string;
  streamUrl: string;
  snapshotDataUrl: string | null;
  opacity: number; // 0.1..1.0
  scale: number; // 0.3..2.5
  offsetXMm: number; // -200..200
  offsetYMm: number; // -200..200
  rotationDeg: number; // -180..180
  flipX: boolean;
  flipY: boolean;
  fitToSheet: boolean; // true = align to cutting sheet, false = align to full machine bed
}

export interface RemoteTelemetryPayload {
  status: GrblMachineState['status'];
  wpos: { x: number; y: number; z: number };
  progressPct: number;
  jobLineCurrent: number;
  jobLineTotal: number;
  machineName: string;
  projectName: string;
  sheetLabel: string;
  instanceLabel: string;
  updatedAt: string;
}

export interface RemoteMonitorSession {
  id: string;
  ownerId: string;
  ownerEmail: string;
  instanceId: string;
  instanceLabel: string;
  machineName: string;
  projectName: string;
  sheetLabel: string;
  status: GrblMachineState['status'];
  shareToken: string;
  isLive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type UserRole = 'user' | 'admin';

export type AccountStatus = 'active' | 'trial' | 'suspended';

export type SaasPlanId = 'free' | 'pro' | 'studio';

export interface SaasPlanConfig {
  id: SaasPlanId;
  name: string;
  tagline: string;
  priceMonthlyBRL: number;
  maxCloudProjects: number;
  maxRemoteCameras: number;
  aiAuditsPerMonth: number;
  driveSyncEnabled: boolean;
  multiSheetEnabled: boolean;
  isPublic: boolean;
}

export interface SaasUserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  planId: SaasPlanId;
  accountStatus: AccountStatus;
  customMaxCloudProjects?: number;
  customMaxCameras?: number;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
  lastSeenAt: string;
}

export type AuditLogCategory =
  | 'auth'
  | 'project'
  | 'pattern'
  | 'drive'
  | 'validator'
  | 'camera'
  | 'machine'
  | 'admin';

export interface AuditLogEntry {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  category: AuditLogCategory;
  action: string;
  summary: string;
  details?: string;
  instanceId: string;
  createdAt: string;
}

export type RemoteJobStatus = 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

export type RemoteControlCommand = 'none' | 'pause' | 'resume' | 'cancel';

export interface RemoteCutStation {
  id: string;
  ownerId: string;
  stationName: string;
  machineName: string;
  portLabel: string;
  laserPowerWatts: number;
  bedWidthMm?: number;
  bedHeightMm?: number;
  sMax?: number;
  postProcessor?: PostProcessorId;
  materialName?: string;
  thicknessMm?: number;
  kerfMm?: number;
  connected: boolean;
  acceptingRemoteJobs: boolean;
  machineStatus: GrblMachineState['status'];
  activeJobId?: string;
  activeProjectName?: string;
  progressPct: number;
  createdAt: string;
  updatedAt: string;
}

export interface RemoteCutJob {
  id: string;
  ownerId: string;
  targetStationId: string;
  targetStationName: string;
  senderInstanceLabel: string;
  projectName: string;
  materialName: string;
  machineName: string;
  gcodeText: string;
  totalLines: number;
  currentLine: number;
  progressPct: number;
  estimatedSeconds: number;
  status: RemoteJobStatus;
  controlCommand: RemoteControlCommand;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface AppAccessConfig {
  requireLoginToOpen: boolean;
  allowNewSignups: boolean;
  gateHeadline: string;
  gateMessage: string;
  updatedAt?: string;
}

export interface RemoteWorkspaceSnapshotData {
  projectName: string;
  sourceType: SavedLaserProject['sourceType'];
  boxSpec: ParametricBoxSpec;
  decorativeTraySpec?: DecorativeTraySpec;
  parametricModelSpec?: ParametricModelSpec;
  panels: CadPanel[];
  textElements: CadTextElement[];
  artworkElements: CadArtworkElement[];
  patternConfig: PatternOverlayConfig;
  sheetConfig: SheetConfig;
  activeSheetIndex: number;
  material: MaterialPreset;
  machine: MachineProfile;
  layers: CutLayerConfig[];
  laserPresetMode: LaserPresetMode;
  startFrom: StartFromMode;
  jobOrigin: JobOriginAnchor;
  alignmentConfig: LaserAlignmentConfig;
  webcamCalibration?: WebcamSheetCalibration;
}

export type RemoteLiveActionType =
  | 'focus_on'
  | 'focus_off'
  | 'frame_run'
  | 'frame_stop'
  | 'home'
  | 'connect_usb'
  | 'connect_virtual'
  | 'disconnect'
  | 'jog'
  | 'set_work_origin'
  | 'go_to_origin'
  | 'send_command'
  | 'run_macro'
  | 'pause_job'
  | 'resume_job'
  | 'emergency_stop'
  | 'feed_override'
  | 'power_override';

export interface RemoteLiveAction {
  id: string;
  type: RemoteLiveActionType;
  mode?: LaserFrameMode;
  powerPct?: number;
  speedMmMin?: number;
  withLaser?: boolean;
  autoHome?: boolean;
  axis?: 'X' | 'Y' | 'Z';
  distanceMm?: number;
  feedMmMin?: number;
  command?: string;
  macroName?: string;
  macroGcode?: string;
  deltaPct?: number;
  requestedByInstanceId: string;
  requestedByLabel: string;
  issuedAt: string;
}

export interface RemoteStationWorkspaceDoc {
  stationId: string;
  ownerId: string;
  updatedByInstanceId: string;
  updatedByLabel: string;
  revision: number;
  projectName: string;
  workspaceJson: string;
  pendingActionJson?: string;
  lastHandledActionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AutosaveRecoveryEntry {
  id: string;
  savedAt: string;
  reason: 'interval-10m' | 'page-hide' | 'manual-backup' | 'pre-remote-switch';
  projectName: string;
  panelCount: number;
  sheetCount: number;
  materialName: string;
  fingerprint: string;
  data: RemoteWorkspaceSnapshotData;
}

export type RemoteCameraCommand = 'none' | 'start' | 'stop' | 'snapshot';

export interface LiveCutSheetSummary {
  index: number;
  label: string;
  panelCount: number;
  status: 'done' | 'cutting' | 'pending';
  progressPct?: number;
}

export interface LiveCutMeta {
  sheetIndex: number;
  sheetCount: number;
  sheets: LiveCutSheetSummary[];
  startedAtMs?: number;
  elapsedSeconds: number;
  estimatedSeconds: number;
  activePartLabel?: string;
  activeLayerName?: string;
  execLineTotal?: number;
  completedEventId?: string;
  completedProjectName?: string;
  completedSheetIndex?: number;
  completedOutcome?: 'completed' | 'failed' | 'cancelled';
}

export interface RemoteLiveFeedDoc {
  stationId: string;
  ownerId: string;
  stationName: string;
  cameraActive: boolean;
  frameDataUrl?: string;
  cameraCommand: RemoteCameraCommand;
  machineConnected: boolean;
  machineStatus: GrblMachineState['status'];
  laserPowerWatts: number;
  wposX: number;
  wposY: number;
  wposZ: number;
  liveSpindleS: number;
  jobRunning: boolean;
  jobPaused: boolean;
  jobLineCurrent: number;
  jobLineTotal: number;
  activeLineIndex?: number;
  activeLineText?: string;
  progressPct: number;
  projectName: string;
  materialName: string;
  machineName: string;
  sheetWidthMm: number;
  sheetHeightMm: number;
  simGcodeCompact?: string;
  createdAt: string;
  updatedAt: string;
}
