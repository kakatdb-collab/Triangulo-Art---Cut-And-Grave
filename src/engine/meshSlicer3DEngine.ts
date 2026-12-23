import polygonClipping, { MultiPolygon, Polygon, Ring } from 'polygon-clipping';
import { CadPanel, Point2D, VectorPath } from '../types/cad';
import { Mesh3DData, Vec3 } from './threeMfParser';
import { computeSafeSlotWidthMm } from './boxGenerator';
import { packPanelsIntoSheets } from './sheetEngine';
import { SheetConfig } from '../types/cad';
import { buildTextElementPaths } from './vectorFont';

export type SliceMode3D = 'stacked' | 'waffle';

export interface MeshSliceOptions {
  mode: SliceMode3D;
  materialThicknessMm: number;
  targetHeightMm: number;
  clearanceMm?: number;
  waffleCountX?: number;
  waffleCountY?: number;
  addDowelHoles?: boolean;
  engraveIndexLabels?: boolean;
  sheetConfig?: SheetConfig;
}

export interface MeshSliceResult {
  panels: CadPanel[];
  slicesCount: number;
  mode: SliceMode3D;
  dimensionsMm: { w: number; d: number; h: number };
}

type PlaneAxis = 'x' | 'y' | 'z';

function getAxis(v: Vec3, axis: PlaneAxis): number {
  return axis === 'x' ? v.x : axis === 'y' ? v.y : v.z;
}

function projectTo2D(v: Vec3, axis: PlaneAxis): Point2D {
  if (axis === 'z') return { x: v.x, y: v.y };
  if (axis === 'y') return { x: v.x, y: v.z };
  return { x: v.y, y: v.z };
}

function signedArea(pts: Point2D[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    a += p1.x * p2.y - p2.x * p1.y;
  }
  return a * 0.5;
}

function pointInRing(pt: Point2D, ring: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x, yi = ring[i].y;
    const xj = ring[j].x, yj = ring[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Generates clean closed watertight demo 3D meshes (`sphere`, `vase`, `heart`, `torus`)
 * so users can test stacked & waffle slicing without uploading an STL/OBJ/3MF file.
 */
export function buildDemoMesh3D(
  kind: 'sphere' | 'vase' | 'heart' | 'torus',
  sizeMm = 110
): Mesh3DData {
  const vertices: Vec3[] = [];
  const triangles: Array<[number, number, number]> = [];
  const radius = sizeMm * 0.45;

  const buildLathe = (profile: Array<{ r: number; z: number }>, radialSegs = 28) => {
    const rings: number[][] = [];
    for (const p of profile) {
      const ring: number[] = [];
      for (let s = 0; s < radialSegs; s++) {
        const a = (s / radialSegs) * Math.PI * 2;
        ring.push(vertices.length);
        vertices.push({ x: Math.cos(a) * p.r, y: Math.sin(a) * p.r, z: p.z });
      }
      rings.push(ring);
    }

    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i];
      const r1 = rings[i + 1];
      for (let s = 0; s < radialSegs; s++) {
        const sn = (s + 1) % radialSegs;
        triangles.push([r0[s], r0[sn], r1[sn]]);
        triangles.push([r0[s], r1[sn], r1[s]]);
      }
    }

    // Bottom & top caps
    const botCenter = vertices.length;
    vertices.push({ x: 0, y: 0, z: profile[0].z });
    for (let s = 0; s < radialSegs; s++) {
      triangles.push([botCenter, rings[0][(s + 1) % radialSegs], rings[0][s]]);
    }
    const topCenter = vertices.length;
    vertices.push({ x: 0, y: 0, z: profile[profile.length - 1].z });
    const topRing = rings[rings.length - 1];
    for (let s = 0; s < radialSegs; s++) {
      triangles.push([topCenter, topRing[s], topRing[(s + 1) % radialSegs]]);
    }
  };

  if (kind === 'sphere') {
    const steps = 16;
    const profile: Array<{ r: number; z: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const phi = (i / steps) * Math.PI;
      const r = Math.max(0.5, Math.sin(phi) * radius);
      const z = (1 - Math.cos(phi)) * radius;
      profile.push({ r, z });
    }
    buildLathe(profile, 28);
    return { id: 'demo-sphere', name: 'Esfera Escultural', vertices, triangles };
  }

  if (kind === 'vase') {
    const steps = 18;
    const profile: Array<{ r: number; z: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const bulge =
        0.58 +
        0.42 * Math.sin(t * Math.PI * 1.15) -
        0.16 * Math.pow(Math.sin(t * Math.PI * 2), 2);
      profile.push({ r: Math.max(radius * 0.36, radius * 0.72 * bulge), z: t * sizeMm });
    }
    buildLathe(profile, 28);
    return { id: 'demo-vase', name: 'Vaso Paramétrico', vertices, triangles };
  }

  if (kind === 'torus') {
    const R = radius * 0.72;
    const r = radius * 0.34;
    const uSegs = 28;
    const vSegs = 16;
    const grid: number[][] = [];
    for (let i = 0; i < uSegs; i++) {
      const u = (i / uSegs) * Math.PI * 2;
      const row: number[] = [];
      for (let j = 0; j < vSegs; j++) {
        const v = (j / vSegs) * Math.PI * 2;
        const x = (R + r * Math.cos(v)) * Math.cos(u);
        const y = r * Math.sin(v);
        const z = (R + r * Math.cos(v)) * Math.sin(u) + R + r;
        row.push(vertices.length);
        vertices.push({ x, y, z });
      }
      grid.push(row);
    }
    for (let i = 0; i < uSegs; i++) {
      const inxt = (i + 1) % uSegs;
      for (let j = 0; j < vSegs; j++) {
        const jnxt = (j + 1) % vSegs;
        triangles.push([grid[i][j], grid[inxt][j], grid[inxt][jnxt]]);
        triangles.push([grid[i][j], grid[inxt][jnxt], grid[i][jnxt]]);
      }
    }
    return { id: 'demo-torus', name: 'Toroide Escultural', vertices, triangles };
  }

  // Heart (extruded rounded heart silhouette)
  const depth = sizeMm * 0.42;
  const segs = 36;
  const heartPts: Point2D[] = [];
  for (let i = 0; i < segs; i++) {
    const t = (i / segs) * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hz =
      13 * Math.cos(t) -
      5 * Math.cos(2 * t) -
      2 * Math.cos(3 * t) -
      Math.cos(4 * t);
    heartPts.push({ x: (hx / 16) * radius, y: ((hz + 17) / 30) * sizeMm });
  }
  const frontRing: number[] = [];
  const backRing: number[] = [];
  for (const p of heartPts) {
    frontRing.push(vertices.length);
    vertices.push({ x: p.x, y: depth * 0.5, z: p.y });
    backRing.push(vertices.length);
    vertices.push({ x: p.x, y: -depth * 0.5, z: p.y });
  }
  const fCenter = vertices.length;
  vertices.push({ x: 0, y: depth * 0.5, z: sizeMm * 0.52 });
  const bCenter = vertices.length;
  vertices.push({ x: 0, y: -depth * 0.5, z: sizeMm * 0.52 });
  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    triangles.push([frontRing[i], frontRing[n], backRing[n]]);
    triangles.push([frontRing[i], backRing[n], backRing[i]]);
    triangles.push([fCenter, frontRing[i], frontRing[n]]);
    triangles.push([bCenter, backRing[n], backRing[i]]);
  }
  return { id: 'demo-heart', name: 'Coração 3D', vertices, triangles };
}

function normalizeAndScaleMesh(mesh: Mesh3DData, targetHeightMm: number): {
  vertices: Vec3[];
  triangles: Array<[number, number, number]>;
  bounds: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number };
} {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const v of mesh.vertices) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
    if (v.z < minZ) minZ = v.z;
    if (v.z > maxZ) maxZ = v.z;
  }
  const rawH = Math.max(1e-3, maxZ - minZ);
  const scale = Math.max(20, targetHeightMm) / rawH;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const vertices = mesh.vertices.map((v) => ({
    x: (v.x - cx) * scale,
    y: (v.y - cy) * scale,
    z: (v.z - minZ) * scale,
  }));

  return {
    vertices,
    triangles: mesh.triangles,
    bounds: {
      minX: (minX - cx) * scale,
      maxX: (maxX - cx) * scale,
      minY: (minY - cy) * scale,
      maxY: (maxY - cy) * scale,
      minZ: 0,
      maxZ: rawH * scale,
    },
  };
}

function sliceMeshAlongPlane(
  vertices: Vec3[],
  triangles: Array<[number, number, number]>,
  axis: PlaneAxis,
  planePos: number
): Point2D[][] {
  const segs: Array<[Point2D, Point2D]> = [];
  const eps = 1e-4;

  for (const [ia, ib, ic] of triangles) {
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    if (!a || !b || !c) continue;

    const da = getAxis(a, axis) - planePos;
    const db = getAxis(b, axis) - planePos;
    const dc = getAxis(c, axis) - planePos;

    // Slight nudge avoids exact vertex tangency ambiguities
    const sda = Math.abs(da) < eps ? eps : da;
    const sdb = Math.abs(db) < eps ? eps : db;
    const sdc = Math.abs(dc) < eps ? eps : dc;

    const hits: Point2D[] = [];
    const checkEdge = (v1: Vec3, v2: Vec3, d1: number, d2: number) => {
      if ((d1 < 0 && d2 > 0) || (d1 > 0 && d2 < 0)) {
        const t = d1 / (d1 - d2);
        hits.push(
          projectTo2D(
            {
              x: v1.x + (v2.x - v1.x) * t,
              y: v1.y + (v2.y - v1.y) * t,
              z: v1.z + (v2.z - v1.z) * t,
            },
            axis
          )
        );
      }
    };

    checkEdge(a, b, sda, sdb);
    checkEdge(b, c, sdb, sdc);
    checkEdge(c, a, sdc, sda);

    if (hits.length === 2) {
      if (Math.hypot(hits[1].x - hits[0].x, hits[1].y - hits[0].y) > 0.02) {
        segs.push([hits[0], hits[1]]);
      }
    }
  }

  if (segs.length === 0) return [];

  // Chain segments using spatial map
  const keyOf = (p: Point2D) => `${Math.round(p.x * 50)},${Math.round(p.y * 50)}`;
  type EdgeRef = { to: Point2D; toKey: string; used: boolean };
  const adj = new Map<string, { pt: Point2D; edges: EdgeRef[] }>();
  const ensure = (p: Point2D) => {
    const k = keyOf(p);
    let node = adj.get(k);
    if (!node) {
      node = { pt: p, edges: [] };
      adj.set(k, node);
    }
    return { k, node };
  };
  for (const [p0, p1] of segs) {
    const n0 = ensure(p0);
    const n1 = ensure(p1);
    if (n0.k === n1.k) continue;
    n0.node.edges.push({ to: p1, toKey: n1.k, used: false });
    n1.node.edges.push({ to: p0, toKey: n0.k, used: false });
  }

  const loops: Point2D[][] = [];
  for (const [startKey, startNode] of adj) {
    for (const edge of startNode.edges) {
      if (edge.used) continue;
      edge.used = true;
      const rev = adj.get(edge.toKey)?.edges.find((e) => !e.used && e.toKey === startKey);
      if (rev) rev.used = true;

      const loop: Point2D[] = [startNode.pt, edge.to];
      let curKey = edge.toKey;
      let guard = 0;
      while (curKey !== startKey && guard < 4000) {
        guard++;
        const node = adj.get(curKey);
        if (!node) break;
        const nextEdge = node.edges.find((e) => !e.used);
        if (!nextEdge) break;
        nextEdge.used = true;
        const r = adj.get(nextEdge.toKey)?.edges.find((e) => !e.used && e.toKey === curKey);
        if (r) r.used = true;
        loop.push(nextEdge.to);
        curKey = nextEdge.toKey;
      }

      if (loop.length >= 4) {
        const closedDist = Math.hypot(
          loop[0].x - loop[loop.length - 1].x,
          loop[0].y - loop[loop.length - 1].y
        );
        if (closedDist >= 2.0) continue;
        const cleaned = cleanClosedLoop(loop, 0.28);
        if (cleaned.length >= 4 && Math.abs(signedArea(cleaned)) >= 6.0) {
          loops.push(cleaned);
        }
      }
    }
  }

  return loops;
}

function cleanClosedLoop(pts: Point2D[], minSegMm = 0.28): Point2D[] {
  if (pts.length < 3) return [];
  const out: Point2D[] = [{ x: Number(pts[0].x.toFixed(3)), y: Number(pts[0].y.toFixed(3)) }];
  for (let i = 1; i < pts.length; i++) {
    const px = Number(pts[i].x.toFixed(3));
    const py = Number(pts[i].y.toFixed(3));
    const prev = out[out.length - 1];
    if (Math.hypot(px - prev.x, py - prev.y) >= minSegMm) {
      out.push({ x: px, y: py });
    }
  }
  while (
    out.length > 2 &&
    Math.hypot(out[out.length - 1].x - out[0].x, out[out.length - 1].y - out[0].y) < minSegMm
  ) {
    out.pop();
  }
  if (out.length < 3) return [];
  out.push({ x: out[0].x, y: out[0].y });
  return out;
}

function ringToPolygon(ring: Point2D[]): Polygon {
  const coords: Ring = ring.map((p) => [p.x, p.y]);
  const f = coords[0];
  const l = coords[coords.length - 1];
  if (Math.hypot(f[0] - l[0], f[1] - l[1]) > 0.01) {
    coords.push([f[0], f[1]]);
  }
  return [coords];
}

function circlePoints(cx: number, cy: number, r: number, segs = 16): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: Number((cx + Math.cos(a) * r).toFixed(3)), y: Number((cy + Math.sin(a) * r).toFixed(3)) });
  }
  pts.push({ x: pts[0].x, y: pts[0].y });
  return pts;
}

/**
 * Slices a 3D mesh into laser-cuttable CAD panels in either Stacked Layers mode
 * or interlocked Waffle Grid mode with exact `slotT` notches and 3D preview transforms.
 */
export function sliceMesh3DToLaserPanels(
  mesh: Mesh3DData,
  options: MeshSliceOptions
): MeshSliceResult {
  const t = Math.max(1.5, Math.min(18, options.materialThicknessMm || 3));
  const clearance = Math.max(0.05, options.clearanceMm ?? 0.12);
  const slotT = computeSafeSlotWidthMm(t, clearance);
  const normalized = normalizeAndScaleMesh(mesh, options.targetHeightMm || 90);
  const { vertices, triangles, bounds } = normalized;
  const W = Number((bounds.maxX - bounds.minX).toFixed(2));
  const D = Number((bounds.maxY - bounds.minY).toFixed(2));
  const H = Number((bounds.maxZ - bounds.minZ).toFixed(2));

  const panels: CadPanel[] = [];
  const labelEnabled = options.engraveIndexLabels !== false;

  if (options.mode === 'stacked') {
    const maxSlices = Math.min(40, Math.max(3, Math.floor(H / t)));
    const zStep = H / maxSlices;

    for (let i = 0; i < maxSlices; i++) {
      const zPlane = bounds.minZ + (i + 0.5) * zStep;
      const loops = sliceMeshAlongPlane(vertices, triangles, 'z', zPlane);
      if (loops.length === 0) continue;

      // Sort largest first (outer contour)
      loops.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)));
      let minPx = Infinity, maxPx = -Infinity, minPy = Infinity, maxPy = -Infinity;
      for (const loop of loops) {
        for (const p of loop) {
          if (p.x < minPx) minPx = p.x;
          if (p.x > maxPx) maxPx = p.x;
          if (p.y < minPy) minPy = p.y;
          if (p.y > maxPy) maxPy = p.y;
        }
      }
      const pw = Math.max(1, Number((maxPx - minPx).toFixed(2)));
      const ph = Math.max(1, Number((maxPy - minPy).toFixed(2)));
      const paths: VectorPath[] = [];

      loops.forEach((loop, li) => {
        const isHole = li > 0 && pointInRing(loop[0], loops[0]);
        paths.push({
          id: `slice-${i + 1}-loop-${li}`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole,
          source: 'geometry',
          points: loop.map((p) => ({
            x: Number((p.x - minPx).toFixed(3)),
            y: Number((p.y - minPy).toFixed(3)),
          })),
        });
      });

      // Optional Ø3.2mm dowel alignment holes inside main silhouette
      if (options.addDowelHoles && pw >= 26 && ph >= 18) {
        const outerLocal = paths[0].points;
        const c1 = { x: pw * 0.5 - Math.min(8, pw * 0.16), y: ph * 0.5 };
        const c2 = { x: pw * 0.5 + Math.min(8, pw * 0.16), y: ph * 0.5 };
        if (pointInRing(c1, outerLocal) && pointInRing(c2, outerLocal)) {
          paths.push({
            id: `slice-${i + 1}-dowel-1`,
            layerId: 'layer-cut',
            role: 'cut',
            closed: true,
            isHole: true,
            source: 'geometry',
            label: 'Furo Guia Ø3.2mm',
            points: circlePoints(c1.x, c1.y, 1.6),
          });
          paths.push({
            id: `slice-${i + 1}-dowel-2`,
            layerId: 'layer-cut',
            role: 'cut',
            closed: true,
            isHole: true,
            source: 'geometry',
            label: 'Furo Guia Ø3.2mm',
            points: circlePoints(c2.x, c2.y, 1.6),
          });
        }
      }

      if (labelEnabled && pw >= 16 && ph >= 10) {
        const tag = `${i + 1}`;
        const tw = Math.min(8, pw * 0.25);
        const th = Math.min(4.5, ph * 0.25);
        paths.push(
          ...buildTextElementPaths({
            id: `slice-lbl-${i + 1}`,
            text: tag,
            x: (pw - tw) * 0.5,
            y: ph * 0.16,
            widthMm: tw,
            heightMm: th,
            rotationDeg: 0,
            role: 'engrave',
            fontStyle: 'single-stroke',
            enabled: true,
            sheetIndex: 0,
          })
        );
      }

      // Compute center offset relative to mesh origin so stacked slices align concentrically in 3D
      const cxWorld = (minPx + maxPx) * 0.5;
      const czWorld = -(minPy + maxPy) * 0.5;
      panels.push({
        id: `slice-z-${i + 1}`,
        label: `Fatia Z #${i + 1}`,
        widthMm: pw,
        heightMm: ph,
        nestedX: 0,
        nestedY: 0,
        paths,
        transform3D: {
          position: [cxWorld, zPlane, czWorld],
          rotation: [-Math.PI / 2, 0, 0],
          explodeVector: [0, (i - maxSlices * 0.5) * 14, 0],
        },
      });
    }
  } else {
    // WAFFLE MODE: interlocked orthogonal X ribs (notched from top) & Y ribs (notched from bottom)
    const countX = Math.max(2, Math.min(14, options.waffleCountX ?? 5));
    const countY = Math.max(2, Math.min(14, options.waffleCountY ?? 5));

    const xPositions: number[] = [];
    for (let i = 0; i < countX; i++) {
      xPositions.push(bounds.minX + ((i + 1) / (countX + 1)) * W);
    }
    const yPositions: number[] = [];
    for (let j = 0; j < countY; j++) {
      yPositions.push(bounds.minY + ((j + 1) / (countY + 1)) * D);
    }

    const buildWaffleRibSet = (
      axis: 'x' | 'y',
      positions: number[],
      crossPositions: number[],
      notchFromTop: boolean
    ) => {
      positions.forEach((pos, idx) => {
        const loops = sliceMeshAlongPlane(vertices, triangles, axis, pos);
        if (loops.length === 0) return;
        loops.sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)));

        // Subtract interlocking slot notches from the outer silhouette using polygon-clipping
        let currentPoly: MultiPolygon = [ringToPolygon(loops[0])];
        let minU = Infinity, maxU = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const p of loops[0]) {
          if (p.x < minU) minU = p.x;
          if (p.x > maxU) maxU = p.x;
          if (p.y < minZ) minZ = p.y;
          if (p.y > maxZ) maxZ = p.y;
        }
        const zMid = (minZ + maxZ) * 0.5;
        const notchHalf = slotT * 0.5;

        const notchPolys: Polygon[] = [];
        for (const crossPos of crossPositions) {
          if (crossPos <= minU + slotT * 0.8 || crossPos >= maxU - slotT * 0.8) continue;
          const nLow = notchFromTop ? zMid : minZ - 4;
          const nHigh = notchFromTop ? maxZ + 4 : zMid;
          notchPolys.push([
            [
              [crossPos - notchHalf, nLow],
              [crossPos + notchHalf, nLow],
              [crossPos + notchHalf, nHigh],
              [crossPos - notchHalf, nHigh],
              [crossPos - notchHalf, nLow],
            ],
          ]);
        }

        if (notchPolys.length > 0) {
          try {
            currentPoly = polygonClipping.difference(currentPoly, ...notchPolys);
          } catch {
            // Keep un-notched contour as fallback if degenerate self-intersection occurred
          }
        }

        // Take largest resulting polygon component
        let bestOuter: Point2D[] = loops[0];
        let bestArea = -1;
        const innerHoles: Point2D[][] = [];
        for (const poly of currentPoly) {
          if (!poly[0] || poly[0].length < 4) continue;
          const outerPts = poly[0].map(([x, z]) => ({ x, y: z }));
          const a = Math.abs(signedArea(outerPts));
          if (a > bestArea) {
            bestArea = a;
            bestOuter = outerPts;
            innerHoles.length = 0;
            for (let hi = 1; hi < poly.length; hi++) {
              if (poly[hi] && poly[hi].length >= 4) {
                innerHoles.push(poly[hi].map(([x, z]) => ({ x, y: z })));
              }
            }
          }
        }

        // Map (u, z) -> 2D panel coords (px = u - minU, py = maxZ - z so py=0 is top!)
        let bMinU = Infinity, bMaxU = -Infinity, bMinZ = Infinity, bMaxZ = -Infinity;
        for (const p of bestOuter) {
          if (p.x < bMinU) bMinU = p.x;
          if (p.x > bMaxU) bMaxU = p.x;
          if (p.y < bMinZ) bMinZ = p.y;
          if (p.y > bMaxZ) bMaxZ = p.y;
        }
        const pw = Math.max(1, Number((bMaxU - bMinU).toFixed(2)));
        const ph = Math.max(1, Number((bMaxZ - bMinZ).toFixed(2)));

        const toPanel = (pts: Point2D[]) =>
          pts.map((p) => ({
            x: Number((p.x - bMinU).toFixed(3)),
            y: Number((bMaxZ - p.y).toFixed(3)),
          }));

        const cleanedOuter = cleanClosedLoop(toPanel(bestOuter), 0.28);
        if (cleanedOuter.length < 4) return;
        const paths: VectorPath[] = [
          {
            id: `waffle-${axis}-${idx + 1}-cut`,
            layerId: 'layer-cut',
            role: 'cut',
            closed: true,
            source: 'geometry',
            points: cleanedOuter,
          },
        ];

        innerHoles.forEach((h, hi) => {
          const cleanedHole = cleanClosedLoop(toPanel(h), 0.28);
          if (cleanedHole.length < 4) return;
          paths.push({
            id: `waffle-${axis}-${idx + 1}-h-${hi}`,
            layerId: 'layer-cut',
            role: 'cut',
            closed: true,
            isHole: true,
            source: 'geometry',
            points: cleanedHole,
          });
        });

        if (labelEnabled && pw >= 16 && ph >= 14) {
          const tag = `${axis.toUpperCase()}${idx + 1}`;
          paths.push(
            ...buildTextElementPaths({
              id: `waffle-lbl-${axis}-${idx + 1}`,
              text: tag,
              x: pw * 0.5 - 5,
              y: notchFromTop ? ph * 0.68 : ph * 0.2,
              widthMm: 10,
              heightMm: 4.5,
              rotationDeg: 0,
              role: 'engrave',
              fontStyle: 'single-stroke',
              enabled: true,
            sheetIndex: 0,
            })
          );
        }

        const uCenter = (bMinU + bMaxU) * 0.5;
        const zCenter = (bMinZ + bMaxZ) * 0.5;

        if (axis === 'y') {
          // Y-rib lies in XZ->XY plane at world Z = -pos
          panels.push({
            id: `waffle-y-${idx + 1}`,
            label: `Costela Y${idx + 1}`,
            widthMm: pw,
            heightMm: ph,
            nestedX: 0,
            nestedY: 0,
            paths,
            transform3D: {
              position: [uCenter, zCenter, -pos],
              rotation: [0, 0, 0],
              explodeVector: [0, -18, -(idx - countY * 0.5) * 20],
            },
          });
        } else {
          // X-rib lies in YZ plane at world X = pos; rotateY(+Math.PI/2) puts local +X onto -Z matching world Z = -y
          panels.push({
            id: `waffle-x-${idx + 1}`,
            label: `Costela X${idx + 1}`,
            widthMm: pw,
            heightMm: ph,
            nestedX: 0,
            nestedY: 0,
            paths,
            transform3D: {
              position: [pos, zCenter, -uCenter],
              rotation: [0, Math.PI / 2, 0],
              explodeVector: [(idx - countX * 0.5) * 20, 24, 0],
            },
          });
        }
      });
    };

    buildWaffleRibSet('x', xPositions, yPositions, true);
    buildWaffleRibSet('y', yPositions, xPositions, false);
  }

  const sheetCfg = options.sheetConfig ?? {
    widthMm: 400,
    heightMm: 400,
    marginMm: 8,
    spacingMm: 6,
  };
  const packed = packPanelsIntoSheets(panels, sheetCfg);

  return {
    panels: packed,
    slicesCount: packed.length,
    mode: options.mode,
    dimensionsMm: { w: W, d: D, h: H },
  };
}
