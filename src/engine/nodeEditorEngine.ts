import { CadPanel, Point2D, VectorPath } from '../types/cad';

function r3(n: number): number {
  return Number(n.toFixed(3));
}

export interface NodeHit {
  panelId: string;
  pathId: string;
  pointIndex: number;
  sheetPt: Point2D;
  distMm: number;
}

export interface EdgeHit {
  panelId: string;
  pathId: string;
  segIndex: number;
  fractionOnPath: number;
  sheetPt: Point2D;
  distMm: number;
}

export function findNearestNode(
  panels: CadPanel[],
  ptSheetMm: Point2D,
  toleranceMm: number
): NodeHit | null {
  let best: NodeHit | null = null;
  for (const panel of panels) {
    if (panel.hidden || panel.locked) continue;
    for (const path of panel.paths) {
      if (path.ignored || path.source === 'pattern') continue;
      for (let i = 0; i < path.points.length; i++) {
        const sx = panel.nestedX + path.points[i].x;
        const sy = panel.nestedY + path.points[i].y;
        const d = Math.hypot(sx - ptSheetMm.x, sy - ptSheetMm.y);
        if (d <= toleranceMm && (!best || d < best.distMm)) {
          best = {
            panelId: panel.id,
            pathId: path.id,
            pointIndex: i,
            sheetPt: { x: sx, y: sy },
            distMm: d,
          };
        }
      }
    }
  }
  return best;
}

export function computePathLength(pts: Point2D[]): { cum: number[]; total: number } {
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    cum.push(total);
  }
  return { cum, total };
}

export function samplePointAtPathFraction(
  pts: Point2D[],
  fraction01: number
): { pt: Point2D; tangent: Point2D } {
  if (pts.length === 0) return { pt: { x: 0, y: 0 }, tangent: { x: 1, y: 0 } };
  if (pts.length === 1) return { pt: { ...pts[0] }, tangent: { x: 1, y: 0 } };
  const { cum, total } = computePathLength(pts);
  const f = Math.max(0, Math.min(1, fraction01));
  const target = f * total;
  for (let i = 1; i < cum.length; i++) {
    if (cum[i] >= target || i === cum.length - 1) {
      const segLen = Math.max(1e-6, cum[i] - cum[i - 1]);
      const t = (target - cum[i - 1]) / segLen;
      return {
        pt: {
          x: r3(pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t),
          y: r3(pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t),
        },
        tangent: {
          x: (pts[i].x - pts[i - 1].x) / segLen,
          y: (pts[i].y - pts[i - 1].y) / segLen,
        },
      };
    }
  }
  return { pt: { ...pts[0] }, tangent: { x: 1, y: 0 } };
}

export function findNearestEdgeProjection(
  panels: CadPanel[],
  ptSheetMm: Point2D,
  toleranceMm: number,
  options?: { onlyClosedCuts?: boolean }
): EdgeHit | null {
  let best: EdgeHit | null = null;
  for (const panel of panels) {
    if (panel.hidden || panel.locked) continue;
    for (const path of panel.paths) {
      if (path.ignored || path.source === 'pattern' || path.points.length < 2) continue;
      if (options?.onlyClosedCuts && (path.role !== 'cut' || !path.closed)) continue;
      const { cum, total } = computePathLength(path.points);
      if (total < 1) continue;
      for (let i = 0; i < path.points.length - 1; i++) {
        const ax = panel.nestedX + path.points[i].x;
        const ay = panel.nestedY + path.points[i].y;
        const bx = panel.nestedX + path.points[i + 1].x;
        const by = panel.nestedY + path.points[i + 1].y;
        const dx = bx - ax;
        const dy = by - ay;
        const l2 = dx * dx + dy * dy;
        if (l2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((ptSheetMm.x - ax) * dx + (ptSheetMm.y - ay) * dy) / l2));
        const px = ax + t * dx;
        const py = ay + t * dy;
        const d = Math.hypot(px - ptSheetMm.x, py - ptSheetMm.y);
        if (d <= toleranceMm && (!best || d < best.distMm)) {
          const distAlong = cum[i] + t * Math.sqrt(l2);
          best = {
            panelId: panel.id,
            pathId: path.id,
            segIndex: i,
            fractionOnPath: Number((distAlong / total).toFixed(4)),
            sheetPt: { x: r3(px), y: r3(py) },
            distMm: d,
          };
        }
      }
    }
  }
  return best;
}

export function movePanelNode(
  panel: CadPanel,
  pathId: string,
  pointIndex: number,
  nextLocalPt: Point2D
): CadPanel {
  const pt = { x: r3(nextLocalPt.x), y: r3(nextLocalPt.y) };
  return {
    ...panel,
    paths: panel.paths.map((path) => {
      if (path.id !== pathId) return path;
      const nextPts = path.points.map((p) => ({ ...p }));
      if (pointIndex < 0 || pointIndex >= nextPts.length) return path;
      nextPts[pointIndex] = pt;
      // Keep closed loop seam synchronized
      if (path.closed && nextPts.length >= 3) {
        if (pointIndex === 0) nextPts[nextPts.length - 1] = { ...pt };
        else if (pointIndex === nextPts.length - 1) nextPts[0] = { ...pt };
      }
      return { ...path, points: nextPts };
    }),
  };
}

export function insertPanelNode(
  panel: CadPanel,
  pathId: string,
  segIndex: number,
  localPt: Point2D
): CadPanel {
  const pt = { x: r3(localPt.x), y: r3(localPt.y) };
  return {
    ...panel,
    paths: panel.paths.map((path) => {
      if (path.id !== pathId) return path;
      const nextPts = path.points.map((p) => ({ ...p }));
      const idx = Math.max(1, Math.min(nextPts.length, segIndex + 1));
      nextPts.splice(idx, 0, pt);
      return { ...path, points: nextPts };
    }),
  };
}

export function deletePanelNode(
  panel: CadPanel,
  pathId: string,
  pointIndex: number
): CadPanel {
  return {
    ...panel,
    paths: panel.paths.map((path) => {
      if (path.id !== pathId) return path;
      const minPts = path.closed ? 4 : 2;
      if (path.points.length <= minPts) return path;
      const nextPts = path.points.map((p) => ({ ...p }));
      if (path.closed && (pointIndex === 0 || pointIndex === nextPts.length - 1)) {
        nextPts.shift();
        nextPts.pop();
        if (nextPts.length >= 3) nextPts.push({ ...nextPts[0] });
        return { ...path, points: nextPts };
      }
      nextPts.splice(pointIndex, 1);
      return { ...path, points: nextPts };
    }),
  };
}

export function smoothCornerNode(
  panel: CadPanel,
  pathId: string,
  pointIndex: number,
  radiusMm = 3.0
): CadPanel {
  return {
    ...panel,
    paths: panel.paths.map((path) => {
      if (path.id !== pathId || path.points.length < 3) return path;
      const raw = path.closed ? path.points.slice(0, -1) : path.points.slice();
      const n = raw.length;
      const idx = pointIndex >= n ? 0 : pointIndex;
      if (!path.closed && (idx === 0 || idx === n - 1)) return path;
      const prev = raw[(idx - 1 + n) % n];
      const curr = raw[idx];
      const next = raw[(idx + 1) % n];
      const l1 = Math.hypot(prev.x - curr.x, prev.y - curr.y);
      const l2 = Math.hypot(next.x - curr.x, next.y - curr.y);
      if (l1 < 0.5 || l2 < 0.5) return path;
      const trim = Math.min(radiusMm, l1 * 0.4, l2 * 0.4);
      const a = { x: r3(curr.x + ((prev.x - curr.x) / l1) * trim), y: r3(curr.y + ((prev.y - curr.y) / l1) * trim) };
      const b = { x: r3(curr.x + ((next.x - curr.x) / l2) * trim), y: r3(curr.y + ((next.y - curr.y) / l2) * trim) };
      const mid = {
        x: r3(0.25 * a.x + 0.5 * curr.x + 0.25 * b.x),
        y: r3(0.25 * a.y + 0.5 * curr.y + 0.25 * b.y),
      };
      raw.splice(idx, 1, a, mid, b);
      if (path.closed) raw.push({ ...raw[0] });
      return { ...path, points: raw };
    }),
  };
}

/**
 * Adds or removes a clickable manual holding tab along a closed cut contour.
 */
export function toggleManualHoldingTab(
  panel: CadPanel,
  pathId: string,
  fraction01: number,
  removeTolFraction = 0.04
): { panel: CadPanel; action: 'added' | 'removed' } {
  const f = Number(Math.max(0.01, Math.min(0.99, fraction01)).toFixed(4));
  let action: 'added' | 'removed' = 'added';
  const nextPaths: VectorPath[] = panel.paths.map((path) => {
    if (path.id !== pathId) return path;
    const existing = [...(path.manualTabFractions ?? [])];
    const hitIdx = existing.findIndex((ef) => {
      const direct = Math.abs(ef - f);
      const wrap = 1 - direct;
      return Math.min(direct, wrap) <= removeTolFraction;
    });
    if (hitIdx >= 0) {
      existing.splice(hitIdx, 1);
      action = 'removed';
    } else {
      existing.push(f);
      existing.sort((a, b) => a - b);
      action = 'added';
    }
    return {
      ...path,
      manualTabFractions: existing.length > 0 ? existing : undefined,
    };
  });
  return {
    panel: { ...panel, paths: nextPaths },
    action,
  };
}
