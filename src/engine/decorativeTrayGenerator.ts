import {
  CadPanel,
  DecorativeTrayOrnament,
  DecorativeTraySpec,
  MachineProfile,
  MaterialPreset,
  Point2D,
  SheetConfig,
  VectorPath,
} from '../types/cad';
import { ensureFontFamilyLoaded } from '../data/laserFonts';
import {
  computeSafeSlotWidthMm,
  computeSafeTabKerfExpandMm,
  getClearanceOffset,
} from './boxGenerator';
import { DEFAULT_SHEET_CONFIG, packPanelsIntoSheets } from './sheetEngine';

export interface DecorativeTrayTextPreset {
  id: string;
  label: string;
  frontText: string;
  ornament: DecorativeTrayOrnament;
  fontFamily: string;
  fontWeight: number;
  strokeBoostMm: number;
}

export interface DecorativeTraySizePreset {
  id: string;
  label: string;
  subtitle: string;
  widthMm: number;
  depthMm: number;
  sideHeightMm: number;
  frontTextExtraHeightMm: number;
  bottomRailHeightMm: number;
}

export interface DecorativeTrayFontOption {
  family: string;
  label: string;
  weight: number;
  recommendedStrokeMm: number;
}

export const DECORATIVE_TRAY_FONTS: DecorativeTrayFontOption[] = [
  { family: 'Lobster', label: 'Lobster (Cursiva Robusta)', weight: 400, recommendedStrokeMm: 0.7 },
  { family: 'Pacifico', label: 'Pacifico (Cursiva Ligada)', weight: 400, recommendedStrokeMm: 0.75 },
  { family: 'Dancing Script', label: 'Dancing Script (Manuscrita)', weight: 700, recommendedStrokeMm: 0.95 },
  { family: 'Kaushan Script', label: 'Kaushan Script (Pincelada)', weight: 400, recommendedStrokeMm: 0.85 },
  { family: 'Titan One', label: 'Titan One (Arredondada Forte)', weight: 400, recommendedStrokeMm: 0.55 },
  { family: 'Righteous', label: 'Righteous (Moderna Suave)', weight: 400, recommendedStrokeMm: 0.65 },
  { family: 'Archivo Black', label: 'Archivo Black (Bloco Maciça)', weight: 400, recommendedStrokeMm: 0.5 },
  { family: 'Playfair Display', label: 'Playfair Display (Clássica)', weight: 700, recommendedStrokeMm: 0.9 },
  { family: 'Montserrat', label: 'Montserrat (Geométrica)', weight: 900, recommendedStrokeMm: 0.55 },
  { family: 'Great Vibes', label: 'Great Vibes (Caligrafia Luxo)', weight: 400, recommendedStrokeMm: 1.15 },
];

export const DECORATIVE_TRAY_ORNAMENT_OPTIONS: Array<{
  id: DecorativeTrayOrnament;
  label: string;
  shortLabel: string;
}> = [
  { id: 'balloons-hearts', label: 'Balões & Corações (Festa)', shortLabel: 'Balões' },
  { id: 'hearts', label: 'Corações Duplos (Amor)', shortLabel: 'Corações' },
  { id: 'christmas', label: 'Pinheiro & Estrela (Natal)', shortLabel: 'Natal' },
  { id: 'stars', label: 'Estrelas Festivas', shortLabel: 'Estrelas' },
  { id: 'flowers', label: 'Flores & Folhas', shortLabel: 'Flores' },
  { id: 'none', label: 'Sem Ornamento (Só Texto)', shortLabel: 'Nenhum' },
];

export const DECORATIVE_TRAY_TEXT_PRESETS: DecorativeTrayTextPreset[] = [
  {
    id: 'aniversario',
    label: 'Feliz Aniversário',
    frontText: 'Feliz Aniversário',
    ornament: 'balloons-hearts',
    fontFamily: 'Lobster',
    fontWeight: 400,
    strokeBoostMm: 0.35,
  },
  {
    id: 'te-amo',
    label: 'Te Amo',
    frontText: 'Te Amo',
    ornament: 'hearts',
    fontFamily: 'Pacifico',
    fontWeight: 400,
    strokeBoostMm: 0.45,
  },
  {
    id: 'feliz-natal',
    label: 'Feliz Natal',
    frontText: 'Feliz Natal',
    ornament: 'christmas',
    fontFamily: 'Lobster',
    fontWeight: 400,
    strokeBoostMm: 0.4,
  },
  {
    id: 'dia-das-maes',
    label: 'Dia das Mães',
    frontText: 'Dia das Mães',
    ornament: 'flowers',
    fontFamily: 'Pacifico',
    fontWeight: 400,
    strokeBoostMm: 0.45,
  },
  {
    id: 'amor-e-cafe',
    label: 'Amor & Café',
    frontText: 'Amor & Café',
    ornament: 'hearts',
    fontFamily: 'Lobster',
    fontWeight: 400,
    strokeBoostMm: 0.4,
  },
  {
    id: 'gratidao',
    label: 'Gratidão',
    frontText: 'Gratidão',
    ornament: 'stars',
    fontFamily: 'Pacifico',
    fontWeight: 400,
    strokeBoostMm: 0.45,
  },
  {
    id: 'bom-dia',
    label: 'Bom Dia',
    frontText: 'Bom Dia',
    ornament: 'flowers',
    fontFamily: 'Titan One',
    fontWeight: 400,
    strokeBoostMm: 0.3,
  },
  {
    id: 'boas-festas',
    label: 'Boas Festas',
    frontText: 'Boas Festas',
    ornament: 'christmas',
    fontFamily: 'Righteous',
    fontWeight: 400,
    strokeBoostMm: 0.35,
  },
  {
    id: 'feliz-pascoa',
    label: 'Feliz Páscoa',
    frontText: 'Feliz Páscoa',
    ornament: 'flowers',
    fontFamily: 'Lobster',
    fontWeight: 400,
    strokeBoostMm: 0.4,
  },
];

export const DECORATIVE_TRAY_SIZE_PRESETS: DecorativeTraySizePreset[] = [
  {
    id: 'mini',
    label: 'Mini',
    subtitle: '160×110×48',
    widthMm: 160,
    depthMm: 110,
    sideHeightMm: 48,
    frontTextExtraHeightMm: 12,
    bottomRailHeightMm: 13,
  },
  {
    id: 'padrao',
    label: 'Padrão Café',
    subtitle: '240×150×60',
    widthMm: 240,
    depthMm: 150,
    sideHeightMm: 60,
    frontTextExtraHeightMm: 16,
    bottomRailHeightMm: 15,
  },
  {
    id: 'media',
    label: 'Média',
    subtitle: '300×185×68',
    widthMm: 300,
    depthMm: 185,
    sideHeightMm: 68,
    frontTextExtraHeightMm: 18,
    bottomRailHeightMm: 16,
  },
  {
    id: 'grande',
    label: 'Cesta Grande',
    subtitle: '360×220×78',
    widthMm: 360,
    depthMm: 220,
    sideHeightMm: 78,
    frontTextExtraHeightMm: 20,
    bottomRailHeightMm: 18,
  },
  {
    id: 'quadrada',
    label: 'Quadrada 1:1',
    subtitle: '210×210×62',
    widthMm: 210,
    depthMm: 210,
    sideHeightMm: 62,
    frontTextExtraHeightMm: 16,
    bottomRailHeightMm: 15,
  },
  {
    id: 'longa',
    label: 'Longa Baixa',
    subtitle: '320×130×46',
    widthMm: 320,
    depthMm: 130,
    sideHeightMm: 46,
    frontTextExtraHeightMm: 14,
    bottomRailHeightMm: 13,
  },
];

export const DEFAULT_DECORATIVE_TRAY_SPEC: DecorativeTraySpec = {
  name: 'Bandeja Feliz Aniversário 240×150×60mm',
  frontText: 'Feliz Aniversário',
  fontFamily: 'Lobster',
  fontWeight: 400,
  italic: false,
  ornament: 'balloons-hearts',
  widthMm: 240,
  depthMm: 150,
  sideHeightMm: 60,
  frontTextExtraHeightMm: 16,
  bottomRailHeightMm: 15,
  strokeBoostMm: 0.35,
  includeSideHandles: true,
  handleWidthPct: 0.42,
  fitMode: 'glue',
  kerfCompensation: true,
  partSpacingMm: 5,
};

export function buildDecorativeTrayProjectName(spec: DecorativeTraySpec): string {
  const cleanText = (spec.frontText || 'Personalizada').trim().slice(0, 26) || 'Personalizada';
  return `Bandeja ${cleanText} ${Math.round(spec.widthMm)}×${Math.round(spec.depthMm)}×${Math.round(spec.sideHeightMm)}mm`;
}

// ─── Geometry helpers ────────────────────────────────────────────────────────

interface Interval1D {
  start: number;
  end: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Normalizes any closed polygon ring for laser cutting:
 * 1) Removes consecutive duplicate or micro-segments (< minSegMm) that stall GRBL
 * 2) Explicitly repeats the first vertex at the end (gap === 0.000 mm)
 */
function ensureClosedCleanRing(pts: Point2D[], minSegMm = 0.22): Point2D[] {
  if (pts.length < 3) return pts;
  const cleaned: Point2D[] = [];
  for (const raw of pts) {
    const pt = { x: Number(raw.x.toFixed(3)), y: Number(raw.y.toFixed(3)) };
    if (cleaned.length === 0) {
      cleaned.push(pt);
    } else {
      const prev = cleaned[cleaned.length - 1];
      if (Math.hypot(pt.x - prev.x, pt.y - prev.y) >= minSegMm) {
        cleaned.push(pt);
      }
    }
  }
  while (
    cleaned.length > 3 &&
    Math.hypot(
      cleaned[cleaned.length - 1].x - cleaned[0].x,
      cleaned[cleaned.length - 1].y - cleaned[0].y
    ) < minSegMm
  ) {
    cleaned.pop();
  }
  if (cleaned.length < 3) {
    const fallback = pts.map((p) => ({ x: Number(p.x.toFixed(3)), y: Number(p.y.toFixed(3)) }));
    const f0 = fallback[0];
    const fl = fallback[fallback.length - 1];
    if (Math.hypot(f0.x - fl.x, f0.y - fl.y) > 0.002) {
      fallback.push({ x: f0.x, y: f0.y });
    }
    return fallback;
  }
  // Explicitly close the loop back to vertex 0 (required by GRBL G-Code & Validator)
  cleaned.push({ x: cleaned[0].x, y: cleaned[0].y });
  return cleaned;
}

function makeRectHole(id: string, x: number, y: number, w: number, h: number): VectorPath {
  return {
    id,
    layerId: 'layer-cut',
    role: 'cut',
    closed: true,
    isHole: true,
    source: 'geometry',
    points: ensureClosedCleanRing(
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

function makeRoundedRectHole(
  id: string,
  cx: number,
  cy: number,
  w: number,
  h: number,
  radius: number
): VectorPath {
  const r = Math.min(radius, w / 2 - 0.2, h / 2 - 0.2);
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const x1 = cx + w / 2;
  const y1 = cy + h / 2;
  const segs = 6;
  const pts: Point2D[] = [];

  const corners: Array<{ ax: number; ay: number; a0: number; a1: number }> = [
    { ax: x1 - r, ay: y0 + r, a0: -Math.PI / 2, a1: 0 },
    { ax: x1 - r, ay: y1 - r, a0: 0, a1: Math.PI / 2 },
    { ax: x0 + r, ay: y1 - r, a0: Math.PI / 2, a1: Math.PI },
    { ax: x0 + r, ay: y0 + r, a0: Math.PI, a1: (3 * Math.PI) / 2 },
  ];

  for (const c of corners) {
    for (let i = 0; i <= segs; i++) {
      const ang = c.a0 + ((c.a1 - c.a0) * i) / segs;
      pts.push({
        x: c.ax + Math.cos(ang) * r,
        y: c.ay + Math.sin(ang) * r,
      });
    }
  }

  return {
    id,
    layerId: 'layer-cut',
    role: 'cut',
    closed: true,
    isHole: true,
    source: 'geometry',
    label: 'Alça Lateral',
    points: ensureClosedCleanRing(pts, 0.22),
  };
}

/**
 * Generates symmetrically spaced tab intervals inside [rangeStart, rangeEnd] with clean corner margins.
 */
function computeSymmetricTabIntervals(
  rangeStart: number,
  rangeEnd: number,
  count: number,
  tabWidthMm: number
): Interval1D[] {
  const span = rangeEnd - rangeStart;
  if (span <= 8 || count <= 0) return [];
  const maxAllowedTab = (span / count) * 0.56;
  const tw = Math.max(8, Math.min(tabWidthMm, maxAllowedTab));
  const out: Interval1D[] = [];

  if (count === 1) {
    const mid = (rangeStart + rangeEnd) / 2;
    out.push({ start: mid - tw / 2, end: mid + tw / 2 });
    return out;
  }

  const usable = span - tw;
  const margin = Math.min(usable * 0.14, Math.max(8, tw * 0.45));
  const firstCenter = rangeStart + margin + tw / 2;
  const lastCenter = rangeEnd - margin - tw / 2;
  const step = count > 1 ? (lastCenter - firstCenter) / (count - 1) : 0;

  for (let i = 0; i < count; i++) {
    const c = firstCenter + i * step;
    out.push({ start: c - tw / 2, end: c + tw / 2 });
  }
  return out;
}

/**
 * Builds a closed clockwise outline for a rectangular core [xMin..xMax] x [yMin..yMax]
 * with optional protruding rectangular tabs of depth `tabDepth` along each of the 4 edges.
 * Intervals on top/bottom are in X coordinates; intervals on left/right are in Y coordinates.
 */
function buildTabbedRectOutline(
  xMin: number,
  yMin: number,
  xMax: number,
  yMax: number,
  tabDepth: number,
  kerfAdj: number,
  edges: {
    top?: Interval1D[];
    right?: Interval1D[];
    bottom?: Interval1D[];
    left?: Interval1D[];
  }
): Point2D[] {
  const halfK = kerfAdj * 0.5;
  const pts: Point2D[] = [{ x: xMin, y: yMin }];

  // Top edge (left -> right), outward normal (0, -1)
  const topTabs = [...(edges.top ?? [])].sort((a, b) => a.start - b.start);
  for (const tab of topTabs) {
    const s = Math.max(xMin + 0.5, tab.start - halfK);
    const e = Math.min(xMax - 0.5, tab.end + halfK);
    if (e - s < 2) continue;
    pts.push({ x: s, y: yMin });
    pts.push({ x: s, y: yMin - tabDepth });
    pts.push({ x: e, y: yMin - tabDepth });
    pts.push({ x: e, y: yMin });
  }
  pts.push({ x: xMax, y: yMin });

  // Right edge (top -> bottom), outward normal (+1, 0)
  const rightTabs = [...(edges.right ?? [])].sort((a, b) => a.start - b.start);
  for (const tab of rightTabs) {
    const s = Math.max(yMin + 0.5, tab.start - halfK);
    const e = Math.min(yMax - 0.5, tab.end + halfK);
    if (e - s < 2) continue;
    pts.push({ x: xMax, y: s });
    pts.push({ x: xMax + tabDepth, y: s });
    pts.push({ x: xMax + tabDepth, y: e });
    pts.push({ x: xMax, y: e });
  }
  pts.push({ x: xMax, y: yMax });

  // Bottom edge (right -> left), outward normal (0, +1)
  const bottomTabs = [...(edges.bottom ?? [])].sort((a, b) => b.end - a.end);
  for (const tab of bottomTabs) {
    const e = Math.min(xMax - 0.5, tab.end + halfK);
    const s = Math.max(xMin + 0.5, tab.start - halfK);
    if (e - s < 2) continue;
    pts.push({ x: e, y: yMax });
    pts.push({ x: e, y: yMax + tabDepth });
    pts.push({ x: s, y: yMax + tabDepth });
    pts.push({ x: s, y: yMax });
  }
  pts.push({ x: xMin, y: yMax });

  // Left edge (bottom -> top), outward normal (-1, 0)
  const leftTabs = [...(edges.left ?? [])].sort((a, b) => b.end - a.end);
  for (const tab of leftTabs) {
    const e = Math.min(yMax - 0.5, tab.end + halfK);
    const s = Math.max(yMin + 0.5, tab.start - halfK);
    if (e - s < 2) continue;
    pts.push({ x: xMin, y: e });
    pts.push({ x: xMin - tabDepth, y: e });
    pts.push({ x: xMin - tabDepth, y: s });
    pts.push({ x: xMin, y: s });
  }

  return ensureClosedCleanRing(pts, 0.05);
}

// ─── Decorative Ornaments Canvas Drawing (mm coords via ctx.scale) ───────────

function drawHeartPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const s = size;
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.42);
  ctx.bezierCurveTo(cx - s * 0.62, cy + s * 0.04, cx - s * 0.64, cy - s * 0.44, cx - s * 0.28, cy - s * 0.46);
  ctx.bezierCurveTo(cx - s * 0.08, cy - s * 0.47, cx, cy - s * 0.28, cx, cy - s * 0.16);
  ctx.bezierCurveTo(cx, cy - s * 0.28, cx + s * 0.08, cy - s * 0.47, cx + s * 0.28, cy - s * 0.46);
  ctx.bezierCurveTo(cx + s * 0.64, cy - s * 0.44, cx + s * 0.62, cy + s * 0.04, cx, cy + s * 0.42);
  ctx.closePath();
}

function drawStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points = 5
) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = -Math.PI / 2 + (i * Math.PI) / points;
    const px = cx + Math.cos(ang) * r;
    const py = cy + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * Draws symmetrical flanking ornaments on either the left (`side = -1`) or right (`side = +1`)
 * side of the front panel, cleanly welded into both the corner stile and the bottom rail.
 */
function drawFlankingOrnament(
  ctx: CanvasRenderingContext2D,
  ornament: DecorativeTrayOrnament,
  side: -1 | 1,
  panelW: number,
  frontH: number,
  sideH: number,
  railH: number,
  stileW: number,
  ornamentSpanMm: number
) {
  if (ornament === 'none' || ornamentSpanMm <= 4) return;

  const railTopY = frontH - railH;
  const sideTopY = frontH - sideH;
  const availH = Math.max(22, railTopY - 2);
  const cxBase = side === -1 ? stileW + ornamentSpanMm * 0.48 : panelW - stileW - ornamentSpanMm * 0.48;

  ctx.save();
  if (side === 1) {
    // Mirror horizontally around cxBase for exact left/right symmetry
    ctx.translate(cxBase, 0);
    ctx.scale(-1, 1);
    ctx.translate(-cxBase, 0);
  }

  // From here on, draw as LEFT side (stile is to the LEFT at x <= stileW, text is to the RIGHT)
  const leftAnchorX = stileW - 1.5;
  const cx = cxBase;
  const centerY = Math.max(availH * 0.44, sideTopY + availH * 0.16);
  const scaleSize = Math.min(ornamentSpanMm * 0.94, availH * 0.72);

  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (ornament === 'balloons-hearts') {
    // Sculptural overlapping double heart-balloons directly fused into the corner stile & bottom rail
    // (clean commercial silhouette matching the reference tray — zero boxy ladder windows!)
    const bigSize = Math.min(ornamentSpanMm * 1.15, availH * 0.78);
    const bigX = stileW + bigSize * 0.34;
    const bigY = Math.max(bigSize * 0.52 + 1.5, railTopY - bigSize * 0.58);

    const smSize = bigSize * 0.68;
    const smX = bigX + bigSize * 0.36;
    const smY = Math.min(railTopY - smSize * 0.36, bigY + bigSize * 0.22);

    // Sleek solid tapered base connecting the heart tips smoothly down into the bottom rail
    ctx.beginPath();
    ctx.moveTo(stileW - 1.5, bigY - bigSize * 0.12);
    ctx.lineTo(bigX, bigY + bigSize * 0.26);
    ctx.lineTo(smX + smSize * 0.14, smY + smSize * 0.28);
    ctx.quadraticCurveTo(bigX + bigSize * 0.28, railTopY - 2, bigX + bigSize * 0.14, railTopY + 3.5);
    ctx.lineTo(stileW - 1.5, railTopY + 3.5);
    ctx.closePath();
    ctx.fill();

    // Companion inner heart-balloon
    ctx.save();
    ctx.translate(smX, smY);
    ctx.rotate(0.24);
    drawHeartPath(ctx, 0, 0, smSize);
    ctx.fill();
    ctx.restore();

    // Foreground big tilted heart-balloon
    ctx.save();
    ctx.translate(bigX, bigY);
    ctx.rotate(-0.14);
    drawHeartPath(ctx, 0, 0, bigSize);
    ctx.fill();
    ctx.restore();

    // Clean inner crescent highlight cutout (only when heart is large enough for >= 2.4mm MDF wall)
    if (bigSize >= 21) {
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.translate(bigX + bigSize * 0.14, bigY - bigSize * 0.08);
      ctx.rotate(-0.18);
      ctx.beginPath();
      ctx.ellipse(0, 0, bigSize * 0.11, bigSize * 0.17, 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (ornament === 'hearts') {
    const bigX = cx;
    const bigY = Math.max(scaleSize * 0.56 + 1.5, centerY);
    const bigSize = scaleSize * 0.96;

    // Weld to stile and bottom rail
    ctx.lineWidth = Math.max(3.2, scaleSize * 0.13);
    ctx.beginPath();
    ctx.moveTo(leftAnchorX, bigY);
    ctx.lineTo(bigX, bigY);
    ctx.stroke();

    ctx.lineWidth = Math.max(3.6, scaleSize * 0.15);
    ctx.beginPath();
    ctx.moveTo(bigX, bigY + bigSize * 0.25);
    ctx.lineTo(bigX, railTopY + 3.5);
    ctx.stroke();

    // Main outer heart
    ctx.save();
    ctx.translate(bigX, bigY);
    ctx.rotate(-0.12);
    drawHeartPath(ctx, 0, 0, bigSize);
    ctx.fill();
    // Clean inner heart cutout for hollow decorative frame look
    if (bigSize >= 17) {
      ctx.fillStyle = '#ffffff';
      drawHeartPath(ctx, 0, 0, bigSize * 0.44);
      ctx.fill();
    }
    ctx.restore();

    // Companion mini heart resting on rail
    const miniSize = bigSize * 0.42;
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.translate(bigX + bigSize * 0.34, railTopY - miniSize * 0.28);
    ctx.rotate(0.2);
    drawHeartPath(ctx, 0, 0, miniSize);
    ctx.fill();
    ctx.restore();
  } else if (ornament === 'christmas') {
    // Festive layered Christmas pine tree + top star + solid trunk into bottom rail
    const treeTopY = Math.max(5.5, sideTopY - 4);
    const treeBaseY = railTopY - 4;
    const treeH = Math.max(18, treeBaseY - treeTopY);
    const treeW = Math.min(ornamentSpanMm * 0.86, treeH * 0.88);
    const tx = cx + 0.5;

    // Solid trunk fused into bottom rail
    const trunkW = Math.max(4.4, treeW * 0.24);
    ctx.fillRect(tx - trunkW / 2, treeBaseY - 2, trunkW, railTopY - treeBaseY + 6);

    // Bridge left lowest branch to corner stile
    ctx.lineWidth = Math.max(3.0, treeW * 0.12);
    ctx.beginPath();
    ctx.moveTo(leftAnchorX, treeBaseY - treeH * 0.18);
    ctx.lineTo(tx, treeBaseY - treeH * 0.18);
    ctx.stroke();

    // 3 overlapping pine tiers
    const tiers = [
      { yTop: treeTopY + treeH * 0.08, yBot: treeTopY + treeH * 0.46, halfW: treeW * 0.3 },
      { yTop: treeTopY + treeH * 0.28, yBot: treeTopY + treeH * 0.72, halfW: treeW * 0.42 },
      { yTop: treeTopY + treeH * 0.52, yBot: treeBaseY, halfW: treeW * 0.52 },
    ];
    for (const tier of tiers) {
      ctx.beginPath();
      ctx.moveTo(tx, tier.yTop);
      ctx.lineTo(tx + tier.halfW, tier.yBot);
      ctx.lineTo(tx - tier.halfW, tier.yBot);
      ctx.closePath();
      ctx.fill();
    }

    // Star on top of the tree (welded into apex)
    const starR = Math.max(3.6, treeW * 0.18);
    drawStarPath(ctx, tx, treeTopY + starR * 0.35, starR, starR * 0.45, 5);
    ctx.fill();

    // Small festive bauble cutouts inside tree
    if (treeW >= 18) {
      ctx.fillStyle = '#ffffff';
      const br = Math.max(1.3, treeW * 0.07);
      ctx.beginPath();
      ctx.arc(tx - treeW * 0.11, treeTopY + treeH * 0.62, br, 0, Math.PI * 2);
      ctx.arc(tx + treeW * 0.12, treeTopY + treeH * 0.78, br, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (ornament === 'stars') {
    const bigR = scaleSize * 0.48;
    const bigX = cx;
    const bigY = Math.max(bigR + 2, centerY - 1);

    // Stem & stile bridge
    ctx.lineWidth = Math.max(3.0, scaleSize * 0.12);
    ctx.beginPath();
    ctx.moveTo(leftAnchorX, bigY);
    ctx.lineTo(bigX, bigY);
    ctx.moveTo(bigX, bigY + bigR * 0.4);
    ctx.lineTo(bigX, railTopY + 3.5);
    ctx.stroke();

    drawStarPath(ctx, bigX, bigY, bigR, bigR * 0.46, 5);
    ctx.fill();

    if (bigR >= 9.5) {
      ctx.fillStyle = '#ffffff';
      drawStarPath(ctx, bigX, bigY, bigR * 0.4, bigR * 0.2, 5);
      ctx.fill();
    }

    // Secondary smaller star on rail
    ctx.fillStyle = '#000000';
    const smR = bigR * 0.44;
    drawStarPath(ctx, bigX + bigR * 0.56, railTopY - smR * 0.55, smR, smR * 0.48, 5);
    ctx.fill();
  } else if (ornament === 'flowers') {
    const flowerR = scaleSize * 0.46;
    const fx = cx;
    const fy = Math.max(flowerR + 2, centerY - 1);

    // Stem + leaf welded to rail & stile
    ctx.lineWidth = Math.max(3.0, scaleSize * 0.12);
    ctx.beginPath();
    ctx.moveTo(leftAnchorX, fy + 1);
    ctx.lineTo(fx, fy + 1);
    ctx.moveTo(fx, fy + flowerR * 0.35);
    ctx.quadraticCurveTo(fx - 2.2, (fy + railTopY) * 0.62, fx, railTopY + 3.5);
    ctx.stroke();

    // Small leaf along stem
    ctx.save();
    ctx.translate(fx + flowerR * 0.36, (fy + railTopY) * 0.66);
    ctx.rotate(-0.45);
    ctx.beginPath();
    ctx.ellipse(0, 0, flowerR * 0.36, flowerR * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 5 round petals
    const petalCount = 5;
    const petalOrbit = flowerR * 0.5;
    const petalR = flowerR * 0.42;
    for (let i = 0; i < petalCount; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI * 2) / petalCount;
      ctx.beginPath();
      ctx.arc(fx + Math.cos(ang) * petalOrbit, fy + Math.sin(ang) * petalOrbit, petalR, 0, Math.PI * 2);
      ctx.fill();
    }
    // Center core + hollow cutout
    ctx.beginPath();
    ctx.arc(fx, fy, flowerR * 0.36, 0, Math.PI * 2);
    ctx.fill();
    if (flowerR >= 9) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(fx, fy, flowerR * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

// ─── High-Resolution Anti-Floating-Island Bridge + Marching Squares Tracer ───

/**
 * Ensures 100% of solid black pixels belong to ONE single connected component anchored to the bottom rail.
 * Any disconnected dot (`i`, `j`), accent (`á`, `é`, `í`, `ó`, `ú`, `ã`, `õ`), or floating glyph is
 * automatically bridged vertically downward into the letter/rail below with a crisp solid MDF stem.
 */
function bridgeFloatingIslandsInMask(
  solid: Uint8Array,
  cw: number,
  ch: number,
  railSeedY: number,
  bridgeHalfPx: number
) {
  const total = cw * ch;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);

  const bfsMark = (seeds: number[]) => {
    let head = 0;
    let tail = 0;
    for (const s of seeds) {
      if (solid[s] && !visited[s]) {
        visited[s] = 1;
        queue[tail++] = s;
      }
    }
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % cw;
      const y = (idx - x) / cw;
      if (x > 0 && solid[idx - 1] && !visited[idx - 1]) {
        visited[idx - 1] = 1;
        queue[tail++] = idx - 1;
      }
      if (x + 1 < cw && solid[idx + 1] && !visited[idx + 1]) {
        visited[idx + 1] = 1;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && solid[idx - cw] && !visited[idx - cw]) {
        visited[idx - cw] = 1;
        queue[tail++] = idx - cw;
      }
      if (y + 1 < ch && solid[idx + cw] && !visited[idx + cw]) {
        visited[idx + cw] = 1;
        queue[tail++] = idx + cw;
      }
    }
  };

  // Seed main structural component from bottom rail row
  const seedRow = clamp(Math.round(railSeedY), 1, ch - 2);
  const railSeeds: number[] = [];
  for (let x = 0; x < cw; x++) {
    const idx = seedRow * cw + x;
    if (solid[idx]) railSeeds.push(idx);
  }
  bfsMark(railSeeds);

  // Scan bottom-to-top so stacked accents bridge smoothly down through each other into the main body
  const compChecked = new Uint8Array(total);
  for (let y = ch - 2; y >= 1; y--) {
    for (let x = 1; x < cw - 1; x++) {
      const startIdx = y * cw + x;
      if (!solid[startIdx] || visited[startIdx] || compChecked[startIdx]) continue;

      // Flood-fill this disconnected island to find its bounding box & bottom-most center
      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      compChecked[startIdx] = 1;
      let sumX = 0;
      let count = 0;
      let maxY = y;
      let minX = x;
      let maxX = x;

      while (head < tail) {
        const idx = queue[head++];
        const px = idx % cw;
        const py = (idx - px) / cw;
        sumX += px;
        count++;
        if (py > maxY) maxY = py;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;

        const neighbors = [idx - 1, idx + 1, idx - cw, idx + cw];
        for (const n of neighbors) {
          if (n >= 0 && n < total && solid[n] && !visited[n] && !compChecked[n]) {
            compChecked[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      if (count < 3) {
        // Noise speck: remove
        for (let k = 0; k < tail; k++) solid[queue[k]] = 0;
        continue;
      }

      const cx = Math.round(sumX / count);
      // Search downward from (cx, maxY) for the closest visited main-body pixel
      let targetY = seedRow;
      let bestX = cx;
      let found = false;
      for (let sy = maxY + 1; sy <= seedRow; sy++) {
        // Check direct column first, then slight horizontal search window within the island width
        const searchRadius = Math.min(Math.max(4, Math.ceil((maxX - minX) * 0.5)), 22);
        for (let dx = 0; dx <= searchRadius; dx++) {
          const c1 = cx + dx;
          if (c1 < cw - 1 && visited[sy * cw + c1]) {
            targetY = sy;
            bestX = c1;
            found = true;
            break;
          }
          if (dx > 0) {
            const c2 = cx - dx;
            if (c2 > 0 && visited[sy * cw + c2]) {
              targetY = sy;
              bestX = c2;
              found = true;
              break;
            }
          }
        }
        if (found) break;
      }

      // Draw solid slanted/vertical MDF bridge from (cx, maxY - 1) to (bestX, targetY + 1)
      const steps = Math.max(1, targetY - maxY + 2);
      const newBridgeSeeds: number[] = [];
      for (let s = 0; s <= steps; s++) {
        const tFrac = s / steps;
        const bx = Math.round(cx + (bestX - cx) * tFrac);
        const by = Math.round(maxY - 1 + (targetY + 1 - (maxY - 1)) * tFrac);
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -bridgeHalfPx; ox <= bridgeHalfPx; ox++) {
            const nx = bx + ox;
            const ny = by + oy;
            if (nx >= 1 && nx < cw - 1 && ny >= 1 && ny < ch - 1) {
              const nIdx = ny * cw + nx;
              solid[nIdx] = 1;
              newBridgeSeeds.push(nIdx);
            }
          }
        }
      }

      // Absorb bridge + island into mainComponent
      bfsMark(newBridgeSeeds);
    }
  }
}

function perpDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function simplifyClosedPolygonDP(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 4) return pts;

  const rdp = (arr: Point2D[], start: number, end: number, out: Point2D[]) => {
    let maxDist = -1;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpDistance(arr[i], arr[start], arr[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (maxDist > epsilon && index !== -1) {
      rdp(arr, start, index, out);
      out.push(arr[index]);
      rdp(arr, index, end, out);
    }
  };

  // Split closed ring at two farthest points for symmetric simplification
  let farIdx = Math.floor(pts.length / 2);
  let maxD2 = -1;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[0].x;
    const dy = pts[i].y - pts[0].y;
    const d2 = dx * dx + dy * dy;
    if (d2 > maxD2) {
      maxD2 = d2;
      farIdx = i;
    }
  }

  const out: Point2D[] = [pts[0]];
  rdp(pts, 0, farIdx, out);
  out.push(pts[farIdx]);
  const secondHalf = [...pts.slice(farIdx), pts[0]];
  rdp(secondHalf, 0, secondHalf.length - 1, out);

  return out;
}

function polygonSignedArea(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/**
 * High-resolution binary Marching Squares contour extractor.
 * Converts a solid binary mask into clean closed mm-coordinate contours.
 */
function traceBinaryMaskContoursMm(
  solid: Uint8Array,
  cw: number,
  ch: number,
  padPx: number,
  pxPerMm: number,
  simplifyEpsilonMm: number
): Point2D[][] {
  // Represent edge midpoints in doubled integer grid coordinates (2*x, 2*y) for exact hash chaining!
  type EdgeSeg = [number, number, number, number];
  const segments: EdgeSeg[] = [];

  for (let y = 0; y < ch - 1; y++) {
    const row0 = y * cw;
    const row1 = (y + 1) * cw;
    for (let x = 0; x < cw - 1; x++) {
      const tl = solid[row0 + x];
      const tr = solid[row0 + x + 1];
      const br = solid[row1 + x + 1];
      const bl = solid[row1 + x];
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (code === 0 || code === 15) continue;

      // Edge midpoint coordinates in doubled pixel grid
      const topX = 2 * x + 1;
      const topY = 2 * y;
      const rightX = 2 * x + 2;
      const rightY = 2 * y + 1;
      const botX = 2 * x + 1;
      const botY = 2 * y + 2;
      const leftX = 2 * x;
      const leftY = 2 * y + 1;

      switch (code) {
        case 1:
          segments.push([leftX, leftY, botX, botY]);
          break;
        case 2:
          segments.push([botX, botY, rightX, rightY]);
          break;
        case 3:
          segments.push([leftX, leftY, rightX, rightY]);
          break;
        case 4:
          segments.push([rightX, rightY, topX, topY]);
          break;
        case 5:
          segments.push([leftX, leftY, topX, topY]);
          segments.push([rightX, rightY, botX, botY]);
          break;
        case 6:
          segments.push([botX, botY, topX, topY]);
          break;
        case 7:
          segments.push([leftX, leftY, topX, topY]);
          break;
        case 8:
          segments.push([topX, topY, leftX, leftY]);
          break;
        case 9:
          segments.push([topX, topY, botX, botY]);
          break;
        case 10:
          segments.push([topX, topY, rightX, rightY]);
          segments.push([botX, botY, leftX, leftY]);
          break;
        case 11:
          segments.push([topX, topY, rightX, rightY]);
          break;
        case 12:
          segments.push([rightX, rightY, leftX, leftY]);
          break;
        case 13:
          segments.push([rightX, rightY, botX, botY]);
          break;
        case 14:
          segments.push([botX, botY, leftX, leftY]);
          break;
      }
    }
  }

  // Adjacency map keyed by start vertex (gx * 65536 + gy)
  const outMap = new Map<number, number[]>();
  const keyOf = (gx: number, gy: number) => gx * 65536 + gy;

  for (let i = 0; i < segments.length; i++) {
    const k = keyOf(segments[i][0], segments[i][1]);
    const list = outMap.get(k);
    if (list) list.push(i);
    else outMap.set(k, [i]);
  }

  const used = new Uint8Array(segments.length);
  const loops: Point2D[][] = [];

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const raw: Point2D[] = [];
    const startKey = keyOf(segments[i][0], segments[i][1]);
    raw.push({ x: segments[i][0], y: segments[i][1] });
    let curX = segments[i][2];
    let curY = segments[i][3];

    let guard = 0;
    while (guard++ < segments.length + 4) {
      raw.push({ x: curX, y: curY });
      const curKey = keyOf(curX, curY);
      if (curKey === startKey) break;
      const nextList = outMap.get(curKey);
      if (!nextList) break;
      let nextIdx = -1;
      for (const candidate of nextList) {
        if (!used[candidate]) {
          nextIdx = candidate;
          break;
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = 1;
      curX = segments[nextIdx][2];
      curY = segments[nextIdx][3];
    }

    if (raw.length < 5) continue;
    // Remove duplicate closing point
    if (raw[0].x === raw[raw.length - 1].x && raw[0].y === raw[raw.length - 1].y) {
      raw.pop();
    }

    // Light Chaikin-like midpoint smoothing (1 pass) before mm conversion eliminates pixel stair-stepping
    const smoothedMm: Point2D[] = [];
    const n = raw.length;
    for (let k = 0; k < n; k++) {
      const prev = raw[(k - 1 + n) % n];
      const curr = raw[k];
      const next = raw[(k + 1) % n];
      const gx = prev.x * 0.2 + curr.x * 0.6 + next.x * 0.2;
      const gy = prev.y * 0.2 + curr.y * 0.6 + next.y * 0.2;
      smoothedMm.push({
        x: (gx * 0.5 - padPx) / pxPerMm,
        y: (gy * 0.5 - padPx) / pxPerMm,
      });
    }

    const simplified = simplifyClosedPolygonDP(smoothedMm, simplifyEpsilonMm);
    if (simplified.length >= 3) {
      loops.push(simplified);
    }
  }

  return loops;
}

/**
 * Generates the Front Wall silhouette (bottom rail + left/right stiles + flanking ornaments + raised text)
 * as 1 guaranteed continuous outer contour + clean interior counter holes.
 */
function synthesizeFrontDecorativeContours(
  spec: DecorativeTraySpec,
  W: number,
  frontH: number,
  sideH: number,
  railH: number,
  stileW: number
): { outer: Point2D[]; holes: Point2D[][] } {
  const pxPerMm = clamp(1500 / W, 4.5, 6.4);
  const padPx = 6;
  const cw = Math.ceil(W * pxPerMm) + padPx * 2;
  const ch = Math.ceil(frontH * pxPerMm) + padPx * 2;

  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas ? canvas.getContext('2d') : null;

  if (!ctx) {
    // Headless fallback: guaranteed closed rectangular front wall
    return {
      outer: ensureClosedCleanRing(
        [
          { x: 0, y: 0 },
          { x: W, y: 0 },
          { x: W, y: frontH },
          { x: 0, y: frontH },
        ],
        0.05
      ),
      holes: [],
    };
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();
  ctx.translate(padPx, padPx);
  ctx.scale(pxPerMm, pxPerMm);

  const railTopY = frontH - railH;
  const sideTopY = frontH - sideH;

  // 1. Solid bottom rail (0..W, railTopY..frontH)
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, railTopY, W, railH);

  // 2. Solid left & right vertical corner stiles (housing the closed vertical corner mortise slots)
  ctx.fillRect(0, sideTopY, stileW, sideH);
  ctx.fillRect(W - stileW, sideTopY, stileW, sideH);

  // Compute ornament horizontal footprint
  const hasOrnament = spec.ornament !== 'none';
  const rawOrnamentSpan = hasOrnament ? clamp(W * 0.115, 16, Math.min(40, sideH * 0.58)) : 0;
  // Ensure text always gets generous room so long phrases remain crisp and legible
  const ornamentSpanMm = hasOrnament ? Math.min(rawOrnamentSpan, (W - stileW * 2) * 0.2) : 0;

  // 3. Symmetrical left & right flanking ornaments
  if (hasOrnament && ornamentSpanMm > 6) {
    drawFlankingOrnament(ctx, spec.ornament, -1, W, frontH, sideH, railH, stileW, ornamentSpanMm);
    drawFlankingOrnament(ctx, spec.ornament, 1, W, frontH, sideH, railH, stileW, ornamentSpanMm);
  }

  // 4. Custom Cutout Front Text — proportionally stroked so every letter stays crisp & legible
  const textValue = (spec.frontText || 'Feliz Aniversário').trim() || 'Feliz Aniversário';
  const textAreaLeft = stileW + ornamentSpanMm - (hasOrnament ? 2.5 : 1.5);
  const textAreaRight = W - stileW - ornamentSpanMm + (hasOrnament ? 2.5 : 1.5);
  const textAreaWidth = Math.max(30, textAreaRight - textAreaLeft);
  const maxTextHeight = Math.max(18, railTopY - 2.0);

  const fontWeight = spec.fontWeight || 400;
  const fontStyle = spec.italic ? 'italic ' : '';
  const familyQuoted = `"${spec.fontFamily}", "Lobster", Georgia, serif`;

  // Measure at reference size 100mm to solve exact scale to fill width & height harmoniously
  const refSize = 100;
  ctx.font = `${fontStyle}${fontWeight} ${refSize}px ${familyQuoted}`;
  const mRef = ctx.measureText(textValue);
  const refW = Math.max(10, mRef.width);
  const refAscent =
    mRef.actualBoundingBoxAscent && mRef.actualBoundingBoxAscent > 10
      ? mRef.actualBoundingBoxAscent
      : refSize * 0.76;

  // Estimate font size first so stroke reinforcement scales proportionally (never bloating long words!)
  const strokeBoost = clamp(spec.strokeBoostMm, 0, 2.0);
  const prelimSizeByW = (textAreaWidth / refW) * refSize * 0.96;
  const prelimSizeByH = (maxTextHeight / refAscent) * refSize * 0.96;
  const prelimSize = clamp(Math.min(prelimSizeByW, prelimSizeByH), 14, maxTextHeight * 1.4);

  // Proportional stroke: ~0.85-1.15mm for 22mm text (keeps all letter counters open & sharp!)
  const baseStrokeMm = clamp(prelimSize * 0.03 + strokeBoost * 0.55, 0.45, 1.55);

  const sizeByWidth = ((textAreaWidth - baseStrokeMm) / refW) * refSize * 0.96;
  const sizeByHeight = ((maxTextHeight - baseStrokeMm * 0.5) / refAscent) * refSize * 0.97;
  const chosenSize = clamp(Math.min(sizeByWidth, sizeByHeight), 14, maxTextHeight * 1.45);

  ctx.font = `${fontStyle}${fontWeight} ${chosenSize}px ${familyQuoted}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = baseStrokeMm;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const textCenterX = W / 2;
  // Sink baseline 1.6 mm into the top of the bottom rail so every letter welds cleanly without clipping letter bottoms
  const textBaselineY = railTopY + 1.6;

  ctx.strokeText(textValue, textCenterX, textBaselineY);
  ctx.fillText(textValue, textCenterX, textBaselineY);

  // Re-stamp a clean crisp bottom rail bar on top of descenders so the rail bottom stays 100% straight
  ctx.fillRect(0, railTopY, W, railH);

  // Subtle rail bridge connecting outer text edges smoothly to ornament/stile without intruding into letters
  const measuredFinal = ctx.measureText(textValue);
  const actualLeft = textCenterX - measuredFinal.width / 2 - baseStrokeMm * 0.35;
  const actualRight = textCenterX + measuredFinal.width / 2 + baseStrokeMm * 0.35;
  const linkY = railTopY - 1.2;
  if (actualLeft > stileW + ornamentSpanMm - 1) {
    ctx.fillRect(stileW - 1, linkY, actualLeft - stileW + 4, 3.2);
  }
  if (actualRight < W - stileW - ornamentSpanMm + 1) {
    ctx.fillRect(actualRight - 3, linkY, W - stileW - actualRight + 4, 3.2);
  }

  ctx.restore();

  // Extract binary solid mask
  const imgData = ctx.getImageData(0, 0, cw, ch).data;
  const solid = new Uint8Array(cw * ch);
  for (let i = 0, p = 0; i < solid.length; i++, p += 4) {
    // Dark pixels = solid MDF
    solid[i] = imgData[p] < 140 ? 1 : 0;
  }

  // Enforce crisp white 2px safety border so Marching Squares ALWAYS closes every loop
  for (let x = 0; x < cw; x++) {
    solid[x] = 0;
    solid[cw + x] = 0;
    solid[(ch - 1) * cw + x] = 0;
    solid[(ch - 2) * cw + x] = 0;
  }
  for (let y = 0; y < ch; y++) {
    solid[y * cw] = 0;
    solid[y * cw + 1] = 0;
    solid[y * cw + cw - 1] = 0;
    solid[y * cw + cw - 2] = 0;
  }

  // Automatic anti-floating-island bridge pass (welds i/j dots & Portuguese accents into letters!)
  const railSeedY = padPx + (frontH - railH * 0.5) * pxPerMm;
  const bridgeHalfPx = Math.max(2, Math.round(0.9 * pxPerMm));
  bridgeFloatingIslandsInMask(solid, cw, ch, railSeedY, bridgeHalfPx);

  // Trace crisp closed contours at high resolution
  const contours = traceBinaryMaskContoursMm(solid, cw, ch, padPx, pxPerMm, 0.16);

  if (contours.length === 0) {
    return {
      outer: ensureClosedCleanRing(
        [
          { x: 0, y: 0 },
          { x: W, y: 0 },
          { x: W, y: frontH },
          { x: 0, y: frontH },
        ],
        0.05
      ),
      holes: [],
    };
  }

  // Sort by absolute enclosed area descending -> largest loop is the single unified outer perimeter!
  const withArea = contours.map((pts) => ({
    pts,
    absArea: Math.abs(polygonSignedArea(pts)),
  }));
  withArea.sort((a, b) => b.absArea - a.absArea);

  const outer = ensureClosedCleanRing(
    withArea[0].pts.map((p) => ({
      x: clamp(p.x, 0, W),
      y: clamp(p.y, 0, frontH),
    })),
    0.22
  );

  // Keep clean closed interior holes (letter counters like a, e, o, d, b, p, R and ornament cutouts)
  // Ignore microscopic specks < 2.2 mm² that would burn out MDF
  const holes: Point2D[][] = [];
  for (let i = 1; i < withArea.length; i++) {
    if (withArea[i].absArea < 2.2) continue;
    const pts = withArea[i].pts;
    let maxHy = -Infinity;
    for (const pt of pts) if (pt.y > maxHy) maxHy = pt.y;
    if (maxHy > railTopY + 0.4) continue;
    const cleanHole = ensureClosedCleanRing(pts, 0.22);
    if (cleanHole.length >= 4) {
      holes.push(cleanHole);
    }
    if (holes.length >= 160) break;
  }

  return { outer, holes };
}

// ─── Main Parametric Decorative Text Tray Generator ──────────────────────────

export async function generateDecorativeTrayPanels(
  spec: DecorativeTraySpec,
  material: MaterialPreset,
  _machine: MachineProfile,
  sheetConfig: SheetConfig = DEFAULT_SHEET_CONFIG
): Promise<CadPanel[]> {
  // Ensure the selected Google / curated font is loaded before rasterizing silhouette
  try {
    await ensureFontFamilyLoaded(spec.fontFamily || 'Lobster', spec.fontWeight || 400, Boolean(spec.italic));
  } catch {
    // Fallback safely to loaded browser font if offline
  }

  const t = clamp(material.thicknessMm || 3, 1.5, 12);
  const W = clamp(spec.widthMm || 240, 120, 600);
  const D = clamp(spec.depthMm || 150, 80, 450);
  const H = clamp(spec.sideHeightMm || 60, 34, 150);
  const extraH = clamp(spec.frontTextExtraHeightMm ?? 16, 0, 45);
  const frontH = H + extraH;

  // Positive light-clearance calibration: slots NEVER drop below programmed material thickness `t`!
  const baseClearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, baseClearance, spec.kerfCompensation);
  const slotThickness = computeSafeSlotWidthMm(t, baseClearance);

  // Structural framing dimensions (exact commercial MDF decorative tray architecture!)
  const baseLift = Math.max(3.8, t * 1.45);
  const railH = clamp(spec.bottomRailHeightMm || 15, baseLift + t + 4.5, Math.min(H * 0.45, 32));
  const sideInset = Math.max(3.2, t * 1.15);
  const stileW = sideInset + t + Math.max(4.8, t * 1.65);

  const innerW = W - 2 * sideInset - 2 * t;
  const innerD = D - 2 * t;

  // 1. Tab intervals (100% symmetric so Front/Back and Left/Right align to 0.000 mm!)
  const frontBackTabCount = innerW < 125 ? 2 : innerW > 305 ? 4 : 3;
  const frontBackTabW = clamp(innerW * 0.14, 16, 36);
  const baseFrontBackTabsWorldX = computeSymmetricTabIntervals(
    sideInset + t + 6,
    W - sideInset - t - 6,
    frontBackTabCount,
    frontBackTabW
  );

  const sideBaseTabCount = innerD < 195 ? 2 : 3;
  const sideBaseTabW = clamp(innerD * 0.16, 14, 32);
  const baseSideTabsWorldZ = computeSymmetricTabIntervals(
    t + 8,
    D - t - 8,
    sideBaseTabCount,
    sideBaseTabW
  );

  // Two vertical corner tenons along Side Wall height (0..H top-down) passing through Front & Back closed slots!
  const topCornerMargin = Math.max(5.5, H * 0.12);
  const botCornerLimit = H - baseLift - t - 3.5;
  const vertSpan = Math.max(16, botCornerLimit - topCornerMargin);
  const vertTabLen = clamp(vertSpan * 0.34, 8, 22);
  const cornerVertTabsSideY: Interval1D[] = [
    {
      start: topCornerMargin,
      end: topCornerMargin + vertTabLen,
    },
    {
      start: botCornerLimit - vertTabLen,
      end: botCornerLimit,
    },
  ];

  // Helper: convert tab interval into positive-clearance mortise slot bounds (NEVER < nominal tab length)
  const slotBounds = (tab: Interval1D) => {
    const s = tab.start - baseClearance * 0.5;
    const len = Math.max(2.0, tab.end - tab.start + baseClearance);
    return { s, len };
  };

  const panels: CadPanel[] = [];

  // ─── PANEL 1: Parede Frontal Decorativa (Texto Recortado + Ornamentos + Encaixes) ───
  const frontSilhouette = synthesizeFrontDecorativeContours(spec, W, frontH, H, railH, stileW);
  const frontPaths: VectorPath[] = [
    {
      id: 'tray-front-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      source: 'geometry',
      label: 'Contorno Frontal com Texto',
      points: frontSilhouette.outer,
    },
    ...frontSilhouette.holes.map((pts, idx) => ({
      id: `tray-front-counter-${idx}`,
      layerId: 'layer-cut',
      role: 'cut' as const,
      closed: true,
      isHole: true,
      source: 'text' as const,
      points: pts,
    })),
  ];

  // Bottom horizontal mortise slots on Front wall
  const frontBaseSlotY = frontH - baseLift - t + (t - slotThickness) * 0.5;
  baseFrontBackTabsWorldX.forEach((tab, idx) => {
    const { s, len } = slotBounds(tab);
    frontPaths.push(makeRectHole(`tray-front-base-slot-${idx}`, s, frontBaseSlotY, len, slotThickness));
  });

  // Left & Right vertical corner mortise slots on Front wall (strictly inside solid corner stiles!)
  const leftCornerSlotX = sideInset + (t - slotThickness) * 0.5;
  const rightCornerSlotX = W - sideInset - t + (t - slotThickness) * 0.5;
  cornerVertTabsSideY.forEach((tab, idx) => {
    const { s, len } = slotBounds(tab);
    const frontY = extraH + s;
    frontPaths.push(makeRectHole(`tray-front-left-slot-${idx}`, leftCornerSlotX, frontY, slotThickness, len));
    frontPaths.push(makeRectHole(`tray-front-right-slot-${idx}`, rightCornerSlotX, frontY, slotThickness, len));
  });

  panels.push({
    id: 'panel-front',
    label: `Frente — "${(spec.frontText || 'Texto').trim().slice(0, 18)}"`,
    widthMm: W,
    heightMm: frontH,
    nestedX: 0,
    nestedY: 0,
    paths: frontPaths,
    transform3D: {
      position: [0, frontH / 2, D / 2 - t / 2],
      rotation: [0, 0, 0],
      explodeVector: [0, 0, 34],
    },
  });

  // ─── PANEL 2: Parede Traseira (W × H) ───────────────────────────────────────
  const backPaths: VectorPath[] = [
    {
      id: 'tray-back-outer',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      isHole: false,
      source: 'geometry',
      points: ensureClosedCleanRing(
        [
          { x: 0, y: 0 },
          { x: W, y: 0 },
          { x: W, y: H },
          { x: 0, y: H },
        ],
        0.05
      ),
    },
  ];

  const backBaseSlotY = H - baseLift - t + (t - slotThickness) * 0.5;
  baseFrontBackTabsWorldX.forEach((tab, idx) => {
    const { s, len } = slotBounds(tab);
    backPaths.push(makeRectHole(`tray-back-base-slot-${idx}`, s, backBaseSlotY, len, slotThickness));
  });

  cornerVertTabsSideY.forEach((tab, idx) => {
    const { s, len } = slotBounds(tab);
    backPaths.push(makeRectHole(`tray-back-left-slot-${idx}`, leftCornerSlotX, s, slotThickness, len));
    backPaths.push(makeRectHole(`tray-back-right-slot-${idx}`, rightCornerSlotX, s, slotThickness, len));
  });

  panels.push({
    id: 'panel-back',
    label: 'Traseira',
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
  });

  // ─── PANELS 3 & 4: Lateral Esquerda e Lateral Direita (D × H) ───────────────
  const buildSideWallPanel = (side: 'left' | 'right'): CadPanel => {
    const outline = buildTabbedRectOutline(t, 0, D - t, H, t, kerfAdj, {
      left: cornerVertTabsSideY,
      right: cornerVertTabsSideY,
    });

    const sidePaths: VectorPath[] = [
      {
        id: `tray-${side}-outer`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        source: 'geometry',
        points: outline,
      },
    ];

    // Bottom horizontal mortise slots matching Base left/right tabs
    const sideBaseSlotY = H - baseLift - t + (t - slotThickness) * 0.5;
    baseSideTabsWorldZ.forEach((tab, idx) => {
      const { s, len } = slotBounds(tab);
      sidePaths.push(makeRectHole(`tray-${side}-base-slot-${idx}`, s, sideBaseSlotY, len, slotThickness));
    });

    // Integrated ergonomic carrying handle cutout (matching the reference image!)
    if (spec.includeSideHandles && H >= 40 && innerD >= 56) {
      const handleW = clamp(innerD * clamp(spec.handleWidthPct || 0.42, 0.25, 0.65), 26, innerD - 24);
      const handleH = clamp(H * 0.22, 10, Math.min(18, H - baseLift - t - 18));
      const handleCenterY = clamp(H * 0.29, handleH / 2 + 7, sideBaseSlotY - handleH / 2 - 8);
      if (handleH >= 8 && handleW >= 22) {
        sidePaths.push(
          makeRoundedRectHole(
            `tray-${side}-handle`,
            D / 2,
            handleCenterY,
            handleW,
            handleH,
            Math.min(handleH * 0.46, 6.5)
          )
        );
      }
    }

    const isLeft = side === 'left';
    return {
      id: isLeft ? 'panel-left' : 'panel-right',
      label: isLeft ? 'Lateral Esquerda (Alça)' : 'Lateral Direita (Alça)',
      widthMm: D,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: sidePaths,
      transform3D: {
        position: [isLeft ? -(W / 2 - sideInset - t / 2) : W / 2 - sideInset - t / 2, H / 2, 0],
        rotation: [0, isLeft ? -Math.PI / 2 : Math.PI / 2, 0],
        explodeVector: [isLeft ? -34 : 34, 0, 0],
      },
    };
  };

  panels.push(buildSideWallPanel('left'));
  panels.push(buildSideWallPanel('right'));

  // ─── PANEL 5: Fundo da Bandeja ((W - 2*sideInset) × D) ──────────────────────
  const baseW = W - 2 * sideInset;
  const baseFrontBackTabsLocalX: Interval1D[] = baseFrontBackTabsWorldX.map((tab) => ({
    start: tab.start - sideInset,
    end: tab.end - sideInset,
  }));

  const bottomOutline = buildTabbedRectOutline(t, t, baseW - t, D - t, t, kerfAdj, {
    top: baseFrontBackTabsLocalX,
    bottom: baseFrontBackTabsLocalX,
    left: baseSideTabsWorldZ,
    right: baseSideTabsWorldZ,
  });

  panels.push({
    id: 'panel-bottom',
    label: 'Fundo da Bandeja',
    widthMm: baseW,
    heightMm: D,
    nestedX: 0,
    nestedY: 0,
    paths: [
      {
        id: 'tray-bottom-outer',
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: false,
        source: 'geometry',
        points: bottomOutline,
      },
    ],
    transform3D: {
      position: [0, baseLift + t / 2, 0],
      rotation: [-Math.PI / 2, 0, 0],
      explodeVector: [0, -28, 0],
    },
  });

  return packPanelsIntoSheets(panels, {
    ...sheetConfig,
    spacingMm: Math.max(sheetConfig.spacingMm, spec.partSpacingMm || 5),
  });
}
