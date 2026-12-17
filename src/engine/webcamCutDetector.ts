import { CadPanel, Point2D, SheetConfig, VectorPath } from '../types/cad';

export type PrintCutGuideMode =
  | 'dark-line'
  | 'magenta-guide'
  | 'cyan-guide'
  | 'red-guide'
  | 'any-sticker';

export interface WebcamPrintCutOptions {
  guideMode: PrintCutGuideMode;
  sensitivity: number; // 10..95 (higher = detects lighter/thinner lines)
  minObjectSizeMm: number; // e.g. 8mm minimum sticker diameter
  offsetMm: number; // -3..+5 mm bleed/margin offset
  snapCircles: boolean; // Convert circular contours into crisp mathematical circles
  sheetWidthMm: number;
  sheetHeightMm: number;
  sheetIndex: number;
}

export interface DetectedCutSticker {
  id: string;
  index: number;
  cxMm: number;
  cyMm: number;
  widthMm: number;
  heightMm: number;
  isCircleFitted: boolean;
  pointsMm: Point2D[];
}

export interface WebcamPrintCutResult {
  stickers: DetectedCutSticker[];
  panels: CadPanel[];
  annotatedPreviewDataUrl: string;
  sourceWidthPx: number;
  sourceHeightPx: number;
}

function perpDist(pt: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const denom = Math.hypot(dx, dy);
  if (denom < 1e-6) return Math.hypot(pt.x - a.x, pt.y - a.y);
  return Math.abs(dy * pt.x - dx * pt.y + b.x * a.y - b.y * a.x) / denom;
}

function simplifyDP(pts: Point2D[], epsilon: number): Point2D[] {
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
    const left = simplifyDP(pts.slice(0, maxIdx + 1), epsilon);
    const right = simplifyDP(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[end]];
}

function polygonSignedArea(pts: Point2D[]): number {
  let a = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    a += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
  }
  return a * 0.5;
}

function polygonPerimeter(pts: Point2D[]): number {
  let perim = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    perim += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  }
  return perim;
}

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildSmoothCircle(cx: number, cy: number, radius: number, segments = 48): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({
      x: Number((cx + Math.cos(a) * radius).toFixed(3)),
      y: Number((cy + Math.sin(a) * radius).toFixed(3)),
    });
  }
  return pts;
}

function applyRadialOffset(pts: Point2D[], cx: number, cy: number, offsetMm: number): Point2D[] {
  if (Math.abs(offsetMm) < 0.02) return pts;
  return pts.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-4) return p;
    const scale = Math.max(0.2, (dist + offsetMm) / dist);
    return {
      x: Number((cx + dx * scale).toFixed(3)),
      y: Number((cy + dy * scale).toFixed(3)),
    };
  });
}

function matchesGuidePixel(
  r: number,
  g: number,
  b: number,
  mode: PrintCutGuideMode,
  sensitivity: number
): boolean {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

  if (mode === 'magenta-guide') {
    // Print industry CutContour standard: Magenta (#FF00FF / pink-purple line)
    const minDom = Math.max(90, 210 - sensitivity * 1.15);
    const maxGreenRatio = Math.min(0.82, 0.45 + sensitivity * 0.004);
    return r >= minDom && b >= minDom && g < Math.min(r, b) * maxGreenRatio;
  }
  if (mode === 'cyan-guide') {
    const minDom = Math.max(85, 205 - sensitivity * 1.15);
    const maxRedRatio = Math.min(0.82, 0.45 + sensitivity * 0.004);
    return g >= minDom && b >= minDom && r < Math.min(g, b) * maxRedRatio;
  }
  if (mode === 'red-guide') {
    const minDom = Math.max(100, 215 - sensitivity * 1.15);
    const maxOtherRatio = Math.min(0.75, 0.42 + sensitivity * 0.0035);
    return r >= minDom && g < r * maxOtherRatio && b < r * maxOtherRatio;
  }
  if (mode === 'any-sticker') {
    // Non-white foreground (detects printed colored logos/stickers on a white paper sheet)
    const whiteCut = Math.min(245, 165 + sensitivity * 0.85);
    return lum < whiteCut || sat > Math.max(0.14, 0.45 - sensitivity * 0.003);
  }
  // 'dark-line': Black/dark printed cut contour around stickers
  const darkCut = Math.min(215, 65 + sensitivity * 1.5);
  return lum < darkCut;
}

/**
 * Optical Print & Cut Contour Detector:
 * Analyzes a live webcam video frame or snapshot/photo of a printed sheet placed on the laser bed,
 * detects all printed cut-guide contours (or sticker silhouettes), optionally fits smooth circles
 * for circular logos, applies bleed offset, and outputs ready-to-cut CadPanel[] in real millimeters!
 */
export function detectCutContoursFromMedia(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  options: WebcamPrintCutOptions
): WebcamPrintCutResult {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  if (!srcW || !srcH) {
    throw new Error('A imagem da câmera ainda não está pronta. Conecte a webcam ou carregue uma foto da folha.');
  }

  // Sample at ~540px wide for accurate yet super snappy (~40ms) contour extraction
  const workW = Math.min(540, srcW);
  const workH = Math.max(120, Math.round((workW * srcH) / srcW));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const ctx = workCanvas.getContext('2d')!;
  ctx.drawImage(source, 0, 0, workW, workH);

  const imgData = ctx.getImageData(0, 0, workW, workH);
  const data = imgData.data;

  // Step 1: Build binary mask (with 1px zero border)
  const bw = workW + 2;
  const bh = workH + 2;
  const rawMask = new Uint8Array(bw * bh);

  for (let y = 0; y < workH; y++) {
    for (let x = 0; x < workW; x++) {
      const idx = (y * workW + x) * 4;
      if (matchesGuidePixel(data[idx], data[idx + 1], data[idx + 2], options.guideMode, options.sensitivity)) {
        rawMask[(y + 1) * bw + (x + 1)] = 1;
      }
    }
  }

  // Step 2: Light 1-pixel morphological dilation to close tiny print/webcam breaks in thin guide lines
  const mask = new Uint8Array(bw * bh);
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      const i = y * bw + x;
      if (
        rawMask[i] ||
        rawMask[i - 1] ||
        rawMask[i + 1] ||
        rawMask[i - bw] ||
        rawMask[i + bw]
      ) {
        mask[i] = 1;
      }
    }
  }

  // Step 3: Flood-fill background from border (0,0) so we extract ONLY outer sticker contours
  // (ignoring inner logo text/details inside each sticker!)
  const bgVisited = new Uint8Array(bw * bh);
  const queue = new Int32Array(bw * bh);
  let qHead = 0;
  let qTail = 0;
  queue[qTail++] = 0;
  bgVisited[0] = 1;

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % bw;
    const cy = (cur - cx) / bw;
    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx < bw - 1 ? cur + 1 : -1,
      cy > 0 ? cur - bw : -1,
      cy < bh - 1 ? cur + bw : -1,
    ];
    for (const n of neighbors) {
      if (n >= 0 && !bgVisited[n] && mask[n] === 0) {
        bgVisited[n] = 1;
        queue[qTail++] = n;
      }
    }
  }

  // Filled solid silhouette mask: 1 = inside any sticker/cut-guide, 0 = outside paper background
  const solid = new Uint8Array(bw * bh);
  for (let i = 0; i < bw * bh; i++) {
    solid[i] = bgVisited[i] ? 0 : 1;
  }

  // Step 4: Marching-Squares boundary edge extraction on solid sticker blobs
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
      if (solid[y * bw + x] === 0) continue;
      if (solid[(y - 1) * bw + x] === 0) addEdge(x, y, x + 1, y);
      if (solid[y * bw + (x + 1)] === 0) addEdge(x + 1, y, x + 1, y + 1);
      if (solid[(y + 1) * bw + x] === 0) addEdge(x + 1, y + 1, x, y + 1);
      if (solid[y * bw + (x - 1)] === 0) addEdge(x, y + 1, x, y);
    }
  }

  // Chain boundary loops
  const loopsPx: Point2D[][] = [];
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
      while ((cx !== startEdge.x1 || cy !== startEdge.y1) && guard < 30000) {
        guard++;
        const nextList = edgesByStart.get(`${cx},${cy}`);
        if (!nextList || nextList.length === 0) break;
        const nextEdge = nextList.pop()!;
        cx = nextEdge.x2;
        cy = nextEdge.y2;
        loop.push({ x: cx - 1, y: cy - 1 });
      }
      if (loop.length >= 6) loopsPx.push(loop);
    }
  }

  // Step 5: Map pixel loops to real sheet mm, filter noise & outer page border, fit circles if enabled
  const mmPerPxX = options.sheetWidthMm / workW;
  const mmPerPxY = options.sheetHeightMm / workH;
  const maxAllowedW = options.sheetWidthMm * 0.92;
  const maxAllowedH = options.sheetHeightMm * 0.92;

  type Candidate = {
    pointsMm: Point2D[];
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    cx: number;
    cy: number;
    area: number;
    isCircleFitted: boolean;
  };

  const candidates: Candidate[] = [];

  for (const loop of loopsPx) {
    const mmPts = loop.map((p) => ({
      x: p.x * mmPerPxX,
      y: p.y * mmPerPxY,
    }));

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of mmPts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    const wMm = maxX - minX;
    const hMm = maxY - minY;
    if (wMm < options.minObjectSizeMm || hMm < options.minObjectSizeMm) continue;
    if (wMm > maxAllowedW && hMm > maxAllowedH) continue; // Ignore full-frame border shadow

    const area = Math.abs(polygonSignedArea(mmPts));
    if (area < options.minObjectSizeMm * options.minObjectSizeMm * 0.35) continue;

    const perim = polygonPerimeter(mmPts);
    const circularity = perim > 0.01 ? (4 * Math.PI * area) / (perim * perim) : 0;
    const aspectRatio = Math.min(wMm, hMm) / Math.max(0.01, Math.max(wMm, hMm));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    let finalPts: Point2D[];
    let isCircleFitted = false;

    if (options.snapCircles && circularity >= 0.72 && aspectRatio >= 0.8) {
      const avgRadius = Math.max(2, (wMm + hMm) / 4 + options.offsetMm);
      finalPts = buildSmoothCircle(cx, cy, avgRadius, 52);
      isCircleFitted = true;
    } else {
      const simplified = simplifyDP(mmPts, 0.45);
      if (simplified.length < 4) continue;
      simplified[simplified.length - 1] = { ...simplified[0] };
      finalPts = applyRadialOffset(simplified, cx, cy, options.offsetMm);
      finalPts[finalPts.length - 1] = { ...finalPts[0] };
    }

    // Recompute bounds after offset/circle fit
    let fMinX = Infinity;
    let fMinY = Infinity;
    let fMaxX = -Infinity;
    let fMaxY = -Infinity;
    for (const p of finalPts) {
      if (p.x < fMinX) fMinX = p.x;
      if (p.y < fMinY) fMinY = p.y;
      if (p.x > fMaxX) fMaxX = p.x;
      if (p.y > fMaxY) fMaxY = p.y;
    }

    candidates.push({
      pointsMm: finalPts,
      minX: fMinX,
      minY: fMinY,
      maxX: fMaxX,
      maxY: fMaxY,
      cx,
      cy,
      area,
      isCircleFitted,
    });
  }

  // Keep only top-level sticker contours (discard any accidental nested contour inside another)
  candidates.sort((a, b) => b.area - a.area);
  const topLevel: Candidate[] = [];
  for (const cand of candidates) {
    const insideExisting = topLevel.some((outer) =>
      pointInPolygon({ x: cand.cx, y: cand.cy }, outer.pointsMm)
    );
    if (!insideExisting) {
      topLevel.push(cand);
    }
  }

  // Sort reading-order (top-to-bottom rows, left-to-right) for predictable sticker numbering
  topLevel.sort((a, b) => {
    const rowDiff = Math.round(a.cy / 18) - Math.round(b.cy / 18);
    return rowDiff !== 0 ? rowDiff : a.cx - b.cx;
  });

  // Draw annotated preview showing exact cut paths overlaid on the camera frame
  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = workW;
  previewCanvas.height = workH;
  const pCtx = previewCanvas.getContext('2d')!;
  pCtx.drawImage(workCanvas, 0, 0);

  const stickers: DetectedCutSticker[] = [];
  const panels: CadPanel[] = [];

  topLevel.forEach((cand, idx) => {
    const id = `printcut-${Date.now()}-${idx}`;
    const widthMm = Number((cand.maxX - cand.minX).toFixed(2));
    const heightMm = Number((cand.maxY - cand.minY).toFixed(2));

    stickers.push({
      id,
      index: idx + 1,
      cxMm: Number(cand.cx.toFixed(2)),
      cyMm: Number(cand.cy.toFixed(2)),
      widthMm,
      heightMm,
      isCircleFitted: cand.isCircleFitted,
      pointsMm: cand.pointsMm,
    });

    const localPts = cand.pointsMm.map((p) => ({
      x: Number((p.x - cand.minX).toFixed(3)),
      y: Number((p.y - cand.minY).toFixed(3)),
    }));

    const cutPath: VectorPath = {
      id: `${id}-cut`,
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      points: localPts,
      label: `Recorte #${idx + 1}`,
    };

    panels.push({
      id: `panel-${id}`,
      label: cand.isCircleFitted
        ? `Adesivo Circular #${idx + 1} (Ø${((widthMm + heightMm) / 2).toFixed(1)}mm)`
        : `Recorte #${idx + 1} (${widthMm.toFixed(0)}×${heightMm.toFixed(0)}mm)`,
      widthMm,
      heightMm,
      nestedX: Number(Math.max(0, cand.minX).toFixed(2)),
      nestedY: Number(Math.max(0, cand.minY).toFixed(2)),
      sheetIndex: options.sheetIndex,
      paths: [cutPath],
    });

    // Annotate preview
    pCtx.save();
    pCtx.beginPath();
    cand.pointsMm.forEach((p, pIdx) => {
      const px = p.x / mmPerPxX;
      const py = p.y / mmPerPxY;
      if (pIdx === 0) pCtx.moveTo(px, py);
      else pCtx.lineTo(px, py);
    });
    pCtx.closePath();
    pCtx.strokeStyle = '#ef4444';
    pCtx.lineWidth = 2.4;
    pCtx.stroke();

    const cxPx = cand.cx / mmPerPxX;
    const cyPx = cand.cy / mmPerPxY;
    pCtx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    pCtx.beginPath();
    pCtx.arc(cxPx, cyPx, 10, 0, Math.PI * 2);
    pCtx.fill();
    pCtx.fillStyle = '#34d399';
    pCtx.font = 'bold 10px monospace';
    pCtx.textAlign = 'center';
    pCtx.textBaseline = 'middle';
    pCtx.fillText(`#${idx + 1}`, cxPx, cyPx);
    pCtx.restore();
  });

  return {
    stickers,
    panels,
    annotatedPreviewDataUrl: previewCanvas.toDataURL('image/jpeg', 0.88),
    sourceWidthPx: srcW,
    sourceHeightPx: srcH,
  };
}

/**
 * Generates a realistic demo printed sticker sheet (6 circular logos with magenta/black cut guides)
 * so users can immediately test & verify Print & Cut detection even before plugging in a USB webcam.
 */
export function generateDemoPrintedStickerSheetCanvas(
  sheet: SheetConfig,
  guideMode: PrintCutGuideMode
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = Math.round((640 * sheet.heightMm) / Math.max(100, sheet.widthMm));
  const ctx = canvas.getContext('2d')!;

  // White sticker paper background
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const guideColor =
    guideMode === 'magenta-guide'
      ? '#ec008c'
      : guideMode === 'cyan-guide'
        ? '#00aeef'
        : guideMode === 'red-guide'
          ? '#ef4444'
          : '#0f172a';

  const cols = 3;
  const rows = 2;
  const r = Math.min(canvas.width / 8.5, canvas.height / 6.2);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = (canvas.width / (cols + 1)) * (col + 1);
      const cy = (canvas.height / (rows + 1)) * (row + 1);

      // Printed colorful logo inside circle
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
      ctx.fillStyle = ['#1d4ed8', '#047857', '#b45309', '#7c3aed', '#0f766e', '#be123c'][
        row * cols + col
      ];
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(r * 0.34)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`LOGO ${row * cols + col + 1}`, cx, cy);

      // Outer cut-guide ring
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = guideColor;
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.restore();
    }
  }

  return canvas;
}
