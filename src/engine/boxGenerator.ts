import {
  CadPanel,
  CalibrationSpec,
  FitMode,
  JointStyle,
  MachineProfile,
  MaterialPreset,
  ParametricBoxSpec,
  Point2D,
  SheetConfig,
  VectorPath,
} from '../types/cad';
import { DEFAULT_SHEET_CONFIG, packPanelsIntoSheets } from './sheetEngine';

export function getClearanceOffset(fitMode: FitMode): number {
  // Always positive light clearance — slots NEVER drop below programmed material thickness
  if (fitMode === 'press') return 0.05; // Firme com micro-folga (+0.05 mm -> 3.05 mm em MDF 3mm)
  if (fitMode === 'slip') return 0.20; // Folgado / deslizante (+0.20 mm -> 3.20 mm em MDF 3mm)
  return 0.10; // glue / Padrão · Folga Leve (+0.10 mm -> 3.10 mm em MDF 3mm)
}

export function getEffectiveClearanceOffset(spec: ParametricBoxSpec): number {
  if (typeof spec.fitStrength === 'number' && Number.isFinite(spec.fitStrength)) {
    // -1.0 (Bem Folgado) => +0.22mm; 0 (Padrão · Folga Leve) => +0.10mm; +1.0 (Mais Firme) => +0.05mm
    // NEVER negative, NEVER shrinks any hole/slot below material thickness!
    const s = Math.max(-1, Math.min(1, spec.fitStrength));
    return Number((s >= 0 ? 0.10 - s * 0.05 : 0.10 - s * 0.12).toFixed(3));
  }
  return getClearanceOffset(spec.fitMode);
}

/**
 * Single-source-of-truth mortise slot / half-lap notch width calculator.
 * HARD GUARANTEE: NEVER returns a value smaller than `materialThicknessMm`,
 * and always preserves at least +0.05 mm of positive light clearance.
 */
export function computeSafeSlotWidthMm(
  materialThicknessMm: number,
  clearanceMm: number
): number {
  const t = Math.max(1.0, Number.isFinite(materialThicknessMm) ? materialThicknessMm : 3.0);
  const safeClearance = Math.max(0.05, Number.isFinite(clearanceMm) ? clearanceMm : 0.10);
  return Number((t + safeClearance).toFixed(3));
}

/**
 * Gentle male-tab kerf expansion that never over-tightens against positive-clearance slots.
 */
export function computeSafeTabKerfExpandMm(
  materialKerfMm: number,
  clearanceMm: number,
  kerfCompensation: boolean
): number {
  if (!kerfCompensation) return 0;
  const k = Math.max(0, Math.min(0.4, Number.isFinite(materialKerfMm) ? materialKerfMm : 0.14));
  const c = Math.max(0.05, Number.isFinite(clearanceMm) ? clearanceMm : 0.10);
  // Apply gentle half-kerf on male tabs (capped <= 0.08 mm) and taper off for slip fits
  const raw = Math.min(k * 0.5, 0.08) - Math.max(0, c - 0.10) * 0.5;
  return Number(Math.max(0, raw).toFixed(3));
}

export function computeAutoFingerWidth(
  widthMm: number,
  depthMm: number,
  heightMm: number,
  thicknessMm: number
): number {
  const minDim = Math.min(widthMm, depthMm, heightMm);
  const raw = Math.max(thicknessMm * 3, Math.min(20, minDim / 9));
  return Math.max(8, Math.min(22, Math.round(raw)));
}

export function resolveEffectiveFingerWidth(
  spec: ParametricBoxSpec,
  thicknessMm: number
): number {
  if (spec.autoTabWidth) {
    return computeAutoFingerWidth(spec.widthMm, spec.depthMm, spec.heightMm, thicknessMm);
  }
  return Math.max(4, Math.min(40, spec.fingerWidthMm || 12));
}

type EdgeMode = 'flat' | 'tabs-out' | 'tabs-in';

interface TabInterval {
  start: number;
  end: number;
}

function computeFingerSegmentCount(len: number, fingerWidth: number): number {
  let count = Math.max(3, Math.floor(len / Math.max(4, fingerWidth)));
  if (count % 2 === 0) count -= 1;
  if (count < 3) count = 3;
  return count;
}

/**
 * Computes exact tab intervals along an edge of length `len` for protruding `tabs-out` edges
 * and matching mortise slots (supporting optional crossing exclusion zones for intersecting dividers).
 */
function computeEdgeTabIntervals(
  len: number,
  thickness: number,
  fingerWidth: number,
  avoidZones: Array<{ center: number; halfWidth: number }> = []
): TabInterval[] {
  if (len < thickness * 2.5) return [];
  const count = computeFingerSegmentCount(len, fingerWidth);
  const segLen = len / count;
  const intervals: TabInterval[] = [];

  for (let i = 1; i < count; i += 2) {
    const start = i * segLen;
    const end = (i + 1) * segLen;
    const blocked = avoidZones.some(
      (z) => end > z.center - z.halfWidth && start < z.center + z.halfWidth
    );
    if (!blocked) {
      intervals.push({ start, end });
    }
  }
  return intervals;
}

/**
 * Emits a protruding male tab segment from `adjStart` to `adjEnd` along `(x0,y0) + along*(ux,uy) + depth*(nx,ny)`
 * using the active JointStyle (fingers, flex-tabs with spring relief slits, chamfered lead-in, or t-slot).
 */
function appendProtrudingTabPoints(
  pts: Point2D[],
  x0: number,
  y0: number,
  ux: number,
  uy: number,
  nx: number,
  ny: number,
  adjStart: number,
  adjEnd: number,
  thickness: number,
  jointStyle: JointStyle
): void {
  const pt = (along: number, out: number): Point2D => ({
    x: x0 + ux * along + nx * out,
    y: y0 + uy * along + ny * out,
  });

  const tabSpan = adjEnd - adjStart;

  if (jointStyle === 'flex-tabs' && tabSpan >= Math.max(5.5, thickness * 1.7)) {
    // Real laser-cuttable Flex Tab (two integral spring arms separated by narrow relief slits
    // extending slightly into the panel shoulder, matching snap-fit press geometry!)
    const slitW = Math.min(0.65, Math.max(0.38, tabSpan * 0.055));
    const earW = Math.max(1.35, Math.min(tabSpan * 0.24, thickness * 0.88));
    const coreW = tabSpan - 2 * earW - 2 * slitW;

    if (coreW >= 1.2) {
      const ch = Math.min(0.55, earW * 0.35, thickness * 0.22);
      const slitBottom = -Math.min(thickness * 0.34, 1.35);
      // Slight +0.06mm outward spring flare on outer tips for snug glue-free grip
      const springFlare = 0.06;

      pts.push(pt(adjStart, 0));
      pts.push(pt(adjStart - springFlare, thickness - ch));
      pts.push(pt(adjStart + ch, thickness));
      pts.push(pt(adjStart + earW, thickness));
      pts.push(pt(adjStart + earW, slitBottom));
      pts.push(pt(adjStart + earW + slitW, slitBottom));
      pts.push(pt(adjStart + earW + slitW, thickness));
      pts.push(pt(adjEnd - earW - slitW, thickness));
      pts.push(pt(adjEnd - earW - slitW, slitBottom));
      pts.push(pt(adjEnd - earW, slitBottom));
      pts.push(pt(adjEnd - earW, thickness));
      pts.push(pt(adjEnd - ch, thickness));
      pts.push(pt(adjEnd + springFlare, thickness - ch));
      pts.push(pt(adjEnd, 0));
      return;
    }
  }

  if (jointStyle === 'chamfered' && tabSpan >= 4) {
    // 45° lead-in chamfered tab tips for rapid splinter-free assembly
    const ch = Math.min(0.95, thickness * 0.32, tabSpan * 0.22);
    pts.push(pt(adjStart, 0));
    pts.push(pt(adjStart, thickness - ch));
    pts.push(pt(adjStart + ch, thickness));
    pts.push(pt(adjEnd - ch, thickness));
    pts.push(pt(adjEnd, thickness - ch));
    pts.push(pt(adjEnd, 0));
    return;
  }

  // Standard rectangular finger tab (also used by t-slot for shear alignment)
  pts.push(pt(adjStart, 0));
  pts.push(pt(adjStart, thickness));
  pts.push(pt(adjEnd, thickness));
  pts.push(pt(adjEnd, 0));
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
  kerfAdj: number,
  jointStyle: JointStyle = 'fingers',
  allowTSlot = false,
  avoidZones: Array<{ center: number; halfWidth: number }> = []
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

  const pt = (along: number, out: number): Point2D => ({
    x: x0 + ux * along + nx * out,
    y: y0 + uy * along + ny * out,
  });

  // Keep odd number of segments >= 3 so corners are symmetric
  const count = computeFingerSegmentCount(len, fingerWidth);
  const segLen = len / count;
  const pts: Point2D[] = [];

  if (mode === 'tabs-out') {
    const halfComp = kerfAdj * 0.5;
    for (let i = 1; i < count; i += 2) {
      const tStart = i * segLen;
      const tEnd = (i + 1) * segLen;
      const blocked = avoidZones.some(
        (z) => tEnd > z.center - z.halfWidth && tStart < z.center + z.halfWidth
      );
      if (blocked) continue;

      const adjStart = Math.max(0.1, tStart - halfComp);
      const adjEnd = Math.min(len - 0.1, tEnd + halfComp);
      appendProtrudingTabPoints(
        pts,
        x0,
        y0,
        ux,
        uy,
        nx,
        ny,
        adjStart,
        adjEnd,
        thickness,
        jointStyle
      );
    }
    pts.push({ x: x1, y: y1 });
  } else {
    // mode === 'tabs-in'
    const midIdx = Math.floor(count / 2);
    const canCutTSlot =
      jointStyle === 't-slot' &&
      allowTSlot &&
      len >= 28 &&
      thickness >= 2.2 &&
      segLen >= 7.2 &&
      midIdx % 2 === 0;

    for (let i = 0; i < count; i++) {
      const isTooth = i % 2 === 0;
      const tStart = i * segLen;
      const tEnd = (i + 1) * segLen;
      // Positive clearance: widen female recesses (+recessClear) & slim adjacent teeth symmetrically
      const halfRecessClear = Math.max(0.025, Math.abs(kerfAdj) * 0.5);
      const adjStart = i === 0 ? 0 : isTooth ? tStart + halfRecessClear : tStart - halfRecessClear;
      const adjEnd = i === count - 1 ? len : isTooth ? tEnd - halfRecessClear : tEnd + halfRecessClear;
      const depth = isTooth ? 0 : -thickness;

      if (isTooth && canCutTSlot && i === midIdx) {
        // Captive M3 (>= 4.2mm) or M2 (2.2..4.19mm) T-slot nut pocket centered in the middle flat tooth
        const useM3 = thickness >= 4.2;
        const center = (adjStart + adjEnd) / 2;
        const stemHalf = useM3 ? 1.55 : 1.05; // 3.1mm M3 / 2.1mm M2 clearance
        const nutHalf = useM3 ? 2.8 : 2.15; // 5.6mm M3 / 4.3mm M2 hex nut flat-to-flat
        const neckDepth = Math.max(2.2, thickness * 0.9);
        const nutThick = useM3 ? 2.5 : 1.8;
        const tailDepth = useM3 ? 1.8 : 1.4;

        pts.push(pt(adjStart, 0));
        pts.push(pt(center - stemHalf, 0));
        pts.push(pt(center - stemHalf, -neckDepth));
        pts.push(pt(center - nutHalf, -neckDepth));
        pts.push(pt(center - nutHalf, -(neckDepth + nutThick)));
        pts.push(pt(center - stemHalf, -(neckDepth + nutThick)));
        pts.push(pt(center - stemHalf, -(neckDepth + nutThick + tailDepth)));
        pts.push(pt(center + stemHalf, -(neckDepth + nutThick + tailDepth)));
        pts.push(pt(center + stemHalf, -(neckDepth + nutThick)));
        pts.push(pt(center + nutHalf, -(neckDepth + nutThick)));
        pts.push(pt(center + nutHalf, -neckDepth));
        pts.push(pt(center + stemHalf, -neckDepth));
        pts.push(pt(center + stemHalf, 0));
        pts.push(pt(adjEnd, 0));
        continue;
      }

      const pA = pt(adjStart, depth);
      const pB = pt(adjEnd, depth);
      if (i === 0 && Math.abs(depth) > 0.001) {
        pts.push(pA);
      } else if (i > 0) {
        pts.push(pA);
      }
      pts.push(pB);
    }
  }

  // Ensure exact terminal corner
  const last = pts[pts.length - 1];
  if (!last || Math.hypot(last.x - x1, last.y - y1) > 0.001) {
    pts.push({ x: x1, y: y1 });
  }
  return pts;
}

interface HalfLapNotchSpec {
  centerAlong: number; // Distance along directed edge from (x0,y0)
  widthMm: number;
  depthMm: number;
}

interface EdgeSpec {
  mode: EdgeMode;
  insetStart?: number; // Flat corner margin at edge start before finger joints begin
  insetEnd?: number; // Flat corner margin at edge end after finger joints finish
  allowTSlot?: boolean;
  /**
   * Stepped front latch cradle notch for hinged lids
   */
  latchCradle?: {
    widthMm: number;
    lidThicknessMm: number;
    scoopDepthMm: number;
  };
  /**
   * Integrated half-lap crossing notches for interlocking internal dividers (zero duplicate cut overlaps)
   */
  halfLapNotches?: HalfLapNotchSpec[];
}

function buildDetailedEdge(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  fingerWidth: number,
  spec: EdgeSpec,
  kerfAdj: number,
  jointStyle: JointStyle = 'fingers'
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

  const ptInward = (along: number, inward: number): Point2D => ({
    x: x0 + ux * along - nx * inward,
    y: y0 + uy * along - ny * inward,
  });

  if (spec.mode === 'flat') {
    if (spec.halfLapNotches && spec.halfLapNotches.length > 0) {
      const sorted = spec.halfLapNotches
        .slice()
        .sort((a, b) => a.centerAlong - b.centerAlong);
      const out: Point2D[] = [];
      for (const n of sorted) {
        const a = Math.max(0.5, n.centerAlong - n.widthMm / 2);
        const b = Math.min(len - 0.5, n.centerAlong + n.widthMm / 2);
        if (b <= a + 0.2) continue;
        out.push(ptInward(a, 0));
        out.push(ptInward(a, n.depthMm));
        out.push(ptInward(b, n.depthMm));
        out.push(ptInward(b, 0));
      }
      out.push({ x: x1, y: y1 });
      return out;
    }

    if (spec.latchCradle && len > spec.latchCradle.widthMm + 8) {
      const nw = spec.latchCradle.widthMm;
      const lt = spec.latchCradle.lidThicknessMm;
      const scoop = spec.latchCradle.scoopDepthMm;
      const a = (len - nw) / 2;
      const b = (len + nw) / 2;
      const shoulderW = Math.max(3.2, nw * 0.24);
      const bevel = Math.min(1.6, Math.max(0.8, scoop * 0.65));
      const innerSpan = nw - 2 * shoulderW;

      if (innerSpan > bevel * 2 + 2.5 && scoop >= 0.8) {
        return [
          ptInward(a, 0),
          ptInward(a, lt),
          ptInward(a + shoulderW, lt),
          ptInward(a + shoulderW + bevel, lt + scoop),
          ptInward(b - shoulderW - bevel, lt + scoop),
          ptInward(b - shoulderW, lt),
          ptInward(b, lt),
          ptInward(b, 0),
          { x: x1, y: y1 },
        ];
      }

      return [
        ptInward(a, 0),
        ptInward(a, lt),
        ptInward(b, lt),
        ptInward(b, 0),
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

  // If this tabs-out edge ALSO carries half-lap crossing notches (e.g., bottom of Divisória Y),
  // interleave non-colliding finger tabs AND crossing notches monotonically in a single clean closed contour!
  if (spec.mode === 'tabs-out' && spec.halfLapNotches && spec.halfLapNotches.length > 0) {
    const notches = spec.halfLapNotches
      .map((n) => ({
        center: n.centerAlong - insetStart,
        width: n.widthMm,
        depth: n.depthMm,
      }))
      .filter((n) => n.center > 1 && n.center < innerLen - 1)
      .sort((a, b) => a.center - b.center);

    const avoidZones = notches.map((n) => ({
      center: n.center,
      halfWidth: n.width * 0.5 + 1.2,
    }));

    const tabIntervals = computeEdgeTabIntervals(innerLen, thickness, fingerWidth, avoidZones);

    type EdgeFeature =
      | { kind: 'tab'; start: number; end: number }
      | { kind: 'notch'; start: number; end: number; depth: number };

    const halfComp = kerfAdj * 0.5;
    const features: EdgeFeature[] = [
      ...tabIntervals.map((iv) => ({
        kind: 'tab' as const,
        start: Math.max(0.1, iv.start - halfComp),
        end: Math.min(innerLen - 0.1, iv.end + halfComp),
      })),
      ...notches.map((n) => ({
        kind: 'notch' as const,
        start: Math.max(0.2, n.center - n.width / 2),
        end: Math.min(innerLen - 0.2, n.center + n.width / 2),
        depth: n.depth,
      })),
    ].sort((a, b) => a.start - b.start);

    const pts: Point2D[] = [];
    if (insetStart > 0.001) {
      pts.push({ x: sx, y: sy });
    }
    for (const f of features) {
      if (f.kind === 'tab') {
        appendProtrudingTabPoints(
          pts,
          sx,
          sy,
          ux,
          uy,
          nx,
          ny,
          f.start,
          f.end,
          thickness,
          jointStyle
        );
      } else {
        const pIn = (along: number, inward: number): Point2D => ({
          x: sx + ux * along - nx * inward,
          y: sy + uy * along - ny * inward,
        });
        pts.push(pIn(f.start, 0));
        pts.push(pIn(f.start, f.depth));
        pts.push(pIn(f.end, f.depth));
        pts.push(pIn(f.end, 0));
      }
    }
    pts.push({ x: x1, y: y1 });
    return pts;
  }

  const pts: Point2D[] = [];
  if (insetStart > 0.001) {
    pts.push({ x: sx, y: sy });
  }
  pts.push(
    ...buildFingerEdge(
      sx,
      sy,
      ex,
      ey,
      thickness,
      fingerWidth,
      spec.mode,
      kerfAdj,
      jointStyle,
      Boolean(spec.allowTSlot)
    )
  );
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
  kerfAdj: number,
  jointStyle: JointStyle = 'fingers'
): Point2D[] {
  const top = normalizeEdgeSpec(edges.top);
  const right = normalizeEdgeSpec(edges.right);
  const bottom = normalizeEdgeSpec(edges.bottom);
  const left = normalizeEdgeSpec(edges.left);

  // Base inner rectangle sits inset by t on edges that protrude outward, so panel bbox starts cleanly at (0,0)
  const ox = left.mode === 'tabs-out' ? t : 0;
  const oy = top.mode === 'tabs-out' ? t : 0;

  const pts: Point2D[] = [{ x: ox, y: oy }];
  pts.push(...buildDetailedEdge(ox, oy, ox + w, oy, t, fingerW, top, kerfAdj, jointStyle));
  pts.push(...buildDetailedEdge(ox + w, oy, ox + w, oy + h, t, fingerW, right, kerfAdj, jointStyle));
  pts.push(...buildDetailedEdge(ox + w, oy + h, ox, oy + h, t, fingerW, bottom, kerfAdj, jointStyle));
  pts.push(...buildDetailedEdge(ox, oy + h, ox, oy, t, fingerW, left, kerfAdj, jointStyle));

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

function makeCircleHolePath(id: string, cx: number, cy: number, r: number, label?: string): VectorPath {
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
    label,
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
  rEar: number,
  jointStyle: JointStyle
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
    const pTop: Point2D = { x: cx + dxTop, y: 0 };
    const pBack: Point2D = { x: 0, y: cy + dyBack };

    rawPts.push(pTop);
    rawPts.push({ x: D, y: 0 });
    rawPts.push(
      ...buildDetailedEdge(
        D,
        0,
        D,
        H,
        t,
        fw,
        { mode: 'tabs-in', insetStart: 0, insetEnd: 0, allowTSlot: true },
        kerfAdj,
        jointStyle
      )
    );
    rawPts.push(
      ...buildDetailedEdge(
        D,
        H,
        0,
        H,
        t,
        fw,
        { mode: 'tabs-in', insetStart: t, insetEnd: t, allowTSlot: true },
        kerfAdj,
        jointStyle
      )
    );

    const backEdge = buildDetailedEdge(
      0,
      H,
      0,
      0,
      t,
      fw,
      { mode: 'tabs-in', insetStart: 0, insetEnd: backTopInset, allowTSlot: true },
      kerfAdj,
      jointStyle
    );
    const keptBack = backEdge.filter((p) => p.y > pBack.y + 0.05);
    rawPts.push(...keptBack);
    const lastKept = keptBack[keptBack.length - 1];
    if (lastKept && Math.abs(lastKept.x) > 0.05) {
      rawPts.push({ x: 0, y: lastKept.y });
    }
    rawPts.push(pBack);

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
    const pTop: Point2D = { x: cx - dxTop, y: 0 };
    const pBack: Point2D = { x: D, y: cy + dyBack };

    rawPts.push({ x: 0, y: 0 });
    rawPts.push(pTop);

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

    const backEdge = buildDetailedEdge(
      D,
      0,
      D,
      H,
      t,
      fw,
      { mode: 'tabs-in', insetStart: backTopInset, insetEnd: 0, allowTSlot: true },
      kerfAdj,
      jointStyle
    );
    const keptBack = backEdge.filter((p) => p.y > pBack.y + 0.05);
    const firstKept = keptBack[0];
    if (firstKept && Math.abs(firstKept.x - D) > 0.05) {
      rawPts.push({ x: D, y: firstKept.y });
    }
    rawPts.push(...keptBack);

    rawPts.push(
      ...buildDetailedEdge(
        D,
        H,
        0,
        H,
        t,
        fw,
        { mode: 'tabs-in', insetStart: t, insetEnd: t, allowTSlot: true },
        kerfAdj,
        jointStyle
      )
    );
    rawPts.push(
      ...buildDetailedEdge(
        0,
        H,
        0,
        0,
        t,
        fw,
        { mode: 'tabs-in', insetStart: 0, insetEnd: 0, allowTSlot: true },
        kerfAdj,
        jointStyle
      )
    );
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
  const bodyD = Math.max(t * 2, D - t);
  const pinLen = t;
  const tabLeft = (W - latchW) / 2;
  const tabRight = (W + latchW) / 2;
  const ch = Math.min(chamfer, t * 0.8, latchW * 0.25);

  const pts: Point2D[] = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: pinLen },
    { x: W - t, y: pinLen },
    { x: W - t, y: bodyD },
    { x: tabRight, y: bodyD },
    { x: tabRight, y: D - ch },
    { x: tabRight - ch, y: D },
    { x: tabLeft + ch, y: D },
    { x: tabLeft, y: D - ch },
    { x: tabLeft, y: bodyD },
    { x: t, y: bodyD },
    { x: t, y: pinLen },
    { x: 0, y: pinLen },
    { x: 0, y: 0 },
  ];

  return normalizeToOrigin(cleanClosedPolygon(pts));
}

function buildSlidingLidOutline(lidW: number, lidD: number, leadChamfer: number): Point2D[] {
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

function buildRoundedBackCheek(D: number, H: number, R: number, segs = 12): Point2D[] {
  const pts: Point2D[] = [
    { x: 0, y: 0 },
    { x: D - R, y: 0 },
  ];
  // Top-right rounded corner (center D-R, R, angles -PI/2 -> 0)
  for (let i = 1; i <= segs; i++) {
    const a = -Math.PI / 2 + (i / segs) * (Math.PI / 2);
    pts.push({
      x: Number((D - R + Math.cos(a) * R).toFixed(3)),
      y: Number((R + Math.sin(a) * R).toFixed(3)),
    });
  }
  // Vertical back flat
  pts.push({ x: D, y: H - R });
  // Bottom-right rounded corner (center D-R, H-R, angles 0 -> PI/2)
  for (let i = 1; i <= segs; i++) {
    const a = (i / segs) * (Math.PI / 2);
    pts.push({
      x: Number((D - R + Math.cos(a) * R).toFixed(3)),
      y: Number((H - R + Math.sin(a) * R).toFixed(3)),
    });
  }
  pts.push({ x: 0, y: H });
  pts.push({ x: 0, y: 0 });
  return pts;
}

function buildLivingHingeSlits(
  panelW: number,
  yStart: number,
  yEnd: number,
  t: number
): VectorPath[] {
  const paths: VectorPath[] = [];
  const edgeMargin = Math.max(5.5, t * 1.4 + 1.5);
  const bridgeMm = Math.max(3.6, t * 0.9);
  const pitchMm = Math.max(3.8, t >= 5 ? 4.8 : 3.8);
  const spanX = panelW - edgeMargin * 2;
  if (spanX < 18) return paths;

  const rowCount = Math.max(3, Math.floor((yEnd - yStart) / pitchMm));
  const actualPitch = (yEnd - yStart) / rowCount;

  for (let r = 0; r <= rowCount; r++) {
    const y = Number((yStart + r * actualPitch).toFixed(3));
    if (r % 2 === 0) {
      // Single centered slit leaving generous side bridges
      const x0 = Number((edgeMargin + bridgeMm * 0.6).toFixed(3));
      const x1 = Number((panelW - edgeMargin - bridgeMm * 0.6).toFixed(3));
      if (x1 - x0 >= 6) {
        paths.push({
          id: `lh-slit-${Math.round(yStart)}-${r}-c`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: false,
          isHole: false,
          source: 'pattern',
          label: 'open-pattern-slit',
          points: [
            { x: x0, y },
            { x: x1, y },
          ],
        });
      }
    } else {
      // Two flanking slits leaving a strong central spine bridge
      const mid = panelW * 0.5;
      const lx1 = Number((mid - bridgeMm * 0.6).toFixed(3));
      const rx0 = Number((mid + bridgeMm * 0.6).toFixed(3));
      if (lx1 - edgeMargin >= 5) {
        paths.push({
          id: `lh-slit-${Math.round(yStart)}-${r}-l`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: false,
          isHole: false,
          source: 'pattern',
          label: 'open-pattern-slit',
          points: [
            { x: Number(edgeMargin.toFixed(3)), y },
            { x: lx1, y },
          ],
        });
      }
      if (panelW - edgeMargin - rx0 >= 5) {
        paths.push({
          id: `lh-slit-${Math.round(yStart)}-${r}-r`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: false,
          isHole: false,
          source: 'pattern',
          label: 'open-pattern-slit',
          points: [
            { x: rx0, y },
            { x: Number((panelW - edgeMargin).toFixed(3)), y },
          ],
        });
      }
    }
  }
  return paths;
}

function generateLivingHingeBoxPanels(
  spec: ParametricBoxSpec,
  material: MaterialPreset,
  sheetConfig: SheetConfig
): CadPanel[] {
  const t = Math.max(1.5, Math.min(12, material.thicknessMm));
  const isInternal = spec.dimensionMode === 'internal';
  const W = Math.max(55, Math.min(600, isInternal ? spec.widthMm + 2 * t : spec.widthMm));
  const D = Math.max(50, Math.min(500, isInternal ? spec.depthMm + 2 * t : spec.depthMm));
  const H = Math.max(36, Math.min(400, isInternal ? spec.heightMm + 2 * t : spec.heightMm));

  const clearance = getEffectiveClearanceOffset(spec);
  const slotT = computeSafeSlotWidthMm(t, clearance);
  const R = Math.max(10, Math.min(24, Math.min(H, D) * 0.28));
  const arcLen = Number(((Math.PI / 2) * R).toFixed(2));
  const flatBottom = Math.max(16, Number((D - R).toFixed(2)));
  const flatBack = Math.max(12, Number((H - 2 * R).toFixed(2)));
  const flatTop = flatBottom;
  const shellLen = Number((flatBottom + arcLen + flatBack + arcLen + flatTop).toFixed(2));

  // Unwrapped flexible wrap shell (bottom -> lower curve -> back -> upper curve -> top)
  const shellOutline: Point2D[] = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: shellLen },
    { x: 0, y: shellLen },
    { x: 0, y: 0 },
  ];

  // Add subtle fold guide score lines framing both living-hinge zones
  const lowerBendStart = flatBottom;
  const lowerBendEnd = flatBottom + arcLen;
  const upperBendStart = lowerBendEnd + flatBack;
  const upperBendEnd = upperBendStart + arcLen;

  const shellPaths: VectorPath[] = [
    {
      id: 'lh-shell-cut',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      points: shellOutline,
    },
    {
      id: 'lh-guide-1',
      layerId: 'layer-score',
      role: 'score',
      closed: false,
      points: [
        { x: 1, y: lowerBendStart },
        { x: W - 1, y: lowerBendStart },
      ],
    },
    {
      id: 'lh-guide-2',
      layerId: 'layer-score',
      role: 'score',
      closed: false,
      points: [
        { x: 1, y: lowerBendEnd },
        { x: W - 1, y: lowerBendEnd },
      ],
    },
    {
      id: 'lh-guide-3',
      layerId: 'layer-score',
      role: 'score',
      closed: false,
      points: [
        { x: 1, y: upperBendStart },
        { x: W - 1, y: upperBendStart },
      ],
    },
    {
      id: 'lh-guide-4',
      layerId: 'layer-score',
      role: 'score',
      closed: false,
      points: [
        { x: 1, y: upperBendEnd },
        { x: W - 1, y: upperBendEnd },
      ],
    },
    ...buildLivingHingeSlits(W, lowerBendStart + 2.2, lowerBendEnd - 2.2, t),
    ...buildLivingHingeSlits(W, upperBendStart + 2.2, upperBendEnd - 2.2, t),
  ];

  // Side cheeks with matching rounded back corners + recessed mortise slots for front wall alignment
  const cheekPts = buildRoundedBackCheek(D, H, R, 12);
  const frontSlotInset = Math.max(4, t * 0.9);
  const frontH = Math.max(18, H - 2 * t);
  const slotSpan = Math.max(8, Math.min(20, frontH * 0.36));
  const buildCheekPaths = (prefix: string): VectorPath[] => {
    const out: VectorPath[] = [
      {
        id: `${prefix}-cut`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        points: cheekPts.map((p) => ({ ...p })),
      },
      {
        id: `${prefix}-front-slot`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        label: 'slot-front',
        points: [
          { x: frontSlotInset, y: (H - slotSpan) * 0.5 },
          { x: frontSlotInset + slotT, y: (H - slotSpan) * 0.5 },
          { x: frontSlotInset + slotT, y: (H + slotSpan) * 0.5 },
          { x: frontSlotInset, y: (H + slotSpan) * 0.5 },
          { x: frontSlotInset, y: (H - slotSpan) * 0.5 },
        ],
      },
      // Engraved crease reference line indicating inner curve radius
      {
        id: `${prefix}-crease`,
        layerId: 'layer-score',
        role: 'score',
        closed: false,
        points: [
          { x: D - R, y: t + 2 },
          { x: D - R, y: H - t - 2 },
        ],
      },
    ];
    return out;
  };

  // Front wall with two matching male side tabs fitting cheek mortises cleanly
  const tabY0 = (frontH - slotSpan) * 0.5;
  const tabY1 = (frontH + slotSpan) * 0.5;
  const innerW = W - 2 * t;
  const frontPts: Point2D[] = [
    { x: t, y: 0 },
    { x: t + innerW, y: 0 },
    { x: t + innerW, y: tabY0 },
    { x: t + innerW + t, y: tabY0 },
    { x: t + innerW + t, y: tabY1 },
    { x: t + innerW, y: tabY1 },
    { x: t + innerW, y: frontH },
    { x: t, y: frontH },
    { x: t, y: tabY1 },
    { x: 0, y: tabY1 },
    { x: 0, y: tabY0 },
    { x: t, y: tabY0 },
    { x: t, y: 0 },
  ];
  const pullR = Math.min(6, Math.max(4, Math.min(innerW, frontH) * 0.1));
  const frontPaths: VectorPath[] = [
    {
      id: 'lh-front-cut',
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      points: frontPts,
    },
  ];
  if (frontH >= pullR * 4 + 12 && innerW >= pullR * 4 + 12) {
    frontPaths.push(
      makeCircleHolePath('lh-front-pull', W * 0.5, Math.max(pullR + 6, frontH * 0.28), pullR)
    );
  }

  // Structural flat floor & flat lid preview panels so 3D assembly depicts the closed curved box cleanly
  const panels: CadPanel[] = [
    {
      id: 'panel-lh-shell',
      label: 'Capa Curva (Living Hinge)',
      widthMm: W,
      heightMm: shellLen,
      nestedX: 0,
      nestedY: 0,
      paths: shellPaths,
      transform3D: {
        // Represent folded shell flat along the base footprint in 3D preview
        position: [0, t * 0.5, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, 32, -26],
      },
    },
    {
      id: 'panel-left',
      label: 'Lateral Esq. (Curva)',
      widthMm: D,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: buildCheekPaths('lh-left'),
      transform3D: {
        position: [-(W / 2 - t / 2), H / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [-28, 0, 0],
      },
    },
    {
      id: 'panel-right',
      label: 'Lateral Dir. (Curva)',
      widthMm: D,
      heightMm: H,
      nestedX: 0,
      nestedY: 0,
      paths: buildCheekPaths('lh-right'),
      transform3D: {
        position: [W / 2 - t / 2, H / 2, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [28, 0, 0],
      },
    },
    {
      id: 'panel-front',
      label: 'Frente',
      widthMm: W,
      heightMm: frontH,
      nestedX: 0,
      nestedY: 0,
      paths: frontPaths,
      transform3D: {
        position: [0, H / 2, D / 2 - frontSlotInset - t * 0.5],
        rotation: [0, 0, 0],
        explodeVector: [0, 0, 28],
      },
    },
  ];

  // Note: panel-lh-shell heightMm is shellLen (unwrapped) which can be > 400mm for huge boxes,
  // so cap sheet nesting spacing smoothly.
  return packPanelsIntoSheets(panels, {
    ...sheetConfig,
    spacingMm: spec.partSpacingMm,
  });
}

export function generateParametricBoxPanels(
  spec: ParametricBoxSpec,
  material: MaterialPreset,
  machine: MachineProfile,
  sheetConfig: SheetConfig = DEFAULT_SHEET_CONFIG
): CadPanel[] {
  if (spec.lidType === 'living-hinge') {
    return generateLivingHingeBoxPanels(spec, material, sheetConfig);
  }
  const t = Math.max(1, Math.min(18, material.thicknessMm));
  const isInternalDims = spec.dimensionMode === 'internal';
  const hasClosedTop = spec.lidType === 'finger';
  const hasSlidingLid = spec.lidType === 'sliding';
  const hasHingedLid = spec.lidType === 'hinged';

  const rawW = isInternalDims ? spec.widthMm + 2 * t : spec.widthMm;
  const rawD = isInternalDims ? spec.depthMm + 2 * t : spec.depthMm;
  const topThicknessExtra =
    spec.lidType === 'open' ? t : hasSlidingLid ? 3 * t : 2 * t;
  const rawH = isInternalDims ? spec.heightMm + topThicknessExtra : spec.heightMm;

  const W = Math.max(30, Math.min(1200, rawW));
  const D = Math.max(30, Math.min(1200, rawD));
  const minH = hasSlidingLid ? Math.max(20, Math.ceil(t * 4.5)) : 20;
  const H = Math.max(minH, Math.min(600, rawH));

  const jointStyle: JointStyle = spec.jointStyle ?? 'fingers';
  const fw = resolveEffectiveFingerWidth({ ...spec, widthMm: W, depthMm: D, heightMm: H }, t);

  const clearance = getEffectiveClearanceOffset(spec);
  const kerfAdj = computeSafeTabKerfExpandMm(material.kerfMm, clearance, spec.kerfCompensation);

  // Exact wall heights for 100% flush laser-cut mechanical assembly
  const frontHeight = hasSlidingLid ? Math.max(10, H - 2 * t) : H;
  const backHeight = hasHingedLid ? Math.max(12, H - t) : H;
  const sideHeight = H;

  const hingedLatchW = Math.min(32, Math.max(14, (W - 2 * t) * 0.25));
  const hingeHoleRadius = Number(((t * Math.SQRT2 + 0.32) / 2).toFixed(3));
  const hingeEarRadius = Number((hingeHoleRadius + Math.max(2.2, t * 0.78)).toFixed(3));

  const divX = Math.max(0, Math.min(8, Math.floor(spec.dividersX || 0)));
  const divY = Math.max(0, Math.min(8, Math.floor(spec.dividersY || 0)));
  const enableDividerJoints = spec.dividerJoints !== false;
  // HARD GUARANTEE: mortise slots & half-lap notches are NEVER < material thickness `t`!
  const slotThickness = computeSafeSlotWidthMm(t, clearance);

  // Precompute divider geometry & tab intervals so floor, walls, and dividers match 100.000%
  const dividerClearTop = hasSlidingLid
    ? Math.max(10, H - 3 * t)
    : hasClosedTop
      ? Math.max(10, H - t)
      : Math.min(frontHeight, backHeight);
  const innerH = Math.max(10, dividerClearTop - t);
  const innerD = Math.max(12, D - 2 * t);
  const innerW = Math.max(12, W - 2 * t);

  // Crossing coordinates along innerD (0..innerD) and innerW (0..innerW)
  const divXLocalInInnerW: number[] = [];
  for (let i = 1; i <= divX; i++) {
    divXLocalInInnerW.push((W / (divX + 1)) * i - t);
  }
  const divYLocalInInnerD: number[] = [];
  for (let j = 1; j <= divY; j++) {
    divYLocalInInnerD.push((D / (divY + 1)) * j - t);
  }

  const divXBottomAvoid = divYLocalInInnerD.map((c) => ({
    center: c,
    halfWidth: slotThickness * 0.5 + 1.2,
  }));
  const divYBottomAvoid = divXLocalInInnerW.map((c) => ({
    center: c,
    halfWidth: slotThickness * 0.5 + 1.2,
  }));

  // Exact tab intervals used on both the divider edges AND the mating mortise slots
  const divXBottomTabs = enableDividerJoints
    ? computeEdgeTabIntervals(innerD, t, fw, divXBottomAvoid)
    : [];
  const divYBottomTabs = enableDividerJoints
    ? computeEdgeTabIntervals(innerW, t, fw, divYBottomAvoid)
    : [];
  const divVertTabs = enableDividerJoints
    ? computeEdgeTabIntervals(innerH, t, fw)
    : [];

  // Helper to check if an edge of length `edgeLen` receives a centered M3 T-slot screw hole
  const hasTSlotScrewHole = (edgeLen: number) => {
    if (jointStyle !== 't-slot' || edgeLen < 28 || t < 2.2) return false;
    const cnt = computeFingerSegmentCount(edgeLen, fw);
    const segLen = edgeLen / cnt;
    const mid = Math.floor(cnt / 2);
    return segLen >= 7.2 && mid % 2 === 0;
  };
  const m3HoleR = t >= 4.2 ? 1.6 : 1.05; // Ø3.2mm M3 (>= 4.2mm) or Ø2.1mm M2 (2.2..4.19mm) clearance hole

  const panels: CadPanel[] = [];

  // 1. Bottom panel (outer W x D, inner core (W - 2t) x (D - 2t), tabs-out on all 4 sides)
  const bottomPts = buildPanelOutline(
    W - 2 * t,
    D - 2 * t,
    t,
    fw,
    { top: 'tabs-out', right: 'tabs-out', bottom: 'tabs-out', left: 'tabs-out' },
    kerfAdj,
    jointStyle
  );
  const bSize = getBounds(bottomPts);
  const bottomPaths: VectorPath[] = [
    { id: 'bottom-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: bottomPts },
  ];

  // T-slot M3/M2 bolt holes on bottom perimeter (matching tabs-in bottom edges of all 4 walls)
  if (hasTSlotScrewHole(W - 2 * t)) {
    bottomPaths.push(makeCircleHolePath('bottom-m3-back', W / 2, t / 2, m3HoleR, 't-slot-bolt'));
    bottomPaths.push(makeCircleHolePath('bottom-m3-front', W / 2, D - t / 2, m3HoleR, 't-slot-bolt'));
  }
  if (hasTSlotScrewHole(D - 2 * t)) {
    bottomPaths.push(makeCircleHolePath('bottom-m3-left', t / 2, D / 2, m3HoleR, 't-slot-bolt'));
    bottomPaths.push(makeCircleHolePath('bottom-m3-right', W - t / 2, D / 2, m3HoleR, 't-slot-bolt'));
  }

  // Exact mortise through-slots in Bottom panel matching every bottom finger tab of Divisórias X & Y (with positive light clearance!)
  for (let i = 1; i <= divX; i++) {
    const sx = (W / (divX + 1)) * i - slotThickness / 2;
    divXBottomTabs.forEach((tab, idx) => {
      const slotY = t + tab.start - clearance * 0.5;
      const slotLen = Math.max(2.0, tab.end - tab.start + clearance);
      bottomPaths.push(
        makeRectPath(`bottom-slot-x-${i}-${idx}`, sx, slotY, slotThickness, slotLen, 'cut', true)
      );
    });
  }
  for (let j = 1; j <= divY; j++) {
    const sy = (D / (divY + 1)) * j - slotThickness / 2;
    divYBottomTabs.forEach((tab, idx) => {
      const slotX = t + tab.start - clearance * 0.5;
      const slotLen = Math.max(2.0, tab.end - tab.start + clearance);
      bottomPaths.push(
        makeRectPath(`bottom-slot-y-${j}-${idx}`, slotX, sy, slotLen, slotThickness, 'cut', true)
      );
    });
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
    ? { mode: 'tabs-in', allowTSlot: true }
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
      bottom: { mode: 'tabs-in', allowTSlot: true },
      left: 'tabs-out',
    },
    kerfAdj,
    jointStyle
  );
  const fSize = getBounds(frontPts);
  const frontPaths: VectorPath[] = [
    { id: 'front-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: frontPts },
  ];

  // T-slot M3/M2 bolt holes along left & right vertical seams of Front wall
  if (hasTSlotScrewHole(frontHeight)) {
    frontPaths.push(makeCircleHolePath('front-m3-left', t / 2, frontHeight / 2, m3HoleR, 't-slot-bolt'));
    frontPaths.push(makeCircleHolePath('front-m3-right', W - t / 2, frontHeight / 2, m3HoleR, 't-slot-bolt'));
  }

  // Exact vertical mortise slots in Front wall for every Divisória X (with positive light clearance!)
  const frontDivTopY = frontHeight - t - innerH;
  for (let i = 1; i <= divX; i++) {
    const slotX = (W / (divX + 1)) * i - slotThickness / 2;
    divVertTabs.forEach((tab, idx) => {
      const slotY = frontDivTopY + tab.start - clearance * 0.5;
      const slotLen = Math.max(2.0, tab.end - tab.start + clearance);
      frontPaths.push(
        makeRectPath(`front-div-slot-${i}-${idx}`, slotX, slotY, slotThickness, slotLen, 'cut', true)
      );
    });
  }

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
      top: hasClosedTop ? { mode: 'tabs-in', allowTSlot: true } : 'flat',
      right: 'tabs-out',
      bottom: { mode: 'tabs-in', allowTSlot: true },
      left: 'tabs-out',
    },
    kerfAdj,
    jointStyle
  );
  const bkSize = getBounds(backPts);
  const backPaths: VectorPath[] = [
    { id: 'back-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: backPts },
  ];

  if (hasTSlotScrewHole(backHeight)) {
    backPaths.push(makeCircleHolePath('back-m3-left', t / 2, backHeight / 2, m3HoleR, 't-slot-bolt'));
    backPaths.push(makeCircleHolePath('back-m3-right', W - t / 2, backHeight / 2, m3HoleR, 't-slot-bolt'));
  }

  // Exact vertical mortise slots in Back wall for every Divisória X (mirrored X because back rotates PI around Y)
  const backDivTopY = backHeight - t - innerH;
  for (let i = 1; i <= divX; i++) {
    const slotX = W - (W / (divX + 1)) * i - slotThickness / 2;
    divVertTabs.forEach((tab, idx) => {
      const slotY = backDivTopY + tab.start - clearance * 0.5;
      const slotLen = Math.max(2.0, tab.end - tab.start + clearance);
      backPaths.push(
        makeRectPath(`back-div-slot-${i}-${idx}`, slotX, slotY, slotThickness, slotLen, 'cut', true)
      );
    });
  }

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
  const frontTopInset = Math.max(0, sideHeight - frontHeight);
  const backTopInset = Math.max(0, sideHeight - backHeight);
  const railSpan = Math.max(12, D - 2 * t);
  const railSegCount = computeFingerSegmentCount(railSpan, fw);
  const railSegLen = railSpan / railSegCount;

  const buildSlidingMortiseSlots = (sideTag: 'left' | 'right'): VectorPath[] => {
    const slots: VectorPath[] = [];
    const slotY = 2 * t + (t - slotThickness) * 0.5;
    for (let i = 1; i < railSegCount; i += 2) {
      const slotX = t + i * railSegLen - clearance * 0.5;
      const slotW = Math.max(2.5, railSegLen + clearance);
      slots.push(makeRectPath(`${sideTag}-rail-slot-${i}`, slotX, slotY, slotW, slotThickness, 'cut', true));
    }
    return slots;
  };

  const buildSideDividerSlots = (
    sideTag: 'left' | 'right',
    offsetX: number,
    offsetY: number
  ): VectorPath[] => {
    const slots: VectorPath[] = [];
    const divTopY = sideHeight - t - innerH + offsetY;
    for (let j = 1; j <= divY; j++) {
      // panel-left (rotY=-PI/2): x=0 is Back (-Z), x=D is Front (+Z)
      // panel-right (rotY=+PI/2): x=0 is Front (+Z), x=D is Back (-Z)
      const posAlongD = (D / (divY + 1)) * j;
      const centerX = sideTag === 'left' ? posAlongD + offsetX : D - posAlongD + offsetX;
      const slotX = centerX - slotThickness / 2;
      divVertTabs.forEach((tab, idx) => {
        const slotY = divTopY + tab.start - clearance * 0.5;
        const slotLen = Math.max(2.0, tab.end - tab.start + clearance);
        slots.push(
          makeRectPath(`${sideTag}-div-slot-${j}-${idx}`, slotX, slotY, slotThickness, slotLen, 'cut', true)
        );
      });
    }
    return slots;
  };

  if (hasHingedLid) {
    const leftHinged = buildHingedSideWall(
      'left',
      D,
      sideHeight,
      t,
      fw,
      backTopInset,
      kerfAdj,
      hingeEarRadius,
      jointStyle
    );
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
        ...buildSideDividerSlots('left', -leftHinged.rawBounds.minX, -leftHinged.rawBounds.minY),
      ],
      transform3D: {
        position: [-(W / 2 - t / 2), sideHeight - leftOrigCy, leftOrigCx - D / 2],
        rotation: [0, -Math.PI / 2, 0],
        explodeVector: [-30, 0, 0],
      },
    });

    const rightHinged = buildHingedSideWall(
      'right',
      D,
      sideHeight,
      t,
      fw,
      backTopInset,
      kerfAdj,
      hingeEarRadius,
      jointStyle
    );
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
        ...buildSideDividerSlots('right', -rightHinged.rawBounds.minX, -rightHinged.rawBounds.minY),
      ],
      transform3D: {
        position: [W / 2 - t / 2, sideHeight - rightOrigCy, -(rightOrigCx - D / 2)],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [30, 0, 0],
      },
    });
  } else {
    const sideTopSpec: EdgeMode | EdgeSpec =
      hasClosedTop || hasSlidingLid
        ? { mode: 'tabs-in', insetStart: t, insetEnd: t, allowTSlot: hasClosedTop }
        : 'flat';

    const leftPts = buildPanelOutline(
      D,
      sideHeight,
      t,
      fw,
      {
        top: sideTopSpec,
        right: { mode: 'tabs-in', insetStart: frontTopInset, insetEnd: 0, allowTSlot: true },
        bottom: { mode: 'tabs-in', insetStart: t, insetEnd: t, allowTSlot: true },
        left: { mode: 'tabs-in', insetStart: 0, insetEnd: backTopInset, allowTSlot: true },
      },
      kerfAdj,
      jointStyle
    );
    const leftSize = getBounds(leftPts);

    const rightPts = buildPanelOutline(
      D,
      sideHeight,
      t,
      fw,
      {
        top: sideTopSpec,
        right: { mode: 'tabs-in', insetStart: backTopInset, insetEnd: 0, allowTSlot: true },
        bottom: { mode: 'tabs-in', insetStart: t, insetEnd: t, allowTSlot: true },
        left: { mode: 'tabs-in', insetStart: 0, insetEnd: frontTopInset, allowTSlot: true },
      },
      kerfAdj,
      jointStyle
    );
    const rightSize = getBounds(rightPts);

    const leftPaths: VectorPath[] = [
      { id: 'left-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: leftPts },
      ...(hasSlidingLid ? buildSlidingMortiseSlots('left') : []),
      ...buildSideDividerSlots('left', 0, 0),
    ];
    const rightPaths: VectorPath[] = [
      { id: 'right-cut', layerId: 'layer-cut', role: 'cut', closed: true, points: rightPts },
      ...(hasSlidingLid ? buildSlidingMortiseSlots('right') : []),
      ...buildSideDividerSlots('right', 0, 0),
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

    const railLeftPts = buildPanelOutline(
      railShelfW,
      railSpan,
      t,
      fw,
      { top: 'flat', right: 'flat', bottom: 'flat', left: 'tabs-out' },
      kerfAdj,
      jointStyle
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

    const railRightPts = buildPanelOutline(
      railShelfW,
      railSpan,
      t,
      fw,
      { top: 'flat', right: 'tabs-out', bottom: 'flat', left: 'flat' },
      kerfAdj,
      jointStyle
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

    const guideLeftPts = buildPanelOutline(
      guideShelfW,
      railSpan,
      t,
      fw,
      { top: 'flat', right: 'flat', bottom: 'flat', left: 'tabs-out' },
      kerfAdj,
      jointStyle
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

    const guideRightPts = buildPanelOutline(
      guideShelfW,
      railSpan,
      t,
      fw,
      { top: 'flat', right: 'tabs-out', bottom: 'flat', left: 'flat' },
      kerfAdj,
      jointStyle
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

  // 5. Lid panel (if not open)
  if (spec.lidType !== 'open') {
    let lidPts: Point2D[];
    let lidPos: [number, number, number];
    let lidExplode: [number, number, number] = [0, 36, 0];
    let lidAnimation: NonNullable<CadPanel['transform3D']>['lidAnimation'];

    if (hasClosedTop) {
      lidPts = buildPanelOutline(
        W - 2 * t,
        D - 2 * t,
        t,
        fw,
        { top: 'tabs-out', right: 'tabs-out', bottom: 'tabs-out', left: 'tabs-out' },
        kerfAdj,
        jointStyle
      );
      lidPos = [0, H - t / 2, 0];
      lidAnimation = {
        kind: 'lift',
        pivotWorld: [0, H - t / 2, -(D / 2 - t)],
        openAngleRad: -0.45,
        openSlideVec: [0, Math.max(24, H * 0.45), 0],
      };
    } else if (hasHingedLid) {
      const chamfer = Math.min(2.0, t * 0.62);
      lidPts = buildHingedLidOutline(W, D, t, hingedLatchW, chamfer);
      lidPos = [0, H - t / 2, 0];
      lidAnimation = {
        kind: 'hinged',
        pivotWorld: [0, H - t / 2, -(D / 2 - t * 0.5)],
        openAngleRad: -1.62,
      };
    } else {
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
    if (hasClosedTop) {
      if (hasTSlotScrewHole(W - 2 * t)) {
        lidPaths.push(makeCircleHolePath('lid-m3-back', W / 2, t / 2, m3HoleR, 't-slot-bolt'));
        lidPaths.push(makeCircleHolePath('lid-m3-front', W / 2, D - t / 2, m3HoleR, 't-slot-bolt'));
      }
      if (hasTSlotScrewHole(D - 2 * t)) {
        lidPaths.push(makeCircleHolePath('lid-m3-left', t / 2, D / 2, m3HoleR, 't-slot-bolt'));
        lidPaths.push(makeCircleHolePath('lid-m3-right', W - t / 2, D / 2, m3HoleR, 't-slot-bolt'));
      }
    }
    if (hasSlidingLid) {
      const pullR = Math.min(6.5, Math.max(4.5, lSize.w * 0.075));
      lidPaths.push(
        makeCircleHolePath('lid-pull-hole', lSize.w / 2, Math.max(pullR + 6, lSize.h - pullR - 6), pullR)
      );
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

  // 6. Internal Dividers WITH REAL INTERLOCKING FINGER TABS (bottom + walls) & HALF-LAP CROSSINGS!
  for (let i = 1; i <= divX; i++) {
    const topNotches: HalfLapNotchSpec[] = divYLocalInInnerD.map((pos) => ({
      centerAlong: pos,
      widthMm: slotThickness,
      depthMm: innerH * 0.5,
    }));

    const divXEdgeMode: EdgeMode = enableDividerJoints ? 'tabs-out' : 'flat';
    const ox = enableDividerJoints ? t : 0;
    const pts: Point2D[] = [{ x: ox, y: 0 }];
    // Top edge: left->right (Back -> Front), flat with integrated half-lap crossing notches
    pts.push(
      ...buildDetailedEdge(
        ox,
        0,
        ox + innerD,
        0,
        t,
        fw,
        { mode: 'flat', halfLapNotches: topNotches },
        kerfAdj,
        jointStyle
      )
    );
    // Right edge (Front wall): top->bottom, tabs-out locking into Front wall slots
    pts.push(
      ...buildDetailedEdge(
        ox + innerD,
        0,
        ox + innerD,
        innerH,
        t,
        fw,
        { mode: divXEdgeMode },
        kerfAdj,
        jointStyle
      )
    );
    // Bottom edge: right->left (Front -> Back), tabs-out locking into Bottom floor slots (respecting crossing zones)
    if (enableDividerJoints) {
      const reversedAvoid = divXBottomAvoid.map((z) => ({
        center: innerD - z.center,
        halfWidth: z.halfWidth,
      }));
      pts.push(
        ...buildFingerEdge(
          ox + innerD,
          innerH,
          ox,
          innerH,
          t,
          fw,
          'tabs-out',
          kerfAdj,
          jointStyle,
          false,
          reversedAvoid
        )
      );
    } else {
      pts.push({ x: ox, y: innerH });
    }
    // Left edge (Back wall): bottom->top, tabs-out locking into Back wall slots
    pts.push(
      ...buildDetailedEdge(
        ox,
        innerH,
        ox,
        0,
        t,
        fw,
        { mode: divXEdgeMode },
        kerfAdj,
        jointStyle
      )
    );

    const cleanedPts = normalizeToOrigin(cleanClosedPolygon(pts));
    const dSize = getBounds(cleanedPts);
    const worldX = -W / 2 + (W / (divX + 1)) * i;

    panels.push({
      id: `panel-div-x-${i}`,
      label: `Divisória X${i}`,
      widthMm: dSize.w,
      heightMm: dSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: [
        { id: `div-x-${i}-cut`, layerId: 'layer-cut', role: 'cut', closed: true, points: cleanedPts },
      ],
      transform3D: {
        // rotY = -PI/2 maps local x=0 -> Back (-Z), x=D -> Front (+Z) (identical to panel-left!)
        position: [worldX, enableDividerJoints ? (innerH + t) / 2 : t + innerH / 2, 0],
        rotation: [0, -Math.PI / 2, 0],
        explodeVector: [0, 22, 0],
      },
    });
  }

  for (let j = 1; j <= divY; j++) {
    // Bottom edge goes right->left (ox + innerW -> ox), so crossing along reversed edge is (innerW - pos)
    const bottomNotches: HalfLapNotchSpec[] = divXLocalInInnerW.map((pos) => ({
      centerAlong: innerW - pos,
      widthMm: slotThickness,
      depthMm: innerH * 0.5,
    }));

    const divYEdgeMode: EdgeMode = enableDividerJoints ? 'tabs-out' : 'flat';
    const ox = enableDividerJoints ? t : 0;
    const pts: Point2D[] = [{ x: ox, y: 0 }];
    // Top edge: clean flat
    pts.push({ x: ox + innerW, y: 0 });
    // Right edge (Right wall): top->bottom, tabs-out locking into Right wall slots
    pts.push(
      ...buildDetailedEdge(
        ox + innerW,
        0,
        ox + innerW,
        innerH,
        t,
        fw,
        { mode: divYEdgeMode },
        kerfAdj,
        jointStyle
      )
    );
    // Bottom edge: right->left, tabs-out locking into Bottom floor slots + integrated half-lap notches!
    pts.push(
      ...buildDetailedEdge(
        ox + innerW,
        innerH,
        ox,
        innerH,
        t,
        fw,
        {
          mode: divYEdgeMode,
          halfLapNotches: bottomNotches,
        },
        kerfAdj,
        jointStyle
      )
    );
    // Left edge (Left wall): bottom->top, tabs-out locking into Left wall slots
    pts.push(
      ...buildDetailedEdge(
        ox,
        innerH,
        ox,
        0,
        t,
        fw,
        { mode: divYEdgeMode },
        kerfAdj,
        jointStyle
      )
    );

    const cleanedPts = normalizeToOrigin(cleanClosedPolygon(pts));
    const dSize = getBounds(cleanedPts);
    const worldZ = -D / 2 + (D / (divY + 1)) * j;

    panels.push({
      id: `panel-div-y-${j}`,
      label: `Divisória Y${j}`,
      widthMm: dSize.w,
      heightMm: dSize.h,
      nestedX: 0,
      nestedY: 0,
      paths: [
        { id: `div-y-${j}-cut`, layerId: 'layer-cut', role: 'cut', closed: true, points: cleanedPts },
      ],
      transform3D: {
        position: [0, enableDividerJoints ? (innerH + t) / 2 : t + innerH / 2, worldZ],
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
