import { CadPanel, CncRouter25DConfig, CutLayerConfig, Point2D, VectorPath } from '../types/cad';

export const DEFAULT_CNC_25D_CONFIG: CncRouter25DConfig = {
  enabled: false,
  toolDiameterMm: 3.175, // 1/8" endmill standard for TTC 450 Pro
  cutDepthMm: 3.0,
  stepdownMm: 1.5,
  safeZMm: 5.0,
  plungeFeedMmMin: 250,
  stepoverPct: 45,
  autoDogbones: true,
  rampEntry: false,
};

function signedArea(pts: Point2D[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    a += p1.x * p2.y - p2.x * p1.y;
  }
  return a * 0.5;
}

function stripClosingDup(pts: Point2D[]): Point2D[] {
  if (pts.length < 2) return pts;
  const f = pts[0];
  const l = pts[pts.length - 1];
  if (Math.hypot(f.x - l.x, f.y - l.y) < 0.01) return pts.slice(0, -1);
  return pts;
}

/**
 * Inserts CNC Dogbone or T-Bone corner reliefs on concave 90° internal corners so square
 * tabs seat fully despite circular endmill radius.
 */
export function insertDogbonesInPath(
  path: VectorPath,
  toolDiameterMm: number,
  style: 'dogbone' | 't-bone' = 'dogbone'
): { path: VectorPath; insertedCount: number } {
  if (!path.closed || path.points.length < 4 || path.role !== 'cut') {
    return { path, insertedCount: 0 };
  }
  const r = Math.max(0.4, toolDiameterMm * 0.5);
  const ring = stripClosingDup(path.points);
  const n = ring.length;
  if (n < 4) return { path, insertedCount: 0 };

  const area = signedArea(ring);
  // Determine which corner turn sign corresponds to an interior (concave) corner.
  // For an outer perimeter, concave corners turn opposite to winding.
  // For an inner hole/mortise slot, corners cutting material outward are convex relative to the hole winding!
  const holeSign = path.isHole ? 1 : -1;
  const windingSign = area >= 0 ? 1 : -1;

  const out: Point2D[] = [];
  let insertedCount = 0;

  for (let i = 0; i < n; i++) {
    const prev = ring[(i - 1 + n) % n];
    const cur = ring[i];
    const next = ring[(i + 1) % n];

    const v1x = cur.x - prev.x;
    const v1y = cur.y - prev.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);

    if (l1 < r * 1.1 || l2 < r * 1.1) {
      out.push(cur);
      continue;
    }

    const u1x = v1x / l1;
    const u1y = v1y / l1;
    const u2x = v2x / l2;
    const u2y = v2y / l2;
    const dot = u1x * u2x + u1y * u2y;
    const cross = u1x * u2y - u1y * u2x;

    // Near-90° corner (between 65° and 115°)
    const isRightAngle = Math.abs(dot) < 0.42;
    const isTargetCorner = isRightAngle && Math.sign(cross) === windingSign * holeSign;

    if (!isTargetCorner) {
      out.push(cur);
      continue;
    }

    // Bisector pointing into material that the round bit cannot reach
    let bx = -u1x + u2x;
    let by = -u1y + u2y;
    if (style === 't-bone') {
      // Shift relief along the longer adjacent edge
      if (l1 >= l2) {
        bx = u2x;
        by = u2y;
      } else {
        bx = -u1x;
        by = -u1y;
      }
      // Reverse outward into material
      bx = -bx;
      by = -by;
    } else {
      // Standard dogbone extends outward diagonally by r*(sqrt(2)-1) * ~1.15
      bx = -(-u1x + u2x);
      by = -(-u1y + u2y);
    }

    const bLen = Math.hypot(bx, by) || 1;
    const reliefDist =
      style === 'dogbone' ? r * (Math.SQRT2 - 1) * 1.15 : r * 0.55;
    // Actually move INTO the material opposite the corner inside direction
    const inwardSign = path.isHole ? -1 : 1;
    const cx = cur.x + (bx / bLen) * reliefDist * inwardSign;
    const cy = cur.y + (by / bLen) * reliefDist * inwardSign;

    // Slight relief pocket excursion and return to exact corner vertex
    const approach = Math.min(r * 0.65, l1 * 0.25);
    const leave = Math.min(r * 0.65, l2 * 0.25);
    out.push({ x: Number((cur.x - u1x * approach).toFixed(3)), y: Number((cur.y - u1y * approach).toFixed(3)) });
    out.push({ x: Number(cx.toFixed(3)), y: Number(cy.toFixed(3)) });
    out.push({ x: Number((cur.x + u2x * leave).toFixed(3)), y: Number((cur.y + u2y * leave).toFixed(3)) });
    insertedCount++;
  }

  out.push({ x: out[0].x, y: out[0].y });
  return {
    path: { ...path, points: out },
    insertedCount,
  };
}

/**
 * Applies Dogbone / T-Bone reliefs to all closed cut paths of a panel.
 */
export function applyDogbonesToPanel(
  panel: CadPanel,
  toolDiameterMm: number,
  style: 'dogbone' | 't-bone' = 'dogbone'
): { panel: CadPanel; reliefsAdded: number } {
  let reliefsAdded = 0;
  const nextPaths = panel.paths.map((p) => {
    if (p.role !== 'cut' || !p.closed || p.source === 'pattern') return p;
    const res = insertDogbonesInPath(p, toolDiameterMm, style);
    reliefsAdded += res.insertedCount;
    return res.path;
  });
  return {
    panel: { ...panel, paths: nextPaths },
    reliefsAdded,
  };
}

/**
 * Generates simple parallel zig-zag pocket clearing toolpaths inside a closed polygon.
 */
export function generatePocketToolpaths(
  polygon: Point2D[],
  toolDiameterMm: number,
  stepoverPct = 45
): Point2D[][] {
  const ring = stripClosingDup(polygon);
  if (ring.length < 3) return [];
  const d = Math.max(0.5, toolDiameterMm);
  const step = Math.max(0.25, d * (Math.max(10, Math.min(90, stepoverPct)) / 100));
  const margin = d * 0.5;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of ring) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (maxX - minX <= d * 1.1 || maxY - minY <= d * 1.1) return [];

  const strokes: Point2D[][] = [];
  let rowIdx = 0;
  for (let y = minY + margin; y <= maxY - margin; y += step) {
    const xs: number[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        const t = (y - a.y) / (b.y - a.y);
        xs.push(a.x + t * (b.x - a.x));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = xs[k] + margin;
      const x1 = xs[k + 1] - margin;
      if (x1 - x0 < 0.25) continue;
      if (rowIdx % 2 === 0) {
        strokes.push([
          { x: Number(x0.toFixed(3)), y: Number(y.toFixed(3)) },
          { x: Number(x1.toFixed(3)), y: Number(y.toFixed(3)) },
        ]);
      } else {
        strokes.push([
          { x: Number(x1.toFixed(3)), y: Number(y.toFixed(3)) },
          { x: Number(x0.toFixed(3)), y: Number(y.toFixed(3)) },
        ]);
      }
    }
    rowIdx++;
  }
  return strokes;
}

/**
 * Emits multi-stepdown 2.5D CNC Router G-Code lines (Safe Z lift -> plunge -> XY pass -> retract).
 */
export function emitCnc25DPathGCode(
  pts: Point2D[],
  layer: CutLayerConfig,
  cnc: CncRouter25DConfig
): { lines: string[]; depthPasses: number; plungeCount: number } {
  if (pts.length < 2) return { lines: [], depthPasses: 0, plungeCount: 0 };
  const safeZ = Math.max(2, layer.safeZMm ?? cnc.safeZMm ?? 5);
  const totalDepth = Math.max(0.2, layer.cutDepthMm ?? cnc.cutDepthMm ?? 3);
  const stepdown = Math.max(0.2, Math.min(totalDepth, layer.stepdownMm ?? cnc.stepdownMm ?? 1.5));
  const plungeFeed = Math.max(60, layer.plungeFeedMmMin ?? cnc.plungeFeedMmMin ?? 250);
  const xyFeed = Math.max(120, layer.speedMmMin);

  const depthPasses = Math.max(1, Math.ceil(totalDepth / stepdown));
  const lines: string[] = [];
  let plungeCount = 0;

  const p0 = pts[0];
  lines.push(`G0 Z${safeZ.toFixed(3)} ; Safe Z CNC`);
  lines.push(`G0 X${p0.x.toFixed(3)} Y${p0.y.toFixed(3)}`);

  for (let pass = 1; pass <= depthPasses; pass++) {
    const z = -Math.min(totalDepth, pass * stepdown);
    lines.push(`G1 Z${z.toFixed(3)} F${Math.round(plungeFeed)} ; Mergulho passe ${pass}/${depthPasses}`);
    plungeCount++;
    for (let i = 1; i < pts.length; i++) {
      const fToken = i === 1 ? ` F${Math.round(xyFeed)}` : '';
      lines.push(`G1 X${pts[i].x.toFixed(3)} Y${pts[i].y.toFixed(3)}${fToken}`);
    }
    if (pass < depthPasses) {
      lines.push(`G0 Z${safeZ.toFixed(3)}`);
      lines.push(`G0 X${p0.x.toFixed(3)} Y${p0.y.toFixed(3)}`);
    }
  }
  lines.push(`G0 Z${safeZ.toFixed(3)} ; Retração segura`);
  return { lines, depthPasses, plungeCount };
}
