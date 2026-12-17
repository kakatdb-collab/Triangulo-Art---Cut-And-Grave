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
 */
export function isOpenCutPath(path: VectorPath): boolean {
  if (path.ignored || path.role !== 'cut' || path.points.length < 2) return false;
  if (!path.closed) return true;
  const first = path.points[0];
  const last = path.points[path.points.length - 1];
  return Math.hypot(first.x - last.x, first.y - last.y) > 0.06;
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
      return closeLoop(combined);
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

  return closeLoop(mergedFallback);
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
