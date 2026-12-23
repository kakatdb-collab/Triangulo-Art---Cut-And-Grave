import {
  CadPanel,
  CoffeePodKind,
  LampPatternStyle,
  MachineProfile,
  MaterialPreset,
  ParametricModelId,
  ParametricModelSpec,
  Point2D,
  SheetConfig,
  VectorPath,
} from '../types/cad';
import {
  computeSafeSlotWidthMm,
  computeSafeTabKerfExpandMm,
  createTextVectorPaths,
  getClearanceOffset,
} from './boxGenerator';
import {
  buildExtendedModelName,
  EXTENDED_MODELS_CATALOG,
  generateExtendedModelPanels,
  isExtendedModelId,
} from './extendedModelsCatalog';
import { DEFAULT_SHEET_CONFIG, packPanelsIntoSheets } from './sheetEngine';

export interface ParametricModelMeta {
  id: ParametricModelId;
  title: string;
  shortTitle: string;
  category: 'Caixas' | 'Suportes' | 'Organizadores' | 'Decoração & Brindes';
  description: string;
  partsBadge: string;
  defaultSpec: ParametricModelSpec;
}

export const COFFEE_POD_PRESETS: Record<
  CoffeePodKind,
  { label: string; colWidthMm: number; depthMm: number; pickupHeightMm: number }
> = {
  nespresso: { label: 'Nespresso (41 mm)', colWidthMm: 42, depthMm: 46, pickupHeightMm: 34 },
  'dolce-gusto': { label: 'Dolce Gusto (58 mm)', colWidthMm: 58, depthMm: 60, pickupHeightMm: 44 },
  'tea-bags': { label: 'Sachês de Chá (68 mm)', colWidthMm: 68, depthMm: 78, pickupHeightMm: 42 },
};

export const LAMP_PATTERN_OPTIONS: Array<{ id: LampPatternStyle; label: string }> = [
  { id: 'snowflakes', label: 'Flocos de Neve (Natal)' },
  { id: 'diamonds', label: 'Losangos Geométricos' },
  { id: 'stars', label: 'Estrelas Vazadas' },
  { id: 'arches', label: 'Arcos Modernos' },
  { id: 'slats', label: 'Ripado Minimalista' },
];

export const PARAMETRIC_MODELS_CATALOG: ParametricModelMeta[] = [
  {
    id: 'phone-stand',
    title: 'Suporte de Celular & Tablet',
    shortTitle: 'Suporte Celular',
    category: 'Suportes',
    description:
      'Suporte ergonômico de mesa com encaixe cruzado, passagem livre para carregador e gravação personalizada.',
    partsBadge: '4 peças',
    defaultSpec: {
      modelId: 'phone-stand',
      name: 'Suporte de Celular Ergonômico',
      widthMm: 92,
      depthMm: 96,
      heightMm: 145,
      frontHeightMm: 22,
      tiltAngleDeg: 66,
      compartments: 1,
      hookCount: 4,
      socketDiameterMm: 36,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      cableSlot: true,
      engraveText: 'STUDIO',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'headphone-stand',
    title: 'Suporte de Headset Gamer',
    shortTitle: 'Suporte Headset',
    category: 'Suportes',
    description:
      'Suporte estrutural de mesa com haste vertical reforçada, nervura anti-torção e arco superior arredondado.',
    partsBadge: '4 peças',
    defaultSpec: {
      modelId: 'headphone-stand',
      name: 'Suporte de Headset Gamer',
      widthMm: 130,
      depthMm: 120,
      heightMm: 235,
      frontHeightMm: 48,
      tiltAngleDeg: 65,
      compartments: 1,
      hookCount: 4,
      socketDiameterMm: 36,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      cableSlot: false,
      engraveText: 'GAMER SETUP',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'desk-organizer',
    title: 'Organizador de Mesa Inclinado',
    shortTitle: 'Organizador Mesa',
    category: 'Organizadores',
    description:
      'Porta-canetas e acessórios com perfil inclinado e divisórias modulares encaixadas por espiga e rasgo.',
    partsBadge: '6–8 peças',
    defaultSpec: {
      modelId: 'desk-organizer',
      name: 'Organizador de Mesa 3 Divisões',
      widthMm: 195,
      depthMm: 108,
      heightMm: 112,
      frontHeightMm: 52,
      tiltAngleDeg: 65,
      compartments: 3,
      hookCount: 4,
      socketDiameterMm: 36,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      cableSlot: false,
      engraveText: 'MEU ESCRITÓRIO',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'table-lamp',
    title: 'Luminária de Mesa Vazada',
    shortTitle: 'Luminária LED',
    category: 'Decoração & Brindes',
    description:
      'Abajur lanterna 4 faces com janelas geométricas vazadas, base para soquete E27/LED e colar ventilado.',
    partsBadge: '6 peças',
    defaultSpec: {
      modelId: 'table-lamp',
      name: 'Luminária Geométrica Vazada',
      widthMm: 115,
      depthMm: 115,
      heightMm: 185,
      frontHeightMm: 50,
      tiltAngleDeg: 65,
      compartments: 1,
      hookCount: 4,
      socketDiameterMm: 38,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      cableSlot: true,
      engraveText: '',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'key-holder',
    title: 'Porta-Chaves & Cartas de Parede',
    shortTitle: 'Porta-Chaves',
    category: 'Organizadores',
    description:
      'Organizador de entrada com bolso para cartas, furos de fixação, título gravado e barra inferior de ganchos.',
    partsBadge: '6 peças',
    defaultSpec: {
      modelId: 'key-holder',
      name: 'Porta-Chaves Lar Doce Lar',
      widthMm: 225,
      depthMm: 54,
      heightMm: 168,
      frontHeightMm: 64,
      tiltAngleDeg: 65,
      compartments: 1,
      hookCount: 5,
      socketDiameterMm: 36,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      cableSlot: false,
      engraveText: 'LAR DOCE LAR',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'coffee-dispenser',
    title: 'Dispenser de Cápsulas & Chá',
    shortTitle: 'Dispenser Café',
    category: 'Organizadores',
    description:
      'Dispenser vertical por gravidade para Nespresso, Dolce Gusto ou sachês de chá com visor de nível e saída frontal.',
    partsBadge: '5–8 peças',
    defaultSpec: {
      modelId: 'coffee-dispenser',
      name: 'Dispenser de Café Nespresso',
      widthMm: 150,
      depthMm: 52,
      heightMm: 205,
      frontHeightMm: 45,
      tiltAngleDeg: 65,
      compartments: 3,
      hookCount: 4,
      socketDiameterMm: 36,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      cableSlot: false,
      engraveText: 'CANTINHO DO CAFÉ',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'wine-bottle-carrier',
    title: 'Porta-Garrafa Vinho & Espumante',
    shortTitle: 'Porta-Garrafa',
    category: 'Decoração & Brindes',
    description:
      'Embalagem presenteável para garrafa de vinho ou espumante com coroa escalonada, alça para laço, janela vazada decorativa, faixa gravada e berço encaixado.',
    partsBadge: '5 peças',
    defaultSpec: {
      modelId: 'wine-bottle-carrier',
      name: 'Porta-Garrafa Vinho · Feliz Natal',
      widthMm: 112,
      depthMm: 104,
      heightMm: 355,
      frontHeightMm: 72,
      tiltAngleDeg: 65,
      compartments: 1,
      hookCount: 4,
      socketDiameterMm: 36,
      lampPattern: 'snowflakes',
      coffeePodKind: 'nespresso',
      cableSlot: false,
      engraveText: 'FELIZ NATAL',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'laptop-stand',
    title: 'Suporte Ergonômico de Notebook',
    shortTitle: 'Suporte Notebook',
    category: 'Suportes',
    description:
      'Suporte inclinado para notebook/tablet com laterais ventiladas, batente frontal arredondado e travessas estruturais encaixadas.',
    partsBadge: '4 peças',
    defaultSpec: {
      modelId: 'laptop-stand',
      name: 'Suporte Notebook · WORKSTATION',
      widthMm: 235,
      depthMm: 230,
      heightMm: 130,
      frontHeightMm: 46,
      tiltAngleDeg: 22,
      compartments: 1,
      hookCount: 4,
      socketDiameterMm: 36,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      cableSlot: false,
      engraveText: 'WORKSTATION',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'coaster-set',
    title: 'Kit Porta-Copos & Suporte',
    shortTitle: 'Kit Porta-Copos',
    category: 'Decoração & Brindes',
    description:
      'Suporte de mesa encaixado acompanhado de 4 ou 6 porta-copos hexagonais, redondos ou quadrados com gravação decorativa.',
    partsBadge: '8–10 peças',
    defaultSpec: {
      modelId: 'coaster-set',
      name: 'Kit Porta-Copos (6 pçs)',
      widthMm: 94,
      depthMm: 94,
      heightMm: 58,
      frontHeightMm: 40,
      tiltAngleDeg: 65,
      compartments: 6,
      hookCount: 4,
      socketDiameterMm: 36,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      coasterShape: 'hexagon',
      cableSlot: false,
      engraveText: 'BEM-VINDO',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'photo-frame',
    title: 'Porta-Retrato com Cavalete',
    shortTitle: 'Porta-Retrato',
    category: 'Decoração & Brindes',
    description:
      'Moldura de mesa para fotos 10×15, 13×18 ou 15×21 cm com abertura superior, legenda gravada, base firme e apoios traseiros.',
    partsBadge: '5 peças',
    defaultSpec: {
      modelId: 'photo-frame',
      name: 'Porta-Retrato · NOSSAS MEMORIAS',
      widthMm: 146,
      depthMm: 78,
      heightMm: 196,
      frontHeightMm: 22,
      tiltAngleDeg: 75,
      compartments: 1,
      hookCount: 4,
      socketDiameterMm: 36,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      frameOrientation: 'portrait',
      cableSlot: false,
      engraveText: 'NOSSAS MEMORIAS',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  {
    id: 'drawer-organizer',
    title: 'Caixa Organizadora com Gaveta',
    shortTitle: 'Caixa c/ Gaveta',
    category: 'Organizadores',
    description:
      'Gabinete compacto com gaveta deslizante interna animada no 3D, puxador ergonômico em meia-lua e frente gravável.',
    partsBadge: '10 peças',
    defaultSpec: {
      modelId: 'drawer-organizer',
      name: 'Caixa c/ Gaveta · ORGANIZADOR',
      widthMm: 165,
      depthMm: 145,
      heightMm: 92,
      frontHeightMm: 62,
      tiltAngleDeg: 65,
      compartments: 1,
      hookCount: 4,
      socketDiameterMm: 36,
      lampPattern: 'diamonds',
      coffeePodKind: 'nespresso',
      cableSlot: false,
      engraveText: 'ORGANIZADOR',
      fitMode: 'glue',
      kerfCompensation: true,
      partSpacingMm: 5,
    },
  },
  ...EXTENDED_MODELS_CATALOG,
];

export function getDefaultModelSpec(modelId: ParametricModelId): ParametricModelSpec {
  const found = PARAMETRIC_MODELS_CATALOG.find((m) => m.id === modelId);
  return { ...(found ? found.defaultSpec : PARAMETRIC_MODELS_CATALOG[0].defaultSpec) };
}

export function buildParametricModelName(spec: ParametricModelSpec): string {
  if (isExtendedModelId(spec.modelId)) {
    return buildExtendedModelName(spec);
  }
  const cleanText = spec.engraveText.trim();
  switch (spec.modelId) {
    case 'phone-stand':
      return cleanText ? `Suporte Celular · ${cleanText}` : `Suporte Celular ${Math.round(spec.widthMm)}×${Math.round(spec.heightMm)}mm`;
    case 'headphone-stand':
      return cleanText ? `Suporte Headset · ${cleanText}` : `Suporte Headset ${Math.round(spec.heightMm)}mm`;
    case 'desk-organizer':
      return `Organizador Mesa ${spec.compartments} Divisões`;
    case 'table-lamp':
      return `Luminária ${Math.round(spec.widthMm)}×${Math.round(spec.heightMm)}mm`;
    case 'key-holder':
      return cleanText ? `Porta-Chaves · ${cleanText}` : `Porta-Chaves ${spec.hookCount} Ganchos`;
    case 'coffee-dispenser': {
      const podLabel =
        spec.coffeePodKind === 'nespresso'
          ? 'Nespresso'
          : spec.coffeePodKind === 'dolce-gusto'
            ? 'Dolce Gusto'
            : 'Chá';
      return `Dispenser ${podLabel} (${spec.compartments} col.)`;
    }
    case 'wine-bottle-carrier':
      return cleanText
        ? `Porta-Garrafa · ${cleanText}`
        : `Porta-Garrafa ${Math.round(spec.widthMm)}×${Math.round(spec.heightMm)}mm`;
    case 'laptop-stand':
      return cleanText
        ? `Suporte Notebook · ${cleanText}`
        : `Suporte Notebook ${Math.round(spec.widthMm)}×${Math.round(spec.depthMm)}mm`;
    case 'coaster-set': {
      const cnt = spec.compartments >= 6 ? 6 : 4;
      return `Kit Porta-Copos (${cnt} pçs)`;
    }
    case 'photo-frame':
      return cleanText
        ? `Porta-Retrato · ${cleanText}`
        : `Porta-Retrato ${Math.round(spec.widthMm)}×${Math.round(spec.heightMm)}mm`;
    case 'drawer-organizer':
      return cleanText
        ? `Caixa c/ Gaveta · ${cleanText}`
        : `Caixa c/ Gaveta ${Math.round(spec.widthMm)}×${Math.round(spec.depthMm)}mm`;
  }
}

// ─── Shared Exact-Closure Geometry Helpers ────────────────────────────────────

function r3(n: number): number {
  return Number(n.toFixed(3));
}

function ensureClosedRing(raw: Point2D[], minSegMm = 0.2): Point2D[] {
  const cleaned: Point2D[] = [];
  for (const pt of raw) {
    const rounded = { x: r3(pt.x), y: r3(pt.y) };
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(rounded.x - prev.x, rounded.y - prev.y) >= minSegMm) {
      cleaned.push(rounded);
    }
  }
  if (cleaned.length < 3) return cleaned;
  const first = cleaned[0];
  const last = cleaned[cleaned.length - 1];
  const gap = Math.hypot(first.x - last.x, first.y - last.y);
  if (gap < minSegMm) {
    cleaned[cleaned.length - 1] = { x: first.x, y: first.y };
  } else {
    cleaned.push({ x: first.x, y: first.y });
  }
  return cleaned;
}

function makeRectPath(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  isHole: boolean
): VectorPath {
  return {
    id,
    layerId: 'layer-cut',
    role: 'cut',
    closed: true,
    isHole,
    points: ensureClosedRing(
      [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ],
      0.05
    ),
  };
}

function makeRoundedRectPoints(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  cornerSegs = 6
): Point2D[] {
  const r = Math.max(0, Math.min(radius, w / 2 - 0.5, h / 2 - 0.5));
  if (r < 0.8) {
    return ensureClosedRing(
      [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ],
      0.05
    );
  }
  const pts: Point2D[] = [];
  const corners = [
    { cx: x + w - r, cy: y + r, a0: -Math.PI / 2, a1: 0 },
    { cx: x + w - r, cy: y + h - r, a0: 0, a1: Math.PI / 2 },
    { cx: x + r, cy: y + h - r, a0: Math.PI / 2, a1: Math.PI },
    { cx: x + r, cy: y + r, a0: Math.PI, a1: Math.PI * 1.5 },
  ];
  for (const c of corners) {
    for (let i = 0; i <= cornerSegs; i++) {
      const a = c.a0 + ((c.a1 - c.a0) * i) / cornerSegs;
      pts.push({ x: c.cx + Math.cos(a) * r, y: c.cy + Math.sin(a) * r });
    }
  }
  return ensureClosedRing(pts, 0.22);
}

function makeCircleHole(id: string, cx: number, cy: number, radius: number, segs = 36): VectorPath {
  const pts: Point2D[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return {
    id,
    layerId: 'layer-cut',
    role: 'cut',
    closed: true,
    isHole: true,
    points: ensureClosedRing(pts, 0.22),
  };
}

interface TabInterval {
  start: number;
  end: number;
}

function computeEvenTabs(
  spanStart: number,
  spanEnd: number,
  count: number,
  tabWidth: number
): TabInterval[] {
  const avail = spanEnd - spanStart;
  const safeCount = Math.max(1, count);
  const w = Math.min(tabWidth, Math.max(8, (avail * 0.55) / safeCount));
  const totalTabs = w * safeCount;
  const gap = (avail - totalTabs) / (safeCount + 1);
  const out: TabInterval[] = [];
  for (let i = 0; i < safeCount; i++) {
    const s = spanStart + gap * (i + 1) + w * i;
    out.push({ start: r3(s), end: r3(s + w) });
  }
  return out;
}

function buildTabbedRectOutline(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number,
  kerfAdj: number,
  tabs: {
    top?: TabInterval[];
    right?: TabInterval[];
    bottom?: TabInterval[];
    left?: TabInterval[];
  }
): Point2D[] {
  const halfK = kerfAdj / 2;
  const pts: Point2D[] = [{ x: x0, y: y0 }];

  // Top edge (x0 -> x1, y=y0), protruding to y0 - t
  if (tabs.top && tabs.top.length > 0) {
    for (const iv of [...tabs.top].sort((a, b) => a.start - b.start)) {
      const s = Math.max(x0 + 1, iv.start - halfK);
      const e = Math.min(x1 - 1, iv.end + halfK);
      pts.push({ x: s, y: y0 }, { x: s, y: y0 - t }, { x: e, y: y0 - t }, { x: e, y: y0 });
    }
  }
  pts.push({ x: x1, y: y0 });

  // Right edge (y0 -> y1, x=x1), protruding to x1 + t
  if (tabs.right && tabs.right.length > 0) {
    for (const iv of [...tabs.right].sort((a, b) => a.start - b.start)) {
      const s = Math.max(y0 + 1, iv.start - halfK);
      const e = Math.min(y1 - 1, iv.end + halfK);
      pts.push({ x: x1, y: s }, { x: x1 + t, y: s }, { x: x1 + t, y: e }, { x: x1, y: e });
    }
  }
  pts.push({ x: x1, y: y1 });

  // Bottom edge (x1 -> x0, y=y1), protruding to y1 + t
  if (tabs.bottom && tabs.bottom.length > 0) {
    for (const iv of [...tabs.bottom].sort((a, b) => b.start - a.start)) {
      const s = Math.max(x0 + 1, iv.start - halfK);
      const e = Math.min(x1 - 1, iv.end + halfK);
      pts.push({ x: e, y: y1 }, { x: e, y: y1 + t }, { x: s, y: y1 + t }, { x: s, y: y1 });
    }
  }
  pts.push({ x: x0, y: y1 });

  // Left edge (y1 -> y0, x=x0), protruding to x0 - t
  if (tabs.left && tabs.left.length > 0) {
    for (const iv of [...tabs.left].sort((a, b) => b.start - a.start)) {
      const s = Math.max(y0 + 1, iv.start - halfK);
      const e = Math.min(y1 - 1, iv.end + halfK);
      pts.push({ x: x0, y: e }, { x: x0 - t, y: e }, { x: x0 - t, y: s }, { x: x0, y: s });
    }
  }

  return ensureClosedRing(pts, 0.12);
}

/**
 * Builds a slanted trapezoid wall (tall on left/back, lower on right/front) with orthogonal
 * tabs along the left (back), bottom, and right (front) edges.
 */
function buildSlantedTabbedWall(
  x0: number,
  x1: number,
  hLeft: number,
  hRight: number,
  yBottom: number,
  t: number,
  kerfAdj: number,
  tabs: {
    left?: TabInterval[];
    bottom?: TabInterval[];
    right?: TabInterval[];
  }
): Point2D[] {
  const halfK = kerfAdj / 2;
  const yTopLeft = yBottom - hLeft;
  const yTopRight = yBottom - hRight;
  const pts: Point2D[] = [{ x: x0, y: yTopLeft }, { x: x1, y: yTopRight }];

  // Right edge (yTopRight -> yBottom), protruding right to x1 + t
  if (tabs.right && tabs.right.length > 0) {
    for (const iv of [...tabs.right].sort((a, b) => a.start - b.start)) {
      const s = Math.max(yTopRight + 1.5, iv.start - halfK);
      const e = Math.min(yBottom - 1.5, iv.end + halfK);
      pts.push({ x: x1, y: s }, { x: x1 + t, y: s }, { x: x1 + t, y: e }, { x: x1, y: e });
    }
  }
  pts.push({ x: x1, y: yBottom });

  // Bottom edge (x1 -> x0), protruding down to yBottom + t
  if (tabs.bottom && tabs.bottom.length > 0) {
    for (const iv of [...tabs.bottom].sort((a, b) => b.start - a.start)) {
      const s = Math.max(x0 + 1.5, iv.start - halfK);
      const e = Math.min(x1 - 1.5, iv.end + halfK);
      pts.push({ x: e, y: yBottom }, { x: e, y: yBottom + t }, { x: s, y: yBottom + t }, { x: s, y: yBottom });
    }
  }
  pts.push({ x: x0, y: yBottom });

  // Left edge (yBottom -> yTopLeft), protruding left to x0 - t
  if (tabs.left && tabs.left.length > 0) {
    for (const iv of [...tabs.left].sort((a, b) => b.start - a.start)) {
      const s = Math.max(yTopLeft + 1.5, iv.start - halfK);
      const e = Math.min(yBottom - 1.5, iv.end + halfK);
      pts.push({ x: x0, y: e }, { x: x0 - t, y: e }, { x: x0 - t, y: s }, { x: x0, y: s });
    }
  }

  return ensureClosedRing(pts, 0.12);
}

function normalizePanelGeometry(panel: CadPanel): CadPanel {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const path of panel.paths) {
    for (const pt of path.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  if (!Number.isFinite(minX)) return panel;
  return {
    ...panel,
    widthMm: Number((maxX - minX).toFixed(2)),
    heightMm: Number((maxY - minY).toFixed(2)),
    paths: panel.paths.map((p) => ({
      ...p,
      points: p.points.map((pt) => ({ x: r3(pt.x - minX), y: r3(pt.y - minY) })),
    })),
  };
}

function addCenteredEngraveText(
  paths: VectorPath[],
  text: string,
  centerX: number,
  centerY: number,
  maxWidthMm: number,
  targetHeightMm: number,
  prefix: string
): void {
  const clean = text.trim();
  if (!clean || maxWidthMm < 14 || targetHeightMm < 4) return;
  const charEst = Math.max(1, clean.length);
  const h = Math.max(4.5, Math.min(targetHeightMm, (maxWidthMm / (charEst * 0.78))));
  const estW = charEst * h * 0.68;
  const startX = Math.max(6, centerX - estW / 2);
  const startY = Math.max(4, centerY - h / 2);
  const textPaths = createTextVectorPaths(clean, startX, startY, h, 'engrave', prefix);
  paths.push(...textPaths);
}

function getJointCalibration(material: MaterialPreset, spec: ParametricModelSpec) {
  const t = Math.max(1.5, Math.min(12, material.thicknessMm));
  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);
  // HARD GUARANTEE: mortise slot thickness is NEVER below material thickness `t`!
  const slotT = computeSafeSlotWidthMm(t, clearance);
  const slotSpan = (iv: TabInterval) => ({
    s: r3(iv.start - clearance * 0.5),
    len: r3(Math.max(2.0, iv.end - iv.start + clearance)),
  });
  return { t, kerfAdj, slotT, clearance, slotSpan };
}

// ─── MODEL 1: Suporte de Celular & Tablet ─────────────────────────────────────

function buildPhoneStandPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, clearance } = getJointCalibration(material, spec);
  const W = Math.max(70, Math.min(220, spec.widthMm));
  const D = Math.max(75, Math.min(165, spec.depthMm));
  const H = Math.max(105, Math.min(240, spec.heightMm));
  const minBridge = Math.max(2.6, t * 0.55);
  const rearMargin = Math.max(10, t * 2.0);
  const frontMargin = Math.max(8, t * 1.4);
  const rearSlotY = r3(D - rearMargin - slotT);
  const maxSideTabW = Math.max(14, rearSlotY - frontMargin - minBridge - clearance);
  const tabW = r3(Math.max(14, Math.min(30, D * 0.28, maxSideTabW)));
  const slotTabW = r3(tabW + clearance);
  const halfK = kerfAdj / 2;

  const sideOffsetX = r3(Math.max(16, Math.min(W * 0.24, 34)));
  const leftSlotX = sideOffsetX;
  const rightSlotX = W - sideOffsetX - slotT;
  const baseSideSlotY = r3(
    Math.max(frontMargin, Math.min((D - slotTabW) / 2, rearSlotY - minBridge - slotTabW))
  );
  const rearTabX0 = r3((W - tabW) / 2);
  const rearSlotX0 = r3((W - slotTabW) / 2);
  const sideLegZOffset = r3(baseSideSlotY + slotTabW / 2 - D / 2);

  // 1. Base Plana (W × D) with 2 side cradle slots + 1 rear brace slot (positive light clearance!)
  const basePaths: VectorPath[] = [
    {
      id: 'phone-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 10),
    },
    makeRectPath('phone-base-slot-l', leftSlotX, baseSideSlotY, slotT, slotTabW, true),
    makeRectPath('phone-base-slot-r', rightSlotX, baseSideSlotY, slotT, slotTabW, true),
    makeRectPath('phone-base-slot-back', rearSlotX0, rearSlotY, slotTabW, slotT, true),
  ];

  // 2 & 3. Lateral Apoio Esq. & Dir. (angled ergonomic phone cradle with bottom tabW × t)
  const tiltRad = ((Math.max(55, Math.min(76, spec.tiltAngleDeg)) * Math.PI) / 180);
  const footLen = D - 12;
  const legTabStart = r3((footLen - tabW) / 2);
  const lipH = 14;
  const lipD = 15;
  const cradleBackH = Math.min(H * 0.72, 118);
  const cradleDx = cradleBackH / Math.tan(tiltRad);
  const frontLipX = 0;
  const cradleBaseX = lipD;
  const cradleTopX = Math.min(footLen - 16, cradleBaseX + cradleDx);
  const cradleTopY = 0;
  const baseY = cradleBackH;

  const buildSideLegOutline = (): Point2D[] => {
    const s = legTabStart - halfK;
    const e = legTabStart + tabW + halfK;
    return ensureClosedRing(
      [
        // Top of tilted backrest
        { x: cradleTopX, y: cradleTopY },
        { x: cradleTopX + 12, y: cradleTopY },
        // Graceful straight back spine down to rear foot
        { x: footLen, y: baseY - 12 },
        { x: footLen, y: baseY },
        // Bottom edge with protruding tabW × t
        { x: e, y: baseY },
        { x: e, y: baseY + t },
        { x: s, y: baseY + t },
        { x: s, y: baseY },
        { x: frontLipX, y: baseY },
        // Front phone retaining hook lip
        { x: frontLipX, y: baseY - lipH },
        { x: frontLipX + 7, y: baseY - lipH },
        { x: frontLipX + 7, y: baseY - 7 },
        { x: cradleBaseX, y: baseY - 7 },
      ],
      0.22
    );
  };

  const makeLegPanel = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const x3D = isLeft ? -(W / 2 - leftSlotX - t / 2) : W / 2 - leftSlotX - t / 2;
    return normalizePanelGeometry({
      id: `phone-leg-${side}`,
      label: isLeft ? 'Lateral Apoio Esq.' : 'Lateral Apoio Dir.',
      widthMm: footLen,
      heightMm: baseY + t,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: `phone-leg-${side}-outer`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: buildSideLegOutline(),
        },
      ],
      transform3D: {
        position: [x3D, (baseY + t) / 2, sideLegZOffset],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -28 : 28, 12, 0],
      },
    });
  };

  // 4. Painel Traseiro com Gravação & Passagem de Cabo (W × backH, bottom tab tabW × t)
  const backH = Math.max(76, H * 0.78);
  const backPaths: VectorPath[] = [
    {
      id: 'phone-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, W, backH, t, kerfAdj, {
        bottom: [{ start: rearTabX0, end: rearTabX0 + tabW }],
      }),
    },
  ];
  if (spec.cableSlot) {
    const cw = Math.min(22, W * 0.28);
    const ch = 16;
    backPaths.push({
      id: 'phone-cable-hole',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: true,
      points: makeRoundedRectPoints((W - cw) / 2, backH - ch - 12, cw, ch, 6),
    });
  }
  addCenteredEngraveText(backPaths, spec.engraveText, W / 2, backH * 0.34, W - 20, 14, 'phone-txt');

  const panels: CadPanel[] = [
    normalizePanelGeometry({
      id: 'phone-base',
      label: 'Base do Suporte',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    makeLegPanel('left'),
    makeLegPanel('right'),
    normalizePanelGeometry({
      id: 'phone-back',
      label: 'Encosto Traseiro',
      widthMm: W,
      heightMm: backH + t,
      nestedX: 0,
      nestedY: 0,
      paths: backPaths,
      transform3D: {
        position: [0, (backH + t) / 2, -(D / 2 - (D - rearSlotY - slotT / 2))],
        rotation: [0, 0, 0],
        explodeVector: [0, 14, -30],
      },
    }),
  ];

  return panels;
}

// ─── MODEL 2: Suporte de Headset Gamer ────────────────────────────────────────

function buildHeadphoneStandPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, clearance } = getJointCalibration(material, spec);
  const W = Math.max(105, Math.min(185, spec.widthMm));
  const D = Math.max(95, Math.min(165, spec.depthMm));
  const H = Math.max(185, Math.min(285, spec.heightMm));
  const cradleW = Math.max(44, Math.min(82, spec.frontHeightMm || 54));
  const stemW = Math.max(36, Math.min(54, W * 0.34));
  const tabW = r3(Math.max(16, Math.min(26, stemW * 0.56)));
  const slotTabW = r3(tabW + clearance);

  // 1. Base Pesada (W × D) with 1 main stem slot + 1 perpendicular brace slot (positive light clearance!)
  const mainSlotX = r3((W - slotTabW) / 2);
  const mainSlotY = r3(D * 0.52 - slotT / 2);
  const braceSlotX = r3(W / 2 - slotT / 2);
  const braceSlotY = r3(mainSlotY + slotT + 10);

  const basePaths: VectorPath[] = [
    {
      id: 'hs-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, D, 14),
    },
    makeRectPath('hs-base-slot-stem', mainSlotX, mainSlotY, slotTabW, slotT, true),
    makeRectPath('hs-base-slot-brace', braceSlotX, braceSlotY, slotT, slotTabW, true),
  ];
  addCenteredEngraveText(basePaths, spec.engraveText, W / 2, D * 0.24, W - 26, 12, 'hs-txt');

  // 2. Haste Vertical (stemW × H) with bottom tab (tabW) + top tab (tabW)
  const stemTabStart = r3((stemW - tabW) / 2);
  const stemOutline = buildTabbedRectOutline(0, t, stemW, H + t, t, kerfAdj, {
    top: [{ start: stemTabStart, end: stemTabStart + tabW }],
    bottom: [{ start: stemTabStart, end: stemTabStart + tabW }],
  });
  // Add clean decorative weight-saving rounded cutout in center of stem (width >= 12 mm)
  const cutoutW = Math.max(12, Math.min(18, stemW - 18));
  const cutoutH = Math.max(42, H * 0.42);
  const stemPaths: VectorPath[] = [
    {
      id: 'hs-stem-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: stemOutline,
    },
    {
      id: 'hs-stem-cutout',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: true,
      points: makeRoundedRectPoints((stemW - cutoutW) / 2, t + (H - cutoutH) / 2, cutoutW, cutoutH, cutoutW / 2 - 1),
    },
  ];

  // 3. Reforço Traseiro Triangular (gusset) with bottom tab (tabW × t)
  const braceW = Math.max(tabW + 14, D - (braceSlotY + 6));
  const braceH = Math.min(95, H * 0.42);
  const braceTabS = r3((braceW - tabW) / 2);
  const halfK = kerfAdj / 2;
  const braceOutline = ensureClosedRing(
    [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: braceW, y: braceH - 12 },
      { x: braceW, y: braceH },
      { x: braceTabS + tabW + halfK, y: braceH },
      { x: braceTabS + tabW + halfK, y: braceH + t },
      { x: braceTabS - halfK, y: braceH + t },
      { x: braceTabS - halfK, y: braceH },
      { x: 0, y: braceH },
    ],
    0.2
  );

  // 4. Apoio Superior do Arco (cradleW × cradleD) with centered mortise slot (tabW × slotT)
  const cradleD = Math.max(58, Math.min(96, D * 0.65));
  const cradlePaths: VectorPath[] = [
    {
      id: 'hs-cradle-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, cradleW, cradleD, 14),
    },
    makeRectPath(
      'hs-cradle-slot',
      (cradleW - slotTabW) / 2,
      (cradleD - slotT) / 2,
      slotTabW,
      slotT,
      true
    ),
  ];

  const stemZ = mainSlotY - D / 2 + slotT / 2;

  return [
    normalizePanelGeometry({
      id: 'hs-base',
      label: 'Base do Headset',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -26, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'hs-stem',
      label: 'Haste Vertical',
      widthMm: stemW,
      heightMm: H + 2 * t,
      nestedX: 0,
      nestedY: 0,
      paths: stemPaths,
      transform3D: {
        position: [0, (H + 2 * t) / 2, stemZ],
        rotation: [0, 0, 0],
        explodeVector: [0, 12, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'hs-brace',
      label: 'Reforço Traseiro',
      widthMm: braceW,
      heightMm: braceH + t,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: 'hs-brace-outer',
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: braceOutline,
        },
      ],
      transform3D: {
        position: [0, (braceH + t) / 2, stemZ - braceW / 2 - t],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [0, 8, -32],
      },
    }),
    normalizePanelGeometry({
      id: 'hs-cradle',
      label: 'Apoio Superior (Arco)',
      widthMm: cradleW,
      heightMm: cradleD,
      nestedX: 0,
      nestedY: 0,
      paths: cradlePaths,
      transform3D: {
        position: [0, H + t * 1.5, stemZ],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, 36, 0],
      },
    }),
  ];
}

// ─── MODEL 3: Organizador de Mesa Inclinado ───────────────────────────────────

function buildDeskOrganizerPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, slotSpan } = getJointCalibration(material, spec);
  const W = Math.max(120, Math.min(300, spec.widthMm));
  const D = Math.max(80, Math.min(180, spec.depthMm));
  const HBack = Math.max(85, Math.min(165, spec.heightMm));
  const HFront = Math.max(36, Math.min(HBack - 22, spec.frontHeightMm || 52));
  const cols = Math.max(2, Math.min(4, Math.round(spec.compartments || 3)));

  const innerW = W - 2 * t;
  const innerD = D - 2 * t;
  const baseLift = 6;

  // Shared tab intervals (100% matched across Base, Front, Back, Sides, and Dividers!)
  const fbCount = W >= 180 ? 3 : 2;
  const fbTabW = r3(Math.min(24, Math.max(14, innerW / (fbCount * 2.5))));
  const baseFBTabs = computeEvenTabs(t, t + innerW, fbCount, fbTabW);

  const sideTabW = r3(Math.min(22, Math.max(14, innerD * 0.28)));
  const baseSideTabs = computeEvenTabs(t, t + innerD, 2, sideTabW);

  const backCornerTabs = computeEvenTabs(10, HBack - baseLift - 12, 2, 16);
  const frontCornerTabs = computeEvenTabs(8, HFront - baseLift - 8, 1, Math.min(18, Math.max(12, HFront * 0.36)));

  const dividerXPositions: number[] = [];
  for (let i = 1; i < cols; i++) {
    dividerXPositions.push(r3(t + (innerW * i) / cols));
  }
  const divBottomTabs = computeEvenTabs(t + 8, t + innerD - 8, 2, sideTabW);

  // 1. Base (outer W × D with protruding tabs on all 4 sides + divider mortise slots)
  const basePaths: VectorPath[] = [
    {
      id: 'desk-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(t, t, t + innerW, t + innerD, t, kerfAdj, {
        top: baseFBTabs,
        bottom: baseFBTabs,
        left: baseSideTabs,
        right: baseSideTabs,
      }),
    },
  ];
  dividerXPositions.forEach((dx, idx) => {
    divBottomTabs.forEach((iv, j) => {
      basePaths.push(
        makeRectPath(`desk-base-div-${idx}-${j}`, dx - slotT / 2, iv.start, slotT, iv.end - iv.start, true)
      );
    });
  });

  // 2. Parede Traseira Alta (W × HBack)
  const baseSlotYBack = r3(HBack - baseLift - slotT);
  const backPaths: VectorPath[] = [
    makeRectPath('desk-back-outer', 0, 0, W, HBack, false),
  ];
  baseFBTabs.forEach((iv, i) => {
    backPaths.push(makeRectPath(`desk-back-base-${i}`, iv.start, baseSlotYBack, iv.end - iv.start, slotT, true));
  });
  backCornerTabs.forEach((iv, i) => {
    backPaths.push(makeRectPath(`desk-back-l-${i}`, 0 + (t - slotT) / 2 + 2.5, iv.start, slotT, iv.end - iv.start, true));
    backPaths.push(makeRectPath(`desk-back-r-${i}`, W - 2.5 - slotT - (t - slotT) / 2, iv.start, slotT, iv.end - iv.start, true));
  });
  // Keep side walls inset by sideInset = 2.5 mm from outer width so corner slots have solid outer bridge!
  const sideInset = 2.5;
  // Recompute base innerW for exact sideInset alignment:
  const alignedInnerW = W - 2 * sideInset - 2 * t;
  const alignedBaseFBTabs = computeEvenTabs(t + sideInset, W - t - sideInset, fbCount, fbTabW);

  // Rebuild clean aligned paths using sideInset = 3.0 mm (identical to our proven tray engineering!)
  const inset = Math.max(3.5, t * 1.15);
  const bodyW = W - 2 * inset - 2 * t;
  const bodyD = D - 2 * t;
  const fbTabs = computeEvenTabs(inset + t, W - inset - t, fbCount, fbTabW);
  const lrTabs = computeEvenTabs(t, D - t, 2, sideTabW);
  const divXs: number[] = [];
  for (let i = 1; i < cols; i++) {
    divXs.push(r3(inset + t + (bodyW * i) / cols));
  }
  const divBackTabs = computeEvenTabs(14, HBack - baseLift - 12, 2, 16);
  const divFrontTabs = computeEvenTabs(
    Math.max(8, (HFront - baseLift) * 0.26),
    HFront - baseLift - 8,
    1,
    Math.min(18, Math.max(10, (HFront - baseLift) * 0.45))
  );
  const divBaseTabs = computeEvenTabs(t + 6, D - t - 6, 2, sideTabW);

  // Clean Base (shifted to local 0..bodyW+2t)
  const cleanBasePaths: VectorPath[] = [
    {
      id: 'desk-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(t, t, t + bodyW, t + bodyD, t, kerfAdj, {
        top: fbTabs.map((iv) => ({ start: iv.start - inset, end: iv.end - inset })),
        bottom: fbTabs.map((iv) => ({ start: iv.start - inset, end: iv.end - inset })),
        left: lrTabs,
        right: lrTabs,
      }),
    },
  ];
  divXs.forEach((dx, idx) => {
    divBaseTabs.forEach((iv, j) => {
      const { s, len } = slotSpan(iv);
      cleanBasePaths.push(
        makeRectPath(`desk-base-dslot-${idx}-${j}`, dx - inset - slotT / 2, s, slotT, len, true)
      );
    });
  });

  // Clean Back Wall (W × HBack)
  const cleanBackPaths: VectorPath[] = [makeRectPath('desk-back-outer', 0, 0, W, HBack, false)];
  fbTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    cleanBackPaths.push(makeRectPath(`desk-back-bslot-${i}`, s, HBack - baseLift - slotT, len, slotT, true));
  });
  backCornerTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    cleanBackPaths.push(makeRectPath(`desk-back-lslot-${i}`, inset, s, slotT, len, true));
    cleanBackPaths.push(makeRectPath(`desk-back-rslot-${i}`, W - inset - slotT, s, slotT, len, true));
  });
  divXs.forEach((dx, idx) => {
    divBackTabs.forEach((iv, j) => {
      const { s, len } = slotSpan(iv);
      cleanBackPaths.push(makeRectPath(`desk-back-dslot-${idx}-${j}`, dx - slotT / 2, s, slotT, len, true));
    });
  });
  addCenteredEngraveText(cleanBackPaths, spec.engraveText, W / 2, 16, W - 2 * inset - 24, 11, 'desk-txt');

  // Clean Front Wall (W × HFront)
  const cleanFrontPaths: VectorPath[] = [makeRectPath('desk-front-outer', 0, 0, W, HFront, false)];
  fbTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    cleanFrontPaths.push(makeRectPath(`desk-front-bslot-${i}`, s, HFront - baseLift - slotT, len, slotT, true));
  });
  frontCornerTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    cleanFrontPaths.push(makeRectPath(`desk-front-lslot-${i}`, inset, s, slotT, len, true));
    cleanFrontPaths.push(makeRectPath(`desk-front-rslot-${i}`, W - inset - slotT, s, slotT, len, true));
  });
  divXs.forEach((dx, idx) => {
    divFrontTabs.forEach((iv, j) => {
      const { s, len } = slotSpan(iv);
      cleanFrontPaths.push(makeRectPath(`desk-front-dslot-${idx}-${j}`, dx - slotT / 2, s, slotT, len, true));
    });
  });

  // Left & Right Slanted Side Walls (D × HBack, sloping down to HFront)
  const makeSidePanel = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const outline = buildSlantedTabbedWall(t, t + bodyD, HBack, HFront, HBack, t, kerfAdj, {
      left: backCornerTabs,
      right: frontCornerTabs.map((iv) => ({
        start: HBack - HFront + iv.start,
        end: HBack - HFront + iv.end,
      })),
    });
    const sPaths: VectorPath[] = [
      { id: `desk-side-${side}-outer`, layerId: 'layer-cut', role: 'cut', closed: true, isHole: false, points: outline },
    ];
    lrTabs.forEach((iv, i) => {
      const { s, len } = slotSpan(iv);
      sPaths.push(
        makeRectPath(`desk-side-${side}-bslot-${i}`, s, HBack - baseLift - slotT, len, slotT, true)
      );
    });
    const x3D = isLeft ? -(W / 2 - inset - t / 2) : W / 2 - inset - t / 2;
    return normalizePanelGeometry({
      id: `desk-side-${side}`,
      label: isLeft ? 'Lateral Esquerda' : 'Lateral Direita',
      widthMm: D,
      heightMm: HBack,
      nestedX: 0,
      nestedY: 0,
      paths: sPaths,
      transform3D: {
        position: [x3D, HBack / 2, 0],
        rotation: [0, -Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    });
  };

  // Internal Slanted Dividers
  const dividerPanels: CadPanel[] = divXs.map((dx, idx) => {
    const dBackH = HBack - baseLift - 4;
    const dFrontH = HFront - baseLift - 2;
    const outline = buildSlantedTabbedWall(t, t + bodyD, dBackH, dFrontH, dBackH, t, kerfAdj, {
      left: divBackTabs.map((iv) => ({ start: Math.max(4, iv.start - 4), end: Math.min(dBackH - 4, iv.end - 4) })),
      right: divFrontTabs.map((iv) => ({
        start: Math.max(dBackH - dFrontH + 3, dBackH - dFrontH + iv.start - 2),
        end: Math.min(dBackH - 3, dBackH - dFrontH + iv.end - 2),
      })),
      bottom: divBaseTabs,
    });
    const x3D = dx - W / 2;
    return normalizePanelGeometry({
      id: `desk-div-${idx + 1}`,
      label: `Divisória ${idx + 1}`,
      widthMm: D,
      heightMm: dBackH + t,
      nestedX: 0,
      nestedY: 0,
      paths: [
        { id: `desk-div-${idx + 1}-outer`, layerId: 'layer-cut', role: 'cut', closed: true, isHole: false, points: outline },
      ],
      transform3D: {
        position: [x3D, baseLift + (dBackH + t) / 2, 0],
        rotation: [0, -Math.PI / 2, 0],
        explodeVector: [0, 32 + idx * 8, 0],
      },
    });
  });

  // Unused helper vars suppressed cleanly
  void basePaths;
  void backPaths;
  void alignedInnerW;
  void alignedBaseFBTabs;

  return [
    normalizePanelGeometry({
      id: 'desk-base',
      label: 'Base Organizador',
      widthMm: bodyW + 2 * t,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: cleanBasePaths,
      transform3D: {
        position: [0, baseLift + t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -28, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'desk-back',
      label: 'Parede Traseira',
      widthMm: W,
      heightMm: HBack,
      nestedX: 0,
      nestedY: 0,
      paths: cleanBackPaths,
      transform3D: {
        position: [0, HBack / 2, -(D / 2 - t / 2)],
        rotation: [0, Math.PI, 0],
        explodeVector: [0, 0, -34],
      },
    }),
    normalizePanelGeometry({
      id: 'desk-front',
      label: 'Parede Frontal',
      widthMm: W,
      heightMm: HFront,
      nestedX: 0,
      nestedY: 0,
      paths: cleanFrontPaths,
      transform3D: {
        position: [0, HFront / 2, D / 2 - t / 2],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, 34],
      },
    }),
    makeSidePanel('left'),
    makeSidePanel('right'),
    ...dividerPanels,
  ];
}

// ─── MODEL 4: Luminária de Mesa Geométrica ────────────────────────────────────

function addSnowflakeRosetteCutouts(
  paths: VectorPath[],
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  armHalfW: number,
  prefix: string,
  petalCount = 6,
  angleOffsetRad = 0
): void {
  if (outerR - innerR < 7.5) return;
  const sectorStep = (Math.PI * 2) / petalCount;
  const rMid = innerR + (outerR - innerR) * 0.64;

  for (let i = 0; i < petalCount; i++) {
    const aMid = angleOffsetRad + (i + 0.5) * sectorStep;
    const halfSector = sectorStep / 2;
    // Angular inset so wooden arms between adjacent petals stay >= 2 * armHalfW thick everywhere
    const dInner = Math.asin(Math.min(0.88, armHalfW / innerR));
    const dMid = Math.asin(Math.min(0.82, (armHalfW * 1.04) / rMid));
    const dOuter = Math.asin(Math.min(0.76, (armHalfW * 1.12) / outerR));

    const spanInner = halfSector - dInner;
    const spanMid = halfSector - dMid;
    const spanOuter = halfSector - dOuter;
    if (spanMid <= 0.08 || spanOuter <= 0.08) continue;

    // Crystalline branched-tip kite void: leaves a crisp 6-arm wooden snowflake positive silhouette
    const pts: Point2D[] = [];
    if (spanInner > 0.06) {
      pts.push(
        { x: cx + Math.cos(aMid - spanInner) * innerR, y: cy + Math.sin(aMid - spanInner) * innerR },
        { x: cx + Math.cos(aMid + spanInner) * innerR, y: cy + Math.sin(aMid + spanInner) * innerR }
      );
    } else {
      pts.push({ x: cx + Math.cos(aMid) * innerR, y: cy + Math.sin(aMid) * innerR });
    }
    const rTipNotch = outerR - Math.max(2.4, (outerR - innerR) * 0.14);
    pts.push(
      { x: cx + Math.cos(aMid + spanMid) * rMid, y: cy + Math.sin(aMid + spanMid) * rMid },
      { x: cx + Math.cos(aMid + spanOuter) * outerR, y: cy + Math.sin(aMid + spanOuter) * outerR },
      { x: cx + Math.cos(aMid) * rTipNotch, y: cy + Math.sin(aMid) * rTipNotch },
      { x: cx + Math.cos(aMid - spanOuter) * outerR, y: cy + Math.sin(aMid - spanOuter) * outerR },
      { x: cx + Math.cos(aMid - spanMid) * rMid, y: cy + Math.sin(aMid - spanMid) * rMid }
    );

    const closedPts = ensureClosedRing(pts, 0.3);
    if (closedPts.length >= 4) {
      paths.push({
        id: `${prefix}-petal-${i}`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: closedPts,
      });
    }
  }
}

function addLampCutoutPattern(
  paths: VectorPath[],
  x0: number,
  y0: number,
  w: number,
  h: number,
  style: LampPatternStyle,
  prefix: string,
  minBridgeMm = 3.2
): void {
  if (w < 24 || h < 34) return;

  if (style === 'snowflakes') {
    const cx = x0 + w / 2;
    const armHalfW = Math.max(1.65, minBridgeMm * 0.56);
    const maxR = Math.min(w * 0.46, 26);
    const rows = h >= maxR * 3.9 ? 2 : 1;
    const cellH = h / rows;
    const rMain = Math.min(maxR, cellH * 0.44);
    const rInner = Math.max(5.2, Math.min(7.2, rMain * 0.28));

    for (let r = 0; r < rows; r++) {
      const cy = y0 + (r + 0.5) * cellH;
      addSnowflakeRosetteCutouts(
        paths,
        cx,
        cy,
        rMain,
        rInner,
        armHalfW,
        `${prefix}-flake-${r}`,
        6,
        r % 2 === 0 ? 0 : Math.PI / 6
      );
    }
    return;
  }

  if (style === 'slats') {
    const cols = Math.max(3, Math.min(5, Math.floor(w / 16)));
    const bridge = 5.5;
    const slotW = (w - bridge * (cols - 1)) / cols;
    if (slotW >= 6.5) {
      for (let i = 0; i < cols; i++) {
        const sx = x0 + i * (slotW + bridge);
        paths.push({
          id: `${prefix}-slat-${i}`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: true,
          points: makeRoundedRectPoints(sx, y0, slotW, h, Math.min(4, slotW * 0.42)),
        });
      }
    }
    return;
  }

  if (style === 'arches') {
    const cols = w >= 72 ? 2 : 1;
    const gap = 7;
    const aw = (w - gap * (cols - 1)) / cols;
    for (let i = 0; i < cols; i++) {
      const ax = x0 + i * (aw + gap);
      const r = Math.min(aw / 2 - 0.5, 22);
      const pts: Point2D[] = [];
      const segs = 14;
      for (let s = 0; s <= segs; s++) {
        const a = Math.PI + (s / segs) * Math.PI;
        pts.push({ x: ax + aw / 2 + Math.cos(a) * r, y: y0 + r + Math.sin(a) * r });
      }
      pts.push({ x: ax + aw / 2 + r, y: y0 + h }, { x: ax + aw / 2 - r, y: y0 + h });
      paths.push({
        id: `${prefix}-arch-${i}`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: ensureClosedRing(pts, 0.25),
      });
    }
    return;
  }

  if (style === 'stars') {
    const cols = w >= 66 ? 2 : 1;
    const rows = Math.max(2, Math.min(4, Math.floor(h / 36)));
    const cellW = w / cols;
    const cellH = h / rows;
    const outerR = Math.min(cellW, cellH) * 0.36;
    const innerR = outerR * 0.46;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = x0 + (c + 0.5) * cellW;
        const cy = y0 + (r + 0.5) * cellH;
        const pts: Point2D[] = [];
        for (let k = 0; k < 16; k++) {
          const rad = k % 2 === 0 ? outerR : innerR;
          const a = (-Math.PI / 2) + (k / 16) * Math.PI * 2;
          pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
        }
        paths.push({
          id: `${prefix}-star-${r}-${c}`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: true,
          points: ensureClosedRing(pts, 0.22),
        });
      }
    }
    return;
  }

  // Default: 'diamonds' geometric lattice
  const cols = w >= 62 ? 2 : 1;
  const rows = Math.max(2, Math.min(5, Math.floor(h / 32)));
  const cellW = w / cols;
  const cellH = h / rows;
  const rx = cellW * 0.37;
  const ry = cellH * 0.37;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = x0 + (c + 0.5) * cellW;
      const cy = y0 + (r + 0.5) * cellH;
      paths.push({
        id: `${prefix}-dia-${r}-${c}`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: ensureClosedRing(
          [
            { x: cx, y: cy - ry },
            { x: cx + rx, y: cy },
            { x: cx, y: cy + ry },
            { x: cx - rx, y: cy },
          ],
          0.2
        ),
      });
    }
  }
}

function buildTableLampPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, slotSpan } = getJointCalibration(material, spec);
  const W = Math.max(88, Math.min(175, spec.widthMm));
  const H = Math.max(130, Math.min(265, spec.heightMm));
  const socketD = Math.max(24, Math.min(W * 0.52, spec.socketDiameterMm || 38));

  const inset = Math.max(4, t * 1.3);
  const bodyW = W - 2 * inset - 2 * t;
  const ringLift = Math.max(12, Math.ceil(t * 2.5));

  const capTabW = r3(Math.min(24, Math.max(14, bodyW * 0.32)));
  const capTabs = computeEvenTabs(t, t + bodyW, 2, capTabW);
  const sideTabCount = H >= 190 ? 3 : 2;
  const sideTabW = r3(Math.min(22, Math.max(14, (H - 2 * ringLift) / (sideTabCount * 2.6))));
  const sideVertTabs = computeEvenTabs(ringLift + 8, H - ringLift - 8, sideTabCount, sideTabW);

  // 1. Base with Socket Hole
  const basePaths: VectorPath[] = [
    {
      id: 'lamp-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(t, t, t + bodyW, t + bodyW, t, kerfAdj, {
        top: capTabs,
        right: capTabs,
        bottom: capTabs,
        left: capTabs,
      }),
    },
    makeCircleHole('lamp-socket-hole', t + bodyW / 2, t + bodyW / 2, socketD / 2, 36),
  ];

  // 2. Top Collar with Heat-Vent Circular Cutout
  const topVentR = Math.max(socketD / 2, bodyW * 0.32);
  const topPaths: VectorPath[] = [
    {
      id: 'lamp-top-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(t, t, t + bodyW, t + bodyW, t, kerfAdj, {
        top: capTabs,
        right: capTabs,
        bottom: capTabs,
        left: capTabs,
      }),
    },
    makeCircleHole('lamp-top-vent', t + bodyW / 2, t + bodyW / 2, topVentR, 36),
  ];

  // 3 & 4. Front & Back Walls (W × H, mortise slots for Base, Top Collar & Left/Right walls)
  const makePrimaryFace = (side: 'front' | 'back'): CadPanel => {
    const isFront = side === 'front';
    const fPaths: VectorPath[] = [makeRectPath(`lamp-${side}-outer`, 0, 0, W, H, false)];
    capTabs.forEach((iv, i) => {
      const { s, len } = slotSpan(iv);
      const sx = inset + s;
      fPaths.push(makeRectPath(`lamp-${side}-top-${i}`, sx, ringLift, len, slotT, true));
      fPaths.push(makeRectPath(`lamp-${side}-bot-${i}`, sx, H - ringLift - slotT, len, slotT, true));
    });
    sideVertTabs.forEach((iv, i) => {
      const { s, len } = slotSpan(iv);
      fPaths.push(makeRectPath(`lamp-${side}-l-${i}`, inset, s, slotT, len, true));
      fPaths.push(makeRectPath(`lamp-${side}-r-${i}`, W - inset - slotT, s, slotT, len, true));
    });
    // Optional rear cable pass-through hole near bottom with generous wall bridge for all thicknesses
    if (!isFront && spec.cableSlot) {
      const minBridge = Math.max(3.2, t * 0.65);
      const cableR = Math.max(2.4, Math.min(3.8, (ringLift - minBridge * 1.6) / 2));
      fPaths.push(makeCircleHole('lamp-cable-pass', W / 2, H - ringLift / 2, cableR, 20));
    }
    addLampCutoutPattern(
      fPaths,
      inset + slotT + 8,
      ringLift + slotT + 9,
      W - 2 * (inset + slotT + 8),
      H - 2 * (ringLift + slotT + 9),
      spec.lampPattern,
      `lamp-${side}`
    );

    const z3D = isFront ? bodyW / 2 + t / 2 : -(bodyW / 2 + t / 2);
    return normalizePanelGeometry({
      id: `lamp-${side}`,
      label: isFront ? 'Face Frontal Luminária' : 'Face Traseira Luminária',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: fPaths,
      transform3D: {
        position: [0, H / 2, z3D],
        rotation: [0, isFront ? 0 : Math.PI, 0],
        explodeVector: [0, 0, isFront ? 34 : -34],
      },
    });
  };

  // 5 & 6. Left & Right Side Walls (bodyW + 2t × H, protruding side tabs into Front/Back + slots for Base/Top)
  const makeSideFace = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const sOutline = buildTabbedRectOutline(t, 0, t + bodyW, H, t, kerfAdj, {
      left: sideVertTabs,
      right: sideVertTabs,
    });
    const sPaths: VectorPath[] = [
      { id: `lamp-${side}-outer`, layerId: 'layer-cut', role: 'cut', closed: true, isHole: false, points: sOutline },
    ];
    capTabs.forEach((iv, i) => {
      const { s, len } = slotSpan(iv);
      sPaths.push(makeRectPath(`lamp-${side}-top-${i}`, s, ringLift, len, slotT, true));
      sPaths.push(makeRectPath(`lamp-${side}-bot-${i}`, s, H - ringLift - slotT, len, slotT, true));
    });
    addLampCutoutPattern(
      sPaths,
      t + 8,
      ringLift + slotT + 9,
      bodyW - 16,
      H - 2 * (ringLift + slotT + 9),
      spec.lampPattern,
      `lamp-${side}`
    );
    const x3D = isLeft ? -(bodyW / 2 + t / 2) : bodyW / 2 + t / 2;
    return normalizePanelGeometry({
      id: `lamp-${side}`,
      label: isLeft ? 'Face Lateral Esq.' : 'Face Lateral Dir.',
      widthMm: bodyW + 2 * t,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: sPaths,
      transform3D: {
        position: [x3D, H / 2, 0],
        rotation: [0, isLeft ? -Math.PI / 2 : Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    });
  };

  return [
    normalizePanelGeometry({
      id: 'lamp-base',
      label: 'Base c/ Furo Soquete',
      widthMm: bodyW + 2 * t,
      heightMm: bodyW + 2 * t,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, ringLift + t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -32, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'lamp-top',
      label: 'Colar Superior Ventilado',
      widthMm: bodyW + 2 * t,
      heightMm: bodyW + 2 * t,
      nestedX: 0,
      nestedY: 0,
      paths: topPaths,
      transform3D: {
        position: [0, H - ringLift - t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, 32, 0],
      },
    }),
    makePrimaryFace('front'),
    makePrimaryFace('back'),
    makeSideFace('left'),
    makeSideFace('right'),
  ];
}

// ─── MODEL 5: Porta-Chaves & Cartas de Parede ─────────────────────────────────

function buildKeyHolderPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, slotSpan } = getJointCalibration(material, spec);
  const W = Math.max(170, Math.min(310, spec.widthMm));
  const pocketD = Math.max(40, Math.min(76, spec.depthMm));
  const H = Math.max(135, Math.min(220, spec.heightMm));
  const pocketH = Math.max(52, Math.min(H * 0.55, spec.frontHeightMm || 66));
  const hookCount = Math.max(4, Math.min(7, Math.round(spec.hookCount || 5)));

  const inset = Math.max(4.5, t * 1.4);
  const bodyW = W - 2 * inset - 2 * t;
  const bodyD = pocketD - t; // Front wall sits at front edge, backplate is rear
  const shelfLiftFromBottom = 18; // Room below shelf for sturdy backplate lip + hooks

  const shelfTabW = r3(Math.min(24, Math.max(15, bodyW * 0.14)));
  const shelfTabs = computeEvenTabs(inset + t, W - inset - t, 3, shelfTabW);
  const sideVertTabs = computeEvenTabs(10, pocketH - 12, 2, Math.min(16, Math.max(10, pocketH * 0.24)));
  const sideBotTabW = r3(Math.min(20, Math.max(12, bodyD * 0.42)));
  const sideBotTabs = computeEvenTabs(t + 4, t + bodyD - 4, 1, sideBotTabW);
  const hookRailTabW = shelfTabW;
  const hookRailTabs = computeEvenTabs(inset + t, W - inset - t, 2, hookRailTabW);

  const shelfYOnBack = H - shelfLiftFromBottom - slotT;
  const pocketTopOnBack = shelfYOnBack - pocketH;

  // 1. Painel Traseiro (W × H) with rounded top corners, 2 mounting screw holes, title, & slots
  const backPaths: VectorPath[] = [
    {
      id: 'key-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, W, H, 12),
    },
    makeCircleHole('key-mount-l', 18, 18, 2.6, 20),
    makeCircleHole('key-mount-r', W - 18, 18, 2.6, 20),
  ];
  shelfTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    backPaths.push(makeRectPath(`key-back-shelf-${i}`, s, shelfYOnBack, len, slotT, true));
  });
  sideVertTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    backPaths.push(makeRectPath(`key-back-l-${i}`, inset, pocketTopOnBack + s, slotT, len, true));
    backPaths.push(makeRectPath(`key-back-r-${i}`, W - inset - slotT, pocketTopOnBack + s, slotT, len, true));
  });
  addCenteredEngraveText(backPaths, spec.engraveText, W / 2, Math.max(30, pocketTopOnBack * 0.5), W - 56, 15, 'key-txt');

  // 2. Frente Porta-Cartas (W × (pocketH + 6)) with smooth top scoop dip
  const frontH = pocketH + 6;
  const scoopW = Math.min(72, W * 0.36);
  const scoopD = Math.min(18, pocketH * 0.28);
  const frontOutlinePts: Point2D[] = [
    { x: 0, y: 0 },
    { x: (W - scoopW) / 2, y: 0 },
  ];
  for (let i = 1; i <= 10; i++) {
    const u = i / 10;
    const x = (W - scoopW) / 2 + u * scoopW;
    const y = Math.sin(u * Math.PI) * scoopD;
    frontOutlinePts.push({ x, y });
  }
  frontOutlinePts.push({ x: W, y: 0 }, { x: W, y: frontH }, { x: 0, y: frontH });

  const frontPaths: VectorPath[] = [
    {
      id: 'key-front-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: ensureClosedRing(frontOutlinePts, 0.22),
    },
  ];
  shelfTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    frontPaths.push(makeRectPath(`key-front-shelf-${i}`, s, pocketH - slotT, len, slotT, true));
  });
  sideVertTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    frontPaths.push(makeRectPath(`key-front-l-${i}`, inset, s, slotT, len, true));
    frontPaths.push(makeRectPath(`key-front-r-${i}`, W - inset - slotT, s, slotT, len, true));
  });

  // 3 & 4. Lateral Esq. & Dir.
  const makeSide = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const outline = buildTabbedRectOutline(t, 0, t + bodyD, pocketH, t, kerfAdj, {
      left: sideVertTabs,
      right: sideVertTabs,
    });
    const sPaths: VectorPath[] = [
      { id: `key-side-${side}-outer`, layerId: 'layer-cut', role: 'cut', closed: true, isHole: false, points: outline },
    ];
    sideBotTabs.forEach((iv, i) => {
      const { s, len } = slotSpan(iv);
      sPaths.push(makeRectPath(`key-side-${side}-bot-${i}`, s, pocketH - slotT - 4, len, slotT, true));
    });
    const x3D = isLeft ? -(W / 2 - inset - t / 2) : W / 2 - inset - t / 2;
    return normalizePanelGeometry({
      id: `key-side-${side}`,
      label: isLeft ? 'Lateral Porta-Cartas Esq.' : 'Lateral Porta-Cartas Dir.',
      widthMm: bodyD + 2 * t,
      heightMm: pocketH,
      nestedX: 0,
      nestedY: 0,
      paths: sPaths,
      transform3D: {
        position: [x3D, shelfLiftFromBottom + pocketH / 2, bodyD / 2 + t],
        rotation: [0, -Math.PI / 2, 0],
        explodeVector: [isLeft ? -30 : 30, 0, 12],
      },
    });
  };

  // 5. Prateleira Base (bodyW × bodyD with tabs into Back, Front, Sides + slots for Hook Bar!)
  const shelfPaths: VectorPath[] = [
    {
      id: 'key-shelf-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(t, t, t + bodyW, t + bodyD, t, kerfAdj, {
        top: shelfTabs.map((iv) => ({ start: iv.start - inset, end: iv.end - inset })),
        bottom: shelfTabs.map((iv) => ({ start: iv.start - inset, end: iv.end - inset })),
        left: sideBotTabs,
        right: sideBotTabs,
      }),
    },
  ];
  hookRailTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    shelfPaths.push(
      makeRectPath(`key-shelf-hookslot-${i}`, s - inset, t + bodyD / 2 - slotT / 2, len, slotT, true)
    );
  });

  // 6. Barra de Ganchos Inferior (bodyW × 32 mm) with top tabs locking into Shelf + N sculpted hooks
  const railH = 30;
  const barTopH = 12;
  const hookPitch = (bodyW - 16) / hookCount;
  const halfK = kerfAdj / 2;
  const hookPts: Point2D[] = [{ x: 0, y: t }];
  for (const iv of [...hookRailTabs].sort((a, b) => a.start - b.start)) {
    const s = iv.start - inset - t - halfK;
    const e = iv.end - inset - t + halfK;
    hookPts.push({ x: s, y: t }, { x: s, y: 0 }, { x: e, y: 0 }, { x: e, y: t });
  }
  hookPts.push({ x: bodyW, y: t }, { x: bodyW, y: t + barTopH });
  // Walk right-to-left along bottom edge drawing smooth ergonomic rounded teardrop hooks
  for (let i = hookCount - 1; i >= 0; i--) {
    const cx = 8 + (i + 0.5) * hookPitch;
    const neckHalf = Math.max(3.4, Math.min(5.2, hookPitch * 0.16));
    const bulbR = neckHalf + 2.0;
    const bulbCy = t + railH - bulbR;
    hookPts.push({ x: cx + neckHalf, y: t + barTopH });
    // Smooth semicircular bottom knob (0 -> PI) so keys stay hooked without sharp corners
    const arcSegs = 8;
    for (let s = 0; s <= arcSegs; s++) {
      const a = (s / arcSegs) * Math.PI;
      hookPts.push({
        x: cx + Math.cos(a) * bulbR,
        y: bulbCy + Math.sin(a) * bulbR,
      });
    }
    hookPts.push({ x: cx - neckHalf, y: t + barTopH });
  }
  hookPts.push({ x: 0, y: t + barTopH });

  return [
    normalizePanelGeometry({
      id: 'key-back',
      label: 'Painel Traseiro (Parede)',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: backPaths,
      transform3D: {
        position: [0, H / 2, 0],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, -28],
      },
    }),
    normalizePanelGeometry({
      id: 'key-front',
      label: 'Frente Porta-Cartas',
      widthMm: W,
      heightMm: frontH,
      nestedX: 0,
      nestedY: 0,
      paths: frontPaths,
      transform3D: {
        position: [0, shelfLiftFromBottom + pocketH / 2 - 3, bodyD + t * 1.5],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, 36],
      },
    }),
    makeSide('left'),
    makeSide('right'),
    normalizePanelGeometry({
      id: 'key-shelf',
      label: 'Prateleira Base',
      widthMm: bodyW + 2 * t,
      heightMm: bodyD + 2 * t,
      nestedX: 0,
      nestedY: 0,
      paths: shelfPaths,
      transform3D: {
        position: [0, shelfLiftFromBottom + t / 2, bodyD / 2 + t],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 14],
      },
    }),
    normalizePanelGeometry({
      id: 'key-hooks',
      label: `Barra com ${hookCount} Ganchos`,
      widthMm: bodyW,
      heightMm: railH + t,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: 'key-hooks-outer',
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: ensureClosedRing(hookPts, 0.2),
        },
      ],
      transform3D: {
        position: [0, shelfLiftFromBottom - railH / 2, bodyD / 2 + t],
        rotation: [0, 0, 0],
        explodeVector: [0, -36, 18],
      },
    }),
  ];
}

// ─── MODEL 6: Dispenser Vertical de Cápsulas & Chá ────────────────────────────

function buildCoffeeDispenserPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, slotSpan } = getJointCalibration(material, spec);
  const pod = COFFEE_POD_PRESETS[spec.coffeePodKind] ?? COFFEE_POD_PRESETS.nespresso;
  const cols = Math.max(1, Math.min(4, Math.round(spec.compartments || 3)));
  const H = Math.max(150, Math.min(265, spec.heightMm));

  const inset = Math.max(4, t * 1.3);
  const bodyW = cols * pod.colWidthMm + (cols - 1) * t;
  const W = r3(bodyW + 2 * inset + 2 * t);
  const bodyD = pod.depthMm;
  const D = r3(bodyD + 2 * t);
  const baseLift = 6;

  const fbTabCount = cols >= 2 ? Math.min(3, cols) : 2;
  const fbTabW = r3(Math.min(22, Math.max(12, bodyW / (fbTabCount * 2.5))));
  const fbTabs = computeEvenTabs(inset + t, W - inset - t, fbTabCount, fbTabW);

  const sideBotTabW = r3(Math.min(20, Math.max(12, bodyD * 0.38)));
  const lrTabs = computeEvenTabs(t + 4, D - t - 4, 1, sideBotTabW);

  const vertTabCount = H >= 200 ? 3 : 2;
  const vertTabW = r3(Math.min(22, Math.max(14, (H - baseLift) / (vertTabCount * 2.8))));
  const sideVertTabs = computeEvenTabs(12, H - baseLift - 12, vertTabCount, vertTabW);

  const divXs: number[] = [];
  for (let i = 1; i < cols; i++) {
    divXs.push(r3(inset + t + i * pod.colWidthMm + (i - 0.5) * t));
  }

  // 1. Base
  const basePaths: VectorPath[] = [
    {
      id: 'cof-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(t, t, t + bodyW, t + bodyD, t, kerfAdj, {
        top: fbTabs.map((iv) => ({ start: iv.start - inset, end: iv.end - inset })),
        bottom: fbTabs.map((iv) => ({ start: iv.start - inset, end: iv.end - inset })),
        left: lrTabs,
        right: lrTabs,
      }),
    },
  ];
  divXs.forEach((dx, idx) => {
    lrTabs.forEach((iv, j) => {
      const { s, len } = slotSpan(iv);
      basePaths.push(
        makeRectPath(`cof-base-div-${idx}-${j}`, dx - inset - slotT / 2, s, slotT, len, true)
      );
    });
  });

  // 2. Parede Traseira
  const backPaths: VectorPath[] = [makeRectPath('cof-back-outer', 0, 0, W, H, false)];
  fbTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    backPaths.push(makeRectPath(`cof-back-bot-${i}`, s, H - baseLift - slotT, len, slotT, true));
  });
  sideVertTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    backPaths.push(makeRectPath(`cof-back-l-${i}`, inset, s, slotT, len, true));
    backPaths.push(makeRectPath(`cof-back-r-${i}`, W - inset - slotT, s, slotT, len, true));
  });
  divXs.forEach((dx, idx) => {
    sideVertTabs.forEach((iv, j) => {
      const { s, len } = slotSpan(iv);
      backPaths.push(makeRectPath(`cof-back-div-${idx}-${j}`, dx - slotT / 2, s, slotT, len, true));
    });
  });

  // 3. Parede Frontal (com visor de nível + abertura de retirada em cada coluna!)
  const frontPaths: VectorPath[] = [makeRectPath('cof-front-outer', 0, 0, W, H, false)];
  fbTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    frontPaths.push(makeRectPath(`cof-front-bot-${i}`, s, H - baseLift - slotT, len, slotT, true));
  });
  sideVertTabs.forEach((iv, i) => {
    const { s, len } = slotSpan(iv);
    frontPaths.push(makeRectPath(`cof-front-l-${i}`, inset, s, slotT, len, true));
    frontPaths.push(makeRectPath(`cof-front-r-${i}`, W - inset - slotT, s, slotT, len, true));
  });
  divXs.forEach((dx, idx) => {
    sideVertTabs.forEach((iv, j) => {
      const { s, len } = slotSpan(iv);
      frontPaths.push(makeRectPath(`cof-front-div-${idx}-${j}`, dx - slotT / 2, s, slotT, len, true));
    });
  });

  const headerBandH = spec.engraveText.trim() ? 28 : 16;
  addCenteredEngraveText(frontPaths, spec.engraveText, W / 2, 15, W - 2 * inset - 20, 10, 'cof-txt');

  // Column viewing window + bottom pickup arch cutout (keeping >= 10 mm solid rail above bottom slot!)
  const bottomSafeY = H - baseLift - slotT - 10;
  for (let c = 0; c < cols; c++) {
    const colX0 = inset + t + c * (pod.colWidthMm + t);
    const colCx = colX0 + pod.colWidthMm / 2;
    const pickupW = Math.max(24, pod.colWidthMm - 10);
    const pickupH = Math.min(pod.pickupHeightMm, bottomSafeY - headerBandH - 36);
    const pickupY = bottomSafeY - pickupH;

    // Rounded pickup opening at bottom
    frontPaths.push({
      id: `cof-pickup-${c}`,
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: true,
      points: makeRoundedRectPoints(colCx - pickupW / 2, pickupY, pickupW, pickupH, Math.min(9, pickupW * 0.35)),
    });

    // Vertical stock-level viewing window above pickup
    const viewW = Math.max(10, Math.min(14, pod.colWidthMm * 0.3));
    const viewY0 = headerBandH + 6;
    const viewH = pickupY - viewY0 - 10;
    if (viewH >= 24) {
      frontPaths.push({
        id: `cof-view-${c}`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        points: makeRoundedRectPoints(colCx - viewW / 2, viewY0, viewW, viewH, viewW / 2 - 0.5),
      });
    }
  }

  // 4 & 5. Laterais
  const makeSide = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const sOutline = buildTabbedRectOutline(t, 0, t + bodyD, H, t, kerfAdj, {
      left: sideVertTabs,
      right: sideVertTabs,
    });
    const sPaths: VectorPath[] = [
      { id: `cof-side-${side}-outer`, layerId: 'layer-cut', role: 'cut', closed: true, isHole: false, points: sOutline },
    ];
    lrTabs.forEach((iv, i) => {
      const { s, len } = slotSpan(iv);
      sPaths.push(makeRectPath(`cof-side-${side}-bot-${i}`, s, H - baseLift - slotT, len, slotT, true));
    });
    const x3D = isLeft ? -(W / 2 - inset - t / 2) : W / 2 - inset - t / 2;
    return normalizePanelGeometry({
      id: `cof-side-${side}`,
      label: isLeft ? 'Lateral Esquerda' : 'Lateral Direita',
      widthMm: D,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: sPaths,
      transform3D: {
        position: [x3D, H / 2, 0],
        rotation: [0, isLeft ? -Math.PI / 2 : Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    });
  };

  // Internal Dividers
  const divH = H - baseLift - 4;
  const dividerPanels: CadPanel[] = divXs.map((dx, idx) => {
    const dOutline = buildTabbedRectOutline(t, 0, t + bodyD, divH, t, kerfAdj, {
      left: sideVertTabs.map((iv) => ({ start: Math.max(4, iv.start - 4), end: Math.min(divH - 4, iv.end - 4) })),
      right: sideVertTabs.map((iv) => ({ start: Math.max(4, iv.start - 4), end: Math.min(divH - 4, iv.end - 4) })),
      bottom: lrTabs,
    });
    return normalizePanelGeometry({
      id: `cof-div-${idx + 1}`,
      label: `Divisória Coluna ${idx + 1}`,
      widthMm: D,
      heightMm: divH + t,
      nestedX: 0,
      nestedY: 0,
      paths: [
        { id: `cof-div-${idx + 1}-outer`, layerId: 'layer-cut', role: 'cut', closed: true, isHole: false, points: dOutline },
      ],
      transform3D: {
        position: [dx - W / 2, baseLift + (divH + t) / 2, 0],
        rotation: [0, -Math.PI / 2, 0],
        explodeVector: [0, 32 + idx * 8, 0],
      },
    });
  });

  return [
    normalizePanelGeometry({
      id: 'cof-base',
      label: 'Base Dispenser',
      widthMm: bodyW + 2 * t,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, baseLift + t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -28, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'cof-back',
      label: 'Parede Traseira',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: backPaths,
      transform3D: {
        position: [0, H / 2, -(D / 2 - t / 2)],
        rotation: [0, Math.PI, 0],
        explodeVector: [0, 0, -34],
      },
    }),
    normalizePanelGeometry({
      id: 'cof-front',
      label: 'Frontal c/ Visor & Saída',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: frontPaths,
      transform3D: {
        position: [0, H / 2, D / 2 - t / 2],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, 34],
      },
    }),
    makeSide('left'),
    makeSide('right'),
    ...dividerPanels,
  ];
}

// ─── MODEL 7: Porta-Garrafa Vinho & Espumante (5 Peças Encaixadas) ───────────

function buildCradleSideOutline(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number,
  kerfAdj: number,
  vertTabs: TabInterval[],
  topRadius = 4.0
): Point2D[] {
  const halfK = kerfAdj / 2;
  const r = Math.max(0, Math.min(topRadius, (x1 - x0) * 0.12, 6));
  const segs = 4;
  const pts: Point2D[] = [];

  // Top edge with smooth rounded corners
  pts.push({ x: x0 + r, y: y0 }, { x: x1 - r, y: y0 });
  for (let i = 1; i <= segs; i++) {
    const a = -Math.PI / 2 + (i / segs) * (Math.PI / 2);
    pts.push({ x: x1 - r + Math.cos(a) * r, y: y0 + r + Math.sin(a) * r });
  }

  // Right vertical edge with protruding tabs (x1 -> x1 + t)
  for (const iv of [...vertTabs].sort((a, b) => a.start - b.start)) {
    const s = Math.max(y0 + r + 1.5, iv.start - halfK);
    const e = Math.min(y1 - 1.5, iv.end + halfK);
    pts.push({ x: x1, y: s }, { x: x1 + t, y: s }, { x: x1 + t, y: e }, { x: x1, y: e });
  }
  pts.push({ x: x1, y: y1 }, { x: x0, y: y1 });

  // Left vertical edge with protruding tabs (x0 -> x0 - t)
  for (const iv of [...vertTabs].sort((a, b) => b.start - a.start)) {
    const s = Math.max(y0 + r + 1.5, iv.start - halfK);
    const e = Math.min(y1 - 1.5, iv.end + halfK);
    pts.push({ x: x0, y: e }, { x: x0 - t, y: e }, { x: x0 - t, y: s }, { x: x0, y: s });
  }

  for (let i = 0; i < segs; i++) {
    const a = Math.PI + (i / segs) * (Math.PI / 2);
    pts.push({ x: x0 + r + Math.cos(a) * r, y: y0 + r + Math.sin(a) * r });
  }

  return ensureClosedRing(pts, 0.2);
}

function buildWineBottleCarrierPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, slotSpan } = getJointCalibration(material, spec);

  // Guaranteed safe structural margins for 2–8 mm plywood/MDF
  const inset = r3(Math.max(4.5, t * 1.45));
  const baseLift = r3(Math.max(6.0, t * 1.6));
  const minW = Math.max(96, Math.ceil(56 + 2 * inset + 2 * t));
  const minD = Math.max(90, Math.ceil(56 + 2 * t));

  const W = Math.max(minW, Math.min(165, spec.widthMm));
  const D = Math.max(minD, Math.min(165, spec.depthMm));
  const H = Math.max(255, Math.min(390, spec.heightMm));
  const minCradleH = Math.max(54, Math.ceil(baseLift + slotT + 38));
  const cradleH = Math.max(minCradleH, Math.min(Math.round(H * 0.34), spec.frontHeightMm || 72));

  const bodyW = r3(W - 2 * inset - 2 * t);
  const bodyD = r3(D - 2 * t);

  // Connector Set 1 & 2: Base Floor <-> All 4 lower walls (2 sturdy tabs per edge)
  const fbTabW = r3(Math.min(22, Math.max(13, bodyW * 0.27)));
  const lrTabW = r3(Math.min(22, Math.max(13, bodyD * 0.27)));
  const fbBaseTabs = computeEvenTabs(t, t + bodyW, 2, fbTabW);
  const lrBaseTabs = computeEvenTabs(t, t + bodyD, 2, lrTabW);

  // Connector Set 3: Left & Right Cradle Walls <-> Front & Back Tall Faces (2 vertical tabs per corner)
  const sideVertTop = r3(Math.max(8, t * 1.7));
  const sideVertBot = r3(cradleH - baseLift - slotT - Math.max(5.5, t * 1.15));
  const availSideVert = sideVertBot - sideVertTop;
  const sideTabCount = availSideVert >= 34 ? 2 : 1;
  const sideTabW = r3(
    sideTabCount === 2
      ? Math.min(14, Math.max(9.5, availSideVert * 0.27))
      : Math.min(20, Math.max(12, availSideVert * 0.55))
  );
  const sideVertTabs = computeEvenTabs(sideVertTop, sideVertBot, sideTabCount, sideTabW);

  // 1. Base do Berço (interlocks on all 4 sides)
  const basePaths: VectorPath[] = [
    {
      id: 'wine-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(t, t, t + bodyW, t + bodyD, t, kerfAdj, {
        top: fbBaseTabs,
        right: lrBaseTabs,
        bottom: fbBaseTabs,
        left: lrBaseTabs,
      }),
    },
  ];

  // 2 & 3. Laterais do Berço (rounded top corners, 2 base slots, 2+2 protruding side tabs)
  const makeCradleSide = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const outline = buildCradleSideOutline(
      t,
      0,
      t + bodyD,
      cradleH,
      t,
      kerfAdj,
      sideVertTabs,
      4.0
    );
    const sPaths: VectorPath[] = [
      {
        id: `wine-side-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: outline,
      },
    ];
    lrBaseTabs.forEach((iv, i) => {
      const { s, len } = slotSpan(iv);
      sPaths.push(
        makeRectPath(
          `wine-side-${side}-bot-${i}`,
          s,
          cradleH - baseLift - slotT,
          len,
          slotT,
          true
        )
      );
    });

    const x3D = isLeft ? -(bodyW / 2 + t / 2) : bodyW / 2 + t / 2;
    return normalizePanelGeometry({
      id: `wine-side-${side}`,
      label: isLeft ? 'Lateral Berço Esq.' : 'Lateral Berço Dir.',
      widthMm: bodyD + 2 * t,
      heightMm: cradleH,
      nestedX: 0,
      nestedY: 0,
      paths: sPaths,
      transform3D: {
        position: [x3D, cradleH / 2, 0],
        rotation: [0, isLeft ? -Math.PI / 2 : Math.PI / 2, 0],
        explodeVector: [isLeft ? -36 : 36, 0, 0],
      },
    });
  };

  // 4 & 5. Faces Frontal e Traseira (stepped crown, anatomical handle, decorative openwork & engraved scroll)
  const bodyTopY = 30;
  const cradleTopY = H - cradleH;
  const topBodyHalfW = r3(W * 0.425);
  const step1HalfW = r3(topBodyHalfW - 4.6);
  const step2HalfW = r3(step1HalfW - 5.0);
  const step1Y = 22;
  const step2Y = 12;
  const crownArchDrop = 2.6;

  // Smooth quadratic taper along the bottle body from cradleTopY up to bodyTopY
  const taperCtrlX = r3(W / 2 + topBodyHalfW + (W / 2 - topBodyHalfW) * 0.72);
  const taperCtrlY = r3(bodyTopY + (cradleTopY - bodyTopY) * 0.46);

  const faceHalfWidthAtY = (y: number): number => {
    if (y >= cradleTopY) return W / 2;
    if (y <= step2Y) return step2HalfW;
    if (y <= step1Y) return step1HalfW;
    if (y <= bodyTopY) return topBodyHalfW;
    // Approximate inverse quadratic Bezier parameter u in [0, 1] from bodyTopY -> cradleTopY
    const p0y = bodyTopY;
    const p1y = taperCtrlY;
    const p2y = cradleTopY;
    let lo = 0;
    let hi = 1;
    for (let iter = 0; iter < 12; iter++) {
      const mid = (lo + hi) / 2;
      const ym = (1 - mid) * (1 - mid) * p0y + 2 * (1 - mid) * mid * p1y + mid * mid * p2y;
      if (ym < y) lo = mid;
      else hi = mid;
    }
    const u = (lo + hi) / 2;
    const xRight =
      (1 - u) * (1 - u) * (W / 2 + topBodyHalfW) +
      2 * (1 - u) * u * taperCtrlX +
      u * u * W;
    return Math.max(step2HalfW, xRight - W / 2);
  };

  const buildFaceOutline = (): Point2D[] => {
    const pts: Point2D[] = [];
    const cx = W / 2;

    // Gentle top arch across stepped crown apex (eliminates sharp top corners & false tab hits)
    const archSegs = 6;
    for (let i = 0; i <= archSegs; i++) {
      const f = i / archSegs; // 0..1 from left to right
      const u = (f - 0.5) * 2; // -1..1
      pts.push({
        x: cx + u * step2HalfW,
        y: crownArchDrop * u * u,
      });
    }

    // Right vintage stepped crown shoulders
    pts.push(
      { x: cx + step2HalfW, y: step2Y },
      { x: cx + step1HalfW, y: step2Y },
      { x: cx + step1HalfW, y: step1Y },
      { x: cx + topBodyHalfW, y: step1Y },
      { x: cx + topBodyHalfW, y: bodyTopY }
    );

    // Right gracefully curved bottle-carrier side down to top of cradle
    const curveSegs = 14;
    for (let i = 1; i <= curveSegs; i++) {
      const u = i / curveSegs;
      const omt = 1 - u;
      pts.push({
        x: omt * omt * (cx + topBodyHalfW) + 2 * omt * u * taperCtrlX + u * u * W,
        y: omt * omt * bodyTopY + 2 * omt * u * taperCtrlY + u * u * cradleTopY,
      });
    }

    // Straight lower cradle section (exact 90° vertical walls for rock-solid mortise slots)
    pts.push({ x: W, y: H }, { x: 0, y: H }, { x: 0, y: cradleTopY });

    // Left mirrored curved bottle-carrier side up to bodyTopY
    const leftCtrlX = W - taperCtrlX;
    for (let i = curveSegs - 1; i >= 0; i--) {
      const u = i / curveSegs;
      const omt = 1 - u;
      pts.push({
        x: omt * omt * (cx - topBodyHalfW) + 2 * omt * u * leftCtrlX + u * u * 0,
        y: omt * omt * bodyTopY + 2 * omt * u * taperCtrlY + u * u * cradleTopY,
      });
    }

    // Left mirrored stepped crown shoulders
    pts.push(
      { x: cx - topBodyHalfW, y: step1Y },
      { x: cx - step1HalfW, y: step1Y },
      { x: cx - step1HalfW, y: step2Y },
      { x: cx - step2HalfW, y: step2Y }
    );

    return ensureClosedRing(pts, 0.22);
  };

  const addRibbonBanner = (
    paths: VectorPath[],
    cx: number,
    cy: number,
    bannerHalfW: number,
    bannerH: number,
    text: string,
    prefix: string
  ) => {
    const archLift = 4.2;
    const halfH = bannerH / 2;
    const segs = 10;
    const topPts: Point2D[] = [];
    const botPts: Point2D[] = [];
    for (let i = 0; i <= segs; i++) {
      const u = (i / segs) * 2 - 1; // -1..1
      const yCurve = -archLift * (1 - u * u);
      const x = cx + u * bannerHalfW;
      topPts.push({ x, y: cy - halfH + yCurve });
      botPts.push({ x, y: cy + halfH + yCurve });
    }
    // Engraved ribbon scroll outline (pure engraving, zero structural weakening)
    const ribbonBorder: Point2D[] = [
      ...topPts,
      { x: cx + bannerHalfW + 5.5, y: cy - halfH + 3.5 },
      { x: cx + bannerHalfW + 1.5, y: cy + 1.5 },
      { x: cx + bannerHalfW + 5.5, y: cy + halfH + 2.5 },
      ...[...botPts].reverse(),
      { x: cx - bannerHalfW - 5.5, y: cy + halfH + 2.5 },
      { x: cx - bannerHalfW - 1.5, y: cy + 1.5 },
      { x: cx - bannerHalfW - 5.5, y: cy - halfH + 3.5 },
    ];
    paths.push({
      id: `${prefix}-ribbon-scroll`,
      layerId: 'layer-engrave',
      role: 'engrave',
      closed: true,
      isHole: false,
      points: ensureClosedRing(ribbonBorder, 0.25),
    });

    addCenteredEngraveText(
      paths,
      text,
      cx,
      cy - archLift * 0.45,
      bannerHalfW * 1.72,
      Math.min(9.5, bannerH * 0.42),
      `${prefix}-txt`
    );
  };

  const addBottleFaceOpenwork = (
    paths: VectorPath[],
    yTop: number,
    yBot: number,
    prefix: string
  ) => {
    const availH = yBot - yTop;
    if (availH < 34) return;
    const cx = W / 2;
    const minSafeBridge = Math.max(2.8, t * 0.92);
    const sideFrame = Math.max(12.5, t * 2.4);
    const minHalfW = Math.min(faceHalfWidthAtY(yTop), faceHalfWidthAtY(yBot)) - sideFrame;
    if (minHalfW < 14) return;

    if (spec.lampPattern !== 'snowflakes') {
      addLampCutoutPattern(
        paths,
        cx - minHalfW,
        yTop,
        minHalfW * 2,
        availH,
        spec.lampPattern,
        prefix,
        minSafeBridge
      );
      return;
    }

    // Snowflake / Winter Crystal Openwork inspired by laser-cut plywood wine carriers:
    // Positive wooden 6-arm snowflakes formed by clean wedge cutouts + safe snowfall dot accents
    const armHalfW = Math.max(1.75, minSafeBridge * 0.58);
    const placedCircles: Array<{ x: number; y: number; r: number }> = [];

    const addSafeDot = (id: string, x: number, y: number, r: number) => {
      if (r < 1.8) return;
      const edgeHalfW = faceHalfWidthAtY(y) - sideFrame;
      if (Math.abs(x - cx) + r > edgeHalfW) return;
      if (y - r < yTop + 1 || y + r > yBot - 1) return;
      for (const c of placedCircles) {
        if (Math.hypot(x - c.x, y - c.y) < r + c.r + minSafeBridge + 0.6) return;
      }
      placedCircles.push({ x, y, r });
      paths.push(makeCircleHole(id, x, y, r, 18));
    };

    if (availH >= 84) {
      // Two stacked rosettes: upper crown 6-arm crystal + main big 6-arm snowflake
      const rMain = Math.min(25, faceHalfWidthAtY(yBot - 26) - sideFrame - 1, availH * 0.27);
      const cyMain = r3(yBot - rMain - 4);
      const rMainInner = Math.max(5.2, rMain * 0.27);
      addSnowflakeRosetteCutouts(
        paths,
        cx,
        cyMain,
        rMain,
        rMainInner,
        armHalfW,
        `${prefix}-main`,
        6,
        0
      );
      placedCircles.push({ x: cx, y: cyMain, r: rMain });

      const topAvailH = cyMain - rMain - minSafeBridge - 3 - yTop;
      if (topAvailH >= 28) {
        const rTop = Math.min(18, faceHalfWidthAtY(yTop + topAvailH / 2) - sideFrame - 2, topAvailH * 0.45);
        const cyTop = r3(yTop + rTop + 3);
        const rTopInner = Math.max(4.6, rTop * 0.29);
        addSnowflakeRosetteCutouts(
          paths,
          cx,
          cyTop,
          rTop,
          rTopInner,
          armHalfW,
          `${prefix}-top`,
          6,
          Math.PI / 6
        );
        placedCircles.push({ x: cx, y: cyTop, r: rTop });

        // Snowfall accent circles nestled cleanly in left/right flanks between rosettes
        const midY = (cyTop + cyMain) / 2;
        const flankX = Math.min(faceHalfWidthAtY(midY) - sideFrame - 3.2, rMain * 0.88);
        addSafeDot(`${prefix}-dot-ml`, cx - flankX, midY, 2.5);
        addSafeDot(`${prefix}-dot-mr`, cx + flankX, midY, 2.5);
      }

      // Upper arch corner snowfall dots
      const topDotY = yTop + 9;
      const topDotX = Math.min(faceHalfWidthAtY(topDotY) - sideFrame - 3.2, rMain * 0.92);
      addSafeDot(`${prefix}-dot-tl`, cx - topDotX, topDotY, 2.3);
      addSafeDot(`${prefix}-dot-tr`, cx + topDotX, topDotY, 2.3);
    } else {
      // Single centered snowflake rosette + symmetric corner snowfall dots
      const cy = r3((yTop + yBot) / 2);
      const rMain = Math.min(24, faceHalfWidthAtY(cy) - sideFrame - 1, availH * 0.43);
      const rInner = Math.max(5.0, rMain * 0.28);
      addSnowflakeRosetteCutouts(
        paths,
        cx,
        cy,
        rMain,
        rInner,
        armHalfW,
        `${prefix}-solo`,
        6,
        Math.PI / 6
      );
      placedCircles.push({ x: cx, y: cy, r: rMain });

      const dy = Math.min(availH * 0.34, rMain * 0.82);
      const dx = Math.min(faceHalfWidthAtY(cy) - sideFrame - 3.2, rMain * 0.96);
      addSafeDot(`${prefix}-dot-1`, cx - dx, cy - dy, 2.3);
      addSafeDot(`${prefix}-dot-2`, cx + dx, cy - dy, 2.3);
      addSafeDot(`${prefix}-dot-3`, cx - dx, cy + dy, 2.3);
      addSafeDot(`${prefix}-dot-4`, cx + dx, cy + dy, 2.3);
    }
  };

  const makeTallFace = (side: 'front' | 'back'): CadPanel => {
    const isFront = side === 'front';
    const cx = W / 2;
    const fPaths: VectorPath[] = [
      {
        id: `wine-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildFaceOutline(),
      },
    ];

    // Mortise slots for Base Floor (2 horizontal slots along lower cradle)
    fbBaseTabs.forEach((iv, i) => {
      const { s, len } = slotSpan(iv);
      fPaths.push(
        makeRectPath(`wine-${side}-bot-${i}`, inset + s, H - baseLift - slotT, len, slotT, true)
      );
    });

    // Mortise slots for Left & Right Side Cradle Walls (vertical slots on lower cradle section)
    sideVertTabs.forEach((iv, i) => {
      const { s, len } = slotSpan(iv);
      const sy = cradleTopY + s;
      fPaths.push(makeRectPath(`wine-${side}-l-${i}`, inset, sy, slotT, len, true));
      fPaths.push(makeRectPath(`wine-${side}-r-${i}`, W - inset - slotT, sy, slotT, len, true));
    });

    // Anatomical carrying & satin-ribbon handle cutout in top crown + scored halo frame
    const handleW = r3(Math.min(52, Math.max(36, step2HalfW * 2 - 20)));
    const handleH = 15.5;
    const handleCy = 31;
    fPaths.push({
      id: `wine-${side}-handle`,
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: true,
      points: makeRoundedRectPoints(
        cx - handleW / 2,
        handleCy - handleH / 2,
        handleW,
        handleH,
        handleH / 2 - 0.5,
        6
      ),
    });
    fPaths.push({
      id: `wine-${side}-handle-frame`,
      layerId: 'layer-engrave',
      role: 'engrave',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(
        cx - handleW / 2 - 2.6,
        handleCy - handleH / 2 - 2.6,
        handleW + 5.2,
        handleH + 5.2,
        handleH / 2 + 2.1,
        6
      ),
    });

    // Decorative openwork window + optional arched scroll ribbon banner with engraved text
    const winTopY = r3(handleCy + handleH / 2 + 16);
    const winBotY = r3(cradleTopY - 12);
    const cleanText = spec.engraveText.trim();

    if (cleanText && winBotY - winTopY >= 120) {
      const bannerCy = r3(winTopY + (winBotY - winTopY) * 0.56);
      const bannerH = 24;
      const bannerSafePad = Math.max(7, t * 1.4);
      const upperBotY = r3(bannerCy - bannerH / 2 - bannerSafePad);
      const lowerTopY = r3(bannerCy + bannerH / 2 + bannerSafePad);

      addBottleFaceOpenwork(fPaths, winTopY, upperBotY, `wine-${side}-up`);
      addBottleFaceOpenwork(fPaths, lowerTopY, winBotY, `wine-${side}-lo`);

      const bannerHalfW = r3(Math.max(24, faceHalfWidthAtY(bannerCy) - 13));
      addRibbonBanner(fPaths, cx, bannerCy, bannerHalfW, bannerH, cleanText, `wine-${side}`);
    } else {
      addBottleFaceOpenwork(fPaths, winTopY, winBotY, `wine-${side}-full`);
    }

    const z3D = isFront ? bodyD / 2 + t / 2 : -(bodyD / 2 + t / 2);
    return normalizePanelGeometry({
      id: `wine-${side}`,
      label: isFront ? 'Face Frontal Porta-Garrafa' : 'Face Traseira Porta-Garrafa',
      widthMm: W,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: fPaths,
      transform3D: {
        position: [0, H / 2, z3D],
        rotation: [0, isFront ? 0 : Math.PI, 0],
        explodeVector: [0, 0, isFront ? 38 : -38],
      },
    });
  };

  return [
    normalizePanelGeometry({
      id: 'wine-base',
      label: 'Base do Berço',
      widthMm: bodyW + 2 * t,
      heightMm: bodyD + 2 * t,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, baseLift + t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -32, 0],
      },
    }),
    makeCradleSide('left'),
    makeCradleSide('right'),
    makeTallFace('front'),
    makeTallFace('back'),
  ];
}

// ─── MODEL 8: Suporte Ergonômico de Notebook ─────────────────────────────────

function buildLaptopStandPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, clearance } = getJointCalibration(material, spec);
  const W = Math.max(160, Math.min(320, spec.widthMm));
  const D = Math.max(160, Math.min(280, spec.depthMm));
  const H = Math.max(85, Math.min(195, spec.heightMm));
  const tiltDeg = Math.max(14, Math.min(32, spec.tiltAngleDeg || 22));
  const riseFromTilt = Math.round(D * Math.tan((tiltDeg * Math.PI) / 180));
  const frontH = Math.max(36, Math.min(68, Math.round(H * 0.36)));
  const backH = Math.max(frontH + 34, Math.min(195, Math.max(H, frontH + riseFromTilt * 0.65)));
  const lipH = 14;
  const lipD = 12;
  const spineTopY = (x: number) => {
    const u = Math.max(0, Math.min(1, (x - lipD) / Math.max(1, D - lipD - 10)));
    return (backH - frontH) * (1 - u);
  };

  const frontTabH = r3(Math.max(16, Math.min(24, frontH * 0.50)));
  const backTabH = r3(Math.max(24, Math.min(44, backH * 0.38)));
  const slotFrontTabH = r3(frontTabH + clearance);
  const slotBackTabH = r3(backTabH + clearance);

  const frontSlotX = r3(Math.max(18, D * 0.14));
  const backSlotX = r3(D - Math.max(20, D * 0.14) - slotT);
  const safeBottom = Math.max(8, t * 1.4);
  const frontSlotY = r3(
    Math.max(spineTopY(frontSlotX + slotT) + 7, backH - safeBottom - slotFrontTabH)
  );
  const backSlotY = r3(Math.max(10, backH - safeBottom - slotBackTabH));

  const buildSideOutline = (): Point2D[] =>
    ensureClosedRing(
      [
        { x: 0, y: backH - frontH - lipH },
        { x: lipD * 0.72, y: backH - frontH - lipH },
        { x: lipD, y: backH - frontH - 6 },
        { x: lipD, y: backH - frontH },
        { x: D - 10, y: 0 },
        { x: D, y: 0 },
        { x: D, y: backH },
        { x: 0, y: backH },
      ],
      0.25
    );

  // Safe triangular/trapezoid ventilation cutout between front & rear crossbar slots
  const ventLeftX = r3(frontSlotX + slotT + Math.max(14, t * 2.4));
  const ventRightX = r3(backSlotX - Math.max(14, t * 2.4));
  const ventBottomY = r3(backH - Math.max(14, t * 2.5));
  const ventTopLeftY = r3(spineTopY(ventLeftX) + Math.max(16, t * 2.8));
  const ventTopRightY = r3(spineTopY(ventRightX) + Math.max(16, t * 2.8));
  const hasVent =
    ventRightX - ventLeftX >= 36 &&
    ventBottomY - ventTopLeftY >= 14 &&
    ventBottomY - ventTopRightY >= 24;

  const makeSideLeg = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const x3D = isLeft ? -(W / 2 - t / 2) : W / 2 - t / 2;
    const paths: VectorPath[] = [
      {
        id: `laptop-leg-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildSideOutline(),
      },
      makeRectPath(`laptop-leg-${side}-slot-f`, frontSlotX, frontSlotY, slotT, slotFrontTabH, true),
      makeRectPath(`laptop-leg-${side}-slot-b`, backSlotX, backSlotY, slotT, slotBackTabH, true),
    ];
    if (hasVent) {
      paths.push({
        id: `laptop-leg-${side}-vent`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: ensureClosedRing(
          [
            { x: ventLeftX, y: ventBottomY },
            { x: ventRightX, y: ventBottomY },
            { x: ventRightX, y: ventTopRightY },
            { x: ventLeftX, y: ventTopLeftY },
          ],
          0.25
        ),
      });
    }
    return normalizePanelGeometry({
      id: `laptop-leg-${side}`,
      label: isLeft ? 'Lateral Esq. Notebook' : 'Lateral Dir. Notebook',
      widthMm: D,
      heightMm: backH + lipH,
      nestedX: 0,
      nestedY: 0,
      paths,
      transform3D: {
        position: [x3D, (backH + lipH) / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -38 : 38, 0, 0],
      },
    });
  };

  // Crossbar core span fits cleanly between left & right side legs
  const barCoreW = W - 2 * t;
  const frontBarH = r3(Math.max(frontTabH + 12, Math.round(frontH * 0.72)));
  const frontBarTabY0 = r3((frontBarH - frontTabH) / 2);
  const frontBarPaths: VectorPath[] = [
    {
      id: 'laptop-bar-front-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, barCoreW, frontBarH, t, kerfAdj, {
        left: [{ start: frontBarTabY0, end: frontBarTabY0 + frontTabH }],
        right: [{ start: frontBarTabY0, end: frontBarTabY0 + frontTabH }],
      }),
    },
  ];
  addCenteredEngraveText(
    frontBarPaths,
    spec.engraveText,
    barCoreW / 2,
    frontBarH / 2,
    barCoreW - 30,
    Math.min(13, frontBarH * 0.42),
    'laptop-txt'
  );

  const backBarH = r3(Math.max(backTabH + 16, Math.round(backH * 0.62)));
  const backBarTabY0 = r3((backBarH - backTabH) / 2);
  const backBarPaths: VectorPath[] = [
    {
      id: 'laptop-bar-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, barCoreW, backBarH, t, kerfAdj, {
        left: [{ start: backBarTabY0, end: backBarTabY0 + backTabH }],
        right: [{ start: backBarTabY0, end: backBarTabY0 + backTabH }],
      }),
    },
  ];

  const frontBarZ = D / 2 - frontSlotX - slotT / 2;
  const backBarZ = D / 2 - backSlotX - slotT / 2;

  return [
    makeSideLeg('left'),
    makeSideLeg('right'),
    normalizePanelGeometry({
      id: 'laptop-bar-front',
      label: 'Travessa Frontal',
      widthMm: W,
      heightMm: frontBarH,
      nestedX: 0,
      nestedY: 0,
      paths: frontBarPaths,
      transform3D: {
        position: [0, backH - (frontSlotY + slotFrontTabH / 2), frontBarZ],
        rotation: [0, 0, 0],
        explodeVector: [0, 14, 34],
      },
    }),
    normalizePanelGeometry({
      id: 'laptop-bar-back',
      label: 'Travessa Traseira',
      widthMm: W,
      heightMm: backBarH,
      nestedX: 0,
      nestedY: 0,
      paths: backBarPaths,
      transform3D: {
        position: [0, backH - (backSlotY + slotBackTabH / 2), backBarZ],
        rotation: [0, 0, 0],
        explodeVector: [0, 22, -34],
      },
    }),
  ];
}

// ─── MODEL 9: Kit Porta-Copos & Suporte ───────────────────────────────────────

function buildCoasterMotifEngrave(
  paths: VectorPath[],
  cx: number,
  cy: number,
  radius: number,
  style: LampPatternStyle,
  prefix: string
): void {
  const mk = (id: string, pts: Point2D[], closed = true) => {
    paths.push({
      id,
      layerId: 'layer-engrave',
      role: 'engrave',
      closed,
      isHole: false,
      source: 'pattern',
      points: closed ? ensureClosedRing(pts, 0.25) : pts.map((p) => ({ x: r3(p.x), y: r3(p.y) })),
    });
  };
  if (style === 'snowflakes') {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x1 = cx + Math.cos(a) * radius;
      const y1 = cy + Math.sin(a) * radius;
      mk(`${prefix}-sf-${i}`, [{ x: cx, y: cy }, { x: x1, y: y1 }], false);
      const bx = cx + Math.cos(a) * radius * 0.62;
      const by = cy + Math.sin(a) * radius * 0.62;
      const bLen = radius * 0.28;
      mk(
        `${prefix}-sfb-${i}`,
        [
          { x: bx + Math.cos(a + 0.75) * bLen, y: by + Math.sin(a + 0.75) * bLen },
          { x: bx, y: by },
          { x: bx + Math.cos(a - 0.75) * bLen, y: by + Math.sin(a - 0.75) * bLen },
        ],
        false
      );
    }
  } else if (style === 'stars') {
    const pts: Point2D[] = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
      const rr = i % 2 === 0 ? radius : radius * 0.44;
      pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
    }
    mk(`${prefix}-star`, pts, true);
  } else if (style === 'arches') {
    for (let k = 0; k < 3; k++) {
      const rr = radius * (0.45 + k * 0.25);
      const pts: Point2D[] = [];
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI + (i / 12) * Math.PI;
        pts.push({ x: cx + Math.cos(a) * rr, y: cy + radius * 0.28 + Math.sin(a) * rr });
      }
      mk(`${prefix}-arch-${k}`, pts, false);
    }
  } else if (style === 'slats') {
    for (let k = -2; k <= 2; k++) {
      const y = cy + k * (radius * 0.32);
      const half = Math.sqrt(Math.max(4, radius * radius - (y - cy) * (y - cy)));
      mk(`${prefix}-slat-${k + 2}`, [{ x: cx - half, y }, { x: cx + half, y }], false);
    }
  } else {
    // diamonds
    mk(
      `${prefix}-d1`,
      [
        { x: cx, y: cy - radius },
        { x: cx + radius * 0.72, y: cy },
        { x: cx, y: cy + radius },
        { x: cx - radius * 0.72, y: cy },
      ],
      true
    );
    mk(
      `${prefix}-d2`,
      [
        { x: cx, y: cy - radius * 0.5 },
        { x: cx + radius * 0.36, y: cy },
        { x: cx, y: cy + radius * 0.5 },
        { x: cx - radius * 0.36, y: cy },
      ],
      true
    );
  }
}

function buildCoasterSetPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, clearance, slotSpan } = getJointCalibration(material, spec);
  const coasterSize = Math.max(78, Math.min(125, Math.round(Math.min(spec.widthMm, spec.depthMm))));
  const count = spec.compartments >= 6 ? 6 : 4;
  const shape = spec.coasterShape ?? 'hexagon';
  const holderH = Math.max(38, Math.min(92, Math.round(spec.heightMm || 58)));

  const inset = Math.max(6, t * 1.15);
  const innerW = coasterSize + 4;
  const innerD = coasterSize + 4;
  const baseW = r3(innerW + 2 * t + 2 * inset);
  const baseD = r3(innerD + t + inset + 6);

  const backTabSpan = computeEvenTabs(inset + t + 6, baseW - inset - t - 6, 2, 22);
  const sideYStart = r3(inset + slotT + Math.max(8, t * 1.6));
  const sideYEnd = r3(baseD - Math.max(7, t * 1.3));
  const sideBottomTabsLocal = computeEvenTabs(
    sideYStart - (inset + t),
    sideYEnd - (inset + t),
    2,
    20
  );
  const sideWallLen = r3(baseD - inset - t);
  const cornerTabH = r3(Math.max(14, Math.min(26, holderH * 0.42)));
  const cornerTabY0 = r3(Math.max(8, (holderH - cornerTabH) / 2));

  // 1. Base Porta-Copos
  const basePaths: VectorPath[] = [
    {
      id: 'coaster-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, baseW, baseD, 6),
    },
  ];
  backTabSpan.forEach((iv, i) => {
    const sp = slotSpan(iv);
    basePaths.push(makeRectPath(`coaster-base-slot-b-${i}`, sp.s, inset, sp.len, slotT, true));
  });
  sideBottomTabsLocal.forEach((iv, i) => {
    const sp = slotSpan(iv);
    const sy = r3(inset + t + sp.s);
    basePaths.push(makeRectPath(`coaster-base-slot-l-${i}`, inset, sy, slotT, sp.len, true));
    basePaths.push(
      makeRectPath(`coaster-base-slot-r-${i}`, baseW - inset - slotT, sy, slotT, sp.len, true)
    );
  });

  // 2. Parede Traseira Suporte
  const backPaths: VectorPath[] = [
    {
      id: 'coaster-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, baseW, holderH, t, kerfAdj, {
        bottom: backTabSpan,
      }),
    },
    makeRectPath(
      'coaster-back-slot-l',
      inset + (t - slotT) * 0.5,
      cornerTabY0 - clearance * 0.5,
      slotT,
      r3(cornerTabH + clearance),
      true
    ),
    makeRectPath(
      'coaster-back-slot-r',
      baseW - inset - t + (t - slotT) * 0.5,
      cornerTabY0 - clearance * 0.5,
      slotT,
      r3(cornerTabH + clearance),
      true
    ),
  ];
  addCenteredEngraveText(
    backPaths,
    spec.engraveText,
    baseW / 2,
    holderH * 0.36,
    innerW - 14,
    Math.min(11, holderH * 0.24),
    'coaster-txt'
  );

  // 3 & 4. Laterais do Suporte
  const makeHolderSide = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const x3D = isLeft ? -(baseW / 2 - inset - t / 2) : baseW / 2 - inset - t / 2;
    const outline = buildTabbedRectOutline(0, 0, sideWallLen, holderH, t, kerfAdj, {
      left: [{ start: cornerTabY0, end: cornerTabY0 + cornerTabH }],
      bottom: sideBottomTabsLocal,
    });
    return normalizePanelGeometry({
      id: `coaster-side-${side}`,
      label: isLeft ? 'Lateral Esq. Suporte' : 'Lateral Dir. Suporte',
      widthMm: sideWallLen + t,
      heightMm: holderH + t,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: `coaster-side-${side}-outer`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: outline,
        },
      ],
      transform3D: {
        position: [x3D, t + holderH / 2, t / 2],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -30 : 30, 6, 0],
      },
    });
  };

  // 5..N. Porta-Copos
  const makeCoaster = (idx: number): CadPanel => {
    const r = coasterSize / 2;
    const cx = r;
    const cy = r;
    let outer: Point2D[];
    let innerBorder: Point2D[];
    if (shape === 'circle') {
      outer = ensureClosedRing(
        Array.from({ length: 36 }, (_, i) => {
          const a = (i / 36) * Math.PI * 2;
          return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
        }),
        0.25
      );
      innerBorder = ensureClosedRing(
        Array.from({ length: 36 }, (_, i) => {
          const a = (i / 36) * Math.PI * 2;
          return { x: cx + Math.cos(a) * (r - 5), y: cy + Math.sin(a) * (r - 5) };
        }),
        0.25
      );
    } else if (shape === 'rounded-square') {
      outer = makeRoundedRectPoints(0, 0, coasterSize, coasterSize, 12, 6);
      innerBorder = makeRoundedRectPoints(5, 5, coasterSize - 10, coasterSize - 10, 9, 6);
    } else {
      // hexagon
      outer = ensureClosedRing(
        Array.from({ length: 6 }, (_, i) => {
          const a = (i / 6) * Math.PI * 2;
          return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
        }),
        0.25
      );
      innerBorder = ensureClosedRing(
        Array.from({ length: 6 }, (_, i) => {
          const a = (i / 6) * Math.PI * 2;
          return { x: cx + Math.cos(a) * (r - 5), y: cy + Math.sin(a) * (r - 5) };
        }),
        0.25
      );
    }

    const cPaths: VectorPath[] = [
      {
        id: `coaster-item-${idx}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: outer,
      },
      {
        id: `coaster-item-${idx}-border`,
        layerId: 'layer-engrave',
        role: 'engrave',
        closed: true,
        isHole: false,
        source: 'pattern',
        points: innerBorder,
      },
    ];
    buildCoasterMotifEngrave(cPaths, cx, cy, r * 0.56, spec.lampPattern, `coaster-${idx}`);

    return normalizePanelGeometry({
      id: `coaster-item-${idx + 1}`,
      label: `Porta-Copo #${idx + 1}`,
      widthMm: coasterSize,
      heightMm: coasterSize,
      nestedX: 0,
      nestedY: 0,
      paths: cPaths,
      transform3D: {
        position: [0, t + idx * t + t / 2, t / 2],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, 26 + idx * 14, 18],
      },
    });
  };

  const panels: CadPanel[] = [
    normalizePanelGeometry({
      id: 'coaster-base',
      label: 'Base Porta-Copos',
      widthMm: baseW,
      heightMm: baseD,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'coaster-back',
      label: 'Parede Traseira Suporte',
      widthMm: baseW,
      heightMm: holderH + t,
      nestedX: 0,
      nestedY: 0,
      paths: backPaths,
      transform3D: {
        position: [0, t + holderH / 2, -(baseD / 2 - inset - t / 2)],
        rotation: [0, Math.PI, 0],
        explodeVector: [0, 8, -30],
      },
    }),
    makeHolderSide('left'),
    makeHolderSide('right'),
  ];

  for (let i = 0; i < count; i++) {
    panels.push(makeCoaster(i));
  }
  return panels;
}

// ─── MODEL 10: Porta-Retrato com Cavalete ─────────────────────────────────────

function buildPhotoFramePanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, clearance, slotSpan } = getJointCalibration(material, spec);
  const rawW = Math.max(100, Math.min(260, Math.round(spec.widthMm)));
  const rawH = Math.max(110, Math.min(280, Math.round(spec.heightMm)));
  const W = spec.frameOrientation === 'landscape' ? Math.max(rawW, rawH) : Math.min(rawW, rawH);
  const H = spec.frameOrientation === 'landscape' ? Math.min(rawW, rawH) : Math.max(rawW, rawH);
  const border = Math.max(16, Math.min(36, Math.round(spec.frontHeightMm || 22)));
  const cleanText = spec.engraveText.trim();
  const bottomBorder = cleanText ? Math.max(border + 8, 28) : border;
  const winW = Math.max(50, W - 2 * border);
  const winH = Math.max(50, H - border - bottomBorder);

  const tabW = r3(Math.max(18, Math.min(34, W * 0.22)));
  const baseRowGap = Math.max(5.0, t * 1.15);
  const frontRowY = Math.max(8, t * 1.4);
  const backRowY = r3(frontRowY + slotT + baseRowGap);
  const easelSlotGap = Math.max(6, t * 1.2);
  const easelBaseTabW = r3(Math.max(16, Math.min(28, (spec.depthMm || 78) * 0.34)));
  const easelBackTabH = r3(Math.max(16, Math.min(28, H * 0.16)));
  const baseD = r3(
    Math.max(
      spec.depthMm || 78,
      backRowY + slotT + easelSlotGap + easelBaseTabW + clearance + Math.max(8, t * 1.5)
    )
  );
  const baseW = r3(W + 16);
  const frameInsetX = (baseW - W) / 2;

  const frontTabs = computeEvenTabs(8, W - 8, 2, tabW);
  const backTabs = frontTabs; // Identical widths guarantee 1:1 matching across front, back & base

  const easelLeftX = r3(frameInsetX + Math.max(10, W * 0.16));
  const easelRightX = r3(frameInsetX + W - Math.max(10, W * 0.16) - slotT);
  const easelBaseY = r3(backRowY + slotT + easelSlotGap);
  const easelBackSlotY = r3(H - Math.max(20, H * 0.18) - easelBackTabH - clearance);

  // 1. Moldura Frontal
  const frontPaths: VectorPath[] = [
    {
      id: 'photo-front-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, W, H, t, kerfAdj, {
        bottom: frontTabs,
      }),
    },
    {
      id: 'photo-front-window',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: true,
      points: makeRoundedRectPoints(border, border, winW, winH, 3, 4),
    },
    {
      id: 'photo-front-bezel',
      layerId: 'layer-engrave',
      role: 'engrave',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(border - 3.5, border - 3.5, winW + 7, winH + 7, 4, 4),
    },
  ];
  addCenteredEngraveText(
    frontPaths,
    cleanText,
    W / 2,
    border + winH + bottomBorder * 0.52,
    W - 24,
    Math.min(10, bottomBorder * 0.38),
    'photo-txt'
  );

  // 2. Fundo Protetor
  const backPaths: VectorPath[] = [
    {
      id: 'photo-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, W, H, t, kerfAdj, {
        bottom: backTabs,
      }),
    },
    makeRectPath(
      'photo-back-easel-slot-l',
      easelLeftX - frameInsetX + (t - slotT) * 0.5,
      easelBackSlotY,
      slotT,
      r3(easelBackTabH + clearance),
      true
    ),
    makeRectPath(
      'photo-back-easel-slot-r',
      easelRightX - frameInsetX + (t - slotT) * 0.5,
      easelBackSlotY,
      slotT,
      r3(easelBackTabH + clearance),
      true
    ),
    {
      id: 'photo-back-guide',
      layerId: 'layer-engrave',
      role: 'engrave',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(border - 1, border - 1, winW + 2, winH + 2, 2, 4),
    },
  ];

  // 3. Base de Apoio
  const basePaths: VectorPath[] = [
    {
      id: 'photo-base-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, baseW, baseD, 6),
    },
  ];
  frontTabs.forEach((iv, i) => {
    const sp = slotSpan(iv);
    basePaths.push(
      makeRectPath(`photo-base-fslot-${i}`, frameInsetX + sp.s, frontRowY, sp.len, slotT, true)
    );
  });
  backTabs.forEach((iv, i) => {
    const sp = slotSpan(iv);
    basePaths.push(
      makeRectPath(`photo-base-bslot-${i}`, frameInsetX + sp.s, backRowY, sp.len, slotT, true)
    );
  });
  basePaths.push(
    makeRectPath('photo-base-easel-l', easelLeftX, easelBaseY, slotT, r3(easelBaseTabW + clearance), true),
    makeRectPath('photo-base-easel-r', easelRightX, easelBaseY, slotT, r3(easelBaseTabW + clearance), true)
  );

  // 4 & 5. Apoios Traseiros (mãos-francesas)
  const easelDepth = r3(baseD - (backRowY + slotT) - 6);
  const easelHeight = r3(Math.max(easelBackTabH + 24, H * 0.44));
  const halfK = kerfAdj / 2;
  const makeEasel = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const x3D = isLeft ? -(baseW / 2 - easelLeftX - t / 2) : baseW / 2 - (baseW - easelRightX) + t / 2;
    const btStart = r3(easelSlotGap);
    const btEnd = r3(btStart + easelBaseTabW);
    const vtStart = r3(Math.max(10, easelHeight - (H - easelBackSlotY)));
    const vtEnd = r3(vtStart + easelBackTabH);
    const outline = ensureClosedRing(
      [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: easelDepth, y: easelHeight - 8 },
        { x: easelDepth, y: easelHeight },
        // Bottom tab into Base
        { x: btEnd + halfK, y: easelHeight },
        { x: btEnd + halfK, y: easelHeight + t },
        { x: btStart - halfK, y: easelHeight + t },
        { x: btStart - halfK, y: easelHeight },
        { x: 0, y: easelHeight },
        // Front vertical tab into Back Panel
        { x: 0, y: vtEnd + halfK },
        { x: -t, y: vtEnd + halfK },
        { x: -t, y: vtStart - halfK },
        { x: 0, y: vtStart - halfK },
      ],
      0.25
    );
    return normalizePanelGeometry({
      id: `photo-easel-${side}`,
      label: isLeft ? 'Apoio Traseiro Esq.' : 'Apoio Traseiro Dir.',
      widthMm: easelDepth + t,
      heightMm: easelHeight + t,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: `photo-easel-${side}-outer`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: outline,
        },
      ],
      transform3D: {
        position: [x3D, t + easelHeight / 2, -(easelDepth / 2 - (baseD / 2 - backRowY - slotT))],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -26 : 26, 0, -28],
      },
    });
  };

  const frontZ3D = r3(baseD / 2 - frontRowY - slotT / 2);
  const backZ3D = r3(baseD / 2 - backRowY - slotT / 2);

  return [
    normalizePanelGeometry({
      id: 'photo-base',
      label: 'Base de Apoio',
      widthMm: baseW,
      heightMm: baseD,
      nestedX: 0,
      nestedY: 0,
      paths: basePaths,
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    }),
    normalizePanelGeometry({
      id: 'photo-front',
      label: 'Moldura Frontal',
      widthMm: W,
      heightMm: H + t,
      nestedX: 0,
      nestedY: 0,
      paths: frontPaths,
      transform3D: {
        position: [0, t + H / 2, frontZ3D],
        rotation: [0, 0, 0],
        explodeVector: [0, 8, 32],
      },
    }),
    normalizePanelGeometry({
      id: 'photo-back',
      label: 'Fundo Protetor',
      widthMm: W,
      heightMm: H + t,
      nestedX: 0,
      nestedY: 0,
      paths: backPaths,
      transform3D: {
        position: [0, t + H / 2, backZ3D],
        rotation: [0, Math.PI, 0],
        explodeVector: [0, 8, -14],
      },
    }),
    makeEasel('left'),
    makeEasel('right'),
  ];
}

// ─── MODEL 11: Caixa Organizadora com Gaveta ──────────────────────────────────

function buildDrawerOrganizerPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset
): CadPanel[] {
  const { t, kerfAdj, slotT, slotSpan } = getJointCalibration(material, spec);
  const W = Math.max(108, Math.min(280, Math.round(spec.widthMm)));
  const D = Math.max(96, Math.min(240, Math.round(spec.depthMm)));
  const H = Math.max(66, Math.min(180, Math.round(spec.heightMm)));

  // Outer shell margins keep every mortise slot safely away from panel borders (even at 6mm MDF)
  const shellPad = Math.max(6, t * 1.15);
  const cavityW = W - 2 * shellPad - 2 * t;
  const cavityD = D - shellPad - t;
  const cavityH = H - 2 * t;

  const shellBackTabs = computeEvenTabs(shellPad + t + 6, W - shellPad - t - 6, 2, 22);
  const shellSideDepthTabs = computeEvenTabs(shellPad + t + 6, D - 8, 2, 22);
  const shellVertTabs = computeEvenTabs(t + 6, H - t - 6, 2, 18);

  // Outer Shell: Bottom & Top (W × D)
  const makeShellHoriz = (which: 'bottom' | 'top'): CadPanel => {
    const isTop = which === 'top';
    const paths: VectorPath[] = [
      {
        id: `drawer-shell-${which}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: makeRoundedRectPoints(0, 0, W, D, 4),
      },
    ];
    shellBackTabs.forEach((iv, i) => {
      const sp = slotSpan(iv);
      paths.push(
        makeRectPath(`drawer-shell-${which}-bslot-${i}`, sp.s, shellPad, sp.len, slotT, true)
      );
    });
    shellSideDepthTabs.forEach((iv, i) => {
      const sp = slotSpan(iv);
      paths.push(
        makeRectPath(`drawer-shell-${which}-lslot-${i}`, shellPad, sp.s, slotT, sp.len, true),
        makeRectPath(
          `drawer-shell-${which}-rslot-${i}`,
          W - shellPad - slotT,
          sp.s,
          slotT,
          sp.len,
          true
        )
      );
    });
    return normalizePanelGeometry({
      id: `drawer-shell-${which}`,
      label: isTop ? 'Topo Externo (Gabinete)' : 'Base Externa (Gabinete)',
      widthMm: W,
      heightMm: D,
      nestedX: 0,
      nestedY: 0,
      paths,
      transform3D: {
        position: [0, isTop ? H - t / 2 : t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, isTop ? 36 : -30, 0],
      },
    });
  };

  // Outer Shell: Back (W × H)
  const shellBackPaths: VectorPath[] = [
    {
      id: 'drawer-shell-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: buildTabbedRectOutline(0, 0, W, H, t, kerfAdj, {
        top: shellBackTabs,
        bottom: shellBackTabs,
      }),
    },
  ];
  shellVertTabs.forEach((iv, i) => {
    const sp = slotSpan(iv);
    shellBackPaths.push(
      makeRectPath(`drawer-shell-back-lslot-${i}`, shellPad, sp.s, slotT, sp.len, true),
      makeRectPath(
        `drawer-shell-back-rslot-${i}`,
        W - shellPad - slotT,
        sp.s,
        slotT,
        sp.len,
        true
      )
    );
  });

  // Outer Shell: Left & Right sides (cavityD × cavityH core with top, bottom & rear tabs)
  const makeShellSide = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const x3D = isLeft ? -(W / 2 - shellPad - t / 2) : W / 2 - shellPad - t / 2;
    const localDepthTabs = shellSideDepthTabs.map((iv) => ({
      start: r3(iv.start - (shellPad + t)),
      end: r3(iv.end - (shellPad + t)),
    }));
    const localVertTabs = shellVertTabs.map((iv) => ({
      start: r3(iv.start - t),
      end: r3(iv.end - t),
    }));
    return normalizePanelGeometry({
      id: `drawer-shell-${side}`,
      label: isLeft ? 'Lateral Esq. Gabinete' : 'Lateral Dir. Gabinete',
      widthMm: cavityD + t,
      heightMm: cavityH + 2 * t,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: `drawer-shell-${side}-outer`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: buildTabbedRectOutline(0, 0, cavityD, cavityH, t, kerfAdj, {
            top: localDepthTabs,
            bottom: localDepthTabs,
            left: localVertTabs,
          }),
        },
      ],
      transform3D: {
        position: [x3D, H / 2, (shellPad + t) / 2],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    });
  };

  // Sliding Drawer Box (5 panels with real clearance & smooth 3D slide animation)
  const slideGap = 1.6;
  const topGap = 2.6;
  const backGap = 2.2;
  const dW = r3(Math.max(46, cavityW - slideGap * 2));
  const dD = r3(Math.max(50, cavityD - backGap));
  const dH = r3(Math.max(36, cavityH - topGap));
  const dPad = Math.max(5.5, t * 1.1);
  const dSlideVec: [number, number, number] = [0, 0, Math.round(dD * 0.62)];

  const dFrontBackTabs = computeEvenTabs(dPad + t + 5, dW - dPad - t - 5, 2, 16);
  const dSideTabs = computeEvenTabs(dPad + t + 5, dD - dPad - t - 5, 2, 16);
  const dVertTabs = computeEvenTabs(8, dH - 8, 1, Math.min(20, Math.max(12, dH * 0.4)));
  const dInnerLen = dD - 2 * dPad - 2 * t;

  const dBottomPaths: VectorPath[] = [
    {
      id: 'drawer-box-bottom-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      points: makeRoundedRectPoints(0, 0, dW, dD, 3),
    },
  ];
  dFrontBackTabs.forEach((iv, i) => {
    const sp = slotSpan(iv);
    dBottomPaths.push(
      makeRectPath(`drawer-box-bslot-${i}`, sp.s, dPad, sp.len, slotT, true),
      makeRectPath(`drawer-box-fslot-${i}`, sp.s, dD - dPad - slotT, sp.len, slotT, true)
    );
  });
  dSideTabs.forEach((iv, i) => {
    const sp = slotSpan(iv);
    dBottomPaths.push(
      makeRectPath(`drawer-box-lslot-${i}`, dPad, sp.s, slotT, sp.len, true),
      makeRectPath(`drawer-box-rslot-${i}`, dW - dPad - slotT, sp.s, slotT, sp.len, true)
    );
  });

  const makeDrawerEndWall = (which: 'front' | 'back'): CadPanel => {
    const isFront = which === 'front';
    const paths: VectorPath[] = [];
    if (isFront) {
      // Sleek half-moon pull notch centered on top edge of drawer front
      const notchW = Math.min(34, dW * 0.34);
      const notchH = Math.min(13, dH * 0.28);
      const cx = dW / 2;
      const basePts = buildTabbedRectOutline(0, 0, dW, dH, t, kerfAdj, {
        bottom: dFrontBackTabs,
      });
      // Replace top straight edge (index 0 -> 1) with curved pull scoop
      const scoopPts: Point2D[] = [];
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI - (i / 10) * Math.PI;
        scoopPts.push({
          x: r3(cx + Math.cos(a) * (notchW / 2)),
          y: r3(Math.sin(a) * notchH),
        });
      }
      const outerWithScoop = ensureClosedRing(
        [basePts[0], ...scoopPts, ...basePts.slice(1)],
        0.25
      );
      paths.push({
        id: `drawer-box-${which}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: outerWithScoop,
      });
      addCenteredEngraveText(
        paths,
        spec.engraveText,
        dW / 2,
        dH * 0.62,
        dW - 24,
        Math.min(10, dH * 0.22),
        'drawer-txt'
      );
    } else {
      paths.push({
        id: `drawer-box-${which}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        points: buildTabbedRectOutline(0, 0, dW, dH, t, kerfAdj, {
          bottom: dFrontBackTabs,
        }),
      });
    }
    dVertTabs.forEach((iv, i) => {
      const sp = slotSpan(iv);
      paths.push(
        makeRectPath(`drawer-box-${which}-lslot-${i}`, dPad, sp.s, slotT, sp.len, true),
        makeRectPath(`drawer-box-${which}-rslot-${i}`, dW - dPad - slotT, sp.s, slotT, sp.len, true)
      );
    });
    const zPos = isFront ? D / 2 - dPad - t / 2 : D / 2 - dD + dPad + t / 2;
    return normalizePanelGeometry({
      id: `drawer-box-${which}`,
      label: isFront ? 'Frente da Gaveta' : 'Traseira da Gaveta',
      widthMm: dW,
      heightMm: dH + t,
      nestedX: 0,
      nestedY: 0,
      paths,
      transform3D: {
        position: [0, t + dH / 2, zPos],
        rotation: [0, isFront ? 0 : Math.PI, 0],
        explodeVector: [0, 0, isFront ? 64 : 18],
        lidAnimation: { kind: 'sliding', openSlideVec: dSlideVec },
      },
    });
  };

  const makeDrawerSide = (side: 'left' | 'right'): CadPanel => {
    const isLeft = side === 'left';
    const localSTabs = dSideTabs.map((iv) => ({
      start: r3(iv.start - (dPad + t)),
      end: r3(iv.end - (dPad + t)),
    }));
    const xPos = isLeft ? -(dW / 2 - dPad - t / 2) : dW / 2 - dPad - t / 2;
    return normalizePanelGeometry({
      id: `drawer-box-${side}`,
      label: isLeft ? 'Lateral Esq. Gaveta' : 'Lateral Dir. Gaveta',
      widthMm: dInnerLen + 2 * t,
      heightMm: dH + t,
      nestedX: 0,
      nestedY: 0,
      paths: [
        {
          id: `drawer-box-${side}-outer`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: false,
          points: buildTabbedRectOutline(0, 0, dInnerLen, dH, t, kerfAdj, {
            left: dVertTabs,
            right: dVertTabs,
            bottom: localSTabs,
          }),
        },
      ],
      transform3D: {
        position: [xPos, t + dH / 2, D / 2 - dD / 2],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [isLeft ? -24 : 24, 0, 40],
        lidAnimation: { kind: 'sliding', openSlideVec: dSlideVec },
      },
    });
  };

  return [
    makeShellHoriz('bottom'),
    makeShellHoriz('top'),
    normalizePanelGeometry({
      id: 'drawer-shell-back',
      label: 'Traseira Externa (Gabinete)',
      widthMm: W,
      heightMm: H + 2 * t,
      nestedX: 0,
      nestedY: 0,
      paths: shellBackPaths,
      transform3D: {
        position: [0, H / 2, -(D / 2 - shellPad - t / 2)],
        rotation: [0, Math.PI, 0],
        explodeVector: [0, 0, -34],
      },
    }),
    makeShellSide('left'),
    makeShellSide('right'),
    normalizePanelGeometry({
      id: 'drawer-box-bottom',
      label: 'Fundo da Gaveta',
      widthMm: dW,
      heightMm: dD,
      nestedX: 0,
      nestedY: 0,
      paths: dBottomPaths,
      transform3D: {
        position: [0, t + t / 2, D / 2 - dD / 2],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -10, 40],
        lidAnimation: { kind: 'sliding', openSlideVec: dSlideVec },
      },
    }),
    makeDrawerEndWall('front'),
    makeDrawerEndWall('back'),
    makeDrawerSide('left'),
    makeDrawerSide('right'),
  ];
}

// ─── Unified Entry Point ──────────────────────────────────────────────────────

export function generateParametricModelPanels(
  spec: ParametricModelSpec,
  material: MaterialPreset,
  machine: MachineProfile,
  sheetConfig: SheetConfig = DEFAULT_SHEET_CONFIG
): CadPanel[] {
  let panels: CadPanel[];
  if (isExtendedModelId(spec.modelId)) {
    panels = generateExtendedModelPanels(spec, material);
  } else {
    switch (spec.modelId) {
      case 'phone-stand':
        panels = buildPhoneStandPanels(spec, material);
        break;
      case 'headphone-stand':
        panels = buildHeadphoneStandPanels(spec, material);
        break;
      case 'desk-organizer':
        panels = buildDeskOrganizerPanels(spec, material);
        break;
      case 'table-lamp':
        panels = buildTableLampPanels(spec, material);
        break;
      case 'key-holder':
        panels = buildKeyHolderPanels(spec, material);
        break;
      case 'coffee-dispenser':
        panels = buildCoffeeDispenserPanels(spec, material);
        break;
      case 'wine-bottle-carrier':
        panels = buildWineBottleCarrierPanels(spec, material);
        break;
      case 'laptop-stand':
        panels = buildLaptopStandPanels(spec, material);
        break;
      case 'coaster-set':
        panels = buildCoasterSetPanels(spec, material);
        break;
      case 'photo-frame':
        panels = buildPhotoFramePanels(spec, material);
        break;
      case 'drawer-organizer':
        panels = buildDrawerOrganizerPanels(spec, material);
        break;
    }
  }

  const effW = Math.min(sheetConfig.widthMm, machine.bedWidthMm);
  const effH = Math.min(sheetConfig.heightMm, machine.bedHeightMm);
  return packPanelsIntoSheets(panels, {
    ...sheetConfig,
    widthMm: effW,
    heightMm: effH,
    spacingMm: Math.max(sheetConfig.spacingMm, spec.partSpacingMm || 5),
  });
}
