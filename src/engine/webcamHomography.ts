import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  Point2D,
  SheetConfig,
  WebcamSheetQuad,
} from '../types/cad';

export type Matrix3x3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

export const DEFAULT_WEBCAM_SHEET_QUAD: WebcamSheetQuad = {
  topLeft: { x: 0.14, y: 0.12 },
  topRight: { x: 0.86, y: 0.12 },
  bottomRight: { x: 0.86, y: 0.88 },
  bottomLeft: { x: 0.14, y: 0.88 },
};

/**
 * Solves a 3x3 Projective Homography matrix mapping 4 source points -> 4 destination points
 * using Gaussian elimination with partial pivoting.
 */
export function solveHomographyMatrix(
  src: [Point2D, Point2D, Point2D, Point2D],
  dst: [Point2D, Point2D, Point2D, Point2D]
): Matrix3x3 | null {
  // 8x9 augmented linear system A * h = b where h8 = 1
  const M: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;
    M.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy, dx]);
    M.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy, dy]);
  }

  for (let col = 0; col < 8; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < 8; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const diag = M[col][col];
    for (let j = col; j <= 8; j++) {
      M[col][j] /= diag;
    }
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j <= 8; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return [
    M[0][8], M[1][8], M[2][8],
    M[3][8], M[4][8], M[5][8],
    M[6][8], M[7][8], 1,
  ];
}

export function invertMatrix3x3(H: Matrix3x3): Matrix3x3 | null {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const Hc = -(a * f - c * d);
  const I = a * e - b * d;

  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  return [
    A * inv, D * inv, G * inv,
    B * inv, E * inv, Hc * inv,
    C * inv, F * inv, I * inv,
  ];
}

export function applyHomography(H: Matrix3x3, x: number, y: number): Point2D {
  const w = H[6] * x + H[7] * y + H[8];
  if (Math.abs(w) < 1e-9) return { x: 0, y: 0 };
  return {
    x: (H[0] * x + H[1] * y + H[2]) / w,
    y: (H[3] * x + H[4] * y + H[5]) / w,
  };
}

/**
 * Builds both forward (sheet mm -> normalized image 0..1) and inverse (normalized image 0..1 -> sheet mm)
 * projective homography matrices for a calibrated quadrilateral sheet.
 */
export function buildSheetHomographyPair(
  sheetWidthMm: number,
  sheetHeightMm: number,
  quad: WebcamSheetQuad
): { mmToNorm: Matrix3x3; normToMm: Matrix3x3 } | null {
  const w = Math.max(1, sheetWidthMm);
  const h = Math.max(1, sheetHeightMm);
  const srcMm: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const dstNorm: [Point2D, Point2D, Point2D, Point2D] = [
    quad.topLeft,
    quad.topRight,
    quad.bottomRight,
    quad.bottomLeft,
  ];
  const mmToNorm = solveHomographyMatrix(srcMm, dstNorm);
  if (!mmToNorm) return null;
  const normToMm = invertMatrix3x3(mmToNorm);
  if (!normToMm) return null;
  return { mmToNorm, normToMm };
}

/**
 * Andrew's Monotone Chain 2D Convex Hull.
 * Used for both Rubber-Band (Contorno Real) Laser Framing and Sheet Quadrilateral detection.
 */
export function computeConvexHull2D(points: Point2D[]): Point2D[] {
  if (points.length <= 3) return points.slice();
  const sorted = points
    .slice()
    .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));

  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export interface SheetCornerDetectionResult {
  corners: WebcamSheetQuad;
  confidence: number; // 0..100
  coveragePct: number;
  message: string;
}

/**
 * Automatically detects the 4 physical corners of a sheet (MDF, plywood, acrylic, cardstock)
 * resting on a darker laser honeycomb bed from a live HTMLVideoElement, Image, or Canvas.
 */
export function detectSheetCornersFromMedia(
  media: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
): SheetCornerDetectionResult {
  const srcW =
    media instanceof HTMLVideoElement
      ? media.videoWidth
      : media instanceof HTMLImageElement
        ? media.naturalWidth
        : media.width;
  const srcH =
    media instanceof HTMLVideoElement
      ? media.videoHeight
      : media instanceof HTMLImageElement
        ? media.naturalHeight
        : media.height;

  if (!srcW || !srcH) {
    return {
      corners: DEFAULT_WEBCAM_SHEET_QUAD,
      confidence: 0,
      coveragePct: 0,
      message: 'Imagem da câmera indisponível para detecção.',
    };
  }

  const maxW = 300;
  const scale = Math.min(1, maxW / srcW);
  const w = Math.max(48, Math.round(srcW * scale));
  const h = Math.max(48, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(media, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h).data;

  // 1. Estimate bed background RGB from outer 5% border perimeter
  const rimR: number[] = [];
  const rimG: number[] = [];
  const rimB: number[] = [];
  const rimX = Math.max(2, Math.floor(w * 0.05));
  const rimY = Math.max(2, Math.floor(h * 0.05));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < rimX || x >= w - rimX || y < rimY || y >= h - rimY) {
        const idx = (y * w + x) * 4;
        rimR.push(imgData[idx]);
        rimG.push(imgData[idx + 1]);
        rimB.push(imgData[idx + 2]);
      }
    }
  }
  const median = (arr: number[]) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)] ?? 35;
  };
  const bgR = median(rimR);
  const bgG = median(rimG);
  const bgB = median(rimB);

  // 2. Compute color distance map from bed background
  const dists = new Float32Array(w * h);
  let maxDist = 1;
  for (let i = 0; i < w * h; i++) {
    const dr = imgData[i * 4] - bgR;
    const dg = imgData[i * 4 + 1] - bgG;
    const db = imgData[i * 4 + 2] - bgB;
    const d = Math.sqrt(dr * dr * 0.35 + dg * dg * 0.45 + db * db * 0.2);
    dists[i] = d;
    if (d > maxDist) maxDist = d;
  }

  // Adaptive threshold via Otsu over distance histogram (64 bins)
  const bins = new Uint32Array(64);
  for (let i = 0; i < dists.length; i++) {
    const b = Math.min(63, Math.floor((dists[i] / maxDist) * 63));
    bins[b]++;
  }
  const totalPx = w * h;
  let sumAll = 0;
  for (let b = 0; b < 64; b++) sumAll += b * bins[b];
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let bestBin = 20;
  for (let b = 0; b < 64; b++) {
    wB += bins[b];
    if (wB === 0) continue;
    const wF = totalPx - wB;
    if (wF === 0) break;
    sumB += b * bins[b];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      bestBin = b;
    }
  }
  const threshold = Math.max(20, (bestBin / 63) * maxDist * 0.92);

  // 3. Binary foreground mask + 3x3 majority smoothing (eliminates honeycomb grid specs)
  const rawMask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    rawMask[i] = dists[i] >= threshold ? 1 : 0;
  }

  const mask = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          sum += rawMask[(y + dy) * w + (x + dx)];
        }
      }
      mask[y * w + x] = sum >= 5 ? 1 : 0;
    }
  }

  // 4. Find largest connected component via BFS
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let bestPixels: number[] = [];

  for (let i = 0; i < w * h; i++) {
    if (mask[i] === 0 || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    const comp: number[] = [];

    while (head < tail) {
      const curr = queue[head++];
      comp.push(curr);
      const cx = curr % w;
      const cy = (curr - cx) / w;
      if (cx > 0 && mask[curr - 1] && !visited[curr - 1]) {
        visited[curr - 1] = 1;
        queue[tail++] = curr - 1;
      }
      if (cx < w - 1 && mask[curr + 1] && !visited[curr + 1]) {
        visited[curr + 1] = 1;
        queue[tail++] = curr + 1;
      }
      if (cy > 0 && mask[curr - w] && !visited[curr - w]) {
        visited[curr - w] = 1;
        queue[tail++] = curr - w;
      }
      if (cy < h - 1 && mask[curr + w] && !visited[curr + w]) {
        visited[curr + w] = 1;
        queue[tail++] = curr + w;
      }
    }

    if (comp.length > bestPixels.length) {
      bestPixels = comp;
    }
  }

  const coveragePct = (bestPixels.length / totalPx) * 100;
  if (bestPixels.length < totalPx * 0.04) {
    return {
      corners: DEFAULT_WEBCAM_SHEET_QUAD,
      confidence: 20,
      coveragePct: Number(coveragePct.toFixed(1)),
      message:
        'Contraste baixo entre chapa e mesa. Ajuste os 4 cantos manualmente com a lupa de precisão.',
    };
  }

  // 5. Extract boundary pixels of largest component -> Convex Hull -> 4 extreme corners
  const boundaryPts: Point2D[] = [];
  for (const idx of bestPixels) {
    const x = idx % w;
    const y = (idx - x) / w;
    if (
      x <= 1 ||
      x >= w - 2 ||
      y <= 1 ||
      y >= h - 2 ||
      mask[idx - 1] === 0 ||
      mask[idx + 1] === 0 ||
      mask[idx - w] === 0 ||
      mask[idx + w] === 0
    ) {
      boundaryPts.push({ x, y });
    }
  }

  const hull = computeConvexHull2D(boundaryPts);
  if (hull.length < 4) {
    return {
      corners: DEFAULT_WEBCAM_SHEET_QUAD,
      confidence: 25,
      coveragePct: Number(coveragePct.toFixed(1)),
      message: 'Não foi possível fechar o quadrilátero automaticamente. Arraste os 4 cantos.',
    };
  }

  let tl = hull[0];
  let tr = hull[0];
  let br = hull[0];
  let bl = hull[0];

  for (const p of hull) {
    if (p.x + p.y < tl.x + tl.y) tl = p;
    if (p.x - p.y > tr.x - tr.y) tr = p;
    if (p.x + p.y > br.x + br.y) br = p;
    if (p.x - p.y < bl.x - bl.y) bl = p;
  }

  // Clamp normalized coordinates cleanly inside [0.02..0.98]
  const norm = (p: Point2D): Point2D => ({
    x: Number(Math.max(0.02, Math.min(0.98, p.x / w)).toFixed(4)),
    y: Number(Math.max(0.02, Math.min(0.98, p.y / h)).toFixed(4)),
  });

  const quad: WebcamSheetQuad = {
    topLeft: norm(tl),
    topRight: norm(tr),
    bottomRight: norm(br),
    bottomLeft: norm(bl),
  };

  // Validate quadrilateral area vs component area (rectangularity metric -> real confidence!)
  const polyArea =
    0.5 *
    Math.abs(
      (tl.x * tr.y - tr.x * tl.y) +
        (tr.x * br.y - br.x * tr.y) +
        (br.x * bl.y - bl.x * br.y) +
        (bl.x * tl.y - tl.x * bl.y)
    );
  const solidity = Math.min(1, bestPixels.length / Math.max(1, polyArea));
  const confidence = Math.round(
    Math.max(35, Math.min(98, solidity * 85 + (coveragePct > 12 && coveragePct < 88 ? 14 : 4)))
  );

  return {
    corners: quad,
    confidence,
    coveragePct: Number(coveragePct.toFixed(1)),
    message: `Chapa detectada (${confidence}% de precisão). Arraste qualquer canto se quiser ajuste fino milimétrico.`,
  };
}

/**
 * Generates a realistic overhead webcam demo image of a dark honeycomb laser bed
 * with a slightly angled MDF sheet so users can test corner detection & 1:1 perspective projection
 * even before plugging in a physical USB webcam.
 */
export function generateDemoBedWithSheetCanvas(sheetConfig: SheetConfig): HTMLCanvasElement {
  const w = 1280;
  const h = 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Dark anodized aluminum frame & honeycomb laser bed
  ctx.fillStyle = '#14171c';
  ctx.fillRect(0, 0, w, h);

  // Subtle metallic frame rail borders
  ctx.strokeStyle = '#252b35';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, w - 22, h - 22);

  // Honeycomb grid mesh
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  const cell = 18;
  for (let y = 24; y < h - 24; y += cell) {
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(w - 24, y);
    ctx.stroke();
  }
  for (let x = 24; x < w - 24; x += cell) {
    ctx.beginPath();
    ctx.moveTo(x, 24);
    ctx.lineTo(x, h - 24);
    ctx.stroke();
  }

  // Slight realistic perspective trapezoid for the MDF sheet resting on the honeycomb bed
  const aspect = Math.max(0.45, Math.min(2.2, sheetConfig.widthMm / Math.max(1, sheetConfig.heightMm)));
  const sheetH = 490;
  const sheetW = Math.min(820, sheetH * aspect);
  const cx = w * 0.5;
  const cy = h * 0.52;

  const tl = { x: cx - sheetW * 0.46, y: cy - sheetH * 0.49 };
  const tr = { x: cx + sheetW * 0.48, y: cy - sheetH * 0.47 };
  const br = { x: cx + sheetW * 0.52, y: cy + sheetH * 0.48 };
  const bl = { x: cx - sheetW * 0.51, y: cy + sheetH * 0.46 };

  // Soft drop shadow on honeycomb bed
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 10;

  const grad = ctx.createLinearGradient(tl.x, tl.y, br.x, br.y);
  grad.addColorStop(0, '#cfa574');
  grad.addColorStop(0.5, '#c29663');
  grad.addColorStop(1, '#b48754');
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Subtle wood fiber grain clipped inside the sheet
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = 'rgba(92, 58, 25, 0.08)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 65; i++) {
    const yy = tl.y + (i / 65) * (bl.y - tl.y + 40);
    ctx.beginPath();
    ctx.moveTo(tl.x - 40, yy);
    ctx.bezierCurveTo(cx - 120, yy + Math.sin(i) * 8, cx + 120, yy - Math.cos(i) * 8, br.x + 40, yy);
    ctx.stroke();
  }
  ctx.restore();

  // Crisp edge highlight of the MDF sheet
  ctx.strokeStyle = '#8b6236';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.stroke();

  // Small magnetic hold-down pins near outer corners
  const pins = [
    { x: tl.x + 14, y: tl.y + 14 },
    { x: tr.x - 14, y: tr.y + 14 },
    { x: br.x - 14, y: br.y - 14 },
    { x: bl.x + 14, y: bl.y - 14 },
  ];
  for (const pin of pins) {
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(pin.x, pin.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  return canvas;
}

export interface ProjectSheetBoundsAnalysis {
  inBounds: boolean;
  outOfBoundsPanelIds: string[];
  outOfBoundsTextIds: string[];
  outOfBoundsArtworkIds: string[];
  overflowSides: { left: boolean; right: boolean; top: boolean; bottom: boolean };
  minMarginMm: number;
  projectBoundsMm: { minX: number; minY: number; maxX: number; maxY: number };
  totalItems: number;
}

/**
 * Checks whether all panels, text elements, and artwork on the active sheet fit strictly
 * inside the physical sheet dimensions [0..sheetConfig.widthMm, 0..sheetConfig.heightMm].
 */
export function analyzeProjectSheetBounds(
  panels: CadPanel[],
  textElements: CadTextElement[],
  artworkElements: CadArtworkElement[],
  sheetConfig: SheetConfig,
  activeSheetIndex: number
): ProjectSheetBoundsAnalysis {
  const sheetW = sheetConfig.widthMm;
  const sheetH = sheetConfig.heightMm;
  const eps = 0.05;

  const outPanels: string[] = [];
  const outTexts: string[] = [];
  const outArts: string[] = [];
  const overflowSides = { left: false, right: false, top: false, bottom: false };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let totalItems = 0;

  const checkBox = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    onOverflow: () => void
  ) => {
    totalItems++;
    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
    if (x1 > maxX) maxX = x1;
    if (y1 > maxY) maxY = y1;
    let bad = false;
    if (x0 < -eps) {
      overflowSides.left = true;
      bad = true;
    }
    if (y0 < -eps) {
      overflowSides.top = true;
      bad = true;
    }
    if (x1 > sheetW + eps) {
      overflowSides.right = true;
      bad = true;
    }
    if (y1 > sheetH + eps) {
      overflowSides.bottom = true;
      bad = true;
    }
    if (bad) onOverflow();
  };

  for (const p of panels) {
    if (p.hidden || (p.sheetIndex ?? 0) !== activeSheetIndex) continue;
    checkBox(
      p.nestedX,
      p.nestedY,
      p.nestedX + p.widthMm,
      p.nestedY + p.heightMm,
      () => outPanels.push(p.id)
    );
  }

  for (const t of textElements) {
    if (!t.enabled || t.sheetIndex !== activeSheetIndex) continue;
    checkBox(t.x, t.y, t.x + t.widthMm, t.y + t.heightMm, () => outTexts.push(t.id));
  }

  for (const a of artworkElements) {
    if (!a.enabled || a.sheetIndex !== activeSheetIndex) continue;
    checkBox(a.x, a.y, a.x + a.widthMm, a.y + a.heightMm, () => outArts.push(a.id));
  }

  if (totalItems === 0) {
    return {
      inBounds: true,
      outOfBoundsPanelIds: [],
      outOfBoundsTextIds: [],
      outOfBoundsArtworkIds: [],
      overflowSides,
      minMarginMm: 0,
      projectBoundsMm: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      totalItems: 0,
    };
  }

  const minMarginMm = Math.min(minX, minY, sheetW - maxX, sheetH - maxY);
  const inBounds =
    outPanels.length === 0 && outTexts.length === 0 && outArts.length === 0;

  return {
    inBounds,
    outOfBoundsPanelIds: outPanels,
    outOfBoundsTextIds: outTexts,
    outOfBoundsArtworkIds: outArts,
    overflowSides,
    minMarginMm: Number(minMarginMm.toFixed(1)),
    projectBoundsMm: {
      minX: Number(minX.toFixed(2)),
      minY: Number(minY.toFixed(2)),
      maxX: Number(maxX.toFixed(2)),
      maxY: Number(maxY.toFixed(2)),
    },
    totalItems,
  };
}
