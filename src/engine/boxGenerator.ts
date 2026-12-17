import {
  CadPanel,
  CalibrationSpec,
  FitMode,
  MachineProfile,
  MaterialPreset,
  ParametricBoxSpec,
  Point2D,
  SheetConfig,
  VectorPath,
} from '../types/cad';
import { DEFAULT_SHEET_CONFIG, packPanelsIntoSheets } from './sheetEngine';

export function getClearanceOffset(fitMode: FitMode): number {
  if (fitMode === 'press') return -0.02;
  if (fitMode === 'slip') return 0.06;
  return 0.01; // glue
}

type EdgeMode = 'flat' | 'tabs-out' | 'tabs-in';

function computeFingerSegmentCount(len: number, fingerWidth: number): number {
  let count = Math.max(3, Math.floor(len / Math.max(4, fingerWidth)));
  if (count % 2 === 0) count -= 1;
  if (count < 3) count = 3;
  return count;
}

/**
 * Generates points along a directed edge from (x0, y0) to (x1, y1) with finger joints.
 * Outward normal is to the right of direction (dy, -dx) in standard screen/CAD coords where polygon goes clockwise.
 */
function buildFingerEdge(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  fingerWidth: number,
  mode: EdgeMode,
  kerfAdj: number
): Point2D[] {
  if (mode === 'flat') {
    return [{ x: x1, y: y1 }];
  }

  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < thickness * 2.5) {
    return [{ x: x1, y: y1 }];
  }

  const ux = dx / len;
  const uy = dy / len;
  // Outward normal (pointing outside clockwise polygon)
  const nx = uy;
  const ny = -ux;

  // Keep odd number of segments >= 3 so corners are symmetric
  const count = computeFingerSegmentCount(len, fingerWidth);
  const segLen = len / count;
  const pts: Point2D[] = [];

  for (let i = 0; i < count; i++) {
    const isTab = mode === 'tabs-out' ? i % 2 === 1 : i % 2 === 0;
    const tStart = i * segLen;
    const tEnd = (i + 1) * segLen;

    // Kerf compensation: tabs grow slightly wider, slots shrink slightly narrower
    const halfComp = mode === 'tabs-out' ? kerfAdj * 0.5 : -kerfAdj * 0.5;
    const adjStart = i === 0 ? 0 : tStart - (isTab ? halfComp : -halfComp);
    const adjEnd = i === count - 1 ? len : tEnd + (isTab ? halfComp : -halfComp);

    const depth = mode === 'tabs-out' ? (isTab ? thickness : 0) : isTab ? 0 : -thickness;

    const pA: Point2D = {
      x: x0 + ux * adjStart + nx * depth,
      y: y0 + uy * adjStart + ny * depth,
    };
    const pB: Point2D = {
      x: x0 + ux * adjEnd + nx * depth,
      y: y0 + uy * adjEnd + ny * depth,
    };

    if (i === 0 && Math.abs(depth) > 0.001) {
      pts.push(pA);
    } else if (i > 0) {
      pts.push(pA);
    }
    pts.push(pB);
  }

  // Ensure exact terminal corner
  const last = pts[pts.length - 1];
  if (!last || Math.hypot(last.x - x1, last.y - y1) > 0.001) {
    pts.push({ x: x1, y: y1 });
  }
  return pts;
}

interface EdgeSpec {
  mode: EdgeMode;
  insetStart?: number; // Flat corner margin at edge start before finger joints begin
  insetEnd?: number; // Flat corner margin at edge end after finger joints finish
  /**
   * Stepped front latch cradle notch for hinged lids:
   * - Outer notch drops by `lidThicknessMm` so the lid's front latch tab sits 100% flush and rests on both solid shoulders
   * - Center thumb scoop dips an extra `scoopDepthMm` between the shoulders so a finger can lift the lid effortlessly
   */
  latchCradle?: {
    widthMm: number;
    lidThicknessMm: number;
    scoopDepthMm: number;
  };
}

function buildDetailedEdge(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  fingerWidth: number,
  spec: EdgeSpec,
  kerfAdj: number
): Point2D[] {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return [{ x: x1, y: y1 }];

  const ux = dx / len;
  const uy = dy / len;
  // Outward normal (right of clockwise edge); inward is (-nx, -ny)
  const nx = uy;
  const ny = -ux;

  if (spec.mode === 'flat') {
    if (spec.latchCradle && len > spec.latchCradle.widthMm + 8) {
      const nw = spec.latchCradle.widthMm;
      const lt = spec.latchCradle.lidThicknessMm;
      const scoop = spec.latchCradle.scoopDepthMm;
      const a = (len - nw) / 2;
      const b = (len + nw) / 2;
      const shoulderW = Math.max(3.2, nw * 0.24);
      const bevel = Math.min(1.6, Math.max(0.8, scoop * 0.65));
      const innerSpan = nw - 2 * shoulderW;

      const pt = (along: number, inward: number): Point2D => ({
        x: x0 + ux * along - nx * inward,
        y: y0 + uy * along - ny * inward,
      });

      if (innerSpan > bevel * 2 + 2.5 && scoop >= 0.8) {
        return [
          pt(a, 0),
          pt(a, lt),
          pt(a + shoulderW, lt),
          pt(a + shoulderW + bevel, lt + scoop),
          pt(b - shoulderW - bevel, lt + scoop),
          pt(b - shoulderW, lt),
          pt(b, lt),
          pt(b, 0),
          { x: x1, y: y1 },
        ];
      }

      return [
        pt(a, 0),
        pt(a, lt),
        pt(b, lt),
        pt(b, 0),
        { x: x1, y: y1 },
      ];
    }
    return [{ x: x1, y: y1 }];
  }

  const insetStart = Math.max(0, spec.insetStart ?? 0);
  const insetEnd = Math.max(0, spec.insetEnd ?? 0);
  const innerLen = len - insetStart - insetEnd;

  if (innerLen < thickness * 2.5) {
    return [{ x: x1, y: y1 }];
  }

  const sx = x0 + ux * insetStart;
  const sy = y0 + uy * insetStart;
  const ex = x1 - ux * insetEnd;
  const ey = y1 - uy * insetEnd;

  const pts: Point2D[] = [];
  if (insetStart > 0.001) {
    pts.push({ x: sx, y: sy });
  }
  pts.push(...buildFingerEdge(sx, sy, ex, ey, thickness, fingerWidth, spec.mode, kerfAdj));
  if (insetEnd > 0.001) {
    pts.push({ x: x1, y: y1 });
  }
  return pts;
}

function normalizeEdgeSpec(e: EdgeMode | EdgeSpec): EdgeSpec {
  return typeof e === 'string' ? { mode: e } : e;
}

function buildPanelOutline(
  w: number,
  h: number,
  t: number,
  fingerW: number,
  edges: {
    top: EdgeMode | EdgeSpec;
    right: EdgeMode | EdgeSpec;
    bottom: EdgeMode | EdgeSpec;
    left: EdgeMode | EdgeSpec;
  },
  kerfAdj: number
): Point2D[] {
  const top = normalizeEdgeSpec(edges.top);
  const right = normalizeEdgeSpec(edges.right);
  const bottom = normalizeEdgeSpec(edges.bottom);
  const left = normalizeEdgeSpec(edges.left);

  // Base inner rectangle sits inset by t on edges that protrude outward, so panel bbox starts cleanly at (0,0)
  const ox = left.mode === 'tabs-out' ? t : 0;
  const oy = top.mode === 'tabs-out' ? t : 0;

  const pts: Point2D[] = [{ x: ox, y: oy }];
  pts.push(...buildDetailedEdge(ox, oy, ox + w, oy, t, fingerW, top, kerfAdj));
  pts.push(...buildDetailedEdge(ox + w, oy, ox + w, oy + h, t, fingerW, right, kerfAdj));
  pts.push(...buildDetailedEdge(ox + w, oy + h, ox, oy + h, t, fingerW, bottom, kerfAdj));
  pts.push(...buildDetailedEdge(ox, oy + h, ox, oy, t, fingerW, left, kerfAdj));

  return normalizeToOrigin(cleanClosedPolygon(pts));
}

function cleanClosedPolygon(pts: Point2D[]): Point2D[] {
  const cleaned: Point2D[] = [];
  for (const p of pts) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.02) {
      cleaned.push(p);
    }
  }
  if (cleaned.length >= 2) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) > 0.02) {
      cleaned.push({ x: first.x, y: first.y });
    } else {
      cleaned[cleaned.length - 1] = { x: first.x, y: first.y };
    }
  }
  return cleaned;
}

function getRawBounds(pts: Point2D[]): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

function normalizeToOrigin(pts: Point2D[]): Point2D[] {
  const { minX, minY } = getRawBounds(pts);
  return pts.map((p) => ({
    x: Number((p.x - minX).toFixed(3)),
    y: Number((p.y - minY).toFixed(3)),
  }));
}

function getBounds(pts: Point2D[]): { w: number; h: number } {
  let maxX = 0;
  let maxY = 0;
  for (const p of pts) {
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { w: Number(maxX.toFixed(2)), h: Number(maxY.toFixed(2)) };
}

function makeRectPath(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  role: 'cut' | 'engrave' | 'score',
  isHole = true
): VectorPath {
  return {
    id,
    layerId: role === 'cut' ? 'layer-cut' : role === 'engrave' ? 'layer-engrave' : 'layer-score',
    role,
    closed: true,
    isHole,
    points: [
      { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) },
      { x: Number((x + w).toFixed(3)), y: Number(y.toFixed(3)) },
      { x: Number((x + w).toFixed(3)), y: Number((y + h).toFixed(3)) },
      { x: Number(x.toFixed(3)), y: Number((y + h).toFixed(3)) },
      { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) },
    ],
  };
}

// Simple stroke font (vector polylines) for engraving labels on laser panels
const STROKE_GLYPHS: Record<string, number[][][]> = {
  A: [[[0,1],[0.5,0],[1,1]], [[0.2,0.65],[0.8,0.65]]],
  B: [[[0,1],[0,0],[0.7,0],[0.9,0.15],[0.9,0.35],[0.7,0.5],[0,0.5]], [[0.7,0.5],[0.95,0.65],[0.95,0.85],[0.7,1],[0,1]]],
  C: [[[1,0.2],[0.75,0],[0.25,0],[0,0.25],[0,0.75],[0.25,1],[0.75,1],[1,0.8]]],
  D: [[[0,0],[0,1],[0.65,1],[1,0.7],[1,0.3],[0.65,0],[0,0]]],
  E: [[[1,0],[0,0],[0,1],[1,1]], [[0,0.5],[0.75,0.5]]],
  F: [[[1,0],[0,0],[0,1]], [[0,0.5],[0.75,0.5]]],
  G: [[[1,0.2],[0.75,0],[0.25,0],[0,0.25],[0,0.75],[0.25,1],[0.8,1],[1,0.8],[1,0.55],[0.55,0.55]]],
  H: [[[0,0],[0,1]], [[1,0],[1,1]], [[0,0.5],[1,0.5]]],
  I: [[[0.2,0],[0.8,0]], [[0.5,0],[0.5,1]], [[0.2,1],[0.8,1]]],
  J: [[[0.2,0],[0.9,0]], [[0.65,0],[0.65,0.8],[0.45,1],[0.15,1],[0,0.8]]],
  K: [[[0,0],[0,1]], [[1,0],[0,0.55],[1,1]]],
  L: [[[0,0],[0,1],[0.95,1]]],
  M: [[[0,1],[0,0],[0.5,0.55],[1,0],[1,1]]],
  N: [[[0,1],[0,0],[1,1],[1,0]]],
  O: [[[0.25,0],[0.75,0],[1,0.25],[1,0.75],[0.75,1],[0.25,1],[0,0.75],[0,0.25],[0.25,0]]],
  P: [[[0,1],[0,0],[0.75,0],[1,0.2],[1,0.4],[0.75,0.55],[0,0.55]]],
  Q: [[[0.25,0],[0.75,0],[1,0.25],[1,0.75],[0.75,1],[0.25,1],[0,0.75],[0,0.25],[0.25,0]], [[0.6,0.7],[1,1]]],
  R: [[[0,1],[0,0],[0.75,0],[1,0.2],[1,0.38],[0.75,0.55],[0,0.55]], [[0.55,0.55],[1,1]]],
  S: [[[0.95,0.18],[0.75,0],[0.25,0],[0.05,0.18],[0.05,0.35],[0.25,0.5],[0.75,0.5],[0.95,0.68],[0.95,0.85],[0.75,1],[0.25,1],[0.05,0.82]]],
  T: [[[0,0],[1,0]], [[0.5,0],[0.5,1]]],
  U: [[[0,0],[0,0.78],[0.25,1],[0.75,1],[1,0.78],[1,0]]],
  V: [[[0,0],[0.5,1],[1,0]]],
  W: [[[0,0],[0.22,1],[0.5,0.45],[0.78,1],[1,0]]],
  X: [[[0,0],[1,1]], [[1,0],[0,1]]],
  Y: [[[0,0],[0.5,0.5],[1,0]], [[0.5,0.5],[0.5,1]]],
  Z: [[[0,0],[1,0],[0,1],[1,1]]],
  '0': [[[0.2,0],[0.8,0],[1,0.2],[1,0.8],[0.8,1],[0.2,1],[0,0.8],[0,0.2],[0.2,0]], [[0.15,0.85],[0.85,0.15]]],
  '1': [[[0.25,0.2],[0.55,0],[0.55,1]], [[0.2,1],[0.85,1]]],
  '2': [[[0.05,0.2],[0.25,0],[0.75,0],[0.95,0.2],[0.95,0.4],[0.05,1],[0.95,1]]],
  '3': [[[0.05,0.15],[0.25,0],[0.75,0],[0.95,0.18],[0.95,0.35],[0.6,0.5],[0.95,0.65],[0.95,0.82],[0.75,1],[0.25,1],[0.05,0.85]]],
  '4': [[[0.75,1],[0.75,0],[0.05,0.68],[0.95,0.68]]],
  '5': [[[0.95,0],[0.1,0],[0.1,0.45],[0.75,0.45],[0.95,0.62],[0.95,0.82],[0.75,1],[0.2,1],[0.05,0.85]]],
  '6': [[[0.85,0.12],[0.65,0],[0.25,0],[0.05,0.25],[0.05,0.8],[0.25,1],[0.75,1],[0.95,0.8],[0.95,0.6],[0.75,0.45],[0.05,0.45]]],
  '7': [[[0.05,0],[0.95,0],[0.35,1]]],
  '8': [[[0.25,0.5],[0.08,0.35],[0.08,0.15],[0.25,0],[0.75,0],[0.92,0.15],[0.92,0.35],[0.75,0.5],[0.25,0.5],[0.05,0.66],[0.05,0.85],[0.25,1],[0.75,1],[0.95,0.85],[0.95,0.66],[0.75,0.5]]],
  '9': [[[0.95,0.52],[0.25,0.52],[0.05,0.38],[0.05,0.18],[0.25,0],[0.75,0],[0.95,0.2],[0.95,0.8],[0.75,1],[0.25,1]]],
  '.': [[[0.45,0.92],[0.55,0.92],[0.55,1],[0.45,1],[0.45,0.92]]],
  '-': [[[0.15,0.5],[0.85,0.5]]],
  '%': [[[0.1,0.9],[0.9,0.1]], [[0.1,0.1],[0.3,0.1],[0.3,0.3],[0.1,0.3],[0.1,0.1]], [[0.7,0.7],[0.9,0.7],[0.9,0.9],[0.7,0.9],[0.7,0.7]]],
  '/': [[[0.15,1],[0.85,0]]],
};

export function createTextVectorPaths(
  text: string,
  originX: number,
  originY: number,
  charHeight: number,
  role: 'engrave' | 'score' = 'engrave',
  idPrefix = 'txt'
): VectorPath[] {
  const clean = text.toUpperCase().slice(0, 28);
  const charW = charHeight * 0.62;
  const gap = charHeight * 0.25;
  const paths: VectorPath[] = [];
  let cursorX = originX;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === ' ') {
      cursorX += charW * 0.7;
      continue;
    }
    const strokes = STROKE_GLYPHS[ch];
    if (strokes) {
      strokes.forEach((stroke, sIdx) => {
        paths.push({
          id: `${idPrefix}-${i}-${sIdx}`,
          layerId: role === 'engrave' ? 'layer-engrave' : 'layer-score',
          role,
          closed: false,
          points: stroke.map(([gx, gy]) => ({
            x: Number((cursorX + gx * charW).toFixed(2)),
            y: Number((originY + gy * charHeight).toFixed(2)),
          })),
        });
      });
    }
    cursorX += charW + gap;
  }
  return paths;
}

export function nestPanelsOnBed(
  panels: CadPanel[],
  bedWidthMm: number,
  spacingMm = 6,
  marginMm = 10
): CadPanel[] {
  let cursorX = marginMm;
  let cursorY = marginMm;
  let shelfHeight = 0;

  return panels.map((panel) => {
    if (cursorX + panel.widthMm + marginMm > bedWidthMm && cursorX > marginMm) {
      cursorX = marginMm;
      cursorY += shelfHeight + spacingMm;
      shelfHeight = 0;
    }
    const nested: CadPanel = {
      ...panel,
      nestedX: Number(cursorX.toFixed(2)),
      nestedY: Number(cursorY.toFixed(2)),
    };
    cursorX += panel.widthMm + spacingMm;
    if (panel.heightMm > shelfHeight) {
      shelfHeight = panel.heightMm;
    }
    return nested;
  });
}

function makeCircleHolePath(id: string, cx: number, cy: number, r: number): VectorPath {
  const pts: Point2D[] = [];
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push({
      x: Number((cx + Math.cos(a) * r).toFixed(3)),
      y: Number((cy + Math.sin(a) * r).toFixed(3)),
    });
  }
  return {
    id,
    layerId: 'layer-cut',
    role: 'cut',
    closed: true,
    isHole: true,
    points: pts,
  };
}

function buildHingedSideWall(
  side: 'left' | 'right',
  D: number,
  H: number,
  t: number,
  fw: number,
  backTopInset: number,
  kerfAdj: number,
  rEar: number
): {
  points: Point2D[];
  rawBounds: { minX: number; maxX: number; minY: number; maxY: number };
  holeCenter: Point2D;
} {
  const cy = t / 2;
  const cx = side === 'left' ? t / 2 : D - t / 2;
  const dxTop = Math.sqrt(Math.max(0.25, rEar * rEar - cy * cy));
  const dyBack = Math.sqrt(Math.max(0.25, rEar * rEar - (t / 2) * (t / 2)));
  const arcSteps = 16;

  const rawPts: Point2D[] = [];

  if (side === 'left') {
    // panel-left (rotY = -PI/2): x=0 is Back (-Z), x=D is Front (+Z), y=0 is Top (Y=H), y=H is Bottom (Y=0)
    const pTop: Point2D = { x: cx + dxTop, y: 0 };
    const pBack: Point2D = { x: 0, y: cy + dyBack };

    rawPts.push(pTop);
    rawPts.push({ x: D, y: 0 });
    // Front edge (+Z): full height H matches Front wall
    rawPts.push(...buildDetailedEdge(D, 0, D, H, t, fw, { mode: 'tabs-in', insetStart: 0, insetEnd: 0 }, kerfAdj));
    // Bottom edge: interlocks with Bottom
    rawPts.push(...buildDetailedEdge(D, H, 0, H, t, fw, { mode: 'tabs-in', insetStart: t, insetEnd: t }, kerfAdj));

    // Back edge (-Z) going UP from (0, H) to (0, 0), trimmed smoothly where the hinge ear starts
    const backEdge = buildDetailedEdge(
      0,
      H,
      0,
      0,
      t,
      fw,
      { mode: 'tabs-in', insetStart: 0, insetEnd: backTopInset },
      kerfAdj
    );
    const keptBack = backEdge.filter((p) => p.y > pBack.y + 0.05);
    rawPts.push(...keptBack);
    const lastKept = keptBack[keptBack.length - 1];
    if (lastKept && Math.abs(lastKept.x) > 0.05) {
      rawPts.push({ x: 0, y: lastKept.y });
    }
    rawPts.push(pBack);

    // Clockwise circular hinge ear arc from pBack over top-rear corner to pTop
    const aStart = Math.atan2(pBack.y - cy, pBack.x - cx);
    let aEnd = Math.atan2(pTop.y - cy, pTop.x - cx);
    if (aEnd <= aStart) aEnd += Math.PI * 2;
    for (let i = 1; i <= arcSteps; i++) {
      const a = aStart + ((aEnd - aStart) * i) / arcSteps;
      rawPts.push({
        x: cx + Math.cos(a) * rEar,
        y: cy + Math.sin(a) * rEar,
      });
    }
  } else {
    // panel-right (rotY = +PI/2): x=0 is Front (+Z), x=D is Back (-Z), y=0 is Top (Y=H), y=H is Bottom (Y=0)
    const pTop: Point2D = { x: cx - dxTop, y: 0 };
    const pBack: Point2D = { x: D, y: cy + dyBack };

    rawPts.push({ x: 0, y: 0 });
    rawPts.push(pTop);

    // Clockwise circular hinge ear arc from pTop over top-rear corner to pBack
    let aStart = Math.atan2(pTop.y - cy, pTop.x - cx);
    let aEnd = Math.atan2(pBack.y - cy, pBack.x - cx);
    if (aStart < 0) aStart += Math.PI * 2;
    if (aEnd <= aStart) aEnd += Math.PI * 2;
    for (let i = 1; i <= arcSteps; i++) {
      const a = aStart + ((aEnd - aStart) * i) / arcSteps;
      rawPts.push({
        x: cx + Math.cos(a) * rEar,
        y: cy + Math.sin(a) * rEar,
      });
    }

    // Back edge (-Z) going DOWN from (D, 0) to (D, H), starting cleanly below the hinge ear
    const backEdge = buildDetailedEdge(
      D,
      0,
      D,
      H,
      t,
      fw,
      { mode: 'tabs-in', insetStart: backTopInset, insetEnd: 0 },
      kerfAdj
    );
    const keptBack = backEdge.filter((p) => p.y > pBack.y + 0.05);
    const firstKept = keptBack[0];
    if (firstKept && Math.abs(firstKept.x - D) > 0.05) {
      rawPts.push({ x: D, y: firstKept.y });
    }
    rawPts.push(...keptBack);

    // Bottom edge
    rawPts.push(...buildDetailedEdge(D, H, 0, H, t, fw, { mode: 'tabs-in', insetStart: t, insetEnd: t }, kerfAdj));
    // Front edge (+Z): full height H matches Front wall
    rawPts.push(...buildDetailedEdge(0, H, 0, 0, t, fw, { mode: 'tabs-in', insetStart: 0, insetEnd: 0 }, kerfAdj));
  }

  const cleaned = cleanClosedPolygon(rawPts);
  const rawBounds = getRawBounds(cleaned);
  const normalized = cleaned.map((p) => ({
    x: Number((p.x - rawBounds.minX).toFixed(3)),
    y: Number((p.y - rawBounds.minY).toFixed(3)),
  }));

  return {
    points: normalized,
    rawBounds,
    holeCenter: {
      x: Number((cx - rawBounds.minX).toFixed(3)),
      y: Number((cy - rawBounds.minY).toFixed(3)),
    },
  };
}

function buildHingedLidOutline(
  W: number,
  D: number,
  t: number,
  latchW: number,
  chamfer: number
): Point2D[] {
  // 2D y=0 maps to Rear (-Z, hinge axis), 2D y=D maps to Front (+Z, chamfered latch tab)
  // Left & Right rear hinge pins protrude outward by t (x=0..t and x=W-t..W) to lock into side-wall hinge holes
  const bodyD = Math.max(t * 2, D - t);
  const pinLen = t;
  const tabLeft = (W - latchW) / 2;
  const tabRight = (W + latchW) / 2;
  const ch = Math.min(chamfer, t * 0.8, latchW * 0.25);

  const pts: Point2D[] = [
    { x: 0, y: 0 }, // Rear-left outer corner of Left Hinge Pin
    { x: W, y: 0 }, // Rear-right outer corner of Right Hinge Pin
    { x: W, y: pinLen }, // Front-right outer corner of Right Hinge Pin
    { x: W - t, y: pinLen }, // Step into main lid body right edge
    { x: W - t, y: bodyD }, // Front-right corner of main lid body (meets Front wall inner face)
    { x: tabRight, y: bodyD }, // Right root of front latch tab
    { x: tabRight, y: D - ch }, // Right side of front latch tab before 45° chamfer
    { x: tabRight - ch, y: D }, // Front-right chamfered tip (flush with Front outer face)
    { x: tabLeft + ch, y: D }, // Front-left chamfered tip
    { x: tabLeft, y: D - ch }, // Left side of front latch tab after 45° chamfer
    { x: tabLeft, y: bodyD }, // Left root of front latch tab
    { x: t, y: bodyD }, // Front-left corner of main lid body
    { x: t, y: pinLen }, // Step out to Left Hinge Pin
    { x: 0, y: pinLen }, // Front-left outer corner of Left Hinge Pin
    { x: 0, y: 0 },
  ];

  return normalizeToOrigin(cleanClosedPolygon(pts));
}

function buildSlidingLidOutline(lidW: number, lidD: number, leadChamfer: number): Point2D[] {
  // 2D y=0 is Rear leading edge (chamfered for effortless insertion into the captive double-rail channel)
  const ch = Math.min(leadChamfer, lidW * 0.12, lidD * 0.12);
  const pts: Point2D[] = [
    { x: ch, y: 0 },
    { x: lidW - ch, y: 0 },
    { x: lidW, y: ch },
    { x: lidW, y: lidD },
    { x: 0, y: lidD },
    { x: 0, y: ch },
    { x: ch, y: 0 },
  ];
  return normalizeToOrigin(cleanClosedPolygon(pts));
}

export function generateParametricBoxPanels(
  spec: ParametricBoxSpec,
  material: MaterialPreset,
  machine: MachineProfile,
  sheetConfig: SheetConfig = DEFAULT_SHEET_CONFIG
): CadPanel[] {
  const W = Math.max(30, Math.min(420, spec.widthMm));
  const D = Math.max(30, Math.min(420, spec.depthMm));
  const t = Math.max(1, Math.min(18, material.thicknessMm));
  const minH = spec.lidType === 'sliding' ? Math.max(20, Math.ceil(t * 4.5)) : 20;
  const H = Math.max(minH, Math.min(280, spec.heightMm));
  const fw = Math.max(4, Math.min(35, spec.fingerWidthMm));

  const clearance = getClearanceOffset(spec.fitMode);
  const kerfAdj = spec.kerfCompensation ? material.kerfMm - clearance : 0;

  const hasClosedTop = spec.lidType === 'finger';
  const hasSlidingLid = spec.lidType === 'sliding';
  const hasHingedLid = spec.lidType === 'hinged';

  // Exact wall heights for 100% flush laser-cut mechanical assembly:
  // - open & finger: all 4 walls reach full outer height H
  // - hinged: Front reaches full H (with stepped latch support cradle notch), Back stops at H - t (hinge clearance)
  // - sliding: Front stops at H - 2*t (supports sliding lid underside cleanly), Back & Sides reach full H (captive C-channel)
  const frontHeight = hasSlidingLid ? Math.max(10, H - 2 * t) : H;
  const backHeight = hasHingedLid ? Math.max(12, H - t) : H;
  const sideHeight = H;

  // Shared hinged lid latch width (Front cradle matches Lid front chamfered latch tab)
  const hingedLatchW = Math.min(32, Math.max(14, (W - 2 * t) * 0.25));
  // Real rotational clearance for a t×t square wooden hinge pin rotating 93° inside a round laser-cut hole
  const hingeHoleRadius = Number(((t * Math.SQRT2 + 0.32) / 2).toFixed(3));
  const hingeEarRadius = Number((hingeHoleRadius + Math.max(2.2, t * 0.78)).toFixed(3));

  const panels: CadPanel[] = [];

  // 1. Bottom panel (outer W x D, inner core (W - 2t) x (D - 2t), tabs-out on all 4 sides)
  const bottomPts = buildPanelOutline(
    W - 2 * t,
    D - 2 * t,
    t,
    fw,
    { top: 'tabs-out', right: 'tabs-out', bottom: 'tabs-out', left: 'tabs-out' },
    kerfAdj
  );
  const bSize = getBounds(bottomPts);
  const bottomPaths: VectorPath[] = [
    { id: 'bottom-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: bottomPts },
  ];

  // Add divider slots on bottom panel
  const divX = Math.max(0, Math.min(5, Math.floor(spec.dividersX)));
  const divY = Math.max(0, Math.min(5, Math.floor(spec.dividersY)));
  const slotThickness = Math.max(0.5, t - kerfAdj);

  for (let i = 1; i <= divX; i++) {
    const sx = (W / (divX + 1)) * i - slotThickness / 2;
    bottomPaths.push(makeRectPath(`bottom-slot-x-${i}-a`, sx, D * 0.25, slotThickness, D * 0.18, 'cut', true));
    bottomPaths.push(makeRectPath(`bottom-slot-x-${i}-b`, sx, D * 0.58, slotThickness, D * 0.18, 'cut', true));
  }
  for (let j = 1; j <= divY; j++) {
    const sy = (D / (divY + 1)) * j - slotThickness / 2;
    bottomPaths.push(makeRectPath(`bottom-slot-y-${j}-a`, W * 0.25, sy, W * 0.18, slotThickness, 'cut', true));
    bottomPaths.push(makeRectPath(`bottom-slot-y-${j}-b`, W * 0.58, sy, W * 0.18, slotThickness, 'cut', true));
  }

  panels.push({
    id: 'panel-bottom',
    label: 'Fundo',
    widthMm: bSize.w,
    heightMm: bSize.h,
    nestedX: 0,
    nestedY: 0,
    paths: bottomPaths,
    transform3D: {
      position: [0, t / 2, 0],
      rotation: [-Math.PI / 2, 0, 0],
      explodeVector: [0, -24, 0],
    },
  });

  // 2. Front wall (outer W x frontHeight)
  const frontTopSpec: EdgeSpec = hasClosedTop
    ? { mode: 'tabs-in' }
    : hasHingedLid
    ? {
        mode: 'flat',
        latchCradle: {
          widthMm: hingedLatchW + 0.35,
          lidThicknessMm: t,
          scoopDepthMm: Math.min(2.6, Math.max(1.5, t * 0.65)),
        },
      }
    : { mode: 'flat' };

  const frontPts = buildPanelOutline(
    W - 2 * t,
    frontHeight,
    t,
    fw,
    {
      top: frontTopSpec,
      right: 'tabs-out',
      bottom: 'tabs-in',
      left: 'tabs-out',
    },
    kerfAdj
  );
  const fSize = getBounds(frontPts);
  const frontPaths: VectorPath[] = [
    { id: 'front-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: frontPts },
  ];
  if (spec.engraveLabel.trim()) {
    const charH = Math.min(8, Math.max(3.5, frontHeight * 0.16));
    const estWidth = spec.engraveLabel.trim().length * charH * 0.85;
    const startX = Math.max(t + 4, (fSize.w - estWidth) / 2);
    const startY = Math.max(t + 4, (fSize.h - charH) / 2);
    frontPaths.push(...createTextVectorPaths(spec.engraveLabel, startX, startY, charH, 'engrave', 'front-lbl'));
  }

  panels.push({
    id: 'panel-front',
    label: hasHingedLid ? 'Frente (Encaixe Trava)' : 'Frente',
    widthMm: fSize.w,
    heightMm: fSize.h,
    nestedX: 0,
    nestedY: 0,
    paths: frontPaths,
    transform3D: {
      position: [0, frontHeight / 2, D / 2 - t / 2],
      rotation: [0, 0, 0],
      explodeVector: [0, 0, 30],
    },
  });

  // 3. Back wall (outer W x backHeight)
  const backPts = buildPanelOutline(
    W - 2 * t,
    backHeight,
    t,
    fw,
    {
      top: hasClosedTop ? 'tabs-in' : 'flat',
      right: 'tabs-out',
      bottom: 'tabs-in',
      left: 'tabs-out',
    },
    kerfAdj
  );
  const bkSize = getBounds(backPts);
  const backPaths: VectorPath[] = [
    { id: 'back-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: backPts },
  ];

  panels.push({
    id: 'panel-back',
    label: hasHingedLid ? 'Traseira (Apoio Dobradiça)' : 'Traseira',
    widthMm: bkSize.w,
    heightMm: bkSize.h,
    nestedX: 0,
    nestedY: 0,
    paths: backPaths,
    transform3D: {
      position: [0, backHeight / 2, -(D / 2 - t / 2)],
      rotation: [0, Math.PI, 0],
      explodeVector: [0, 0, -30],
    },
  });

  // 4. Left & Right walls (full outer D x sideHeight)
  // - Hinged: reinforced rounded hinge ear at rear-top corner + precision circular pivot hole for lid pins
  // - Sliding: top tabs-in for Upper Retaining Guides + real mortise through-slots at y=2*t..3*t for Lower Support Rails
  const frontTopInset = Math.max(0, sideHeight - frontHeight);
  const backTopInset = Math.max(0, sideHeight - backHeight);
  const railSpan = Math.max(12, D - 2 * t);
  const railSegCount = computeFingerSegmentCount(railSpan, fw);
  const railSegLen = railSpan / railSegCount;

  const buildSlidingMortiseSlots = (sideTag: 'left' | 'right'): VectorPath[] => {
    const slots: VectorPath[] = [];
    const slotY = 2 * t + (t - slotThickness) * 0.5;
    for (let i = 1; i < railSegCount; i += 2) {
      const slotX = t + i * railSegLen + kerfAdj * 0.5;
      const slotW = Math.max(2.5, railSegLen - kerfAdj);
      slots.push(makeRectPath(`${sideTag}-rail-slot-${i}`, slotX, slotY, slotW, slotThickness, 'cut', true));
    }
    return slots;
  };

  if (hasHingedLid) {
    const leftHinged = buildHingedSideWall('left', D, sideHeight, t, fw, backTopInset, kerfAdj, hingeEarRadius);
    const leftSize = getBounds(leftHinged.points);
    const leftOrigCx = (leftHinged.rawBounds.minX + leftHinged.rawBounds.maxX) / 2;
    const leftOrigCy = (leftHinged.rawBounds.minY + leftHinged.rawBounds.maxY) / 2;

    panels.push({
      id: 'panel-left',
      label: 'Lateral Esquerda',
      widthMm: leftSize.w,
      heightMm: leftSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: [
        { id: 'left-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: leftHinged.points },
        makeCircleHolePath('left-hinge-hole', leftHinged.holeCenter.x, leftHinged.holeCenter.y, hingeHoleRadius),
      ],
      transform3D: {
        position: [-(W / 2 - t / 2), sideHeight - leftOrigCy, leftOrigCx - D / 2],
        rotation: [0, -Math.PI / 2, 0],
        explodeVector: [-30, 0, 0],
      },
    });

    const rightHinged = buildHingedSideWall('right', D, sideHeight, t, fw, backTopInset, kerfAdj, hingeEarRadius);
    const rightSize = getBounds(rightHinged.points);
    const rightOrigCx = (rightHinged.rawBounds.minX + rightHinged.rawBounds.maxX) / 2;
    const rightOrigCy = (rightHinged.rawBounds.minY + rightHinged.rawBounds.maxY) / 2;

    panels.push({
      id: 'panel-right',
      label: 'Lateral Direita',
      widthMm: rightSize.w,
      heightMm: rightSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: [
        { id: 'right-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: rightHinged.points },
        makeCircleHolePath('right-hinge-hole', rightHinged.holeCenter.x, rightHinged.holeCenter.y, hingeHoleRadius),
      ],
      transform3D: {
        position: [W / 2 - t / 2, sideHeight - rightOrigCy, -(rightOrigCx - D / 2)],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [30, 0, 0],
      },
    });
  } else {
    const sideTopSpec: EdgeMode | EdgeSpec =
      hasClosedTop || hasSlidingLid ? { mode: 'tabs-in', insetStart: t, insetEnd: t } : 'flat';

    const leftPts = buildPanelOutline(
      D,
      sideHeight,
      t,
      fw,
      {
        top: sideTopSpec,
        // Right edge of left panel = Front (+Z), goes top -> bottom
        right: { mode: 'tabs-in', insetStart: frontTopInset, insetEnd: 0 },
        bottom: { mode: 'tabs-in', insetStart: t, insetEnd: t },
        // Left edge of left panel = Back (-Z), goes bottom -> top so top inset is insetEnd
        left: { mode: 'tabs-in', insetStart: 0, insetEnd: backTopInset },
      },
      kerfAdj
    );
    const leftSize = getBounds(leftPts);

    const rightPts = buildPanelOutline(
      D,
      sideHeight,
      t,
      fw,
      {
        top: sideTopSpec,
        // Right edge of right panel = Back (-Z), goes top -> bottom
        right: { mode: 'tabs-in', insetStart: backTopInset, insetEnd: 0 },
        bottom: { mode: 'tabs-in', insetStart: t, insetEnd: t },
        // Left edge of right panel = Front (+Z), goes bottom -> top so top inset is insetEnd
        left: { mode: 'tabs-in', insetStart: 0, insetEnd: frontTopInset },
      },
      kerfAdj
    );
    const rightSize = getBounds(rightPts);

    const leftPaths: VectorPath[] = [
      { id: 'left-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: leftPts },
      ...(hasSlidingLid ? buildSlidingMortiseSlots('left') : []),
    ];
    const rightPaths: VectorPath[] = [
      { id: 'right-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: rightPts },
      ...(hasSlidingLid ? buildSlidingMortiseSlots('right') : []),
    ];

    panels.push({
      id: 'panel-left',
      label: 'Lateral Esquerda',
      widthMm: leftSize.w,
      heightMm: leftSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: leftPaths,
      transform3D: {
        position: [-(W / 2 - t / 2), sideHeight / 2, 0],
        rotation: [0, -Math.PI / 2, 0],
        explodeVector: [-30, 0, 0],
      },
    });

    panels.push({
      id: 'panel-right',
      label: 'Lateral Direita',
      widthMm: rightSize.w,
      heightMm: rightSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: rightPaths,
      transform3D: {
        position: [W / 2 - t / 2, sideHeight / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [30, 0, 0],
      },
    });
  }

  // 4b. Captive Laser-Cut Sliding Lid Support Rails (Lower) + Retaining Guides (Upper)
  if (hasSlidingLid) {
    const railShelfW = Math.min(11, Math.max(6, t * 2.3));
    const guideShelfW = Math.min(8.5, Math.max(5, t * 1.8));

    // Lower Support Rail Left (mortise-and-tenon locked into Left wall at Y = H - 3*t .. H - 2*t)
    const railLeftPts = buildPanelOutline(
      railShelfW,
      railSpan,
      t,
      fw,
      { top: 'flat', right: 'flat', bottom: 'flat', left: 'tabs-out' },
      kerfAdj
    );
    const rlSize = getBounds(railLeftPts);
    panels.push({
      id: 'panel-rail-left',
      label: 'Trilho Apoio Esq.',
      widthMm: rlSize.w,
      heightMm: rlSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: [{ id: 'rail-left-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: railLeftPts }],
      transform3D: {
        position: [-W / 2 + (railShelfW + t) / 2, H - 2.5 * t, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [-20, 8, 0],
      },
    });

    // Lower Support Rail Right
    const railRightPts = buildPanelOutline(
      railShelfW,
      railSpan,
      t,
      fw,
      { top: 'flat', right: 'tabs-out', bottom: 'flat', left: 'flat' },
      kerfAdj
    );
    const rrSize = getBounds(railRightPts);
    panels.push({
      id: 'panel-rail-right',
      label: 'Trilho Apoio Dir.',
      widthMm: rrSize.w,
      heightMm: rrSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: [{ id: 'rail-right-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: railRightPts }],
      transform3D: {
        position: [W / 2 - (railShelfW + t) / 2, H - 2.5 * t, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [20, 8, 0],
      },
    });

    // Upper Retaining Guide Left (flush at Y = H - t .. H, finger-jointed into top edge of Left wall)
    const guideLeftPts = buildPanelOutline(
      guideShelfW,
      railSpan,
      t,
      fw,
      { top: 'flat', right: 'flat', bottom: 'flat', left: 'tabs-out' },
      kerfAdj
    );
    const glSize = getBounds(guideLeftPts);
    panels.push({
      id: 'panel-guide-left',
      label: 'Guia Superior Esq.',
      widthMm: glSize.w,
      heightMm: glSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: [{ id: 'guide-left-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: guideLeftPts }],
      transform3D: {
        position: [-W / 2 + (guideShelfW + t) / 2, H - t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [-20, 26, 0],
      },
    });

    // Upper Retaining Guide Right
    const guideRightPts = buildPanelOutline(
      guideShelfW,
      railSpan,
      t,
      fw,
      { top: 'flat', right: 'tabs-out', bottom: 'flat', left: 'flat' },
      kerfAdj
    );
    const grSize = getBounds(guideRightPts);
    panels.push({
      id: 'panel-guide-right',
      label: 'Guia Superior Dir.',
      widthMm: grSize.w,
      heightMm: grSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: [{ id: 'guide-right-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: guideRightPts }],
      transform3D: {
        position: [W / 2 - (guideShelfW + t) / 2, H - t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [20, 26, 0],
      },
    });
  }

  // 5. Lid panel (if not open) — 100% functional real laser-cut geometry + exact 3D kinematics
  if (spec.lidType !== 'open') {
    let lidPts: Point2D[];
    let lidPos: [number, number, number];
    let lidExplode: [number, number, number] = [0, 36, 0];
    let lidAnimation: NonNullable<CadPanel['transform3D']>['lidAnimation'];

    if (hasClosedTop) {
      // Finger-joint interlocking lid (outer W x D, tabs-out on all 4 sides -> 100% flush)
      lidPts = buildPanelOutline(
        W - 2 * t,
        D - 2 * t,
        t,
        fw,
        { top: 'tabs-out', right: 'tabs-out', bottom: 'tabs-out', left: 'tabs-out' },
        kerfAdj
      );
      lidPos = [0, H - t / 2, 0];
      lidAnimation = {
        kind: 'lift',
        pivotWorld: [0, H - t / 2, -(D / 2 - t)],
        openAngleRad: -0.45,
        openSlideVec: [0, Math.max(24, H * 0.45), 0],
      };
    } else if (hasHingedLid) {
      // Real hinged lid with protruding left & right rear hinge pins (t×t) + front chamfered latch tab!
      const chamfer = Math.min(2.0, t * 0.62);
      lidPts = buildHingedLidOutline(W, D, t, hingedLatchW, chamfer);
      lidPos = [0, H - t / 2, 0];
      lidAnimation = {
        kind: 'hinged',
        pivotWorld: [0, H - t / 2, -(D / 2 - t * 0.5)],
        openAngleRad: -1.62, // Pivots cleanly ~93° around the real hinge pin axis
      };
    } else {
      // Captive sliding lid gliding at Y = H - 2*t .. H - t between Lower Support Rails and Upper Guides
      const lidW = Math.max(12, W - 2 * t);
      const lidD = Math.max(12, D - t);
      const leadChamfer = Math.min(1.8, t * 0.55);
      lidPts = buildSlidingLidOutline(lidW, lidD, leadChamfer);
      lidPos = [0, H - 1.5 * t, t / 2];
      lidExplode = [0, 18, 36];
      lidAnimation = {
        kind: 'sliding',
        openSlideVec: [0, 0, D * 0.72],
      };
    }

    const lSize = getBounds(lidPts);
    const lidPaths: VectorPath[] = [
      { id: 'lid-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: lidPts },
    ];
    if (hasSlidingLid) {
      const pullR = Math.min(6.5, Math.max(4.5, lSize.w * 0.075));
      lidPaths.push(makeCircleHolePath('lid-pull-hole', lSize.w / 2, Math.max(pullR + 6, lSize.h - pullR - 6), pullR));
    }

    panels.push({
      id: 'panel-lid',
      label:
        spec.lidType === 'finger'
          ? 'Tampa (Encaixe)'
          : spec.lidType === 'sliding'
          ? 'Tampa Deslizante'
          : 'Tampa Articulada',
      widthMm: lSize.w,
      heightMm: lSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: lidPaths,
      transform3D: {
        position: lidPos,
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: lidExplode,
        lidAnimation,
      },
    });
  }

  // 6. Internal Dividers (exact inner clearance flush between floor & underside of rails/lid)
  const dividerClearTop = hasSlidingLid ? Math.max(10, H - 3 * t) : Math.min(frontHeight, backHeight);
  const innerH = Math.max(10, dividerClearTop - t);
  const innerD = Math.max(12, D - 2 * t);
  const innerW = Math.max(12, W - 2 * t);

  for (let i = 1; i <= divX; i++) {
    const pts: Point2D[] = [
      { x: 0, y: 0 },
      { x: innerD, y: 0 },
      { x: innerD, y: innerH },
      { x: 0, y: innerH },
      { x: 0, y: 0 },
    ];
    const dPaths: VectorPath[] = [
      { id: `div-x-${i}-cut`, layerId: 'layer-cut', role: 'cut', closed: true, points: pts },
    ];
    for (let j = 1; j <= divY; j++) {
      const notchX = (innerD / (divY + 1)) * j - slotThickness / 2;
      dPaths.push(makeRectPath(`div-x-${i}-notch-${j}`, notchX, 0, slotThickness, innerH * 0.5, 'cut', true));
    }
    const worldX = -W / 2 + (W / (divX + 1)) * i;
    panels.push({
      id: `panel-div-x-${i}`,
      label: `Divisória X${i}`,
      widthMm: Number(innerD.toFixed(2)),
      heightMm: Number(innerH.toFixed(2)),
      nestedX: 0,
      nestedY: 0,
      paths: dPaths,
      transform3D: {
        position: [worldX, t + innerH / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [0, 22, 0],
      },
    });
  }

  for (let j = 1; j <= divY; j++) {
    const pts: Point2D[] = [
      { x: 0, y: 0 },
      { x: innerW, y: 0 },
      { x: innerW, y: innerH },
      { x: 0, y: innerH },
      { x: 0, y: 0 },
    ];
    const dPaths: VectorPath[] = [
      { id: `div-y-${j}-cut`, layerId: 'layer-cut', role: 'cut', closed: true, points: pts },
    ];
    for (let i = 1; i <= divX; i++) {
      const notchX = (innerW / (divX + 1)) * i - slotThickness / 2;
      dPaths.push(makeRectPath(`div-y-${j}-notch-${i}`, notchX, innerH * 0.5, slotThickness, innerH * 0.5, 'cut', true));
    }
    const worldZ = -D / 2 + (D / (divY + 1)) * j;
    panels.push({
      id: `panel-div-y-${j}`,
      label: `Divisória Y${j}`,
      widthMm: Number(innerW.toFixed(2)),
      heightMm: Number(innerH.toFixed(2)),
      nestedX: 0,
      nestedY: 0,
      paths: dPaths,
      transform3D: {
        position: [0, t + innerH / 2, worldZ],
        rotation: [0, 0, 0],
        explodeVector: [0, 26, 0],
      },
    });
  }

  return packPanelsIntoSheets(panels, {
    ...sheetConfig,
    spacingMm: spec.partSpacingMm,
  });
}

/**
 * Calibration Wizards inspired by gSender & LaserGRBL:
 * 1) Kerf Gauge Comb (Pente Medidor de Kerf)
 * 2) Power x Speed Material Test Grid for TC20 20W
 */
export function generateCalibrationPanels(
  spec: CalibrationSpec,
  material: MaterialPreset,
  machine: MachineProfile,
  sheetConfig: SheetConfig = DEFAULT_SHEET_CONFIG
): CadPanel[] {
  if (spec.kind === 'kerf-comb') {
    const slots = Math.max(4, Math.min(12, spec.kerfSlots));
    const slotPitch = 14;
    const margin = 10;
    const width = margin * 2 + slots * slotPitch;
    const height = 42;
    const slotDepth = 18;
    const outline: Point2D[] = [{ x: 0, y: 0 }];

    for (let i = 0; i < slots; i++) {
      const kerfTest = spec.kerfStartMm + i * spec.kerfStepMm;
      const slotW = Math.max(0.5, material.thicknessMm - kerfTest);
      const centerX = margin + i * slotPitch + slotPitch / 2;
      const leftX = centerX - slotW / 2;
      const rightX = centerX + slotW / 2;

      outline.push({ x: Number(leftX.toFixed(3)), y: 0 });
      outline.push({ x: Number(leftX.toFixed(3)), y: slotDepth });
      outline.push({ x: Number(rightX.toFixed(3)), y: slotDepth });
      outline.push({ x: Number(rightX.toFixed(3)), y: 0 });
    }
    outline.push({ x: width, y: 0 });
    outline.push({ x: width, y: height });
    outline.push({ x: 0, y: height });
    outline.push({ x: 0, y: 0 });

    const paths: VectorPath[] = [
      { id: 'kerf-comb-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: outline },
      ...createTextVectorPaths(
        `KERF ${material.thicknessMm.toFixed(1)}MM`,
        margin,
        height - 10,
        4.5,
        'engrave',
        'comb-title'
      ),
    ];

    for (let i = 0; i < slots; i++) {
      const kerfVal = (spec.kerfStartMm + i * spec.kerfStepMm).toFixed(2);
      const cx = margin + i * slotPitch + 2;
      paths.push(...createTextVectorPaths(kerfVal, cx, slotDepth + 4, 3.0, 'engrave', `k-${i}`));
    }

    const combPanel: CadPanel = {
      id: 'panel-kerf-comb',
      label: 'Pente Calibrador de Kerf',
      widthMm: width,
      heightMm: height,
      nestedX: 12,
      nestedY: 12,
      paths,
      transform3D: {
        position: [0, material.thicknessMm / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -10, 0],
      },
    };

    const tabPanel: CadPanel = {
      id: 'panel-kerf-tab',
      label: 'Espiga de Teste',
      widthMm: 36,
      heightMm: 22,
      nestedX: 12,
      nestedY: height + 20,
      paths: [
        makeRectPath('kerf-tab-cut', 0, 0, 36, 22, 'cut', false),
        ...createTextVectorPaths('TESTE', 6, 8, 4.5, 'engrave', 'tab-lbl'),
      ],
      transform3D: {
        position: [0, 14, 0],
        rotation: [0, 0, 0],
        explodeVector: [0, 24, 0],
      },
    };

    return packPanelsIntoSheets([combPanel, tabPanel], { ...sheetConfig, spacingMm: 8 });
  }

  // Power x Speed Test Grid (gSender / LightBurn style)
  const cols = Math.max(3, Math.min(8, spec.gridCols));
  const rows = Math.max(3, Math.min(8, spec.gridRows));
  const cell = 11;
  const gap = 3;
  const headerLeft = 22;
  const headerTop = 18;
  const totalW = headerLeft + cols * (cell + gap) + 8;
  const totalH = headerTop + rows * (cell + gap) + 8;

  const paths: VectorPath[] = [
    makeRectPath('grid-outer-cut', 0, 0, totalW, totalH, 'cut', false),
    ...createTextVectorPaths(
      `TESTE ${machine.laserPowerWatts}W`,
      6,
      4,
      4.5,
      'engrave',
      'grid-title'
    ),
  ];

  for (let c = 0; c < cols; c++) {
    const pwr = Math.round(spec.powerMin + ((spec.powerMax - spec.powerMin) * c) / Math.max(1, cols - 1));
    const x = headerLeft + c * (cell + gap);
    paths.push(...createTextVectorPaths(`${pwr}%`, x + 1, headerTop - 5, 2.8, 'engrave', `p-${c}`));
  }

  for (let r = 0; r < rows; r++) {
    const spd = Math.round(spec.speedMin + ((spec.speedMax - spec.speedMin) * r) / Math.max(1, rows - 1));
    const y = headerTop + r * (cell + gap);
    paths.push(...createTextVectorPaths(`${spd}`, 4, y + 3.5, 2.8, 'engrave', `s-${r}`));

    for (let c = 0; c < cols; c++) {
      const x = headerLeft + c * (cell + gap);
      const role = r < Math.ceil(rows / 2) ? 'cut' : 'engrave';
      paths.push(makeRectPath(`cell-${r}-${c}`, x, y, cell, cell, role, true));
    }
  }

  return packPanelsIntoSheets(
    [
      {
        id: 'panel-test-grid',
        label: 'Grade Potência × Velocidade',
        widthMm: totalW,
        heightMm: totalH,
        nestedX: 12,
        nestedY: 12,
        paths,
        transform3D: {
          position: [0, material.thicknessMm / 2, 0],
          rotation: [-Math.PI / 2, 0, 0],
          explodeVector: [0, 0, 0],
        },
      },
    ],
    { ...sheetConfig, spacingMm: 8 }
  );
}
