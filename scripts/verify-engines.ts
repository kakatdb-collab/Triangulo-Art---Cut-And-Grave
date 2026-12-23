import { DEFAULT_MACHINES, DEFAULT_MATERIALS, createDefaultLayers } from '../src/data/presets';
import {
  generateCalibrationPanels,
  generateParametricBoxPanels,
} from '../src/engine/boxGenerator';
import {
  COFFEE_POD_PRESETS,
  generateParametricModelPanels,
  getDefaultModelSpec,
  LAMP_PATTERN_OPTIONS,
  PARAMETRIC_MODELS_CATALOG,
} from '../src/engine/modelsGenerator';
import {
  PATTERN_CATALOG,
  createStandalonePatternPanel,
  generatePatternPathsForPanel,
} from '../src/engine/patternEngine';
import { DEFAULT_SHEET_CONFIG, rotatePanel90Deg } from '../src/engine/sheetEngine';
import {
  getPanelSheetTransform,
  mirrorPanelHorizontal,
  rotatePanelByDegrees,
  toCanonicalPoint,
} from '../src/engine/cadToolsEngine';
import { exportToDxf, generateGCodeProgram } from '../src/engine/exporters';
import {
  canSplitPanelIntoParts,
  decomposePathsIntoPanels,
  parseDxfToPanels,
  splitPanelIntoSeparateParts,
} from '../src/engine/cadParsers';
import {
  autoFixPanels,
  autoFixSingleIssue,
  validatePanels,
} from '../src/engine/validator';
import { applyDirectionalKerfOffset } from '../src/engine/camAdvancedEngine';
import { packPanelsTrueShape } from '../src/engine/trueShapeNester';
import {
  deletePanelNode,
  insertPanelNode,
  movePanelNode,
  smoothCornerNode,
  toggleManualHoldingTab,
} from '../src/engine/nodeEditorEngine';
import { resizeProjectThickness } from '../src/engine/slotTabResizer';
import { buildTextElementPaths } from '../src/engine/vectorFont';
import { generateCsvBatchPanels, parseCsvTable } from '../src/engine/csvBatchEngine';
import {
  buildRotaryTestMacro,
  computeRotaryMetrics,
  DEFAULT_ROTARY_CONFIG,
  transformPointForRotary,
} from '../src/engine/rotaryEngine';
import {
  applyDogbonesToPanel,
  DEFAULT_CNC_25D_CONFIG,
  emitCnc25DPathGCode,
  generatePocketToolpaths,
} from '../src/engine/cncRouter25DEngine';
import { buildDemoMesh3D, sliceMesh3DToLaserPanels } from '../src/engine/meshSlicer3DEngine';
import {
  detectRegistrationMarksFromImageData,
  detectScrapFreeZonesFromImageData,
  generateRegistrationSheetSvg,
} from '../src/engine/printCutScrapEngine';
import {
  analyzeRgbaBuffer,
  computeOptimalPhotoRecipeFromStats,
  generateWoodSamplePhotoRgba,
  renderPhotoEngraveFromRgba,
  WOOD_PHOTO_PRESETS,
} from '../src/engine/photoEngraveOptimizer';
import {
  buildArtworkElementPaths,
  processRgbaToNormalizedPhotoScanlines,
} from '../src/engine/artworkEngine';
import {
  buildProcessFrameHudSummary,
  createDemoLiveCutFeed,
} from '../src/lib/localCompanionBridge';
import { mergeStationsWithLiveFeeds } from '../src/lib/remoteStationMerge';
import { mergeLiveFeeds } from '../src/lib/liveRelay';
import {
  compactGcodeForLiveFeed,
  parseLiveCutMetaFromGcode,
} from '../src/lib/firebase';
import type { RemoteCutStation, RemoteLiveFeedDoc } from '../src/types/cad';
import { DEFAULT_BOX_SPEC } from '../src/data/presets';
import type { CadPanel, ParametricModelSpec, Point2D, VectorPath } from '../src/types/cad';

let passed = 0;
let failed = 0;

function check(label: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`FAIL: ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

const mdf3 = DEFAULT_MATERIALS[0];
const mdf6 = DEFAULT_MATERIALS.find((m) => m.thicknessMm === 6) ?? DEFAULT_MATERIALS[1];
const ply3 = DEFAULT_MATERIALS.find((m) => m.category === 'plywood') ?? mdf3;
const acr3 = DEFAULT_MATERIALS.find((m) => m.category === 'acrylic') ?? mdf3;
const machine = DEFAULT_MACHINES[0];
const layers = createDefaultLayers(mdf3);

console.log('=== 1. Parametric Box Matrix (64 combos incl. t-slot 3mm/6mm) ===');
let boxTotal = 0;
let boxBad = 0;
for (const lidType of ['open', 'finger', 'sliding', 'hinged'] as const) {
  for (const jointStyle of ['fingers', 'flex-tabs', 'chamfered', 't-slot'] as const) {
    for (const mat of [mdf3, mdf6]) {
      for (const divs of [
        [0, 0],
        [2, 1],
      ]) {
        boxTotal++;
        const panels = generateParametricBoxPanels(
          {
            name: 'Teste Box',
            widthMm: 120,
            depthMm: 80,
            heightMm: 60,
            dimensionMode: 'external',
            lidType,
            jointStyle,
            autoTabWidth: true,
            fingerWidthMm: 14,
            dividersX: divs[0],
            dividersY: divs[1],
            dividerJoints: true,
            fitMode: 'glue',
            fitStrength: 0,
            engraveLabel: '',
            kerfCompensation: true,
            partSpacingMm: 6,
          },
          mat,
          machine,
          DEFAULT_SHEET_CONFIG
        );
        const issues = validatePanels(panels, mat, machine, DEFAULT_SHEET_CONFIG);
        if (issues.length > 0) {
          boxBad++;
          console.error(
            `  BOX [${lidType}/${jointStyle}/${mat.thicknessMm}mm/div${divs.join('x')}]:`,
            issues.map((i) => `${i.severity}:${i.ruleCode}:${i.message}`)
          );
        }
      }
    }
  }
}
check(`Box matrix ${boxTotal} combos zero issues`, boxBad === 0, `${boxBad} combos failed`);
console.log(`  Checked ${boxTotal} box combinations -> ${boxBad} issues`);

console.log(`=== 2. Parametric Models Catalog (${PARAMETRIC_MODELS_CATALOG.length} models x 4 materials x 3 fitModes + variants) ===`);
let modelTotal = 0;
let modelBad = 0;
for (const meta of PARAMETRIC_MODELS_CATALOG) {
  const base = getDefaultModelSpec(meta.id);
  const variants: ParametricModelSpec[] = [
    base,
    {
      ...base,
      widthMm: Math.round(base.widthMm * 0.8),
      depthMm: Math.round(base.depthMm * 0.85),
      heightMm: Math.round(base.heightMm * 0.85),
    },
    {
      ...base,
      widthMm: Math.round(base.widthMm * 1.18),
      depthMm: Math.round(base.depthMm * 1.12),
      heightMm: Math.round(base.heightMm * 1.15),
    },
  ];
  if (meta.id === 'phone-stand') {
    variants.push({ ...base, widthMm: 70, depthMm: 75, heightMm: 116 });
  }
  if (meta.id === 'table-lamp' || meta.id === 'wine-bottle-carrier') {
    for (const lp of LAMP_PATTERN_OPTIONS) {
      variants.push({ ...base, lampPattern: lp.id });
    }
  }
  if (meta.id === 'coffee-dispenser') {
    for (const pod of Object.keys(COFFEE_POD_PRESETS) as Array<keyof typeof COFFEE_POD_PRESETS>) {
      variants.push({ ...base, coffeePodKind: pod });
    }
  }
  if (meta.id === 'coaster-set') {
    for (const shape of ['circle', 'hexagon', 'rounded-square'] as const) {
      variants.push({ ...base, coasterShape: shape, compartments: 4 });
    }
  }
  if (meta.id === 'photo-frame') {
    variants.push({ ...base, frameOrientation: 'landscape', widthMm: 196, heightMm: 146 });
  }

  for (const mat of [mdf3, ply3, acr3, mdf6]) {
    for (const fitMode of ['press', 'glue', 'slip'] as const) {
      for (const v of variants) {
        modelTotal++;
        const panels = generateParametricModelPanels(
          { ...v, fitMode },
          mat,
          machine,
          DEFAULT_SHEET_CONFIG
        );
        const issues = validatePanels(panels, mat, machine, DEFAULT_SHEET_CONFIG);
        if (issues.length > 0) {
          modelBad++;
          if (modelBad <= 10) {
            console.error(
              `  MODEL [${meta.id}/${mat.name}/${fitMode}/W${v.widthMm}xD${v.depthMm}xH${v.heightMm}]:`,
              issues.map((i) => `${i.severity}:${i.ruleCode}:${i.message}`)
            );
          }
        }
      }
    }
  }
}
check(
  `Model catalog matrix (${modelTotal} combos, ${PARAMETRIC_MODELS_CATALOG.length} models) zero issues`,
  modelBad === 0,
  `${modelBad} combos failed`
);
console.log(
  `  Checked ${modelTotal} model combinations across ${PARAMETRIC_MODELS_CATALOG.length} models -> ${modelBad} issues`
);

console.log('=== 3. Calibration Generators ===');
for (const kind of ['kerf-comb', 'power-speed-grid'] as const) {
  const panels = generateCalibrationPanels(
    {
      kind,
      kerfStartMm: 0.08,
      kerfStepMm: 0.02,
      kerfSlots: 8,
      speedMin: 300,
      speedMax: 1500,
      powerMin: 20,
      powerMax: 100,
      gridCols: 5,
      gridRows: 4,
    },
    mdf3,
    machine,
    DEFAULT_SHEET_CONFIG
  );
  const issues = validatePanels(panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
  check(`Calibration ${kind} zero issues`, issues.length === 0, issues.map((i) => i.ruleCode).join(','));
}

console.log('=== 4. Pattern Engine (92 patterns cut mode, no false positives) ===');
const baseBox = generateParametricBoxPanels(
  {
    name: 'P',
    widthMm: 120,
    depthMm: 80,
    heightMm: 60,
    dimensionMode: 'external',
    lidType: 'finger',
    jointStyle: 'fingers',
    autoTabWidth: true,
    fingerWidthMm: 14,
    dividersX: 0,
    dividersY: 0,
    fitMode: 'glue',
    fitStrength: 0,
    engraveLabel: '',
    kerfCompensation: true,
    partSpacingMm: 6,
  },
  mdf3,
  machine,
  DEFAULT_SHEET_CONFIG
);
let patSlotFP = 0;
let patOpenFP = 0;
for (const pat of PATTERN_CATALOG) {
  const lid = baseBox[0];
  const extra = generatePatternPathsForPanel(lid, {
    enabled: true,
    patternId: pat.id,
    targetPanelIds: [lid.id],
    zoomPct: pat.defaultZoomPct,
    angleDeg: 0,
    role: 'cut',
    webMm: pat.defaultWebMm,
    marginMm: 10,
  });
  const testPanel = { ...lid, paths: [...lid.paths, ...extra] };
  const issues = validatePanels([testPanel], mdf3, machine, DEFAULT_SHEET_CONFIG);
  for (const i of issues) {
    if (i.ruleCode === 'SLOT_KERF_MISMATCH') {
      patSlotFP++;
      console.error(`  PATTERN SLOT FP [${pat.id}]: ${i.message}`);
    }
    if (
      i.ruleCode === 'OPEN_PATH' &&
      (pat.id.includes('living-hinge') || pat.styleKind === 'lines')
    ) {
      patOpenFP++;
      console.error(`  PATTERN OPEN FP [${pat.id}]: ${i.message}`);
    }
  }
}
check('Zero SLOT_KERF_MISMATCH false positives on patterns', patSlotFP === 0, `${patSlotFP}`);
check('Zero OPEN_PATH false positives on living-hinge/line patterns', patOpenFP === 0, `${patOpenFP}`);
console.log(`  Checked ${PATTERN_CATALOG.length} patterns -> slotFP=${patSlotFP}, openFP=${patOpenFP}`);

console.log('=== 5. Validator & Auto-Fix Torture Suite ===');
// 5A. Structural replica of SAMPLE_FLAWED_SVG (duplicate line BEFORE loop + open loop + floating island + 2 open paths + slot)
const sampleFlawedPanels: CadPanel[] = [
  {
    id: 'sample-flawed',
    label: 'Peça Teste com Falhas',
    widthMm: 130,
    heightMm: 80,
    nestedX: 10,
    nestedY: 10,
    sheetIndex: 0,
    paths: [
      {
        id: 'dup-top',
        layerId: 'layer-cut',
        role: 'cut',
        closed: false,
        points: [
          { x: 0, y: 0 },
          { x: 130, y: 0 },
        ],
      },
      {
        id: 'outer-open',
        layerId: 'layer-cut',
        role: 'cut',
        closed: false,
        points: [
          { x: 0, y: 0 },
          { x: 130, y: 0 },
          { x: 130, y: 80 },
          { x: 0, y: 80 },
          { x: 0, y: 3.2 },
        ],
      },
      {
        id: 'ring-outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: Array.from({ length: 25 }, (_, i) => ({
          x: 37 + 20 * Math.cos((i / 24) * Math.PI * 2),
          y: 40 + 20 * Math.sin((i / 24) * Math.PI * 2),
        })),
      },
      {
        id: 'ring-inner',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: Array.from({ length: 25 }, (_, i) => ({
          x: 37 + 10 * Math.cos((i / 24) * Math.PI * 2),
          y: 40 + 10 * Math.sin((i / 24) * Math.PI * 2),
        })),
      },
      {
        id: 'open-seg-a',
        layerId: 'layer-cut',
        role: 'cut',
        closed: false,
        points: [
          { x: 79, y: 17 },
          { x: 109, y: 17 },
          { x: 109, y: 33 },
        ],
      },
      {
        id: 'open-seg-b',
        layerId: 'layer-cut',
        role: 'cut',
        closed: false,
        points: [
          { x: 109, y: 36 },
          { x: 109, y: 47 },
          { x: 79, y: 47 },
          { x: 79, y: 20 },
        ],
      },
      {
        id: 'tight-slot',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: [
          { x: 79, y: 61 },
          { x: 105, y: 61 },
          { x: 105, y: 64.15 },
          { x: 79, y: 64.15 },
          { x: 79, y: 61 },
        ],
      },
    ],
  },
];
const sfFix = autoFixPanels(sampleFlawedPanels, machine, DEFAULT_SHEET_CONFIG, mdf3);
const sfAfter = validatePanels(sfFix.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
const sfCrits = sfAfter.filter((i) => i.severity === 'critical');
check(
  'SAMPLE_FLAWED 1-pass autoFix reaches 0 critical issues',
  sfCrits.length === 0,
  sfCrits.map((i) => `${i.ruleCode}:${i.message}`).join(' | ')
);

// 5B. Cross-panel split open contour -> merged into 1 closed panel
const splitPanels: CadPanel[] = [
  {
    id: 'split-1',
    label: 'Metade 1',
    widthMm: 50,
    heightMm: 40,
    nestedX: 20,
    nestedY: 20,
    sheetIndex: 0,
    paths: [
      {
        id: 'h1',
        layerId: 'layer-cut',
        role: 'cut',
        closed: false,
        points: [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
          { x: 50, y: 40 },
        ],
      },
    ],
  },
  {
    id: 'split-2',
    label: 'Metade 2',
    widthMm: 50,
    heightMm: 40,
    nestedX: 20,
    nestedY: 20,
    sheetIndex: 0,
    paths: [
      {
        id: 'h2',
        layerId: 'layer-cut',
        role: 'cut',
        closed: false,
        points: [
          { x: 50, y: 39.6 },
          { x: 0, y: 40 },
          { x: 0, y: 0.4 },
        ],
      },
    ],
  },
];
const splitFix = autoFixPanels(splitPanels, machine, DEFAULT_SHEET_CONFIG, mdf3);
const splitAfter = validatePanels(splitFix.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
check(
  'Cross-panel split open contour stitched into 0 OPEN_PATH',
  splitAfter.filter((i) => i.ruleCode === 'OPEN_PATH').length === 0 && splitFix.panels.length === 1,
  `panels=${splitFix.panels.length}, open=${splitAfter.filter((i) => i.ruleCode === 'OPEN_PATH').length}`
);

// 5C. Backtrack spur A->B->A unwrapped & closed
const spurPanel: CadPanel[] = [
  {
    id: 'spur',
    label: 'Espora',
    widthMm: 60,
    heightMm: 40,
    nestedX: 10,
    nestedY: 10,
    sheetIndex: 0,
    paths: [
      {
        id: 'spur-p',
        layerId: 'layer-cut',
        role: 'cut',
        closed: false,
        points: [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
          { x: 0, y: 0 },
          { x: 60, y: 0 },
          { x: 60, y: 40 },
          { x: 0, y: 40 },
          { x: 0, y: 0.5 },
        ],
      },
    ],
  },
];
const spurFix = autoFixPanels(spurPanel, machine, DEFAULT_SHEET_CONFIG, mdf3);
const spurAfter = validatePanels(spurFix.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
check(
  'Backtrack spur A->B->A unwrapped with 0 critical issues',
  spurAfter.filter((i) => i.severity === 'critical').length === 0,
  spurAfter.map((i) => `${i.ruleCode}:${i.message}`).join(' | ')
);

// 5D. Micro-segment (0.17 mm) + closing gap (0.10 mm) -> 0 MICRO_SEGMENT
const microPanel: CadPanel[] = [
  {
    id: 'micro',
    label: 'Micro',
    widthMm: 50,
    heightMm: 40,
    nestedX: 10,
    nestedY: 10,
    sheetIndex: 0,
    paths: [
      {
        id: 'micro-p',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 25, y: 0 },
          { x: 25.17, y: 0 },
          { x: 50, y: 0 },
          { x: 50, y: 40 },
          { x: 0, y: 40 },
          { x: 0, y: 0.1 },
          { x: 0, y: 0 },
        ],
      },
    ],
  },
];
const microFix = autoFixPanels(microPanel, machine, DEFAULT_SHEET_CONFIG, mdf3);
const microAfter = validatePanels(microFix.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
check(
  'Micro-segments (0.17mm & closing 0.10mm) cleaned',
  microAfter.filter((i) => i.ruleCode === 'MICRO_SEGMENT').length === 0,
  microAfter.map((i) => i.ruleCode).join(',')
);

// 5E. Collinear 7-vertex tight slot (2.7mm in MDF 3mm) -> calibrated to 3.10mm
const slotPanel: CadPanel[] = [
  {
    id: 'col-slot',
    label: 'Rasgo Colinear',
    widthMm: 80,
    heightMm: 60,
    nestedX: 10,
    nestedY: 10,
    sheetIndex: 0,
    paths: [
      {
        id: 'outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 80, y: 0 },
          { x: 80, y: 60 },
          { x: 0, y: 60 },
          { x: 0, y: 0 },
        ],
      },
      {
        id: 'slot-7',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: [
          { x: 20, y: 20 },
          { x: 35, y: 20 },
          { x: 50, y: 20 },
          { x: 50, y: 22.7 },
          { x: 35, y: 22.7 },
          { x: 20, y: 22.7 },
          { x: 20, y: 20 },
        ],
      },
    ],
  },
];
const slotFix = autoFixPanels(slotPanel, machine, DEFAULT_SHEET_CONFIG, mdf3);
const slotAfter = validatePanels(slotFix.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
check(
  'Collinear 7-vertex slot auto-calibrated (0 SLOT_KERF_MISMATCH)',
  slotAfter.filter((i) => i.ruleCode === 'SLOT_KERF_MISMATCH').length === 0,
  slotAfter.map((i) => `${i.ruleCode}:${i.message}`).join(' | ')
);

// 5F. Overlapping circular cutouts + thin bridge (0.6mm)
const bridgePanel: CadPanel[] = [
  {
    id: 'bridge',
    label: 'Vazados',
    widthMm: 100,
    heightMm: 60,
    nestedX: 10,
    nestedY: 10,
    sheetIndex: 0,
    paths: [
      {
        id: 'outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 60 },
          { x: 0, y: 60 },
          { x: 0, y: 0 },
        ],
      },
      {
        id: 'ov1',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: Array.from({ length: 17 }, (_, i) => ({
          x: 30 + 8 * Math.cos((i / 16) * Math.PI * 2),
          y: 30 + 8 * Math.sin((i / 16) * Math.PI * 2),
        })),
      },
      {
        id: 'ov2',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: Array.from({ length: 17 }, (_, i) => ({
          x: 38 + 8 * Math.cos((i / 16) * Math.PI * 2),
          y: 30 + 8 * Math.sin((i / 16) * Math.PI * 2),
        })),
      },
      {
        id: 'tb1',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: Array.from({ length: 17 }, (_, i) => ({
          x: 68 + 6 * Math.cos((i / 16) * Math.PI * 2),
          y: 30 + 6 * Math.sin((i / 16) * Math.PI * 2),
        })),
      },
      {
        id: 'tb2',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: Array.from({ length: 17 }, (_, i) => ({
          x: 80.6 + 6 * Math.cos((i / 16) * Math.PI * 2),
          y: 30 + 6 * Math.sin((i / 16) * Math.PI * 2),
        })),
      },
    ],
  },
];
const bridgeFix = autoFixPanels(bridgePanel, machine, DEFAULT_SHEET_CONFIG, mdf3);
const bridgeAfter = validatePanels(bridgeFix.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
check(
  'Overlapping cutouts unioned & thin bridge reinforced (0 OVERLAPPING_CUTOUTS)',
  bridgeAfter.filter((i) => i.ruleCode === 'OVERLAPPING_CUTOUTS').length === 0,
  bridgeAfter.map((i) => `${i.ruleCode}:${i.message}`).join(' | ')
);

// 5G. THIN_WALL non-slot hole + TINY_HOLE (< 1.2mm) auto-fix
const holesPanel: CadPanel[] = [
  {
    id: 'holes',
    label: 'Furos',
    widthMm: 60,
    heightMm: 50,
    nestedX: 10,
    nestedY: 10,
    sheetIndex: 0,
    paths: [
      {
        id: 'outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
          { x: 60, y: 50 },
          { x: 0, y: 50 },
          { x: 0, y: 0 },
        ],
      },
      {
        id: 'thin-hole',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: Array.from({ length: 13 }, (_, i) => ({
          x: 3.5 + 3 * Math.cos((i / 12) * Math.PI * 2),
          y: 25 + 3 * Math.sin((i / 12) * Math.PI * 2),
        })),
      },
      {
        id: 'tiny-hole',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: Array.from({ length: 9 }, (_, i) => ({
          x: 35 + 0.4 * Math.cos((i / 8) * Math.PI * 2),
          y: 25 + 0.4 * Math.sin((i / 8) * Math.PI * 2),
        })),
      },
    ],
  },
];
const holesBefore = validatePanels(holesPanel, mdf3, machine, DEFAULT_SHEET_CONFIG);
const holesFix = autoFixPanels(holesPanel, machine, DEFAULT_SHEET_CONFIG, mdf3);
const holesAfter = validatePanels(holesFix.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
check(
  'THIN_WALL (critical) and TINY_HOLE auto-fixed to 0 issues',
  holesBefore.some((i) => i.ruleCode === 'THIN_WALL' && i.severity === 'critical') &&
    holesBefore.some((i) => i.ruleCode === 'TINY_HOLE' && i.autoFixable) &&
    holesAfter.length === 0,
  `before=${holesBefore.map((i) => i.ruleCode).join(',')}, after=${holesAfter.map((i) => i.ruleCode).join(',')}`
);

// 5H. OUT_OF_SHEET panel that only fits rotated 90 degrees
const rotSheet = { ...DEFAULT_SHEET_CONFIG, widthMm: 300, heightMm: 180 };
const rotPanel: CadPanel[] = [
  {
    id: 'tall',
    label: 'Comprida',
    widthMm: 120,
    heightMm: 260,
    nestedX: 10,
    nestedY: 10,
    sheetIndex: 0,
    paths: [
      {
        id: 'outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 120, y: 0 },
          { x: 120, y: 260 },
          { x: 0, y: 260 },
          { x: 0, y: 0 },
        ],
      },
    ],
  },
];
const rotFix = autoFixPanels(rotPanel, machine, rotSheet, mdf3);
const rotAfter = validatePanels(rotFix.panels, mdf3, machine, rotSheet);
check(
  'OUT_OF_SHEET panel rotated 90 deg to fit inside sheet',
  rotAfter.length === 0 && rotFix.panels[0].widthMm === 260 && rotFix.panels[0].heightMm === 120,
  `w=${rotFix.panels[0].widthMm}, h=${rotFix.panels[0].heightMm}, issues=${rotAfter.length}`
);

// 5I. autoFixSingleIssue targeted fixes (TINY_HOLE & SLOT_KERF_MISMATCH)
const tinyIssue = holesBefore.find((i) => i.ruleCode === 'TINY_HOLE')!;
const singleTiny = autoFixSingleIssue(holesPanel, tinyIssue, machine, DEFAULT_SHEET_CONFIG, mdf3);
const singleTinyAfter = validatePanels(singleTiny.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
check(
  'autoFixSingleIssue fixes TINY_HOLE without touching THIN_WALL',
  singleTinyAfter.filter((i) => i.ruleCode === 'TINY_HOLE').length === 0 &&
    singleTinyAfter.filter((i) => i.ruleCode === 'THIN_WALL').length === 1,
  singleTinyAfter.map((i) => i.ruleCode).join(',')
);

const slotBefore = validatePanels(slotPanel, mdf3, machine, DEFAULT_SHEET_CONFIG);
const slotIssue = slotBefore.find((i) => i.ruleCode === 'SLOT_KERF_MISMATCH')!;
const singleSlot = autoFixSingleIssue(slotPanel, slotIssue, machine, DEFAULT_SHEET_CONFIG, mdf3);
const singleSlotAfter = validatePanels(singleSlot.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
check(
  'autoFixSingleIssue fixes SLOT_KERF_MISMATCH',
  singleSlotAfter.length === 0,
  singleSlotAfter.map((i) => i.ruleCode).join(',')
);

console.log('=== 6. Multi-Sheet DXF Round-Trip (desk-organizer, coffee-dispenser, drawer-organizer) ===');
for (const [id, expectedCount] of [
  ['desk-organizer', 7],
  ['coffee-dispenser', 7],
  ['drawer-organizer', 10],
] as const) {
  const panels = generateParametricModelPanels(getDefaultModelSpec(id), mdf3, machine, DEFAULT_SHEET_CONFIG);
  const dxf = exportToDxf(panels, layers);
  const re = parseDxfToPanels(dxf, `${id}.dxf`);
  const rawIssues = validatePanels(re, mdf3, machine, DEFAULT_SHEET_CONFIG);
  const geomIssues = rawIssues.filter(
    (i) => i.ruleCode !== 'OUT_OF_SHEET' && i.ruleCode !== 'OUT_OF_BED'
  );
  const repacked = autoFixPanels(re, machine, DEFAULT_SHEET_CONFIG, mdf3);
  const finalIssues = validatePanels(repacked.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
  check(
    `DXF round-trip ${id} preserves ${expectedCount} panels, 0 geom errors, 0 post-autofix errors`,
    re.length === expectedCount && geomIssues.length === 0 && finalIssues.length === 0,
    `count=${re.length}, geom=${geomIssues.length}, final=${finalIssues.length}`
  );
}

console.log(`=== 7. G-Code Generation & Lint (all ${PARAMETRIC_MODELS_CATALOG.length} models x 4 post-processors) ===`);
let gcodeFails = 0;
for (const meta of PARAMETRIC_MODELS_CATALOG) {
  const panels = generateParametricModelPanels(getDefaultModelSpec(meta.id), mdf3, machine, DEFAULT_SHEET_CONFIG);
  for (const pp of ['grbl-laser', 'grblhal', 'fluidnc', 'marlin'] as const) {
    const m = { ...machine, postProcessor: pp };
    const prog = generateGCodeProgram(panels, layers, m, { sheetHeightMm: DEFAULT_SHEET_CONFIG.heightMm });
    const bad = prog.lintIssues.filter((l) => l.severity === 'critical' || l.severity === 'warning');
    if (bad.length > 0) {
      gcodeFails++;
      console.error(`  GCODE [${meta.id}/${pp}]:`, bad);
    }
  }
}
check('Zero G-Code lint warnings/errors across all catalog models x 4 post-processors', gcodeFails === 0, `${gcodeFails}`);

console.log('=== 8. Catalog Count, transform3D Validity, 2D Rotation->3D Exactness & Pattern Containment ===');
check(
  `Parametric catalog has >= 63 models (actual: ${PARAMETRIC_MODELS_CATALOG.length})`,
  PARAMETRIC_MODELS_CATALOG.length >= 63,
  `${PARAMETRIC_MODELS_CATALOG.length}`
);

let missing3D = 0;
for (const meta of PARAMETRIC_MODELS_CATALOG) {
  const panels = generateParametricModelPanels(getDefaultModelSpec(meta.id), mdf3, machine, DEFAULT_SHEET_CONFIG);
  for (const p of panels) {
    const t3 = p.transform3D;
    if (
      !t3 ||
      !t3.position.every(Number.isFinite) ||
      !t3.rotation.every(Number.isFinite) ||
      !t3.explodeVector.every(Number.isFinite)
    ) {
      missing3D++;
      console.error(`  MISSING/INVALID 3D [${meta.id}/${p.id}]`);
    }
  }
}
check('All 63 catalog models have finite transform3D on every panel', missing3D === 0, `${missing3D}`);

// 8A. Canonical round-trip after chained asymmetric rotations & mirror
const winePanels = generateParametricModelPanels(getDefaultModelSpec('wine-bottle-carrier'), mdf3, machine, DEFAULT_SHEET_CONFIG);
const asymOrig = winePanels.find((p) => p.id === 'wine-front') ?? winePanels[0];
const origSt = getPanelSheetTransform(asymOrig);
const origCanonPts = asymOrig.paths[0].points.map((pt) => toCanonicalPoint(pt, origSt));

let transformed = rotatePanelByDegrees(asymOrig, 37);
transformed = mirrorPanelHorizontal(transformed);
transformed = rotatePanelByDegrees(transformed, 53);
transformed = rotatePanel90Deg(transformed);
const postSt = getPanelSheetTransform(transformed);
let maxDrift = 0;
transformed.paths[0].points.forEach((pt, idx) => {
  const c = toCanonicalPoint(pt, postSt);
  const d = Math.hypot(c.x - origCanonPts[idx].x, c.y - origCanonPts[idx].y);
  if (d > maxDrift) maxDrift = d;
});
check(
  'Chained 2D rotate(37)->mirrorH->rotate(53)->rot90 canonical roundtrip < 0.05 mm',
  maxDrift < 0.05,
  `maxDrift=${maxDrift.toFixed(4)} mm`
);

// 8B. Pattern containment strictly inside rotated 45° rectangular panel & circular mandala & slotted panel
function pointInPolyLocal(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const rectPanel = rotatePanelByDegrees(createStandalonePatternPanel('rect-placa', 160, 100), 45);
const mandalaPanel = createStandalonePatternPanel('circle-mandala', 150, 150);
const slotHost = generateParametricModelPanels(getDefaultModelSpec('phone-stand'), mdf3, machine, DEFAULT_SHEET_CONFIG)[0];

for (const [tag, pnl, patId] of [
  ['rect45-honeycomb', rectPanel, 'honeycomb'],
  ['rect45-hinge', rectPanel, 'living-hinge-linear'],
  ['mandala-diamonds', mandalaPanel, 'diamonds'],
  ['slotted-honeycomb', slotHost, 'honeycomb'],
] as const) {
  const gen = generatePatternPathsForPanel(pnl, {
    enabled: true,
    patternId: patId,
    targetPanelIds: [pnl.id],
    zoomPct: 100,
    angleDeg: 0,
    role: 'cut',
    webMm: 1.6,
    marginMm: 8,
  });
  const outer = pnl.paths.find((p) => p.role === 'cut' && !p.isHole && p.source !== 'pattern')!;
  const slots = pnl.paths.filter((p) => p.role === 'cut' && p.isHole && p.source !== 'pattern');
  let outsideCount = 0;
  let inSlotCount = 0;
  for (const gp of gen) {
    for (const pt of gp.points) {
      if (!pointInPolyLocal(pt, outer.points)) outsideCount++;
      for (const sl of slots) {
        if (pointInPolyLocal(pt, sl.points)) inSlotCount++;
      }
    }
  }
  check(
    `Pattern containment [${tag}] >= 1 path, 0 outside outer, 0 inside slots`,
    gen.length >= 1 && outsideCount === 0 && inSlotCount === 0,
    `paths=${gen.length}, outside=${outsideCount}, inSlot=${inSlotCount}`
  );
}

console.log('=== 9. Multi-Part Import Decomposition & Split Panel ===');
const makeRect = (id: string, x: number, y: number, w: number, h: number, label?: string): VectorPath => ({
  id,
  layerId: 'layer-cut',
  role: 'cut',
  closed: true,
  label,
  points: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
    { x, y },
  ],
});

// 9A. Outer 400x400 sheet border wrapping 3 distinct inner pieces (one with a hole)
const framedPaths: VectorPath[] = [
  makeRect('sheet-border', 0, 0, 400, 400),
  makeRect('part-a', 20, 20, 90, 70, 'Frente'),
  makeRect('part-a-hole', 40, 40, 20, 15),
  makeRect('part-b', 140, 20, 80, 70, 'Lateral Esq'),
  makeRect('part-c', 250, 20, 80, 70, 'Lateral Dir'),
];
const framedPanels = decomposePathsIntoPanels(framedPaths, 'CaixaImport');
check(
  'Framed import unwraps outer border and separates 3 inner pieces + frame',
  framedPanels.length === 4 && framedPanels.some((p) => p.label === 'Frente'),
  `count=${framedPanels.length}, labels=${framedPanels.map((p) => p.label).join('|')}`
);

// 9B. Progressive chaining (open segments with 0.6 mm gaps)
const openGappedPaths: VectorPath[] = [
  { id: 'ga1', layerId: 'layer-cut', role: 'cut', closed: false, points: [{ x: 10, y: 10 }, { x: 80, y: 10 }, { x: 80, y: 60 }] },
  { id: 'ga2', layerId: 'layer-cut', role: 'cut', closed: false, points: [{ x: 80, y: 60.6 }, { x: 10, y: 60 }, { x: 10, y: 10.5 }] },
  { id: 'gb1', layerId: 'layer-cut', role: 'cut', closed: false, points: [{ x: 120, y: 10 }, { x: 190, y: 10 }, { x: 190, y: 60 }] },
  { id: 'gb2', layerId: 'layer-cut', role: 'cut', closed: false, points: [{ x: 190, y: 60.6 }, { x: 120, y: 60 }, { x: 120, y: 10.5 }] },
];
const gappedPanels = decomposePathsIntoPanels(openGappedPaths, 'GappedDXF');
check(
  'Progressive chaining separates 2 pieces with 0.6 mm gaps',
  gappedPanels.length === 2,
  `count=${gappedPanels.length}`
);

// 9C. Spatial clustering of open/engrave strokes
const openStrokeIslands: VectorPath[] = [
  { id: 's1', layerId: 'layer-engrave', role: 'engrave', closed: false, points: [{ x: 10, y: 10 }, { x: 50, y: 40 }] },
  { id: 's2', layerId: 'layer-engrave', role: 'engrave', closed: false, points: [{ x: 120, y: 10 }, { x: 170, y: 40 }] },
];
const islandPanels = decomposePathsIntoPanels(openStrokeIslands, 'Engraves');
check(
  'Spatial clustering separates 2 disjoint open stroke islands',
  islandPanels.length === 2,
  `count=${islandPanels.length}`
);

// 9D. splitPanelIntoSeparateParts preserves exact coordinates
const mergedPanel: CadPanel = {
  id: 'merged-1',
  label: 'Projeto Unico',
  widthMm: 220,
  heightMm: 90,
  nestedX: 30,
  nestedY: 40,
  sheetIndex: 0,
  paths: [
    makeRect('m1', 0, 0, 80, 70),
    makeRect('m2', 120, 10, 90, 70),
  ],
};
check('canSplitPanelIntoParts detects merged panel', canSplitPanelIntoParts(mergedPanel));
const splitResult = splitPanelIntoSeparateParts(mergedPanel);
check(
  'splitPanelIntoSeparateParts splits merged panel at exact sheet coords',
  splitResult.length === 2 &&
    Math.abs(splitResult[0].nestedX - 30) < 0.1 &&
    Math.abs(splitResult[1].nestedX - 150) < 0.1,
  splitResult.map((p) => `${p.nestedX},${p.nestedY}`).join(' | ')
);

console.log('=== 10. Evolution Suite (Living Hinge, CAM, True-Shape, Node, Resizer, Arc, CSV, Rotary, CNC, Slicer, Print&Cut) ===');

// 10.1 Living-Hinge Box (MDF 3mm & 6mm)
for (const mat of [mdf3, mdf6]) {
  const lhPanels = generateParametricBoxPanels(
    { ...DEFAULT_BOX_SPEC, lidType: 'living-hinge' },
    mat,
    machine,
    DEFAULT_SHEET_CONFIG
  );
  const lhIssues = validatePanels(lhPanels, mat, machine, DEFAULT_SHEET_CONFIG);
  const lhGcode = generateGCodeProgram(lhPanels, createDefaultLayers(mat), machine);
  check(
    `Living-Hinge box (${mat.id}) -> 0 validator & 0 G-Code lint issues`,
    lhPanels.length === 4 && lhIssues.length === 0 && lhGcode.lintIssues.length === 0,
    `panels=${lhPanels.length} issues=${lhIssues.length} lint=${lhGcode.lintIssues.length}`
  );
}

// 10.2 Advanced CAM G-Code (kerf safety, common-line, lead-in, overcut, manual tabs, kinematics)
const testBox = generateParametricBoxPanels(DEFAULT_BOX_SPEC, mdf3, machine, DEFAULT_SHEET_CONFIG);
const slotRect: Point2D[] = [
  { x: 10, y: 10 },
  { x: 13.1, y: 10 },
  { x: 13.1, y: 26 },
  { x: 10, y: 26 },
  { x: 10, y: 10 },
];
const slotAfterKerf = applyDirectionalKerfOffset(slotRect, true, 0.25, true);
const slotMinX = Math.min(...slotAfterKerf.map((p) => p.x));
const slotMaxX = Math.max(...slotAfterKerf.map((p) => p.x));
check(
  'Kerf compensation preserves structural mortise slot width (Golden Rule)',
  Math.abs(slotMaxX - slotMinX - 3.1) < 0.001,
  `width=${(slotMaxX - slotMinX).toFixed(3)}`
);

const touchingPanels: CadPanel[] = [
  {
    id: 'adj-a',
    label: 'A',
    widthMm: 50,
    heightMm: 50,
    nestedX: 10,
    nestedY: 10,
    sheetIndex: 0,
    paths: [makeRect('a-cut', 0, 0, 50, 50)],
  },
  {
    id: 'adj-b',
    label: 'B',
    widthMm: 50,
    heightMm: 50,
    nestedX: 60,
    nestedY: 10,
    sheetIndex: 0,
    paths: [makeRect('b-cut', 0, 0, 50, 50)],
  },
];
const commonLineLayers = layers.map((l) =>
  l.role === 'cut' ? { ...l, commonLineCutting: true } : l
);
const gcCL = generateGCodeProgram(touchingPanels, commonLineLayers, machine);
check(
  'Common-Line Cutting merges shared edge between adjacent panels',
  (gcCL.commonLinesMerged ?? 0) > 0 && gcCL.lintIssues.length === 0,
  `merged=${gcCL.commonLinesMerged} lint=${gcCL.lintIssues.length}`
);

const camLayers = layers.map((l) =>
  l.role === 'cut' ? { ...l, leadInMm: 1.5, overcutMm: 0.6, applyKerfOffset: true } : l
);
const gcCAM = generateGCodeProgram(testBox, camLayers, machine, { materialKerfMm: 0.14 });
check(
  'Lead-in + Overcut + Kerf + Kinematics emit cleanly with 0 lint issues',
  gcCAM.lintIssues.length === 0 &&
    (gcCAM.kerfCompensatedCount ?? 0) > 0 &&
    (gcCAM.overcutAppliedCount ?? 0) > 0 &&
    (gcCAM.kinematicSeconds ?? 0) >= gcCAM.estimatedSeconds &&
    gcCAM.segments.some((s) => typeof s.heatIntensity === 'number' && s.heatIntensity >= 0 && s.heatIntensity <= 1),
  `lint=${gcCAM.lintIssues.length} kerf=${gcCAM.kerfCompensatedCount} oc=${gcCAM.overcutAppliedCount}`
);

const tabPanel: CadPanel = {
  id: 'tab-p',
  label: 'TabTest',
  widthMm: 60,
  heightMm: 60,
  nestedX: 10,
  nestedY: 10,
  sheetIndex: 0,
  paths: [
    {
      ...makeRect('t-cut', 0, 0, 60, 60),
      manualTabFractions: [0.15, 0.5, 0.85],
    },
  ],
};
const gcManualTabs = generateGCodeProgram([tabPanel], layers, machine);
check(
  'Manual holding tabs respected exactly in G-Code',
  gcManualTabs.tabsInserted === 3,
  `tabsInserted=${gcManualTabs.tabsInserted}`
);

// 10.3 True-Shape Nester (hole-interior + scrap-zone)
const bigFrame: CadPanel = {
  id: 'frame-big',
  label: 'Moldura',
  widthMm: 140,
  heightMm: 140,
  nestedX: 0,
  nestedY: 0,
  sheetIndex: 0,
  paths: [
    makeRect('outer', 0, 0, 140, 140),
    { ...makeRect('inner', 20, 20, 100, 100), isHole: true },
  ],
};
const smallPart: CadPanel = {
  id: 'tiny-part',
  label: 'Miolo',
  widthMm: 30,
  heightMm: 30,
  nestedX: 0,
  nestedY: 0,
  sheetIndex: 0,
  paths: [makeRect('tp', 0, 0, 30, 30)],
};
const nestHoleRes = packPanelsTrueShape([bigFrame, smallPart], DEFAULT_SHEET_CONFIG);
check(
  'True-Shape Nester places small part inside frame hole',
  nestHoleRes.nestedInHolesCount >= 1 && nestHoleRes.panels.length === 2,
  `nestedInHoles=${nestHoleRes.nestedInHolesCount}`
);
const scrapNestRes = packPanelsTrueShape(
  [smallPart],
  DEFAULT_SHEET_CONFIG,
  { scrapZones: [{ id: 'sz-1', x: 120, y: 80, widthMm: 90, heightMm: 90, areaMm2: 8100, confidence: 0.9 }] }
);
check(
  'True-Shape Nester packs inside camera ScrapFreeZone',
  scrapNestRes.panels[0].nestedX >= 119 && scrapNestRes.panels[0].nestedY >= 79,
  `pos=${scrapNestRes.panels[0].nestedX},${scrapNestRes.panels[0].nestedY}`
);

// 10.4 Node Editor & Manual Tab Toggle
const baseNodePanel: CadPanel = {
  id: 'ne-1',
  label: 'NodeBox',
  widthMm: 50,
  heightMm: 50,
  nestedX: 0,
  nestedY: 0,
  sheetIndex: 0,
  paths: [makeRect('ne-cut', 0, 0, 50, 50)],
};
const movedP = movePanelNode(baseNodePanel, 'ne-cut', 0, { x: 5, y: 5 });
const insertedP = insertPanelNode(movedP, 'ne-cut', 0, { x: 25, y: 5 });
const smoothedP = smoothCornerNode(insertedP, 'ne-cut', 1, 2.5);
const deletedP = deletePanelNode(smoothedP, 'ne-cut', 1);
const tabAdd = toggleManualHoldingTab(baseNodePanel, 'ne-cut', 0.25);
const tabRem = toggleManualHoldingTab(tabAdd.panel, 'ne-cut', 0.25);
check(
  'Node editor ops + manual holding tab toggle add/remove',
  movedP.paths[0].points[0].x === 5 &&
    insertedP.paths[0].points.length === baseNodePanel.paths[0].points.length + 1 &&
    deletedP.paths[0].points.length < smoothedP.paths[0].points.length &&
    tabAdd.action === 'added' &&
    tabRem.action === 'removed',
  `add=${tabAdd.action} rem=${tabRem.action}`
);

// 10.5 Slot/Tab Resizer (3mm -> 6mm & 3mm -> 2.8mm)
const resUp = resizeProjectThickness(testBox, {
  sourceThicknessMm: 3,
  targetThicknessMm: 6,
  clearanceMm: 0.1,
});
const resDown = resizeProjectThickness(testBox, {
  sourceThicknessMm: 3,
  targetThicknessMm: 2.8,
  clearanceMm: 0.1,
});
check(
  'Slot/Tab Resizer honors Golden Rule for 3->6mm and 3->2.8mm',
  resUp.targetSlotMm >= 6.05 && resDown.targetSlotMm >= 2.85 && resUp.tabsResized + resUp.slotsResized > 0,
  `upSlot=${resUp.targetSlotMm} downSlot=${resDown.targetSlotMm} resized=${resUp.tabsResized + resUp.slotsResized}`
);

// 10.6 Curved Text
const straightTextPaths = buildTextElementPaths({
  id: 'txt-s',
  text: 'CUT & GRAVE',
  x: 10,
  y: 10,
  widthMm: 80,
  heightMm: 14,
  rotationDeg: 0,
  role: 'engrave',
  fontStyle: 'single-stroke',
  enabled: true,
  sheetIndex: 0,
});
const arcTextPos = buildTextElementPaths({
  id: 'txt-p',
  text: 'CUT & GRAVE',
  x: 10,
  y: 10,
  widthMm: 80,
  heightMm: 14,
  rotationDeg: 0,
  role: 'engrave',
  fontStyle: 'single-stroke',
  enabled: true,
  sheetIndex: 0,
  arcBendDeg: 90,
});
const arcTextNeg = buildTextElementPaths({
  id: 'txt-n',
  text: 'CUT & GRAVE',
  x: 10,
  y: 10,
  widthMm: 80,
  heightMm: 14,
  rotationDeg: 0,
  role: 'engrave',
  fontStyle: 'single-stroke',
  enabled: true,
  sheetIndex: 0,
  arcBendDeg: -90,
});
const ySpan = (paths: VectorPath[]) => {
  const ys = paths.flatMap((p) => p.points.map((pt) => pt.y));
  return Math.max(...ys) - Math.min(...ys);
};
check(
  'Curved text bends vertically for +90° and -90° arcs',
  arcTextPos.length === straightTextPaths.length &&
    arcTextNeg.length === straightTextPaths.length &&
    ySpan(arcTextPos) > ySpan(straightTextPaths) + 2 &&
    ySpan(arcTextNeg) > ySpan(straightTextPaths) + 2,
  `straight=${ySpan(straightTextPaths).toFixed(1)} pos=${ySpan(arcTextPos).toFixed(1)} neg=${ySpan(arcTextNeg).toFixed(1)}`
);

// 10.7 CSV Batch Engine
const pComma = parseCsvTable('nome,cargo\nAna,Dev\nBeto,Maker');
const pSemi = parseCsvTable('nome;mesa\nCaio;01\nDani;02');
const pLine = parseCsvTable('Alice\nBob\nCarol\nDave\nEve\nFrank');
const batchRes = generateCsvBatchPanels([smallPart], [], pLine.rows, DEFAULT_SHEET_CONFIG, {
  useTrueShapeNest: true,
});
check(
  'CSV parser handles comma, semicolon, line list & generates 6 copies',
  pComma.rows.length === 2 &&
    pSemi.rows.length === 2 &&
    batchRes.copiesCreated === 6 &&
    batchRes.panels.length === 6,
  `copies=${batchRes.copiesCreated}`
);

// 10.8 Rotary Axis Engine & A-axis G-Code
const rotCfgA = { ...DEFAULT_ROTARY_CONFIG, enabled: true, axis: 'A' as const, objectDiameterMm: 80 };
const rotMetrics = computeRotaryMetrics(rotCfgA);
const rotPtA = transformPointForRotary({ x: 20, y: 125.664 }, rotCfgA, 0);
const rotMacro = buildRotaryTestMacro(rotCfgA);
const gcRotA = generateGCodeProgram([smallPart], layers, machine, { rotaryConfig: rotCfgA });
check(
  'Rotary engine computes metrics, transforms A-axis, and emits A coords in G-Code',
  Math.abs(rotMetrics.circumferenceMm - Math.PI * 80) < 0.1 &&
    typeof rotPtA.aDeg === 'number' &&
    rotPtA.aDeg > 170 &&
    rotMacro.some((l) => l.includes('A360')) &&
    gcRotA.lines.some((l) => /G[01]\s+X.*A/.test(l)),
  `aDeg=${rotPtA.aDeg}`
);

// 10.9 CNC Router 2.5D (Dogbones, Pocket, Stepdown G-Code)
const cncMachine = DEFAULT_MACHINES.find((m) => m.equipmentType === 'cnc-spindle') ?? {
  ...machine,
  equipmentType: 'cnc-spindle' as const,
  laserMode: false,
  zTravelMm: 40,
};
const notchPanel: CadPanel = {
  id: 'cnc-p',
  label: 'Notch',
  widthMm: 80,
  heightMm: 60,
  nestedX: 10,
  nestedY: 10,
  sheetIndex: 0,
  paths: [
    {
      id: 'notch-out',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      points: [
        { x: 0, y: 0 },
        { x: 80, y: 0 },
        { x: 80, y: 60 },
        { x: 50, y: 60 },
        { x: 50, y: 40 },
        { x: 30, y: 40 },
        { x: 30, y: 60 },
        { x: 0, y: 60 },
        { x: 0, y: 0 },
      ],
    },
  ],
};
const dogRes = applyDogbonesToPanel(notchPanel, 3.175);
const pocketLines = generatePocketToolpaths(makeRect('pk', 0, 0, 40, 30).points, 3.175, 45);
const cncEmit = emitCnc25DPathGCode(
  makeRect('pk', 0, 0, 40, 30).points,
  { ...layers[2], speedMmMin: 600 },
  { ...DEFAULT_CNC_25D_CONFIG, enabled: true, cutDepthMm: 3, stepdownMm: 1.5, safeZMm: 5 }
);
const gcCnc = generateGCodeProgram(
  [notchPanel],
  layers.map((l) => (l.role === 'cut' ? { ...l, cncOperation: 'pocket' } : l)),
  cncMachine,
  { cnc25DConfig: { ...DEFAULT_CNC_25D_CONFIG, enabled: true } }
);
check(
  'CNC 2.5D adds dogbones, generates pocket strokes & multi-stepdown Z G-Code',
  dogRes.reliefsAdded > 0 &&
    pocketLines.length > 0 &&
    cncEmit.depthPasses === 2 &&
    cncEmit.lines.some((l) => l.includes('Z-3.000')) &&
    Boolean(gcCnc.cnc25DEnabled),
  `dogbones=${dogRes.reliefsAdded} pockets=${pocketLines.length} passes=${cncEmit.depthPasses}`
);

// 10.10 3D Mesh Slicer (all 4 demo meshes x stacked & waffle)
let slicerBad = 0;
for (const kind of ['vase', 'sphere', 'heart', 'torus'] as const) {
  for (const mode of ['stacked', 'waffle'] as const) {
    const res = sliceMesh3DToLaserPanels(buildDemoMesh3D(kind, 100), {
      mode,
      materialThicknessMm: 3,
      targetHeightMm: 90,
      waffleCountX: 4,
      waffleCountY: 4,
      addDowelHoles: true,
    });
    const issues = validatePanels(res.panels, mdf3, machine, DEFAULT_SHEET_CONFIG);
    const bad = issues.filter((i) => i.severity === 'critical' || i.ruleCode === 'MICRO_SEGMENT');
    if (res.panels.length === 0 || bad.length > 0 || !res.panels.every((p) => Boolean(p.transform3D))) {
      slicerBad++;
      console.error(`  Slicer FAIL ${kind}/${mode}:`, bad.map((i) => i.ruleCode));
    }
  }
}
check('3D Mesh Slicer (4 meshes x stacked/waffle) -> 0 criticals, 0 micro-segments, valid transform3D', slicerBad === 0);

// 10.11 Print & Cut SVG + Synthetic Fiducial & Scrap-Zone Detection
const regSvg = generateRegistrationSheetSvg([smallPart], DEFAULT_SHEET_CONFIG);
const sw = 120;
const sh = 100;
const buf = new Uint8ClampedArray(sw * sh * 4);
// Light uniform sheet background with 4 black registration squares at corners
for (let i = 0; i < sw * sh; i++) {
  buf[i * 4] = 225;
  buf[i * 4 + 1] = 215;
  buf[i * 4 + 2] = 195;
  buf[i * 4 + 3] = 255;
}
const paintDarkDot = (cx: number, cy: number, r = 4) => {
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= sw || y >= sh) continue;
      const idx = (y * sw + x) * 4;
      buf[idx] = 10;
      buf[idx + 1] = 10;
      buf[idx + 2] = 10;
    }
  }
};
paintDarkDot(10, 10);
paintDarkDot(sw - 10, 10);
paintDarkDot(sw - 10, sh - 10);
paintDarkDot(10, sh - 10);
const regDet = detectRegistrationMarksFromImageData(buf, sw, sh);
const scrapDet = detectScrapFreeZonesFromImageData(buf, sw, sh, 400, 400);
check(
  'Print & Cut SVG contains 4 marks & detects synthetic fiducials + scrap zones',
  ['reg-M1', 'reg-M2', 'reg-M3', 'reg-M4'].every((id) => regSvg.includes(id)) &&
    regDet.found &&
    scrapDet.length >= 1,
  `found=${regDet.found} conf=${regDet.confidencePct}% scrapZones=${scrapDet.length}`
);

console.log('=== 11. Wood Photo Engraving, Single-Sweep Raster G-Code, Remote Relay & Camera HUD ===');

// 11.1 Wood test photo + histogram + WOOD_PHOTO_PRESETS + thermal dot-gain anti-charring
const samplePhoto = generateWoodSamplePhotoRgba(320, 240);
const sampleStats = analyzeRgbaBuffer(samplePhoto.rgba, samplePhoto.width, samplePhoto.height);
const sampleAnalysis = computeOptimalPhotoRecipeFromStats(sampleStats, mdf3, machine);
const sampleRendered = renderPhotoEngraveFromRgba(
  samplePhoto.rgba,
  samplePhoto.width,
  samplePhoto.height,
  sampleAnalysis.recipe,
  mdf3,
  160,
  120
);
const mdfPreset = WOOD_PHOTO_PRESETS.find((p) => p.id === 'mdf-portrait');
check(
  'Wood photo optimizer: histogram, WOOD_PHOTO_PRESETS & anti-charring dot-gain keep firingRatio < 88%',
  WOOD_PHOTO_PRESETS.length >= 5 &&
    Boolean(mdfPreset) &&
    sampleAnalysis.recipe.scanlineDensity >= 105 &&
    (sampleAnalysis.recipe.dotGainCompPct ?? 0) > 20 &&
    sampleRendered.afterBins32.length === 32 &&
    sampleRendered.firingRatioPct > 5 &&
    sampleRendered.firingRatioPct < 88,
  `density=${sampleAnalysis.recipe.scanlineDensity} dotGain=${sampleAnalysis.recipe.dotGainCompPct} fire=${sampleRendered.firingRatioPct}%`
);

// 11.2 Full vertical coverage scanlines (no maxSegments=2600 bottom truncation!)
const scanRes = processRgbaToNormalizedPhotoScanlines(
  samplePhoto.rgba,
  samplePhoto.width,
  samplePhoto.height,
  {
    threshold: sampleAnalysis.recipe.threshold,
    invert: false,
    scanlineDensity: 180,
    contrast: sampleAnalysis.recipe.contrast,
    brightness: sampleAnalysis.recipe.brightness,
    gamma: sampleAnalysis.recipe.gamma,
    sharpen: sampleAnalysis.recipe.sharpen,
    dithering: 'jarvis',
    dotGainCompPct: sampleAnalysis.recipe.dotGainCompPct,
    localDetailPct: sampleAnalysis.recipe.localDetailPct,
    material: mdf3,
  }
);
let minNy = Infinity;
let maxNy = -Infinity;
for (const np of scanRes.normalizedPaths) {
  for (const pt of np.points) {
    if (pt.y < minNy) minNy = pt.y;
    if (pt.y > maxNy) maxNy = pt.y;
  }
}
check(
  'Wood photo scanlines at 180 rows exceed old 2600 cap AND cover 0..1 vertically (zero bottom cutoff)',
  scanRes.normalizedPaths.length > 2600 && minNy < 0.03 && maxNy > 0.97,
  `runs=${scanRes.normalizedPaths.length} minY=${minNy.toFixed(4)} maxY=${maxNy.toFixed(4)}`
);

// 11.3 Single-sweep horizontal raster G-Code with 1 overscan ramp per row + inline S0 + Engrave before Cut
const photoW = 80;
const photoH = 60;
const artPaths = buildArtworkElementPaths({
  id: 'wood-test-art',
  name: 'Foto Calibração Madeira',
  sourceKind: 'image',
  mode: 'photo-scanline',
  role: 'engrave',
  x: 10,
  y: 10,
  widthMm: photoW,
  heightMm: photoH,
  aspectRatio: photoW / photoH,
  rotationDeg: 0,
  sheetIndex: 0,
  enabled: true,
  threshold: 132,
  invert: false,
  scanlineDensity: 180,
  normalizedPaths: scanRes.normalizedPaths,
});
const woodPhotoPanel: CadPanel = {
  id: 'wood-photo-panel',
  label: 'Placa Foto Madeira',
  widthMm: 100,
  heightMm: 80,
  nestedX: 10,
  nestedY: 10,
  sheetIndex: 0,
  paths: [
    {
      id: 'outer-cut',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 80 },
        { x: 0, y: 80 },
        { x: 0, y: 0 },
      ],
    },
    ...artPaths.map((ap) => ({
      ...ap,
      points: ap.points.map((pt) => ({ x: pt.x, y: pt.y })),
    })),
  ],
};
const layersWithOverscan = layers.map((l) =>
  l.role === 'engrave' ? { ...l, overscanMm: 2.5 } : l
);
let rasterLintBad = 0;
let grblRasterCheck = false;
let grblRasterDiag = '';
for (const pp of ['grbl-laser', 'grblhal', 'fluidnc', 'marlin'] as const) {
  const m = { ...machine, postProcessor: pp };
  const prog = generateGCodeProgram([woodPhotoPanel], layersWithOverscan, m, {
    sheetHeightMm: DEFAULT_SHEET_CONFIG.heightMm,
  });
  const bad = prog.lintIssues.filter((i) => i.severity === 'critical' || i.severity === 'warning');
  if (bad.length > 0) {
    rasterLintBad++;
    console.error(`  WOOD RASTER LINT [${pp}]:`, bad);
  }
  if (pp === 'grbl-laser') {
    const firstEngraveIdx = prog.segments.findIndex((s) => s.type === 'engrave');
    const firstCutIdx = prog.segments.findIndex((s) => s.type === 'cut');
    const hasInlineS0 = prog.lines.some((l) => /^G1\s+X.*Y.*\sS0\b/.test(l));
    const overscan = prog.overscanLines ?? 0;
    grblRasterCheck =
      overscan > 30 &&
      overscan <= 245 &&
      hasInlineS0 &&
      firstEngraveIdx >= 0 &&
      firstCutIdx > firstEngraveIdx;
    grblRasterDiag = `overscan=${overscan} inlineS0=${hasInlineS0} engIdx=${firstEngraveIdx} cutIdx=${firstCutIdx}`;
  }
}
check(
  'Single-sweep wood raster G-Code: 0 lint issues (4 post-processors), 1 overscan/row, inline S0, engrave before cut',
  rasterLintBad === 0 && grblRasterCheck,
  `lintBad=${rasterLintBad} ${grblRasterDiag}`
);

// 11.4 Remote live feed serializer + mergeLiveFeeds + mergeRemoteStationsWithLiveFeeds
const nowIso = new Date().toISOString();
const sampleStartedMs = Date.now() - 45_000;
const testMeta = {
  sheetIndex: 0,
  sheetCount: 2,
  sheets: [
    { index: 0, label: 'Chapa 1', panelCount: 1, status: 'cutting' as const, progressPct: 48 },
    { index: 1, label: 'Chapa 2', panelCount: 2, status: 'pending' as const, progressPct: 0 },
  ],
  startedAtMs: sampleStartedMs,
  elapsedSeconds: 45,
  estimatedSeconds: 120,
  execLineTotal: 42,
  activePartLabel: 'Placa Foto Madeira',
  activeLayerName: 'Gravação',
};
const sampleGcodeLines = [
  'G21',
  'G90',
  '; @PART:Placa Foto Madeira | Gravação',
  'G0 X10.000 Y10.000',
  'M4 S320',
  'G1 X80.000 Y10.000 F3600 S320',
  'M5',
];
const compact = compactGcodeForLiveFeed(sampleGcodeLines, testMeta, 20000);
const parsedMeta = parseLiveCutMetaFromGcode(compact);
const fsFeed: RemoteLiveFeedDoc = {
  stationId: 'st-laser-1',
  ownerId: 'u1',
  stationName: 'Oficina Principal',
  cameraActive: false,
  cameraCommand: 'none',
  machineConnected: true,
  machineStatus: 'Idle',
  laserPowerWatts: 20,
  wposX: 0,
  wposY: 0,
  wposZ: 0,
  liveSpindleS: 0,
  jobRunning: false,
  jobPaused: false,
  jobLineCurrent: 0,
  jobLineTotal: 42,
  progressPct: 0,
  projectName: 'Caixa MDF',
  materialName: 'MDF 3mm',
  machineName: 'TwoTrees TC20',
  sheetWidthMm: 400,
  sheetHeightMm: 400,
  createdAt: nowIso,
  updatedAt: new Date(Date.now() - 8000).toISOString(),
};
const relayFeed: RemoteLiveFeedDoc = {
  ...fsFeed,
  cameraActive: true,
  frameDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
  machineStatus: 'Run',
  jobRunning: true,
  jobLineCurrent: 20,
  progressPct: 48,
  wposX: 44.5,
  wposY: 22.1,
  simGcodeCompact: compact,
  updatedAt: nowIso,
};
const mergedFeeds = mergeLiveFeeds([fsFeed], [relayFeed]);
const baseStation: RemoteCutStation = {
  id: 'st-laser-1',
  ownerId: 'u1',
  stationName: 'Oficina Principal',
  machineName: 'TwoTrees TC20',
  laserPowerWatts: 20,
  portLabel: 'USB COM3',
  connected: true,
  machineStatus: 'Idle',
  acceptingRemoteJobs: true,
  progressPct: 0,
  createdAt: nowIso,
  updatedAt: new Date(Date.now() - 10_000).toISOString(),
};
const mergedStations = mergeStationsWithLiveFeeds([baseStation], mergedFeeds);
check(
  'Remote live feed round-trip (compactGcodeForLiveFeed + parseLiveCutMetaFromGcode + mergeLiveFeeds + mergeStationsWithLiveFeeds)',
  Boolean(parsedMeta) &&
    parsedMeta!.startedAtMs === sampleStartedMs &&
    parsedMeta!.activePartLabel === 'Placa Foto Madeira' &&
    parsedMeta!.activeLayerName === 'Gravação' &&
    compact.includes('; @PART:Placa Foto Madeira | Gravação') &&
    mergedFeeds.length === 1 &&
    mergedFeeds[0].jobRunning &&
    mergedFeeds[0].frameDataUrl === relayFeed.frameDataUrl &&
    mergedStations[0].machineStatus === 'Run' &&
    mergedStations[0].progressPct === 48,
  `meta=${parsedMeta?.activePartLabel} mergedStatus=${mergedStations[0]?.machineStatus} pct=${mergedStations[0]?.progressPct}`
);

// 11.5 Process frame HUD summary & interactive demo cut progression
const demoA = createDemoLiveCutFeed(5, false);
const demoB = createDemoLiveCutFeed(25, false);
const hud = buildProcessFrameHudSummary({
  stationName: demoB.stationName,
  projectName: demoB.projectName,
  materialName: demoB.materialName,
  status: demoB.machineStatus,
  progressPct: demoB.progressPct,
  jobLineCurrent: demoB.jobLineCurrent,
  jobLineTotal: demoB.jobLineTotal,
  wposX: demoB.wposX,
  wposY: demoB.wposY,
  sourceLabel: 'QUADRO TESTE',
});
check(
  'Demo live cut ticker advances progress & HUD summary formats telemetry cleanly',
  demoB.progressPct > demoA.progressPct &&
    Boolean(demoB.simGcodeCompact?.includes('; @META:')) &&
    hud.topBadge.includes('QUADRO TESTE') &&
    hud.bottomRight.includes(`${Math.round(demoB.progressPct)}%`),
  `pA=${demoA.progressPct}% pB=${demoB.progressPct}% hud=${hud.bottomRight}`
);

console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
