import polygonClipping, { MultiPolygon, Polygon, Ring } from 'polygon-clipping';
import { CadPanel, Point2D, VectorPath } from '../types/cad';
import { tagInnerHoles } from './cadParsers';

export interface OpenCutEndpoint {
  panelId: string;
  panelLabel: string;
  pathId: string;
  end: 'start' | 'end';
  localPt: Point2D;
  worldPt: Point2D;
  sheetIndex: number;
}

export interface FloatingIslandReport {
  panelId: string;
  panelLabel: string;
  islandPathId: string;
  enclosingHolePathId: string;
  depth: number;
  centroidLocal: Point2D;
  locationMm: Point2D;
  islandWidthMm: number;
  islandHeightMm: number;
  sheetIndex: number;
}

export interface CutoutBridgeRiskReport {
  panelId: string;
  panelLabel: string;
  pathAId: string;
  pathBId: string;
  minDistanceMm: number;
  overlapping: boolean;
  locationMm: Point2D;
  sheetIndex: number;
}

export interface LassoWeldResult {
  panels: CadPanel[];
  weldedConnections: number;
  closedLoops: number;
  summary: string;
}

export function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getPathBounds(pts: Point2D[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0 };
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

export function polygonSignedArea(pts: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function stripClosingDuplicate(pts: Point2D[]): Point2D[] {
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-4) {
      return pts.slice(0, -1);
    }
  }
  return pts;
}

function closeLoop(pts: Point2D[]): Point2D[] {
  if (pts.length < 2) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-4) {
    return pts;
  }
  return [...pts, { x: first.x, y: first.y }];
}

function distPointToSegment(
  p: Point2D,
  a: Point2D,
  b: Point2D
): { dist: number; proj: Point2D; t: number } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-12) {
    return { dist: Math.hypot(p.x - a.x, p.y - a.y), proj: { ...a }, t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq));
  const proj = { x: a.x + t * vx, y: a.y + t * vy };
  return { dist: Math.hypot(p.x - proj.x, p.y - proj.y), proj, t };
}

function segmentsIntersect(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): boolean {
  const ccw = (p: Point2D, q: Point2D, r: Point2D) =>
    (r.y - p.y) * (q.x - p.x) > (q.y - p.y) * (r.x - p.x);
  return ccw(a1, b1, b2) !== ccw(a2, b1, b2) && ccw(a1, a2, b1) !== ccw(a1, a2, b2);
}

function polygonsDistance(polyA: Point2D[], polyB: Point2D[]): {
  minDist: number;
  overlapping: boolean;
  midPt: Point2D;
} {
  const a = stripClosingDuplicate(polyA);
  const b = stripClosingDuplicate(polyB);
  let minDist = Infinity;
  let bestA = a[0] ?? { x: 0, y: 0 };
  let bestB = b[0] ?? { x: 0, y: 0 };
  let overlapping = false;

  const strideA = a.length > 64 ? Math.ceil(a.length / 48) : 1;
  const strideB = b.length > 64 ? Math.ceil(b.length / 48) : 1;

  for (let i = 0; i < a.length; i += strideA) {
    const a1 = a[i];
    const a2 = a[(i + strideA) % a.length];
    for (let j = 0; j < b.length; j += strideB) {
      const b1 = b[j];
      const b2 = b[(j + strideB) % b.length];
      if (!overlapping && segmentsIntersect(a1, a2, b1, b2)) {
        overlapping = true;
        minDist = 0;
        bestA = a1;
        bestB = b1;
      }
      const d1 = distPointToSegment(a1, b1, b2);
      if (d1.dist < minDist) {
        minDist = d1.dist;
        bestA = a1;
        bestB = d1.proj;
      }
      const d2 = distPointToSegment(b1, a1, a2);
      if (d2.dist < minDist) {
        minDist = d2.dist;
        bestA = d2.proj;
        bestB = b1;
      }
    }
  }

  return {
    minDist,
    overlapping,
    midPt: { x: (bestA.x + bestB.x) / 2, y: (bestA.y + bestB.y) / 2 },
  };
}

/**
 * Checks if a cut path is effectively open (not closed OR gap > 0.06 mm).
 * Excludes intentional open pattern slits (e.g. living hinges & line patterns).
 */
export function isOpenCutPath(path: VectorPath): boolean {
  if (path.ignored || path.role !== 'cut' || path.points.length < 2) return false;
  if (
    path.source === 'pattern' &&
    (path.label === 'open-pattern-slit' || path.id.includes('-pat-living-hinge-'))
  ) {
    return false;
  }
  if (!path.closed) return true;
  const first = path.points[0];
  const last = path.points[path.points.length - 1];
  return Math.hypot(first.x - last.x, first.y - last.y) > 0.06;
}

/**
 * Removes intermediate collinear vertices without changing shape geometry.
 * Turns 7-12 vertex split rectangles into clean 4-corner (+closing) loops.
 */
export function simplifyCollinearPoints(
  pts: Point2D[],
  closed: boolean,
  toleranceMm = 0.025
): Point2D[] {
  const work = closed ? stripClosingDuplicate(pts) : pts;
  const minCount = closed ? 3 : 2;
  if (work.length <= minCount) return closed ? closeLoop(work) : work.map((p) => ({ ...p }));

  const out: Point2D[] = [];
  const n = work.length;
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) {
      out.push({ ...work[i] });
      continue;
    }
    const prev = work[(i - 1 + n) % n];
    const curr = work[i];
    const next = work[(i + 1) % n];
    const d = distPointToSegment(curr, prev, next);
    const prevToNextLen = Math.hypot(next.x - prev.x, next.y - prev.y);
    if (d.dist <= toleranceMm && prevToNextLen >= 0.01 && d.t >= 0 && d.t <= 1) {
      continue;
    }
    out.push({ ...curr });
  }
  if (out.length < minCount) {
    return closed ? closeLoop(work) : work.map((p) => ({ ...p }));
  }
  return closed ? closeLoop(out) : out;
}

/**
 * Removes micro-segments strictly shorter than minLenMm (default 0.20 mm > validator 0.18 mm rule),
 * including penultimate vertices whose closing segment would be too short, guaranteeing exact closure.
 */
export function removeMicroSegments(
  pts: Point2D[],
  closed: boolean,
  minLenMm = 0.20
): { points: Point2D[]; removed: number } {
  if (pts.length < 2) return { points: pts.map((p) => ({ ...p })), removed: 0 };
  const work = closed ? stripClosingDuplicate(pts) : pts;
  if (work.length < 2) return { points: pts.map((p) => ({ ...p })), removed: 0 };

  const kept: Point2D[] = [{ ...work[0] }];
  let removed = 0;
  for (let i = 1; i < work.length; i++) {
    const prev = kept[kept.length - 1];
    const curr = work[i];
    const d = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    if (d < minLenMm && (closed || i < work.length - 1)) {
      removed++;
      continue;
    }
    kept.push({ ...curr });
  }

  if (closed) {
    while (kept.length > 3) {
      const last = kept[kept.length - 1];
      const first = kept[0];
      if (Math.hypot(last.x - first.x, last.y - first.y) < minLenMm) {
        kept.pop();
        removed++;
      } else {
        break;
      }
    }
    return { points: closeLoop(kept), removed };
  }

  if (kept.length === 1 && work.length >= 2) {
    kept.push({ ...work[work.length - 1] });
  }
  return { points: kept, removed };
}

/**
 * True when a closed contour is genuinely a rectangular mortise slot (optionally with
 * collinear midpoint vertices or rounded/dogbone corners) — rejects organic text/ornaments.
 */
export function isTrueRectangularSlot(pts: Point2D[]): boolean {
  if (pts.length < 4) return false;
  const simplified = stripClosingDuplicate(simplifyCollinearPoints(pts, true, 0.03));
  if (simplified.length < 4 || simplified.length > 24) return false;
  const b = getPathBounds(simplified);
  const minDim = Math.min(b.width, b.height);
  const maxDim = Math.max(b.width, b.height);
  if (minDim < 0.5 || maxDim <= minDim * 1.8) return false;
  const area = Math.abs(polygonSignedArea(simplified));
  const bboxArea = b.width * b.height;
  if (bboxArea < 0.1 || area / bboxArea < 0.84) return false;

  if (simplified.length <= 6) return true;

  // For rounded/dogbone slots (7..24 vertices), ensure >= 75% of perimeter lies along bbox walls
  let totalPerim = 0;
  let edgePerim = 0;
  const wallTol = Math.max(0.08, minDim * 0.04);
  for (let i = 0; i < simplified.length; i++) {
    const a = simplified[i];
    const c = simplified[(i + 1) % simplified.length];
    const len = Math.hypot(c.x - a.x, c.y - a.y);
    totalPerim += len;
    const onTop = Math.abs(a.y - b.minY) <= wallTol && Math.abs(c.y - b.minY) <= wallTol;
    const onBot = Math.abs(a.y - b.maxY) <= wallTol && Math.abs(c.y - b.maxY) <= wallTol;
    const onLeft = Math.abs(a.x - b.minX) <= wallTol && Math.abs(c.x - b.minX) <= wallTol;
    const onRight = Math.abs(a.x - b.maxX) <= wallTol && Math.abs(c.x - b.maxX) <= wallTol;
    if (onTop || onBot || onLeft || onRight) edgePerim += len;
  }
  return totalPerim > 0 && edgePerim / totalPerim >= 0.75;
}

/**
 * Unwraps A -> B -> A folded backtrack spurs (including overlapping start/end tails)
 * that commonly appear when DXF/SVG files have overlapping duplicate segments chained together.
 */
export function unwrapBacktrackSpurs(
  pts: Point2D[],
  closed: boolean,
  tolMm = 0.15
): { points: Point2D[]; removed: number } {
  let work = (closed ? stripClosingDuplicate(pts) : pts).map((p) => ({ ...p }));
  let removed = 0;
  if (work.length < 3) return { points: closed ? closeLoop(work) : work, removed };

  let changed = true;
  let guard = 0;
  while (changed && guard < 200) {
    changed = false;
    guard++;

    // Remove consecutive duplicate points first
    for (let i = work.length - 1; i >= 1; i--) {
      if (Math.hypot(work[i].x - work[i - 1].x, work[i].y - work[i - 1].y) <= 0.02) {
        work.splice(i, 1);
        removed++;
        changed = true;
      }
    }

    // Remove A -> B -> A hairpins (spike reversals)
    const minKeep = closed ? 3 : 2;
    for (let i = 1; i < work.length - 1 && work.length > minKeep; i++) {
      const a = work[i - 1];
      const b = work[i];
      const c = work[i + 1];
      if (Math.hypot(a.x - c.x, a.y - c.y) <= tolMm) {
        // Delete B and C (collapses A->B->A back to A)
        work.splice(i, 2);
        removed += 2;
        changed = true;
        break;
      }
      // Partial collinear foldback: C lies directly on segment A->B
      const projC = distPointToSegment(c, a, b);
      const abLen = Math.hypot(b.x - a.x, b.y - a.y);
      const bcLen = Math.hypot(c.x - b.x, c.y - b.y);
      if (abLen >= 0.4 && bcLen >= 0.4 && projC.dist <= tolMm && projC.t >= 0 && projC.t < 0.99) {
        // Keep A -> C (trim redundant excursion B)
        work.splice(i, 1);
        removed++;
        changed = true;
        break;
      }
    }

    // For open paths, trim folded tail/head where last segment runs directly along an existing segment
    if (!closed && work.length >= 3) {
      const segsMatch = (p1: Point2D, p2: Point2D, q1: Point2D, q2: Point2D) =>
        (Math.hypot(p1.x - q1.x, p1.y - q1.y) <= tolMm &&
          Math.hypot(p2.x - q2.x, p2.y - q2.y) <= tolMm) ||
        (Math.hypot(p1.x - q2.x, p1.y - q2.y) <= tolMm &&
          Math.hypot(p2.x - q1.x, p2.y - q1.y) <= tolMm);
      const t1 = work[work.length - 2];
      const t2 = work[work.length - 1];
      for (let j = 1; j < work.length - 2; j++) {
        if (segsMatch(t1, t2, work[j - 1], work[j])) {
          work.pop();
          removed++;
          changed = true;
          break;
        }
      }
    }
  }

  return { points: closed ? closeLoop(work) : work, removed };
}

/**
 * Lists every open cut vector endpoint on the given panels in world sheet coordinates (mm).
 */
export function listOpenCutEndpoints(panels: CadPanel[]): OpenCutEndpoint[] {
  const out: OpenCutEndpoint[] = [];
  for (const panel of panels) {
    const sheetIndex = panel.sheetIndex ?? 0;
    for (const path of panel.paths) {
      if (!isOpenCutPath(path)) continue;
      const start = path.points[0];
      const end = path.points[path.points.length - 1];
      out.push({
        panelId: panel.id,
        panelLabel: panel.label,
        pathId: path.id,
        end: 'start',
        localPt: start,
        worldPt: { x: panel.nestedX + start.x, y: panel.nestedY + start.y },
        sheetIndex,
      });
      out.push({
        panelId: panel.id,
        panelLabel: panel.label,
        pathId: path.id,
        end: 'end',
        localPt: end,
        worldPt: { x: panel.nestedX + end.x, y: panel.nestedY + end.y },
        sheetIndex,
      });
    }
  }
  return out;
}

/**
 * Analyzes closed cut contours inside a panel to detect:
 * 1) Unsupported Floating Islands (depth >= 2, even) — e.g. inner center of letter 'O', 'A',
 *    or nested cutout ornament that has NO physical bridge connecting it to the main piece
 *    and will fall out leaving a hollow hole after cutting.
 * 2) Overlapping or dangerously close adjacent cutouts whose dividing wall would burn through.
 */
export function analyzePanelCutouts(
  panel: CadPanel,
  minSafeBridgeMm: number
): {
  floatingIslands: FloatingIslandReport[];
  bridgeRisks: CutoutBridgeRiskReport[];
} {
  const closedCuts = panel.paths.filter(
    (p) => !p.ignored && p.role === 'cut' && p.closed && p.points.length >= 3
  );

  if (closedCuts.length < 2) {
    return { floatingIslands: [], bridgeRisks: [] };
  }

  const infos = closedCuts.map((path) => {
    const ring = stripClosingDuplicate(path.points);
    const bounds = getPathBounds(ring);
    const area = Math.abs(polygonSignedArea(ring));
    // Choose a guaranteed point on the polygon perimeter for containment testing
    const sample = ring[0] ?? { x: bounds.cx, y: bounds.cy };
    return { path, ring, bounds, area, sample };
  });

  // For each closed cut path, find all larger closed cut paths that strictly enclose it
  const depthMap = new Map<string, number>();
  const parentMap = new Map<string, (typeof infos)[number] | null>();

  for (const item of infos) {
    const containers = infos.filter((other) => {
      if (other.path.id === item.path.id) return false;
      if (other.area <= item.area * 1.02) return false;
      if (
        item.bounds.minX < other.bounds.minX - 0.1 ||
        item.bounds.maxX > other.bounds.maxX + 0.1 ||
        item.bounds.minY < other.bounds.minY - 0.1 ||
        item.bounds.maxY > other.bounds.maxY + 0.1
      ) {
        return false;
      }
      return pointInPolygon(item.sample, other.ring);
    });

    depthMap.set(item.path.id, containers.length);
    if (containers.length > 0) {
      // Immediate parent is the smallest enclosing container
      containers.sort((a, b) => a.area - b.area);
      parentMap.set(item.path.id, containers[0]);
    } else {
      parentMap.set(item.path.id, null);
    }
  }

  const sheetIndex = panel.sheetIndex ?? 0;
  const floatingIslands: FloatingIslandReport[] = [];

  for (const item of infos) {
    const depth = depthMap.get(item.path.id) ?? 0;
    const parent = parentMap.get(item.path.id);
    // Even depth >= 2 means a solid island completely surrounded by a cutout hole!
    if (depth >= 2 && depth % 2 === 0 && parent) {
      floatingIslands.push({
        panelId: panel.id,
        panelLabel: panel.label,
        islandPathId: item.path.id,
        enclosingHolePathId: parent.path.id,
        depth,
        centroidLocal: { x: item.bounds.cx, y: item.bounds.cy },
        locationMm: {
          x: panel.nestedX + item.bounds.cx,
          y: panel.nestedY + item.bounds.cy,
        },
        islandWidthMm: item.bounds.width,
        islandHeightMm: item.bounds.height,
        sheetIndex,
      });
    }
  }

  // Check sibling cutouts (depth === 1) for overlap or too-thin dividing bridges
  const holes = infos.filter((item) => (depthMap.get(item.path.id) ?? 0) === 1);
  const bridgeRisks: CutoutBridgeRiskReport[] = [];
  // Cap pairwise O(N^2) check for very dense lattice patterns (e.g. > 65 holes)
  const checkLimit = Math.min(holes.length, 65);
  for (let i = 0; i < checkLimit; i++) {
    for (let j = i + 1; j < checkLimit; j++) {
      const hA = holes[i];
      const hB = holes[j];
      // Fast AABB gap reject
      const gapX = Math.max(0, hA.bounds.minX - hB.bounds.maxX, hB.bounds.minX - hA.bounds.maxX);
      const gapY = Math.max(0, hA.bounds.minY - hB.bounds.maxY, hB.bounds.minY - hA.bounds.maxY);
      if (Math.hypot(gapX, gapY) >= minSafeBridgeMm) continue;

      const { minDist, overlapping, midPt } = polygonsDistance(hA.ring, hB.ring);
      if (overlapping || (minDist > 0.01 && minDist < minSafeBridgeMm)) {
        bridgeRisks.push({
          panelId: panel.id,
          panelLabel: panel.label,
          pathAId: hA.path.id,
          pathBId: hB.path.id,
          minDistanceMm: minDist,
          overlapping,
          locationMm: { x: panel.nestedX + midPt.x, y: panel.nestedY + midPt.y },
          sheetIndex,
        });
        if (bridgeRisks.length >= 6) break;
      }
    }
    if (bridgeRisks.length >= 6) break;
  }

  return { floatingIslands, bridgeRisks };
}

interface RayHit {
  edgeIdx: number;
  edgeT: number;
  rayDist: number;
  pt: Point2D;
}

function castRayAgainstPolygon(
  origin: Point2D,
  dir: Point2D,
  ring: Point2D[]
): RayHit | null {
  let best: RayHit | null = null;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denom = dir.x * ey - dir.y * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const rx = a.x - origin.x;
    const ry = a.y - origin.y;
    const rayDist = (rx * ey - ry * ex) / denom;
    const edgeT = (rx * dir.y - ry * dir.x) / denom;
    if (rayDist > 1e-4 && edgeT >= -1e-5 && edgeT <= 1 + 1e-5) {
      if (!best || rayDist < best.rayDist) {
        const clampedT = Math.max(0, Math.min(1, edgeT));
        best = {
          edgeIdx: i,
          edgeT: clampedT,
          rayDist,
          pt: { x: a.x + clampedT * ex, y: a.y + clampedT * ey },
        };
      }
    }
  }
  return best;
}

function extractLongArc(ring: Point2D[], hitA: RayHit, hitB: RayHit): Point2D[] {
  const n = ring.length;
  const posA = hitA.edgeIdx + hitA.edgeT;
  const posB = hitB.edgeIdx + hitB.edgeT;

  const walkForward = (fromHit: RayHit, toHit: RayHit): Point2D[] => {
    const pts: Point2D[] = [fromHit.pt];
    let idx = (fromHit.edgeIdx + 1) % n;
    let guard = 0;
    if (fromHit.edgeIdx === toHit.edgeIdx && toHit.edgeT >= fromHit.edgeT) {
      pts.push(toHit.pt);
      return pts;
    }
    while (guard <= n + 2) {
      pts.push(ring[idx]);
      if (idx === toHit.edgeIdx) {
        pts.push(toHit.pt);
        break;
      }
      idx = (idx + 1) % n;
      guard++;
    }
    return pts;
  };

  const pathAB = walkForward(hitA, hitB);
  const pathBA = walkForward(hitB, hitA);

  const lengthOf = (pts: Point2D[]) => {
    let sum = 0;
    for (let i = 1; i < pts.length; i++) {
      sum += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    return sum;
  };

  // Pick the longer arc so the tiny gap between hitA and hitB becomes the solid support bridge!
  if (lengthOf(pathAB) >= lengthOf(pathBA)) {
    return pathAB; // starts at hitA.pt, ends at hitB.pt
  }
  // Reverse pathBA so the returned polyline still consistently starts at hitA.pt and ends at hitB.pt
  void posA;
  void posB;
  return pathBA.reverse();
}

/**
 * Geometrically merges an enclosing cutout hole (Depth 1) and a floating island (Depth 2)
 * into a single closed C-shaped cutout contour leaving a solid structural stencil bridge
 * of width `bridgeWidthMm` connecting the island to the main body.
 */
export function insertStencilSupportBridge(
  holePts: Point2D[],
  islandPts: Point2D[],
  bridgeWidthMm: number
): Point2D[] {
  const hole = stripClosingDuplicate(holePts);
  const island = stripClosingDuplicate(islandPts);
  if (hole.length < 3 || island.length < 3) return closeLoop(holePts);

  // 1. Find the shortest line segment between island and enclosing hole
  let minDist = Infinity;
  let bestI = island[0];
  let bestH = hole[0];
  let bestIIdx = 0;
  let bestHIdx = 0;

  for (let i = 0; i < island.length; i++) {
    const pI = island[i];
    for (let j = 0; j < hole.length; j++) {
      const h1 = hole[j];
      const h2 = hole[(j + 1) % hole.length];
      const d = distPointToSegment(pI, h1, h2);
      if (d.dist < minDist) {
        minDist = d.dist;
        bestI = pI;
        bestH = d.proj;
        bestIIdx = i;
        bestHIdx = j;
      }
    }
  }

  const dx = bestH.x - bestI.x;
  const dy = bestH.y - bestI.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return closeLoop(hole);

  const dir = { x: dx / len, y: dy / len };
  const perp = { x: -dir.y, y: dir.x };
  const mid = { x: (bestI.x + bestH.x) / 2, y: (bestI.y + bestH.y) / 2 };

  const iBounds = getPathBounds(island);
  const maxSafeBridge = Math.max(0.8, Math.min(iBounds.width, iBounds.height) * 0.36);
  const halfW = Math.min(bridgeWidthMm / 2, maxSafeBridge / 2);

  // Try casting two parallel bridge side rays at +halfW and -halfW
  for (const scale of [1, 0.65, 0.35]) {
    const hw = halfW * scale;
    const oPlus = { x: mid.x + perp.x * hw, y: mid.y + perp.y * hw };
    const oMinus = { x: mid.x - perp.x * hw, y: mid.y - perp.y * hw };

    const hPlus = castRayAgainstPolygon(oPlus, dir, hole);
    const hMinus = castRayAgainstPolygon(oMinus, dir, hole);
    const iPlus = castRayAgainstPolygon(oPlus, { x: -dir.x, y: -dir.y }, island);
    const iMinus = castRayAgainstPolygon(oMinus, { x: -dir.x, y: -dir.y }, island);

    if (hPlus && hMinus && iPlus && iMinus) {
      // Extract the long arc on hole (from hPlus -> hMinus) and long arc on island (from iMinus -> iPlus)
      const holeArc = extractLongArc(hole, hPlus, hMinus);
      const islandArc = extractLongArc(island, iMinus, iPlus);
      const combined = [...holeArc, ...islandArc].map((pt) => ({
        x: Number(pt.x.toFixed(3)),
        y: Number(pt.y.toFixed(3)),
      }));
      return removeMicroSegments(combined, true, 0.20).points;
    }
  }

  // Geometric fallback: split directly at nearest vertices with tiny corridor offset
  const fallbackOffset = Math.min(0.6, halfW);
  const holeOrdered: Point2D[] = [];
  for (let k = 0; k <= hole.length; k++) {
    holeOrdered.push(hole[(bestHIdx + k) % hole.length]);
  }
  const islandOrdered: Point2D[] = [];
  for (let k = 0; k <= island.length; k++) {
    islandOrdered.push(island[(bestIIdx + k) % island.length]);
  }
  islandOrdered.reverse();

  const mergedFallback: Point2D[] = [
    { x: bestH.x + perp.x * fallbackOffset, y: bestH.y + perp.y * fallbackOffset },
    ...holeOrdered.slice(1, -1),
    { x: bestH.x - perp.x * fallbackOffset, y: bestH.y - perp.y * fallbackOffset },
    { x: bestI.x - perp.x * fallbackOffset, y: bestI.y - perp.y * fallbackOffset },
    ...islandOrdered.slice(1, -1),
    { x: bestI.x + perp.x * fallbackOffset, y: bestI.y + perp.y * fallbackOffset },
  ].map((pt) => ({ x: Number(pt.x.toFixed(3)), y: Number(pt.y.toFixed(3)) }));

  return removeMicroSegments(mergedFallback, true, 0.20).points;
}

/**
 * Re-normalizes a panel's local bounds after cross-panel vector welding.
 */
function renormalizePanelBounds(panel: CadPanel): CadPanel {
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
  const shiftX = minX;
  const shiftY = minY;
  return {
    ...panel,
    nestedX: Number((panel.nestedX + shiftX).toFixed(2)),
    nestedY: Number((panel.nestedY + shiftY).toFixed(2)),
    widthMm: Number(Math.max(1, maxX - minX).toFixed(2)),
    heightMm: Number(Math.max(1, maxY - minY).toFixed(2)),
    paths: tagInnerHoles(
      panel.paths.map((p) => ({
        ...p,
        points: p.points.map((pt) => ({
          x: Number((pt.x - shiftX).toFixed(3)),
          y: Number((pt.y - shiftY).toFixed(3)),
        })),
      }))
    ),
  };
}

/**
 * Manual Lasso Weld Tool:
 * Given a freehand lasso polygon (in mm on the active sheet), finds all open cut vector
 * endpoints inside the lasso (or near a quick click) and automatically welds/joins them
 * into continuous or closed cut contours.
 */
export function weldOpenVectorsInLasso(
  panels: CadPanel[],
  activeSheetIndex: number,
  lassoPolygonMm: Point2D[]
): LassoWeldResult {
  if (lassoPolygonMm.length === 0) {
    return {
      panels,
      weldedConnections: 0,
      closedLoops: 0,
      summary: 'Contorne uma área com vetores abertos para unir.',
    };
  }

  const lBounds = getPathBounds(lassoPolygonMm);
  const isSmallClick = Math.max(lBounds.width, lBounds.height) < 2.5 || lassoPolygonMm.length < 3;
  const clickRadiusMm = 6.0;

  const isInsideLasso = (worldPt: Point2D): boolean => {
    if (isSmallClick) {
      return Math.hypot(worldPt.x - lBounds.cx, worldPt.y - lBounds.cy) <= clickRadiusMm;
    }
    if (
      worldPt.x < lBounds.minX - 1.5 ||
      worldPt.x > lBounds.maxX + 1.5 ||
      worldPt.y < lBounds.minY - 1.5 ||
      worldPt.y > lBounds.maxY + 1.5
    ) {
      return false;
    }
    if (pointInPolygon(worldPt, lassoPolygonMm)) return true;
    // Also tolerate endpoints within 1.5 mm of the lasso stroke edge
    for (let i = 0; i < lassoPolygonMm.length; i++) {
      const a = lassoPolygonMm[i];
      const b = lassoPolygonMm[(i + 1) % lassoPolygonMm.length];
      if (distPointToSegment(worldPt, a, b).dist <= 1.5) return true;
    }
    return false;
  };

  // Clone panels & extract open cut paths on active sheet into world coordinates for clean merging
  interface WorkingOpenPath {
    uid: string;
    panelIdx: number;
    path: VectorPath;
    worldPts: Point2D[];
    startInLasso: boolean;
    endInLasso: boolean;
    removed?: boolean;
  }

  const nextPanels: CadPanel[] = panels.map((p) => ({
    ...p,
    paths: p.paths.map((path) => ({ ...path, points: path.points.map((pt) => ({ ...pt })) })),
  }));

  const openList: WorkingOpenPath[] = [];
  const affectedPanelIndices = new Set<number>();

  nextPanels.forEach((panel, panelIdx) => {
    if ((panel.sheetIndex ?? 0) !== activeSheetIndex) return;
    panel.paths.forEach((path) => {
      if (!isOpenCutPath(path)) return;
      const worldPts = path.points.map((pt) => ({
        x: panel.nestedX + pt.x,
        y: panel.nestedY + pt.y,
      }));
      const startInLasso = isInsideLasso(worldPts[0]);
      const endInLasso = isInsideLasso(worldPts[worldPts.length - 1]);
      openList.push({
        uid: `${panelIdx}:${path.id}`,
        panelIdx,
        path,
        worldPts,
        startInLasso,
        endInLasso,
      });
    });
  });

  const selected = openList.filter((item) => item.startInLasso || item.endInLasso);
  if (selected.length === 0) {
    return {
      panels,
      weldedConnections: 0,
      closedLoops: 0,
      summary: 'Nenhuma ponta de vetor de corte aberto encontrada dentro do laço.',
    };
  }

  let weldedConnections = 0;
  let closedLoops = 0;

  // Step 1: Greedily weld closest pairs of endpoints belonging to DIFFERENT open paths inside the lasso
  let madeProgress = true;
  while (madeProgress) {
    madeProgress = false;
    let bestPair: {
      a: WorkingOpenPath;
      b: WorkingOpenPath;
      aEnd: 'start' | 'end';
      bEnd: 'start' | 'end';
      dist: number;
    } | null = null;

    const active = openList.filter((item) => !item.removed && !item.path.closed);
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const A = active[i];
        const B = active[j];
        const combos: Array<{
          aEnd: 'start' | 'end';
          bEnd: 'start' | 'end';
          aIn: boolean;
          bIn: boolean;
          pA: Point2D;
          pB: Point2D;
        }> = [
          {
            aEnd: 'start',
            bEnd: 'start',
            aIn: A.startInLasso,
            bIn: B.startInLasso,
            pA: A.worldPts[0],
            pB: B.worldPts[0],
          },
          {
            aEnd: 'start',
            bEnd: 'end',
            aIn: A.startInLasso,
            bIn: B.endInLasso,
            pA: A.worldPts[0],
            pB: B.worldPts[B.worldPts.length - 1],
          },
          {
            aEnd: 'end',
            bEnd: 'start',
            aIn: A.endInLasso,
            bIn: B.startInLasso,
            pA: A.worldPts[A.worldPts.length - 1],
            pB: B.worldPts[0],
          },
          {
            aEnd: 'end',
            bEnd: 'end',
            aIn: A.endInLasso,
            bIn: B.endInLasso,
            pA: A.worldPts[A.worldPts.length - 1],
            pB: B.worldPts[B.worldPts.length - 1],
          },
        ];

        for (const c of combos) {
          if (!c.aIn || !c.bIn) continue;
          const dist = Math.hypot(c.pA.x - c.pB.x, c.pA.y - c.pB.y);
          if (!bestPair || dist < bestPair.dist) {
            bestPair = { a: A, b: B, aEnd: c.aEnd, bEnd: c.bEnd, dist };
          }
        }
      }
    }

    if (bestPair) {
      const { a, b, aEnd, bEnd, dist } = bestPair;
      // Orient `a` so the joining endpoint is at its tail; orient `b` so joining endpoint is at its head
      let ptsA = [...a.worldPts];
      let aStartIn = a.startInLasso;
      if (aEnd === 'start') {
        ptsA.reverse();
        aStartIn = a.endInLasso;
      }

      let ptsB = [...b.worldPts];
      let bEndIn = b.endInLasso;
      if (bEnd === 'end') {
        ptsB.reverse();
        bEndIn = b.startInLasso;
      }

      if (dist <= 0.4) {
        // Snap cleanly to exact midpoint to avoid tiny kinks
        const tail = ptsA[ptsA.length - 1];
        const head = ptsB[0];
        const mid = { x: (tail.x + head.x) / 2, y: (tail.y + head.y) / 2 };
        ptsA[ptsA.length - 1] = mid;
        ptsA.push(...ptsB.slice(1));
      } else {
        // Connect cleanly with a bridging cut segment
        ptsA.push(...ptsB);
      }

      a.worldPts = ptsA;
      a.startInLasso = aStartIn;
      a.endInLasso = bEndIn;
      b.removed = true;
      affectedPanelIndices.add(a.panelIdx);
      affectedPanelIndices.add(b.panelIdx);
      weldedConnections++;

      // Check if the newly welded polyline is now closed or close enough to auto-close
      const first = a.worldPts[0];
      const last = a.worldPts[a.worldPts.length - 1];
      const endGap = Math.hypot(first.x - last.x, first.y - last.y);
      if (a.worldPts.length >= 3 && (endGap <= 0.8 || (a.startInLasso && a.endInLasso))) {
        if (endGap <= 0.4) {
          a.worldPts[a.worldPts.length - 1] = { ...first };
        } else {
          a.worldPts.push({ ...first });
        }
        a.path.closed = true;
        closedLoops++;
      }

      madeProgress = true;
    }
  }

  // Step 2: Self-close any remaining open path that has BOTH endpoints inside the lasso
  for (const item of openList) {
    if (item.removed || item.path.closed) continue;
    if (item.startInLasso && item.endInLasso && item.worldPts.length >= 3) {
      const first = item.worldPts[0];
      const last = item.worldPts[item.worldPts.length - 1];
      const gap = Math.hypot(first.x - last.x, first.y - last.y);
      if (gap <= 0.4) {
        item.worldPts[item.worldPts.length - 1] = { ...first };
      } else {
        item.worldPts.push({ ...first });
      }
      item.path.closed = true;
      affectedPanelIndices.add(item.panelIdx);
      weldedConnections++;
      closedLoops++;
    }
  }

  // Step 3: If still nothing welded (e.g. user circled ONLY 1 open endpoint),
  // look for the nearest other open endpoint within 20 mm and weld to it!
  if (weldedConnections === 0) {
    const active = openList.filter((item) => !item.removed && !item.path.closed);
    const single = active.find((item) => item.startInLasso || item.endInLasso);
    if (single) {
      const targetEnd: 'start' | 'end' = single.startInLasso ? 'start' : 'end';
      const targetPt =
        targetEnd === 'start' ? single.worldPts[0] : single.worldPts[single.worldPts.length - 1];

      // Check self-closing distance first vs other open path distance
      let bestCandidate:
        | { kind: 'self'; dist: number }
        | { kind: 'other'; other: WorkingOpenPath; otherEnd: 'start' | 'end'; dist: number }
        | null = null;

      if (single.worldPts.length >= 3) {
        const otherSelfPt =
          targetEnd === 'start' ? single.worldPts[single.worldPts.length - 1] : single.worldPts[0];
        const selfDist = Math.hypot(targetPt.x - otherSelfPt.x, targetPt.y - otherSelfPt.y);
        if (selfDist <= 22) {
          bestCandidate = { kind: 'self', dist: selfDist };
        }
      }

      for (const other of active) {
        if (other.uid === single.uid) continue;
        const dStart = Math.hypot(targetPt.x - other.worldPts[0].x, targetPt.y - other.worldPts[0].y);
        if (dStart <= 22 && (!bestCandidate || dStart < bestCandidate.dist)) {
          bestCandidate = { kind: 'other', other, otherEnd: 'start', dist: dStart };
        }
        const dEnd = Math.hypot(
          targetPt.x - other.worldPts[other.worldPts.length - 1].x,
          targetPt.y - other.worldPts[other.worldPts.length - 1].y
        );
        if (dEnd <= 22 && (!bestCandidate || dEnd < bestCandidate.dist)) {
          bestCandidate = { kind: 'other', other, otherEnd: 'end', dist: dEnd };
        }
      }

      if (bestCandidate) {
        if (bestCandidate.kind === 'self') {
          const first = single.worldPts[0];
          if (bestCandidate.dist <= 0.4) {
            single.worldPts[single.worldPts.length - 1] = { ...first };
          } else {
            single.worldPts.push({ ...first });
          }
          single.path.closed = true;
          affectedPanelIndices.add(single.panelIdx);
          weldedConnections++;
          closedLoops++;
        } else {
          let ptsA = [...single.worldPts];
          if (targetEnd === 'start') ptsA.reverse();
          let ptsB = [...bestCandidate.other.worldPts];
          if (bestCandidate.otherEnd === 'end') ptsB.reverse();
          if (bestCandidate.dist <= 0.4) {
            const tail = ptsA[ptsA.length - 1];
            const head = ptsB[0];
            ptsA[ptsA.length - 1] = { x: (tail.x + head.x) / 2, y: (tail.y + head.y) / 2 };
            ptsA.push(...ptsB.slice(1));
          } else {
            ptsA.push(...ptsB);
          }
          single.worldPts = ptsA;
          bestCandidate.other.removed = true;
          affectedPanelIndices.add(single.panelIdx);
          affectedPanelIndices.add(bestCandidate.other.panelIdx);
          weldedConnections++;
          const first = single.worldPts[0];
          const last = single.worldPts[single.worldPts.length - 1];
          if (single.worldPts.length >= 3 && Math.hypot(first.x - last.x, first.y - last.y) <= 0.8) {
            single.worldPts[single.worldPts.length - 1] = { ...first };
            single.path.closed = true;
            closedLoops++;
          }
        }
      }
    }
  }

  if (weldedConnections === 0) {
    return {
      panels,
      weldedConnections: 0,
      closedLoops: 0,
      summary:
        'Apenas 1 ponta isolada no laço sem outro vetor próximo (≤ 22 mm). Contorne as duas pontas que deseja unir.',
    };
  }

  // Write merged world points back into their panels (local coordinates) and drop removed paths
  const removedByPanel = new Map<number, Set<string>>();
  for (const item of openList) {
    if (item.removed) {
      const set = removedByPanel.get(item.panelIdx) ?? new Set<string>();
      set.add(item.path.id);
      removedByPanel.set(item.panelIdx, set);
    } else if (affectedPanelIndices.has(item.panelIdx)) {
      const panel = nextPanels[item.panelIdx];
      item.path.points = item.worldPts.map((wp) => ({
        x: Number((wp.x - panel.nestedX).toFixed(3)),
        y: Number((wp.y - panel.nestedY).toFixed(3)),
      }));
    }
  }

  const finalPanels = nextPanels
    .map((panel, idx) => {
      if (!affectedPanelIndices.has(idx)) return panel;
      const removedSet = removedByPanel.get(idx);
      const keptPaths = removedSet
        ? panel.paths.filter((p) => !removedSet.has(p.id))
        : panel.paths;
      if (keptPaths.length === 0) return null;
      return renormalizePanelBounds({ ...panel, paths: keptPaths });
    })
    .filter((p): p is CadPanel => p !== null);

  return {
    panels: finalPanels,
    weldedConnections,
    closedLoops,
    summary:
      closedLoops > 0
        ? `Laço uniu ${weldedConnections} vetor(es) aberto(s) e fechou ${closedLoops} contorno(s) de corte!`
        : `Laço uniu ${weldedConnections} vetor(es) aberto(s) em um caminho contínuo.`,
  };
}

function isPointOnSegment(p: Point2D, a: Point2D, b: Point2D, tol = 0.15): boolean {
  return distPointToSegment(p, a, b).dist <= tol;
}

function isSegmentContainedIn(
  s1: Point2D,
  s2: Point2D,
  refA: Point2D,
  refB: Point2D,
  tol = 0.15
): boolean {
  return isPointOnSegment(s1, refA, refB, tol) && isPointOnSegment(s2, refA, refB, tol);
}

function closedLoopCanonicalSig(sheet: number, worldPts: Point2D[]): string {
  const simplified = stripClosingDuplicate(simplifyCollinearPoints(worldPts, true, 0.03));
  const b = getPathBounds(simplified);
  const area = Math.abs(polygonSignedArea(simplified));
  let perim = 0;
  for (let i = 0; i < simplified.length; i++) {
    const a = simplified[i];
    const c = simplified[(i + 1) % simplified.length];
    perim += Math.hypot(c.x - a.x, c.y - a.y);
  }
  return `s${sheet}:${b.minX.toFixed(1)},${b.minY.toFixed(1)},${b.width.toFixed(1)},${b.height.toFixed(
    1
  )},a${area.toFixed(1)},p${perim.toFixed(1)}`;
}

/**
 * Order-independent cut duplicate & backtrack-spur cleaner scoped per sheet:
 * 1) Unwraps folded A -> B -> A backtrack spurs inside polylines.
 * 2) Drops identical closed cut loops (independent of winding, start vertex, or collinear points).
 * 3) Registers segments from closed/multi-point paths FIRST, then drops 2-point cut lines
 *    that overlap or lie collinearly inside any existing cut segment on the same sheet.
 */
export function stripDuplicateCutPaths(panels: CadPanel[]): {
  panels: CadPanel[];
  removedCount: number;
} {
  let removedCount = 0;
  const closedSigsBySheet = new Map<number, Set<string>>();
  const segsBySheet = new Map<number, Array<[Point2D, Point2D]>>();

  const getClosedSet = (s: number) => {
    let set = closedSigsBySheet.get(s);
    if (!set) {
      set = new Set<string>();
      closedSigsBySheet.set(s, set);
    }
    return set;
  };
  const getSegList = (s: number) => {
    let list = segsBySheet.get(s);
    if (!list) {
      list = [];
      segsBySheet.set(s, list);
    }
    return list;
  };

  // Clone and unwrap backtrack spurs first
  const working = panels.map((panel) => ({
    ...panel,
    paths: (panel.paths ?? []).map((path) => {
      if (path.ignored || path.role !== 'cut' || path.points.length < 3) {
        return { ...path, points: (path.points ?? []).map((pt) => ({ ...pt })) };
      }
      const unwrapped = unwrapBacktrackSpurs(path.points, Boolean(path.closed), 0.15);
      if (unwrapped.removed > 0) {
        removedCount += unwrapped.removed;
      }
      return { ...path, points: unwrapped.points };
    }),
  }));

  const droppedKeys = new Set<string>();

  // Pass 1: Closed cut paths (dedup identical loops & register their edges)
  working.forEach((panel, pIdx) => {
    if (panel.hidden) return;
    const sheet = panel.sheetIndex ?? 0;
    const closedSet = getClosedSet(sheet);
    const segList = getSegList(sheet);

    panel.paths.forEach((path, pathIdx) => {
      if (path.ignored || path.role !== 'cut' || !path.closed || path.points.length < 3) return;
      const worldPts = path.points.map((pt) => ({
        x: panel.nestedX + pt.x,
        y: panel.nestedY + pt.y,
      }));
      const sig = closedLoopCanonicalSig(sheet, worldPts);
      if (closedSet.has(sig)) {
        droppedKeys.add(`${pIdx}:${pathIdx}`);
        removedCount++;
        return;
      }
      closedSet.add(sig);
      for (let i = 1; i < worldPts.length; i++) {
        if (Math.hypot(worldPts[i].x - worldPts[i - 1].x, worldPts[i].y - worldPts[i - 1].y) >= 0.15) {
          segList.push([worldPts[i - 1], worldPts[i]]);
        }
      }
    });
  });

  // Pass 2: Multi-point open cut paths (register their edges before testing 2-point lines)
  working.forEach((panel) => {
    if (panel.hidden) return;
    const sheet = panel.sheetIndex ?? 0;
    const segList = getSegList(sheet);

    panel.paths.forEach((path) => {
      if (path.ignored || path.role !== 'cut' || path.closed || path.points.length < 3) return;
      const worldPts = path.points.map((pt) => ({
        x: panel.nestedX + pt.x,
        y: panel.nestedY + pt.y,
      }));
      for (let i = 1; i < worldPts.length; i++) {
        if (Math.hypot(worldPts[i].x - worldPts[i - 1].x, worldPts[i].y - worldPts[i - 1].y) >= 0.15) {
          segList.push([worldPts[i - 1], worldPts[i]]);
        }
      }
    });
  });

  // Pass 3: 2-point cut lines — drop if fully covered by any existing segment on same sheet
  working.forEach((panel, pIdx) => {
    if (panel.hidden) return;
    const sheet = panel.sheetIndex ?? 0;
    const segList = getSegList(sheet);

    panel.paths.forEach((path, pathIdx) => {
      if (path.ignored || path.role !== 'cut' || path.points.length !== 2) return;
      const a = { x: panel.nestedX + path.points[0].x, y: panel.nestedY + path.points[0].y };
      const b = { x: panel.nestedX + path.points[1].x, y: panel.nestedY + path.points[1].y };
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.05) {
        droppedKeys.add(`${pIdx}:${pathIdx}`);
        removedCount++;
        return;
      }
      const covered = segList.some(([rA, rB]) => isSegmentContainedIn(a, b, rA, rB, 0.15));
      if (covered) {
        droppedKeys.add(`${pIdx}:${pathIdx}`);
        removedCount++;
        return;
      }
      segList.push([a, b]);
    });
  });

  const nextPanels = working
    .map((panel, pIdx) => {
      const keptPaths = panel.paths.filter((_, pathIdx) => !droppedKeys.has(`${pIdx}:${pathIdx}`));
      return { ...panel, paths: keptPaths };
    })
    .filter((panel) => panel.paths.length > 0);

  return { panels: nextPanels, removedCount };
}

/**
 * Cross-panel open contour stitcher:
 * Collects all open cut paths per sheet in world coordinates and stitches closest endpoint pairs
 * across progressive tolerances — merging contours that CAD importers split across separate panels.
 */
export function stitchOpenContoursAcrossPanels(
  panels: CadPanel[],
  tolerancesMm: number[] = [0.5, 4.0, 12.0]
): { panels: CadPanel[]; stitchedCount: number } {
  interface OpenItem {
    panelIdx: number;
    sheetIndex: number;
    path: VectorPath;
    worldPts: Point2D[];
    removed?: boolean;
  }

  const nextPanels: CadPanel[] = panels.map((p) => ({
    ...p,
    paths: p.paths.map((path) => ({ ...path, points: path.points.map((pt) => ({ ...pt })) })),
  }));

  const openItems: OpenItem[] = [];
  nextPanels.forEach((panel, panelIdx) => {
    if (panel.hidden) return;
    const sheetIndex = panel.sheetIndex ?? 0;
    panel.paths.forEach((path) => {
      if (!isOpenCutPath(path)) return;
      openItems.push({
        panelIdx,
        sheetIndex,
        path,
        worldPts: path.points.map((pt) => ({
          x: panel.nestedX + pt.x,
          y: panel.nestedY + pt.y,
        })),
      });
    });
  });

  if (openItems.length < 2) {
    return { panels, stitchedCount: 0 };
  }

  let stitchedCount = 0;
  const affectedPanelIndices = new Set<number>();
  const snapTol = 0.35;

  for (const tol of tolerancesMm) {
    let madeProgress = true;
    while (madeProgress) {
      madeProgress = false;
      let best: {
        a: OpenItem;
        b: OpenItem;
        mode: 'th' | 'tt' | 'ht' | 'hh';
        dist: number;
      } | null = null;

      const active = openItems.filter((it) => !it.removed && !it.path.closed);
      for (let i = 0; i < active.length; i++) {
        for (let j = i + 1; j < active.length; j++) {
          const A = active[i];
          const B = active[j];
          if (A.sheetIndex !== B.sheetIndex) continue;

          const aH = A.worldPts[0];
          const aT = A.worldPts[A.worldPts.length - 1];
          const bH = B.worldPts[0];
          const bT = B.worldPts[B.worldPts.length - 1];

          const dTH = Math.hypot(aT.x - bH.x, aT.y - bH.y);
          if (dTH <= tol && (!best || dTH < best.dist)) best = { a: A, b: B, mode: 'th', dist: dTH };
          const dTT = Math.hypot(aT.x - bT.x, aT.y - bT.y);
          if (dTT <= tol && (!best || dTT < best.dist)) best = { a: A, b: B, mode: 'tt', dist: dTT };
          const dHT = Math.hypot(aH.x - bT.x, aH.y - bT.y);
          if (dHT <= tol && (!best || dHT < best.dist)) best = { a: A, b: B, mode: 'ht', dist: dHT };
          const dHH = Math.hypot(aH.x - bH.x, aH.y - bH.y);
          if (dHH <= tol && (!best || dHH < best.dist)) best = { a: A, b: B, mode: 'hh', dist: dHH };
        }
      }

      if (best) {
        const { a, b, mode, dist } = best;
        // Always merge into the path with more vertices (or earlier panel)
        let ptsA = [...a.worldPts];
        let ptsB = [...b.worldPts];
        if (mode === 'tt') {
          ptsB.reverse();
        } else if (mode === 'ht') {
          ptsA.reverse();
          ptsB.reverse();
        } else if (mode === 'hh') {
          ptsA.reverse();
        }

        if (dist <= snapTol) {
          const tail = ptsA[ptsA.length - 1];
          const head = ptsB[0];
          ptsA[ptsA.length - 1] = { x: (tail.x + head.x) / 2, y: (tail.y + head.y) / 2 };
          ptsA.push(...ptsB.slice(1));
        } else {
          ptsA.push(...ptsB);
        }

        a.worldPts = ptsA;
        b.removed = true;
        affectedPanelIndices.add(a.panelIdx);
        affectedPanelIndices.add(b.panelIdx);
        stitchedCount++;

        const first = a.worldPts[0];
        const last = a.worldPts[a.worldPts.length - 1];
        const endGap = Math.hypot(first.x - last.x, first.y - last.y);
        if (a.worldPts.length >= 3 && endGap <= Math.max(0.5, Math.min(tol, 12.0))) {
          if (endGap <= snapTol) {
            a.worldPts[a.worldPts.length - 1] = { ...first };
          } else {
            a.worldPts.push({ ...first });
          }
          a.path.closed = true;
        }
        madeProgress = true;
      }
    }
  }

  if (stitchedCount === 0) {
    return { panels, stitchedCount: 0 };
  }

  const removedByPanel = new Map<number, Set<string>>();
  for (const item of openItems) {
    if (item.removed) {
      const set = removedByPanel.get(item.panelIdx) ?? new Set<string>();
      set.add(item.path.id);
      removedByPanel.set(item.panelIdx, set);
    } else if (affectedPanelIndices.has(item.panelIdx)) {
      const panel = nextPanels[item.panelIdx];
      item.path.points = item.worldPts.map((wp) => ({
        x: Number((wp.x - panel.nestedX).toFixed(3)),
        y: Number((wp.y - panel.nestedY).toFixed(3)),
      }));
    }
  }

  const finalPanels = nextPanels
    .map((panel, idx) => {
      if (!affectedPanelIndices.has(idx)) return panel;
      const removedSet = removedByPanel.get(idx);
      const keptPaths = removedSet
        ? panel.paths.filter((p) => !removedSet.has(p.id))
        : panel.paths;
      if (keptPaths.length === 0) return null;
      return renormalizePanelBounds({ ...panel, paths: keptPaths });
    })
    .filter((p): p is CadPanel => p !== null);

  return { panels: finalPanels, stitchedCount };
}

function toPcPolygon(pts: Point2D[]): Polygon | null {
  const clean = stripClosingDuplicate(pts);
  if (clean.length < 3) return null;
  const ring: Ring = clean.map((p) => [p.x, p.y]);
  ring.push([clean[0].x, clean[0].y]);
  return [ring];
}

function fromPcRing(ring: Ring): Point2D[] {
  const pts = ring.map(([x, y]) => ({
    x: Number(x.toFixed(3)),
    y: Number(y.toFixed(3)),
  }));
  return removeMicroSegments(pts, true, 0.20).points;
}

/**
 * Repairs overlapping cutouts (via boolean union when both are non-structural slots)
 * and thin dividing bridges (by iteratively shrinking/separating the smaller cutout).
 */
export function repairPanelBridgeRisks(
  panel: CadPanel,
  minSafeBridgeMm: number,
  thicknessMm: number
): {
  panel: CadPanel;
  fixedCount: number;
  mergedCount: number;
  separatedCount: number;
} {
  let workPanel: CadPanel = {
    ...panel,
    paths: panel.paths.map((p) => ({ ...p, points: p.points.map((pt) => ({ ...pt })) })),
  };
  let fixedCount = 0;
  let mergedCount = 0;
  let separatedCount = 0;

  // Step 1: Boolean-union overlapping non-slot cutouts so they become one clean closed loop
  for (let pass = 0; pass < 8; pass++) {
    const { bridgeRisks } = analyzePanelCutouts(workPanel, minSafeBridgeMm);
    const overlap = bridgeRisks.find((r) => r.overlapping);
    if (!overlap) break;

    const idxA = workPanel.paths.findIndex((p) => p.id === overlap.pathAId);
    const idxB = workPanel.paths.findIndex((p) => p.id === overlap.pathBId);
    if (idxA < 0 || idxB < 0) break;

    const pA = workPanel.paths[idxA];
    const pB = workPanel.paths[idxB];
    const aIsSlot = isTrueRectangularSlot(pA.points);
    const bIsSlot = isTrueRectangularSlot(pB.points);
    if (aIsSlot || bIsSlot) break; // Do not silently merge structural mortise slots

    const polyA = toPcPolygon(pA.points);
    const polyB = toPcPolygon(pB.points);
    if (!polyA || !polyB) break;

    let merged: MultiPolygon | null = null;
    try {
      merged = polygonClipping.union(polyA, polyB);
    } catch {
      merged = null;
    }
    if (!merged || merged.length === 0 || merged[0].length === 0) break;

    const outerPts = fromPcRing(merged[0][0]);
    if (outerPts.length < 4) break;

    const innerHolePaths: VectorPath[] = [];
    for (let h = 1; h < merged[0].length; h++) {
      const hPts = fromPcRing(merged[0][h]);
      if (hPts.length >= 4) {
        innerHolePaths.push({
          id: `${pA.id}-union-hole-${h}`,
          layerId: pA.layerId,
          role: pA.role,
          closed: true,
          isHole: true,
          points: hPts,
        });
      }
    }

    const updatedPaths = workPanel.paths
      .map((p, idx) =>
        idx === idxA ? { ...p, points: outerPts, closed: true, isHole: true } : p
      )
      .filter((_, idx) => idx !== idxB);
    if (innerHolePaths.length > 0) updatedPaths.push(...innerHolePaths);

    workPanel = { ...workPanel, paths: tagInnerHoles(updatedPaths) };
    mergedCount++;
    fixedCount++;
  }

  // Step 2: Iteratively shrink / gently nudge cutouts with thin dividing bridges
  const safeEdgeMargin = Math.max(1.2, thicknessMm * 0.45);
  for (let iter = 0; iter < 4; iter++) {
    const { bridgeRisks } = analyzePanelCutouts(workPanel, minSafeBridgeMm);
    if (bridgeRisks.length === 0) break;

    const target = bridgeRisks[0];
    const idxA = workPanel.paths.findIndex((p) => p.id === target.pathAId);
    const idxB = workPanel.paths.findIndex((p) => p.id === target.pathBId);
    if (idxA < 0 || idxB < 0) break;

    const pA = workPanel.paths[idxA];
    const pB = workPanel.paths[idxB];
    const aSlot = isTrueRectangularSlot(pA.points);
    const bSlot = isTrueRectangularSlot(pB.points);

    // Prefer modifying the non-slot path; if both are slots, leave untouched
    if (aSlot && bSlot) break;
    const modIdx = bSlot ? idxA : aSlot ? idxB : idxB;
    const otherIdx = modIdx === idxA ? idxB : idxA;
    const modPath = workPanel.paths[modIdx];
    const otherPath = workPanel.paths[otherIdx];

    const bMod = getPathBounds(modPath.points);
    const bOther = getPathBounds(otherPath.points);
    const minSpan = Math.min(bMod.width, bMod.height);
    if (minSpan < 1.8) break;

    const deficit = Math.max(0.25, minSafeBridgeMm + 0.16 - target.minDistanceMm);
    const shrinkRatio = Math.max(0.68, Math.min(0.95, (minSpan - deficit * 1.15) / minSpan));

    // Also try a gentle nudge away from the sibling cutout if panel edge margin allows
    const dx = bMod.cx - bOther.cx;
    const dy = bMod.cy - bOther.cy;
    const dLen = Math.hypot(dx, dy);
    let shiftX = 0;
    let shiftY = 0;
    if (dLen > 0.1 && !target.overlapping) {
      const nudge = Math.min(deficit * 0.4, 1.5);
      const ux = dx / dLen;
      const uy = dy / dLen;
      const candMinX = bMod.minX + ux * nudge;
      const candMaxX = bMod.maxX + ux * nudge;
      const candMinY = bMod.minY + uy * nudge;
      const candMaxY = bMod.maxY + uy * nudge;
      if (
        candMinX >= safeEdgeMargin &&
        candMaxX <= workPanel.widthMm - safeEdgeMargin &&
        candMinY >= safeEdgeMargin &&
        candMaxY <= workPanel.heightMm - safeEdgeMargin
      ) {
        shiftX = ux * nudge;
        shiftY = uy * nudge;
      }
    }

    const scaled = modPath.points.map((pt) => ({
      x: Number((bMod.cx + shiftX + (pt.x - bMod.cx) * shrinkRatio).toFixed(3)),
      y: Number((bMod.cy + shiftY + (pt.y - bMod.cy) * shrinkRatio).toFixed(3)),
    }));
    const cleaned = removeMicroSegments(scaled, true, 0.20).points;
    workPanel = {
      ...workPanel,
      paths: workPanel.paths.map((p, idx) => (idx === modIdx ? { ...p, points: cleaned } : p)),
    };
    separatedCount++;
    fixedCount++;
  }

  return { panel: workPanel, fixedCount, mergedCount, separatedCount };
}
