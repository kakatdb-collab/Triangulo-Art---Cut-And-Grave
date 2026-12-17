import JSZip from 'jszip';
import { CadPanel, Point2D, VectorPath } from '../types/cad';
import { tagInnerHoles } from './cadParsers';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Mesh3mf {
  id: string;
  name: string;
  vertices: Vec3[];
  triangles: Array<[number, number, number]>;
}

const UNIT_TO_MM: Record<string, number> = {
  millimeter: 1,
  millimetre: 1,
  centimeter: 10,
  centimetre: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
  metre: 1000,
  micron: 0.001,
};

function applyTransform3mf(v: Vec3, matrix?: number[]): Vec3 {
  if (!matrix || matrix.length !== 12) return v;
  // 3MF 3x4 row-major affine matrix:
  // m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22, m30, m31, m32] = matrix;
  return {
    x: v.x * m00 + v.y * m10 + v.z * m20 + m30,
    y: v.x * m01 + v.y * m11 + v.z * m21 + m31,
    z: v.x * m02 + v.y * m12 + v.z * m22 + m32,
  };
}

function quantKey(x: number, y: number): string {
  return `${Math.round(x * 200)},${Math.round(y * 200)}`;
}

function chainSegmentsIntoLoops(segments: Array<[Point2D, Point2D]>): Point2D[][] {
  if (segments.length === 0) return [];

  type AdjEdge = { to: Point2D; toKey: string; used: boolean };
  const adj = new Map<string, { pt: Point2D; edges: AdjEdge[] }>();

  const ensureNode = (pt: Point2D) => {
    const k = quantKey(pt.x, pt.y);
    let node = adj.get(k);
    if (!node) {
      node = { pt, edges: [] };
      adj.set(k, node);
    }
    return { key: k, node };
  };

  for (const [a, b] of segments) {
    const ka = quantKey(a.x, a.y);
    const kb = quantKey(b.x, b.y);
    if (ka === kb) continue;
    const na = ensureNode(a);
    const nb = ensureNode(b);
    na.node.edges.push({ to: b, toKey: kb, used: false });
    nb.node.edges.push({ to: a, toKey: ka, used: false });
  }

  const loops: Point2D[][] = [];

  for (const [startKey, startNode] of adj) {
    for (const edge of startNode.edges) {
      if (edge.used) continue;
      edge.used = true;
      // Mark reverse edge used as well
      const revList = adj.get(edge.toKey)?.edges;
      if (revList) {
        const rev = revList.find((e) => !e.used && e.toKey === startKey);
        if (rev) rev.used = true;
      }

      const loop: Point2D[] = [startNode.pt, edge.to];
      let curKey = edge.toKey;
      let guard = 0;

      while (curKey !== startKey && guard < 25000) {
        guard++;
        const node = adj.get(curKey);
        if (!node) break;
        const nextEdge = node.edges.find((e) => !e.used);
        if (!nextEdge) break;
        nextEdge.used = true;
        const back = adj.get(nextEdge.toKey)?.edges.find((e) => !e.used && e.toKey === curKey);
        if (back) back.used = true;
        loop.push(nextEdge.to);
        curKey = nextEdge.toKey;
      }

      if (loop.length >= 4) {
        // Close cleanly if endpoints are near
        const first = loop[0];
        const last = loop[loop.length - 1];
        if (Math.hypot(first.x - last.x, first.y - last.y) < 1.5) {
          loop[loop.length - 1] = { ...first };
          loops.push(loop);
        }
      }
    }
  }

  return loops;
}

/**
 * Extracts exact 2D boundary loops from a flat coplanar face (e.g. bottom face Z ≈ minZ),
 * preserving both outer perimeter and inner holes!
 */
function extractFlatFaceBoundaryLoops(
  vertices: Vec3[],
  triangles: Array<[number, number, number]>,
  targetZ: number,
  toleranceMm: number
): Point2D[][] {
  const edgeMap = new Map<string, { a: Point2D; b: Point2D; count: number }>();

  const registerEdge = (p1: Vec3, p2: Vec3) => {
    const k1 = quantKey(p1.x, p1.y);
    const k2 = quantKey(p2.x, p2.y);
    if (k1 === k2) return;
    const key = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
    const existing = edgeMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      edgeMap.set(key, {
        a: { x: p1.x, y: p1.y },
        b: { x: p2.x, y: p2.y },
        count: 1,
      });
    }
  };

  let flatTriCount = 0;
  for (const [i1, i2, i3] of triangles) {
    const v1 = vertices[i1];
    const v2 = vertices[i2];
    const v3 = vertices[i3];
    if (!v1 || !v2 || !v3) continue;
    if (
      Math.abs(v1.z - targetZ) <= toleranceMm &&
      Math.abs(v2.z - targetZ) <= toleranceMm &&
      Math.abs(v3.z - targetZ) <= toleranceMm
    ) {
      flatTriCount++;
      registerEdge(v1, v2);
      registerEdge(v2, v3);
      registerEdge(v3, v1);
    }
  }

  if (flatTriCount === 0) return [];

  // Boundary edges belong to exactly 1 coplanar triangle (interior triangulation diagonals appear twice)
  const boundarySegments: Array<[Point2D, Point2D]> = [];
  for (const entry of edgeMap.values()) {
    if (entry.count === 1) {
      boundarySegments.push([entry.a, entry.b]);
    }
  }

  return chainSegmentsIntoLoops(boundarySegments);
}

/**
 * Slices a 3D mesh horizontally at plane Z = sliceZ to produce exact 2D cross-section loops.
 */
function sliceMeshAtZ(
  vertices: Vec3[],
  triangles: Array<[number, number, number]>,
  sliceZ: number
): Point2D[][] {
  const segments: Array<[Point2D, Point2D]> = [];

  for (const [i1, i2, i3] of triangles) {
    const tri = [vertices[i1], vertices[i2], vertices[i3]];
    if (!tri[0] || !tri[1] || !tri[2]) continue;

    const hits: Point2D[] = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e];
      const b = tri[(e + 1) % 3];
      const da = a.z - sliceZ;
      const db = b.z - sliceZ;
      if ((da <= 0 && db > 0) || (db <= 0 && da > 0)) {
        const t = (sliceZ - a.z) / (b.z - a.z);
        hits.push({
          x: a.x + t * (b.x - a.x),
          y: a.y + t * (b.y - a.y),
        });
      }
    }
    if (hits.length === 2) {
      segments.push([hits[0], hits[1]]);
    }
  }

  return chainSegmentsIntoLoops(segments);
}

function meshToCadPanel(
  mesh: Mesh3mf,
  transformMatrix: number[] | undefined,
  unitScale: number,
  index: number
): CadPanel | null {
  if (mesh.vertices.length < 3 || mesh.triangles.length < 1) return null;

  const verts = mesh.vertices.map((raw) => {
    const t = applyTransform3mf(raw, transformMatrix);
    return {
      x: t.x * unitScale,
      y: t.y * unitScale,
      z: t.z * unitScale,
    };
  });

  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const v of verts) {
    if (v.z < minZ) minZ = v.z;
    if (v.z > maxZ) maxZ = v.z;
  }
  const heightZ = maxZ - minZ;

  // Strategy 1: Flat bottom face boundary (exact match for laser-cuttable plates, coasters, boxes in 3MF)
  let loops = extractFlatFaceBoundaryLoops(verts, mesh.triangles, minZ, Math.max(0.08, heightZ * 0.015));

  // Strategy 2: Horizontal cross-section slice (ideal for bevelled or organic 3D models)
  if (loops.length === 0 && heightZ > 0.05) {
    loops = sliceMeshAtZ(verts, mesh.triangles, minZ + heightZ * 0.25);
  }
  if (loops.length === 0 && heightZ > 0.05) {
    loops = sliceMeshAtZ(verts, mesh.triangles, minZ + heightZ * 0.5);
  }

  // Strategy 3: Flat top face boundary
  if (loops.length === 0) {
    loops = extractFlatFaceBoundaryLoops(verts, mesh.triangles, maxZ, 0.15);
  }

  if (loops.length === 0) return null;

  // Normalize to local panel coordinates (0..widthMm, 0..heightMm), flipping Y for CAD top-down 2D view
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const loop of loops) {
    for (const pt of loop) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }

  const widthMm = Number((maxX - minX).toFixed(2));
  const heightMm = Number((maxY - minY).toFixed(2));
  if (widthMm < 1 || heightMm < 1) return null;

  const paths: VectorPath[] = loops.map((loop, lIdx) => ({
    id: `3mf-${mesh.id}-${index}-${lIdx}`,
    layerId: 'layer-cut',
    role: 'cut',
    closed: true,
    points: loop.map((pt) => ({
      x: Number((pt.x - minX).toFixed(3)),
      y: Number((maxY - pt.y).toFixed(3)),
    })),
  }));

  const tagged = tagInnerHoles(paths);

  return {
    id: `panel-3mf-${Date.now()}-${index}`,
    label: mesh.name || `Peça 3MF #${index + 1}`,
    widthMm,
    heightMm,
    nestedX: 10,
    nestedY: 10,
    paths: tagged,
    transform3D: {
      position: [0, Math.max(1.5, Math.min(heightZ / 2, 6)), 0],
      rotation: [-Math.PI / 2, 0, 0],
      explodeVector: [0, 0, 0],
    },
  };
}

/**
 * Parses a .3MF archive (ZIP + OPC XML 3D models) into laser-cuttable 2D CadPanel[] profiles.
 * Supports multi-object 3MF plates (PrusaSlicer / Bambu Studio / Fusion 360 / Cura exports)
 * and external object component models under 3D/Objects/*.model.
 */
export async function parse3mfToPanels(
  arrayBuffer: ArrayBuffer,
  fallbackName = 'Projeto 3MF'
): Promise<{ panels: CadPanel[]; objectCount: number; unitDetected: string }> {
  const zip = await JSZip.loadAsync(arrayBuffer);

  // Locate all .model XML files inside the 3MF container
  const modelFiles = Object.keys(zip.files).filter(
    (name) => name.toLowerCase().endsWith('.model') && !zip.files[name].dir
  );

  if (modelFiles.length === 0) {
    throw new Error('Arquivo .3MF inválido: nenhum modelo XML (.model) encontrado no pacote.');
  }

  // Prefer main 3D/3dmodel.model first
  modelFiles.sort((a, b) => {
    const aMain = a.toLowerCase().endsWith('3dmodel.model') ? 0 : 1;
    const bMain = b.toLowerCase().endsWith('3dmodel.model') ? 0 : 1;
    return aMain - bMain;
  });

  const parser = new DOMParser();
  const meshesByKey = new Map<string, Mesh3mf>();
  let unitDetected = 'millimeter';
  let unitScale = 1;

  interface BuildItemRef {
    objectId: string;
    modelPath: string;
    transform?: number[];
  }
  const buildItems: BuildItemRef[] = [];

  for (const modelPath of modelFiles) {
    const xmlText = await zip.files[modelPath].async('text');
    const doc = parser.parseFromString(xmlText, 'application/xml');
    const modelEl = doc.getElementsByTagName('model')[0];
    if (modelEl && modelPath.toLowerCase().endsWith('3dmodel.model')) {
      const unitAttr = (modelEl.getAttribute('unit') || 'millimeter').toLowerCase();
      unitDetected = unitAttr;
      unitScale = UNIT_TO_MM[unitAttr] ?? 1;
    }

    const objects = Array.from(doc.getElementsByTagName('object'));
    for (const obj of objects) {
      const id = obj.getAttribute('id') || '';
      const objName = obj.getAttribute('name') || `${fallbackName} #${id || meshesByKey.size + 1}`;
      const meshEl = obj.getElementsByTagName('mesh')[0];
      if (meshEl) {
        const vertices: Vec3[] = [];
        const vEls = meshEl.getElementsByTagName('vertex');
        for (let i = 0; i < vEls.length; i++) {
          const el = vEls[i];
          const x = parseFloat(el.getAttribute('x') || '0');
          const y = parseFloat(el.getAttribute('y') || '0');
          const z = parseFloat(el.getAttribute('z') || '0');
          vertices.push({ x, y, z });
        }

        const triangles: Array<[number, number, number]> = [];
        const tEls = meshEl.getElementsByTagName('triangle');
        for (let i = 0; i < tEls.length; i++) {
          const el = tEls[i];
          const v1 = parseInt(el.getAttribute('v1') || '0', 10);
          const v2 = parseInt(el.getAttribute('v2') || '0', 10);
          const v3 = parseInt(el.getAttribute('v3') || '0', 10);
          triangles.push([v1, v2, v3]);
        }

        const meshObj: Mesh3mf = { id, name: objName, vertices, triangles };
        meshesByKey.set(`${modelPath.toLowerCase()}#${id}`, meshObj);
        if (!meshesByKey.has(`#${id}`)) {
          meshesByKey.set(`#${id}`, meshObj);
        }
      }

      // Check Bambu/PrusaSlicer component references (<components><component p:path="..." objectid="..."/>)
      const components = Array.from(obj.getElementsByTagName('component'));
      if (components.length > 0 && !meshEl) {
        for (const comp of components) {
          const refId = comp.getAttribute('objectid');
          const refPath = (comp.getAttribute('p:path') || comp.getAttribute('path') || modelPath)
            .replace(/^\//, '')
            .toLowerCase();
          const tStr = comp.getAttribute('transform');
          const matrix = tStr
            ? tStr
                .trim()
                .split(/\s+/)
                .map(Number)
                .filter((n) => Number.isFinite(n))
            : undefined;
          if (refId) {
            buildItems.push({
              objectId: refId,
              modelPath: refPath,
              transform: matrix && matrix.length === 12 ? matrix : undefined,
            });
          }
        }
      }
    }

    // Parse <build><item objectid="..." transform="..."/>
    const items = Array.from(doc.getElementsByTagName('item'));
    for (const item of items) {
      const objId = item.getAttribute('objectid');
      if (!objId) continue;
      const tStr = item.getAttribute('transform');
      const matrix = tStr
        ? tStr
            .trim()
            .split(/\s+/)
            .map(Number)
            .filter((n) => Number.isFinite(n))
        : undefined;
      buildItems.push({
        objectId: objId,
        modelPath: modelPath.toLowerCase(),
        transform: matrix && matrix.length === 12 ? matrix : undefined,
      });
    }
  }

  const panels: CadPanel[] = [];
  const usedMeshes = new Set<string>();

  // Convert referenced build items first
  let idx = 0;
  for (const item of buildItems) {
    const keyExact = `${item.modelPath}#${item.objectId}`;
    const mesh = meshesByKey.get(keyExact) ?? meshesByKey.get(`#${item.objectId}`);
    if (!mesh) continue;
    usedMeshes.add(mesh.id);
    const panel = meshToCadPanel(mesh, item.transform, unitScale, idx++);
    if (panel) panels.push(panel);
  }

  // Fallback: if build items pointed only to component wrappers, convert all direct meshes found
  if (panels.length === 0) {
    const seen = new Set<Mesh3mf>();
    for (const mesh of meshesByKey.values()) {
      if (seen.has(mesh)) continue;
      seen.add(mesh);
      const panel = meshToCadPanel(mesh, undefined, unitScale, idx++);
      if (panel) panels.push(panel);
    }
  }

  if (panels.length === 0) {
    throw new Error(
      'Nenhuma malha 3D válida para planificação 2D foi encontrada neste arquivo .3MF.'
    );
  }

  return {
    panels,
    objectCount: panels.length,
    unitDetected,
  };
}
