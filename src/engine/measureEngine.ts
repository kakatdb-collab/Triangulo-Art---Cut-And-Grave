import { CadPanel, Point2D } from '../types/cad';

export type SnapKind = 'hole' | 'vertex' | 'midpoint' | 'center' | 'grid';

export interface SnapTarget {
  point: Point2D;
  kind: SnapKind;
  label: string;
  panelId?: string;
  /** Present when snapping to a circular hole center */
  holeDiameterMm?: number;
  /** Present when snapping to an edge midpoint */
  edgeLengthMm?: number;
  edgeStart?: Point2D;
  edgeEnd?: Point2D;
}

export interface MeasurementMetrics {
  distanceMm: number;
  distanceCm: number;
  dxMm: number;
  dyMm: number;
  angleDeg: number;
}

export interface CadMeasurement {
  id: string;
  start: Point2D;
  end: Point2D;
  kind: 'distance' | 'diameter';
  label?: string;
  metrics: MeasurementMetrics;
}

const SNAP_PRIORITY: Record<SnapKind, number> = {
  hole: 1,
  vertex: 2,
  midpoint: 3,
  center: 4,
  grid: 5,
};

export const SNAP_KIND_LABELS: Record<SnapKind, string> = {
  hole: 'Centro Furo',
  vertex: 'Vértice',
  midpoint: 'Meio Aresta',
  center: 'Centro Peça',
  grid: 'Grade',
};

/**
 * Detects whether a closed vector path approximates a circle (e.g., laser drill hole, pivot bore, mounting hole).
 */
function detectCircleMetrics(worldPts: Point2D[]): { center: Point2D; diameterMm: number } | null {
  if (worldPts.length < 8) return null;
  // Drop duplicated closing point if present
  const first = worldPts[0];
  const last = worldPts[worldPts.length - 1];
  const pts =
    Math.hypot(first.x - last.x, first.y - last.y) < 0.05 ? worldPts.slice(0, -1) : worldPts;
  if (pts.length < 8) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let sumX = 0;
  let sumY = 0;

  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    sumX += p.x;
    sumY += p.y;
  }

  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 0.8 || h < 0.8) return null;
  const aspectRatio = Math.max(w, h) / Math.min(w, h);
  if (aspectRatio > 1.12) return null;

  const cx = sumX / pts.length;
  const cy = sumY / pts.length;
  let sumR = 0;
  const radii: number[] = [];
  for (const p of pts) {
    const r = Math.hypot(p.x - cx, p.y - cy);
    radii.push(r);
    sumR += r;
  }
  const avgR = sumR / pts.length;
  if (avgR < 0.4) return null;

  let maxDev = 0;
  for (const r of radii) {
    const dev = Math.abs(r - avgR) / avgR;
    if (dev > maxDev) maxDev = dev;
  }
  if (maxDev > 0.14) return null;

  return {
    center: { x: Number(cx.toFixed(3)), y: Number(cy.toFixed(3)) },
    diameterMm: Number((avgR * 2).toFixed(2)),
  };
}

/**
 * Extracts all geometric snap targets from visible panels on the active sheet.
 */
export function buildSnapTargets(panels: CadPanel[]): SnapTarget[] {
  const targets: SnapTarget[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (target: SnapTarget) => {
    const key = `${target.kind}:${target.point.x.toFixed(2)},${target.point.y.toFixed(2)}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    targets.push(target);
  };

  for (const panel of panels) {
    if (panel.hidden) continue;

    // Panel bounding box corners & center
    const x0 = panel.nestedX;
    const y0 = panel.nestedY;
    const x1 = panel.nestedX + panel.widthMm;
    const y1 = panel.nestedY + panel.heightMm;

    pushUnique({
      point: { x: x0 + panel.widthMm / 2, y: y0 + panel.heightMm / 2 },
      kind: 'center',
      label: `Centro ${panel.label}`,
      panelId: panel.id,
    });
    pushUnique({ point: { x: x0, y: y0 }, kind: 'vertex', label: `Canto ${panel.label}`, panelId: panel.id });
    pushUnique({ point: { x: x1, y: y0 }, kind: 'vertex', label: `Canto ${panel.label}`, panelId: panel.id });
    pushUnique({ point: { x: x0, y: y1 }, kind: 'vertex', label: `Canto ${panel.label}`, panelId: panel.id });
    pushUnique({ point: { x: x1, y: y1 }, kind: 'vertex', label: `Canto ${panel.label}`, panelId: panel.id });

    // Extract path vertices, edge midpoints, and circular holes (skip ultra-dense raster scanlines)
    for (const path of panel.paths) {
      if (path.ignored || path.points.length < 2) continue;
      if (path.source === 'artwork' && !path.closed && path.points.length === 2) continue;

      const worldPts = path.points.map((pt) => ({
        x: panel.nestedX + pt.x,
        y: panel.nestedY + pt.y,
      }));

      // Check circular hole first
      if (path.closed && worldPts.length >= 8 && worldPts.length <= 160) {
        const circle = detectCircleMetrics(worldPts);
        if (circle) {
          pushUnique({
            point: circle.center,
            kind: 'hole',
            label: `Ø ${circle.diameterMm.toFixed(2)} mm`,
            panelId: panel.id,
            holeDiameterMm: circle.diameterMm,
          });
        }
      }

      // Limit per-path vertex snap density to keep interaction instantaneous
      const maxVerts = 220;
      const stride = worldPts.length > maxVerts ? Math.ceil(worldPts.length / maxVerts) : 1;

      for (let i = 0; i < worldPts.length; i += stride) {
        const a = worldPts[i];
        pushUnique({
          point: a,
          kind: 'vertex',
          label: 'Vértice',
          panelId: panel.id,
        });

        const nextIdx = i + stride;
        if (nextIdx < worldPts.length) {
          const b = worldPts[nextIdx];
          const segLen = Math.hypot(b.x - a.x, b.y - a.y);
          if (segLen >= 1.2) {
            pushUnique({
              point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
              kind: 'midpoint',
              label: `Aresta ${segLen.toFixed(2)} mm`,
              panelId: panel.id,
              edgeLengthMm: Number(segLen.toFixed(2)),
              edgeStart: a,
              edgeEnd: b,
            });
          }
        }
      }

      if (path.closed && worldPts.length >= 3) {
        const a = worldPts[worldPts.length - 1];
        const b = worldPts[0];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen >= 1.2) {
          pushUnique({
            point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            kind: 'midpoint',
            label: `Aresta ${segLen.toFixed(2)} mm`,
            panelId: panel.id,
            edgeLengthMm: Number(segLen.toFixed(2)),
            edgeStart: a,
            edgeEnd: b,
          });
        }
      }
    }
  }

  return targets;
}

/**
 * Finds the best magnetic snap target near `rawMm` within `snapRadiusMm`,
 * prioritizing structural geometry (hole center > vertex > midpoint > panel center > grid).
 */
export function findBestSnapTarget(
  rawMm: Point2D,
  targets: SnapTarget[],
  snapRadiusMm: number,
  snapEnabled: boolean,
  gridStepMm: number
): SnapTarget | null {
  if (!snapEnabled) return null;

  let best: SnapTarget | null = null;
  let bestPriority = Infinity;
  let bestDist = Infinity;

  for (const t of targets) {
    const d = Math.hypot(t.point.x - rawMm.x, t.point.y - rawMm.y);
    if (d > snapRadiusMm) continue;
    const prio = SNAP_PRIORITY[t.kind];
    // Prefer higher structural priority; break ties by distance (or allow closer vertex if much closer)
    if (
      prio < bestPriority ||
      (prio === bestPriority && d < bestDist) ||
      (best && d < bestDist * 0.35 && prio <= bestPriority + 1)
    ) {
      best = t;
      bestPriority = prio;
      bestDist = d;
    }
  }

  if (best) return best;

  // Fallback to grid intersection if within 65% of snap radius
  const gx = Math.round(rawMm.x / gridStepMm) * gridStepMm;
  const gy = Math.round(rawMm.y / gridStepMm) * gridStepMm;
  const gd = Math.hypot(gx - rawMm.x, gy - rawMm.y);
  if (gd <= snapRadiusMm * 0.72) {
    return {
      point: { x: gx, y: gy },
      kind: 'grid',
      label: `Grade (${gx}, ${gy})`,
    };
  }

  return null;
}

/**
 * Locks measurement vector to nearest 45-degree orthogonal/diagonal axis when Shift is pressed.
 */
export function applyOrthogonalAngleLock(start: Point2D, rawEnd: Point2D): Point2D {
  const dx = rawEnd.x - start.x;
  const dy = rawEnd.y - start.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return rawEnd;
  const angle = Math.atan2(dy, dx);
  const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: Number((start.x + Math.cos(snappedAngle) * dist).toFixed(3)),
    y: Number((start.y + Math.sin(snappedAngle) * dist).toFixed(3)),
  };
}

export function computeMeasurementMetrics(start: Point2D, end: Point2D): MeasurementMetrics {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distanceMm = Math.hypot(dx, dy);
  let angleDeg = (Math.atan2(-dy, dx) * 180) / Math.PI;
  if (angleDeg < 0) angleDeg += 360;
  // Express acute angle cleanly for quick shop reference (0..180 or signed)
  const normalizedAngle = angleDeg > 180 ? angleDeg - 360 : angleDeg;

  return {
    distanceMm: Number(distanceMm.toFixed(2)),
    distanceCm: Number((distanceMm / 10).toFixed(2)),
    dxMm: Number(Math.abs(dx).toFixed(2)),
    dyMm: Number(Math.abs(dy).toFixed(2)),
    angleDeg: Number(normalizedAngle.toFixed(1)),
  };
}
