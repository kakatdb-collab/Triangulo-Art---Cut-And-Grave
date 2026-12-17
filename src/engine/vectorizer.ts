import { CadPanel, LayerRole, Point2D, VectorPath } from '../types/cad';
import { tagInnerHoles } from './cadParsers';

export interface VectorizeOptions {
  threshold: number; // 0..255
  invert: boolean;
  simplifyToleranceMm: number; // 0.1..2.0
  minAreaPx: number; // despeckle filter
  targetWidthMm: number;
  role: LayerRole;
  ditheringMode: 'none' | 'floyd-steinberg';
}

export interface VectorizeResult {
  panel: CadPanel;
  nodeCount: number;
  pathCount: number;
  ditherDataUrl: string;
}

function perpDist(pt: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const denom = Math.hypot(dx, dy);
  if (denom < 1e-6) return Math.hypot(pt.x - a.x, pt.y - a.y);
  return Math.abs(dy * pt.x - dx * pt.y + b.x * a.y - b.y * a.x) / denom;
}

function simplifyDouglasPeucker(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 2) return pts;
  let maxD = 0;
  let maxIdx = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpDist(pts[i], pts[0], pts[end]);
    if (d > maxD) {
      maxD = d;
      maxIdx = i;
    }
  }
  if (maxD > epsilon) {
    const left = simplifyDouglasPeucker(pts.slice(0, maxIdx + 1), epsilon);
    const right = simplifyDouglasPeucker(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[end]];
}

/**
 * Marching Squares contour tracer + Douglas-Peucker simplification + Floyd-Steinberg Dithering
 * Inspired by arkypita/LaserGRBL image-to-vector and raster pipeline.
 */
export async function vectorizeImageElement(
  img: HTMLImageElement,
  opts: VectorizeOptions
): Promise<VectorizeResult> {
  // Sample up to 240px on longest side for snappy, clean vector paths
  const maxDim = 220;
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const w = aspect >= 1 ? maxDim : Math.max(24, Math.round(maxDim * aspect));
  const h = aspect >= 1 ? Math.max(24, Math.round(maxDim / aspect)) : maxDim;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Build grayscale buffer
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const lum = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    gray[i] = opts.invert ? 255 - lum : lum;
  }

  // Generate Floyd-Steinberg dithering preview for raster laser engraving
  const ditherCanvas = document.createElement('canvas');
  ditherCanvas.width = w;
  ditherCanvas.height = h;
  const dCtx = ditherCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(w, h);
  const errBuf = new Float32Array(gray);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const oldVal = errBuf[idx];
      const newVal = oldVal < opts.threshold ? 0 : 255;
      const err = oldVal - newVal;
      const px = idx * 4;
      dImg.data[px] = newVal;
      dImg.data[px + 1] = newVal;
      dImg.data[px + 2] = newVal;
      dImg.data[px + 3] = 255;

      if (opts.ditheringMode === 'floyd-steinberg') {
        if (x + 1 < w) errBuf[idx + 1] += (err * 7) / 16;
        if (y + 1 < h) {
          if (x > 0) errBuf[idx + w - 1] += (err * 3) / 16;
          errBuf[idx + w] += (err * 5) / 16;
          if (x + 1 < w) errBuf[idx + w + 1] += (err * 1) / 16;
        }
      }
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  const ditherDataUrl = ditherCanvas.toDataURL('image/png');

  // Binary mask (1 = foreground dark shape) with 1px zero border
  const bw = w + 2;
  const bh = h + 2;
  const mask = new Uint8Array(bw * bh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      mask[(y + 1) * bw + (x + 1)] = gray[y * w + x] < opts.threshold ? 1 : 0;
    }
  }

  // Extract directed boundary edges on pixel grid corners (Marching-Squares exact boundary)
  type Edge = { x1: number; y1: number; x2: number; y2: number };
  const edgesByStart = new Map<string, Edge[]>();

  const addEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const k = `${x1},${y1}`;
    const list = edgesByStart.get(k);
    if (list) list.push({ x1, y1, x2, y2 });
    else edgesByStart.set(k, [{ x1, y1, x2, y2 }]);
  };

  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      if (mask[y * bw + x] === 0) continue;
      if (mask[(y - 1) * bw + x] === 0) addEdge(x, y, x + 1, y); // top
      if (mask[y * bw + (x + 1)] === 0) addEdge(x + 1, y, x + 1, y + 1); // right
      if (mask[(y + 1) * bw + x] === 0) addEdge(x + 1, y + 1, x, y + 1); // bottom
      if (mask[y * bw + (x - 1)] === 0) addEdge(x, y + 1, x, y); // left
    }
  }

  // Chain boundary edges into closed loops
  const loops: Point2D[][] = [];
  for (const [, edgeList] of edgesByStart) {
    while (edgeList.length > 0) {
      const startEdge = edgeList.pop()!;
      const loop: Point2D[] = [
        { x: startEdge.x1 - 1, y: startEdge.y1 - 1 },
        { x: startEdge.x2 - 1, y: startEdge.y2 - 1 },
      ];
      let cx = startEdge.x2;
      let cy = startEdge.y2;
      let guard = 0;

      while ((cx !== startEdge.x1 || cy !== startEdge.y1) && guard < 20000) {
        guard++;
        const nextList = edgesByStart.get(`${cx},${cy}`);
        if (!nextList || nextList.length === 0) break;
        const nextEdge = nextList.pop()!;
        cx = nextEdge.x2;
        cy = nextEdge.y2;
        loop.push({ x: cx - 1, y: cy - 1 });
      }
      if (loop.length >= 4) {
        loops.push(loop);
      }
    }
  }

  // Scale to targetWidthMm, despeckle by area, and simplify nodes
  const mmPerPx = opts.targetWidthMm / Math.max(1, w);
  const targetHeightMm = Number((h * mmPerPx).toFixed(2));
  const layerId =
    opts.role === 'engrave' ? 'layer-engrave' : opts.role === 'score' ? 'layer-score' : 'layer-cut';

  const paths: VectorPath[] = [];
  let nodeCount = 0;

  loops.forEach((loop, idx) => {
    // Polygon area in px^2 for despeckle filter
    let area2 = 0;
    for (let i = 0; i < loop.length - 1; i++) {
      area2 += loop[i].x * loop[i + 1].y - loop[i + 1].x * loop[i].y;
    }
    const areaPx = Math.abs(area2) * 0.5;
    if (areaPx < opts.minAreaPx) return;

    const scaled = loop.map((p) => ({
      x: Number((p.x * mmPerPx).toFixed(3)),
      y: Number((p.y * mmPerPx).toFixed(3)),
    }));
    const simplified = simplifyDouglasPeucker(scaled, Math.max(0.08, opts.simplifyToleranceMm));
    if (simplified.length >= 3) {
      // Close cleanly
      simplified[simplified.length - 1] = { ...simplified[0] };
      nodeCount += simplified.length;
      paths.push({
        id: `vec-${idx}`,
        layerId,
        role: opts.role,
        closed: true,
        points: simplified,
      });
    }
  });

  const taggedPaths = tagInnerHoles(paths);

  const panel: CadPanel = {
    id: `panel-vec-${Date.now()}`,
    label: 'Vetor Convertido',
    widthMm: Number(opts.targetWidthMm.toFixed(2)),
    heightMm: targetHeightMm,
    nestedX: 15,
    nestedY: 15,
    paths: taggedPaths,
    transform3D: {
      position: [0, 1.5, 0],
      rotation: [-Math.PI / 2, 0, 0],
      explodeVector: [0, 0, 0],
    },
  };

  return {
    panel,
    nodeCount,
    pathCount: taggedPaths.length,
    ditherDataUrl,
  };
}
