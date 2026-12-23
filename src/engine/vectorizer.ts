import { CadPanel, LayerRole, MaterialPreset, PhotoDitheringAlgorithm, Point2D, VectorPath } from '../types/cad';
import { tagInnerHoles } from './cadParsers';
import { renderPhotoEngraveOutputs } from './photoEngraveOptimizer';

export interface VectorizeOptions {
  threshold: number; // 0..255
  invert: boolean;
  simplifyToleranceMm: number; // 0.1..2.0
  minAreaPx: number; // despeckle filter
  targetWidthMm: number;
  role: LayerRole;
  ditheringMode: 'none' | PhotoDitheringAlgorithm;
  contrast?: number;
  brightness?: number;
  gamma?: number;
  sharpen?: number;
  dotGainCompPct?: number;
  localDetailPct?: number;
  material?: MaterialPreset;
}

export interface VectorizeResult {
  panel: CadPanel;
  nodeCount: number;
  pathCount: number;
  ditherDataUrl: string;
  materialPreviewDataUrl: string;
  afterBins32: number[];
}

const DEFAULT_MAT: MaterialPreset = {
  id: 'vec-default-mdf',
  name: 'MDF 3mm',
  category: 'mdf',
  thicknessMm: 3,
  kerfMm: 0.14,
  cutSpeedMmMin: 420,
  cutPowerPct: 85,
  cutPasses: 1,
  zStepMm: 0,
  engraveSpeedMmMin: 3600,
  engravePowerPct: 32,
  sheetCostPerM2: 38,
  colorHex: '#c49a6c',
  edgeBurnHex: '#4a2e14',
};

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
 * Marching Squares contour tracer + Douglas-Peucker simplification + Calibrated Laser Dithering
 * (Jarvis, Stucki, Floyd-Steinberg, Atkinson, Halftone) with realistic material burn preview.
 */
export async function vectorizeImageElement(
  img: HTMLImageElement,
  opts: VectorizeOptions
): Promise<VectorizeResult> {
  // Sample up to 220px on longest side for snappy, clean vector paths
  const maxDim = 220;
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const w = aspect >= 1 ? maxDim : Math.max(24, Math.round(maxDim * aspect));
  const h = aspect >= 1 ? Math.max(24, Math.round(maxDim / aspect)) : maxDim;

  const ditheringAlgo: PhotoDitheringAlgorithm =
    opts.ditheringMode === 'none' ? 'threshold' : opts.ditheringMode;

  const rendered = renderPhotoEngraveOutputs(
    img,
    {
      contrast: opts.contrast ?? 0,
      brightness: opts.brightness ?? 0,
      gamma: opts.gamma ?? 1.0,
      sharpen: opts.sharpen ?? 0,
      threshold: opts.threshold,
      invert: opts.invert,
      dithering: ditheringAlgo,
      dotGainCompPct: opts.dotGainCompPct,
      localDetailPct: opts.localDetailPct,
    },
    opts.material ?? DEFAULT_MAT,
    w,
    h
  );

  // Also compute pure threshold mask (with the user's contrast/brightness/gamma/sharpen) for clean contour tracing
  const contourRendered =
    ditheringAlgo === 'threshold'
      ? rendered
      : renderPhotoEngraveOutputs(
          img,
          {
            contrast: opts.contrast ?? 0,
            brightness: opts.brightness ?? 0,
            gamma: opts.gamma ?? 1.0,
            sharpen: opts.sharpen ?? 0,
            threshold: opts.threshold,
            invert: opts.invert,
            dithering: 'threshold',
            dotGainCompPct: opts.dotGainCompPct,
            localDetailPct: opts.localDetailPct,
          },
          opts.material ?? DEFAULT_MAT,
          w,
          h
        );

  const ditherDataUrl = rendered.laserPreviewDataUrl;
  const materialPreviewDataUrl = rendered.materialPreviewDataUrl;
  const afterBins32 = rendered.afterBins32;

  // Binary mask (1 = foreground dark shape) with 1px zero border
  const bw = w + 2;
  const bh = h + 2;
  const mask = new Uint8Array(bw * bh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      mask[(y + 1) * bw + (x + 1)] = contourRendered.binary[y * w + x];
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
    materialPreviewDataUrl,
    afterBins32,
  };
}
