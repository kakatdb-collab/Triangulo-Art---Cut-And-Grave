import { Point2D } from '../types/cad';

function r3(n: number): number {
  return Number(n.toFixed(3));
}

function signedArea(pts: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    sum += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
  }
  return sum * 0.5;
}

function stripDupClose(pts: Point2D[]): Point2D[] {
  if (pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.01) {
    return pts.slice(0, -1);
  }
  return pts.slice();
}

function isRectSlotLike(pts: Point2D[]): boolean {
  const open = stripDupClose(pts);
  if (open.length !== 4) return false;
  const xs = open.map((p) => p.x);
  const ys = open.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  const minD = Math.min(w, h);
  const maxD = Math.max(w, h);
  if (minD < 1.2 || minD > 18 || maxD < minD * 1.8) return false;
  const polyA = Math.abs(signedArea([...open, open[0]]));
  return w * h > 0 && polyA / (w * h) >= 0.94;
}

/**
 * Applies directional kerf compensation to a closed polygon:
 * - Outer contour: expands outward by +kerfMm/2 (keeps finished part exact size)
 * - Inner non-structural hole: shrinks inward by -kerfMm/2 (optional; NEVER shrinks structural slots!)
 */
export function applyDirectionalKerfOffset(
  pts: Point2D[],
  isHole: boolean,
  kerfMm: number,
  protectStructuralSlot = true
): Point2D[] {
  const k = Math.max(0, Math.min(0.6, kerfMm));
  const delta = k * 0.5;
  if (delta < 0.005 || pts.length < 4) return pts;

  // GOLDEN RULE: never shrink structural rectangular mortise slots below wood thickness
  if (isHole && protectStructuralSlot && isRectSlotLike(pts)) {
    return pts;
  }

  const open = stripDupClose(pts);
  if (open.length < 3) return pts;
  const area = signedArea([...open, open[0]]);
  // Determine outward normal sign:
  // If area > 0 (CCW in standard Cartesian Y-up or CW in screen Y-down), left normal of (dx,dy) is (-dy, dx).
  // Wait: compute outward sign directly using signed area:
  // In either coordinate system, right-hand outward normal of (dx,dy) is (dy,-dx) when area > 0, and (-dy,dx) when area < 0.
  const outwardSign = area > 0 ? 1 : -1;
  const dir = isHole ? -outwardSign : outwardSign;

  const n = open.length;
  const offsetPts: Point2D[] = [];

  for (let i = 0; i < n; i++) {
    const prev = open[(i - 1 + n) % n];
    const curr = open[i];
    const next = open[(i + 1) % n];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const l1 = Math.hypot(v1x, v1y);
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 1e-4 || l2 < 1e-4) {
      offsetPts.push({ x: curr.x, y: curr.y });
      continue;
    }

    const n1x = (v1y / l1) * dir;
    const n1y = (-v1x / l1) * dir;
    const n2x = (v2y / l2) * dir;
    const n2y = (-v2x / l2) * dir;

    const p1x = curr.x + n1x * delta;
    const p1y = curr.y + n1y * delta;
    const p2x = curr.x + n2x * delta;
    const p2y = curr.y + n2y * delta;

    const d1x = v1x / l1;
    const d1y = v1y / l1;
    const d2x = v2x / l2;
    const d2y = v2y / l2;
    const denom = d1x * d2y - d1y * d2x;
    if (Math.abs(denom) > 0.12) {
      const t = ((p2x - p1x) * d2y - (p2y - p1y) * d2x) / denom;
      const ix = p1x + d1x * t;
      const iy = p1y + d1y * t;
      // Clamp miter spike to 2.5x delta
      const moveLen = Math.hypot(ix - curr.x, iy - curr.y);
      if (moveLen <= delta * 2.5) {
        offsetPts.push({ x: r3(ix), y: r3(iy) });
        continue;
      }
    }
    // Average normal fallback
    const ax = n1x + n2x;
    const ay = n1y + n2y;
    const al = Math.hypot(ax, ay) || 1;
    offsetPts.push({
      x: r3(curr.x + (ax / al) * delta),
      y: r3(curr.y + (ay / al) * delta),
    });
  }

  offsetPts.push({ x: offsetPts[0].x, y: offsetPts[0].y });
  // Safety: never invert/collapse a small hole
  const newArea = Math.abs(signedArea(offsetPts));
  if (newArea < Math.abs(area) * 0.25) return pts;
  return offsetPts;
}

/**
 * Extends a closed cut contour slightly past its starting point so fibrous MDF/plywood
 * detaches cleanly without uncut corner fibers.
 */
export function applyOvercutToClosedLoop(pts: Point2D[], overcutMm: number): Point2D[] {
  const oc = Math.max(0, Math.min(2.5, overcutMm));
  if (oc < 0.05 || pts.length < 3) return pts;
  const out = pts.slice();
  let remaining = oc;
  for (let i = 1; i < pts.length && remaining > 0.01; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 1e-4) continue;
    if (segLen >= remaining) {
      const f = remaining / segLen;
      out.push({
        x: r3(a.x + (b.x - a.x) * f),
        y: r3(a.y + (b.y - a.y) * f),
      });
      remaining = 0;
    } else {
      out.push({ x: r3(b.x), y: r3(b.y) });
      remaining -= segLen;
    }
  }
  return out;
}

/**
 * Computes a safe angled lead-in / lead-out point positioned in waste material
 * (outside outer contours, inside holes).
 */
export function computeLeadInOut(
  pts: Point2D[],
  isHole: boolean,
  leadMm: number
): { entry: Point2D; exit: Point2D } | null {
  const len = Math.max(0, Math.min(5, leadMm));
  if (len < 0.2 || pts.length < 3) return null;
  const p0 = pts[0];
  const p1 = pts[1];
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const segLen = Math.hypot(dx, dy);
  if (segLen < 0.1) return null;

  const area = signedArea(pts);
  const outwardSign = area > 0 ? 1 : -1;
  const side = isHole ? -outwardSign : outwardSign;
  const tx = dx / segLen;
  const ty = dy / segLen;
  const nx = ty * side;
  const ny = -tx * side;

  // 45° angled entry avoids piercing mark directly perpendicular to cut edge
  const entry: Point2D = {
    x: r3(p0.x + (nx * 0.78 - tx * 0.62) * len),
    y: r3(p0.y + (ny * 0.78 - ty * 0.62) * len),
  };
  const exit: Point2D = {
    x: r3(p0.x + (nx * 0.78 + tx * 0.62) * (len * 0.65)),
    y: r3(p0.y + (ny * 0.78 + ty * 0.62) * (len * 0.65)),
  };
  return { entry, exit };
}

export interface CommonLineItem {
  id: string;
  points: Point2D[];
  closed: boolean;
  isHole: boolean;
}

function quantSeg(a: Point2D, b: Point2D, scale = 5): { key: string; revKey: string; ax: number; ay: number; bx: number; by: number } {
  const ax = Math.round(a.x * scale);
  const ay = Math.round(a.y * scale);
  const bx = Math.round(b.x * scale);
  const by = Math.round(b.y * scale);
  const k1 = `${ax},${ay}->${bx},${by}`;
  const k2 = `${bx},${by}->${ax},${ay}`;
  return { key: k1 < k2 ? k1 : k2, revKey: k2, ax, ay, bx, by };
}

function segCollinearOverlap(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D,
  tolMm: number
): boolean {
  const lenA = Math.hypot(a2.x - a1.x, a2.y - a1.y);
  const lenB = Math.hypot(b2.x - b1.x, b2.y - b1.y);
  if (lenA < 2 || lenB < 2) return false;
  if (Math.abs(lenA - lenB) > tolMm * 2) return false;

  const sameDir =
    Math.hypot(a1.x - b1.x, a1.y - b1.y) <= tolMm &&
    Math.hypot(a2.x - b2.x, a2.y - b2.y) <= tolMm;
  const oppDir =
    Math.hypot(a1.x - b2.x, a1.y - b2.y) <= tolMm &&
    Math.hypot(a2.x - b1.x, a2.y - b1.y) <= tolMm;
  return sameDir || oppDir;
}

/**
 * Common-Line Cutting deduplicator:
 * Detects shared edges between DIFFERENT outer cut contours (e.g. stacked rectangles/boxes)
 * so the laser cuts each shared edge exactly once, halving time & edge charring.
 */
export function deduplicateCommonLines<T extends CommonLineItem>(
  items: T[],
  tolMm = 0.2
): { items: T[]; mergedSegments: number; savedMm: number } {
  if (items.length < 2) return { items, mergedSegments: 0, savedMm: 0 };

  const keptSegs: Array<{ ownerIdx: number; a: Point2D; b: Point2D; hash: string }> = [];
  let mergedSegments = 0;
  let savedMm = 0;
  const output: T[] = [];

  items.forEach((item, ownerIdx) => {
    if (item.isHole || item.points.length < 2) {
      output.push(item);
      return;
    }

    const pts = item.points;
    let itemDropped = false;
    const retainedRuns: Point2D[][] = [];
    let currentRun: Point2D[] = [];

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.05) continue;

      const hash = quantSeg(a, b, Math.max(1, Math.round(1 / Math.max(0.05, tolMm)))).key;
      const isDuplicateFromOther = keptSegs.some(
        (ks) =>
          ks.ownerIdx !== ownerIdx &&
          (ks.hash === hash || segCollinearOverlap(a, b, ks.a, ks.b, tolMm))
      );

      if (isDuplicateFromOther) {
        itemDropped = true;
        mergedSegments++;
        savedMm += len;
        if (currentRun.length >= 2) {
          retainedRuns.push(currentRun);
        }
        currentRun = [];
      } else {
        keptSegs.push({ ownerIdx, a, b, hash });
        if (currentRun.length === 0) {
          currentRun.push(a, b);
        } else {
          currentRun.push(b);
        }
      }
    }
    if (currentRun.length >= 2) {
      retainedRuns.push(currentRun);
    }

    if (!itemDropped) {
      output.push(item);
    } else {
      retainedRuns.forEach((run, rIdx) => {
        output.push({
          ...item,
          id: `${item.id}-cl${rIdx}`,
          points: run,
          closed: false,
        });
      });
    }
  });

  return {
    items: output,
    mergedSegments,
    savedMm: Number(savedMm.toFixed(2)),
  };
}

/**
 * GRBL trapezoidal acceleration kinematics ($120/$121) + M4 thermal burn risk estimator.
 * Calculates realistic segment duration, average effective speed, and heatIntensity (0..1).
 */
export function computeTrapezoidalSegmentKinematics(
  from: Point2D,
  to: Point2D,
  prevDir: Point2D | null,
  nextDir: Point2D | null,
  feedMmMin: number,
  accelMmS2: number,
  powerPct: number,
  passes = 1
): { durationSec: number; effectiveSpeedMmMin: number; heatIntensity: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-5) {
    return { durationSec: 0, effectiveSpeedMmMin: 0, heatIntensity: 0 };
  }

  const vMax = Math.max(0.5, feedMmMin / 60); // mm/s
  const a = Math.max(50, accelMmS2 || 500); // mm/s²
  const dir = { x: dx / dist, y: dy / dist };

  // Corner junction speed penalty based on turn angle
  const junctionFactor = (other: Point2D | null): number => {
    if (!other) return 0.3;
    const dot = Math.max(-1, Math.min(1, dir.x * other.x + dir.y * other.y));
    return Math.max(0.18, Math.min(1, 0.2 + 0.8 * ((dot + 1) / 2)));
  };

  const vEntry = vMax * junctionFactor(prevDir);
  const vExit = vMax * junctionFactor(nextDir);

  // Compute trapezoidal vs triangular motion duration
  const dAccel = Math.max(0, (vMax * vMax - vEntry * vEntry) / (2 * a));
  const dDecel = Math.max(0, (vMax * vMax - vExit * vExit) / (2 * a));

  let segSec: number;
  if (dAccel + dDecel <= dist) {
    const tAccel = Math.max(0, (vMax - vEntry) / a);
    const tDecel = Math.max(0, (vMax - vExit) / a);
    const tCruise = (dist - dAccel - dDecel) / vMax;
    segSec = tAccel + tCruise + tDecel;
  } else {
    // Triangular peak velocity (short segments never reach nominal feed!)
    const vPeak = Math.sqrt(Math.max(0, a * dist + 0.5 * (vEntry * vEntry + vExit * vExit)));
    const safePeak = Math.max(0.5, Math.min(vMax, vPeak));
    segSec = Math.max(dist / safePeak, (safePeak - vEntry) / a + (safePeak - vExit) / a);
  }

  const avgSpeedMmSec = dist / Math.max(1e-4, segSec);
  const effectiveSpeedMmMin = avgSpeedMmSec * 60;
  // Energy density proxy: higher power, slower effective speed, and more passes raise thermal heat
  const speedRatio = Math.min(1, avgSpeedMmSec / vMax);
  const dwellPenalty = 1 - speedRatio * 0.55;
  const powerNorm = Math.max(0, Math.min(1, powerPct / 100));
  const passBoost = Math.min(1.25, 0.78 + passes * 0.14);
  const heatIntensity = Math.max(0, Math.min(1, powerNorm * dwellPenalty * passBoost));

  return {
    durationSec: segSec,
    effectiveSpeedMmMin: Number(effectiveSpeedMmMin.toFixed(1)),
    heatIntensity: Number(heatIntensity.toFixed(3)),
  };
}
