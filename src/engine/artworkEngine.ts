import {
  ArtworkImportMode,
  CadArtworkElement,
  LayerRole,
  NormalizedArtworkPath,
  Point2D,
  VectorPath,
} from '../types/cad';
import { parseSvgToPanels } from './cadParsers';
import { vectorizeImageElement } from './vectorizer';

export interface ProcessedArtworkResult {
  normalizedPaths: NormalizedArtworkPath[];
  aspectRatio: number;
  previewDataUrl: string;
  pathCount: number;
}

export function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível decodificar a imagem selecionada.'));
    img.src = dataUrl;
  });
}

/**
 * Converts a photo or drawing image into normalized 0..1 vector paths:
 * - 'photo-scanline': Floyd-Steinberg dithered serpentine laser engraving scanlines (great for portraits/photos)
 * - 'contour': Marching-Squares + Douglas-Peucker crisp outlines (great for logos, silhouettes, drawings & cutouts)
 */
export async function processImageToNormalizedArtwork(
  img: HTMLImageElement,
  options: {
    mode: Exclude<ArtworkImportMode, 'svg-vector'>;
    threshold: number;
    invert: boolean;
    scanlineDensity: number;
  }
): Promise<ProcessedArtworkResult> {
  const aspectRatio = Math.max(
    0.15,
    Math.min(6, img.naturalWidth / Math.max(1, img.naturalHeight))
  );

  if (options.mode === 'contour') {
    const refW = 100;
    const vec = await vectorizeImageElement(img, {
      threshold: options.threshold,
      invert: options.invert,
      simplifyToleranceMm: 0.45,
      minAreaPx: 14,
      targetWidthMm: refW,
      role: 'cut',
      ditheringMode: 'none',
    });

    const refH = Math.max(1, vec.panel.heightMm);
    const normalizedPaths: NormalizedArtworkPath[] = vec.panel.paths.map((p) => ({
      closed: p.closed,
      isHole: p.isHole,
      points: p.points.map((pt) => ({
        x: Number((pt.x / refW).toFixed(4)),
        y: Number((pt.y / refH).toFixed(4)),
      })),
    }));

    return {
      normalizedPaths,
      aspectRatio,
      previewDataUrl: vec.ditherDataUrl,
      pathCount: normalizedPaths.length,
    };
  }

  // Photo-scanline mode: Floyd-Steinberg dithering -> serpentine horizontal engraving runs
  const rows = Math.max(36, Math.min(110, Math.round(options.scanlineDensity)));
  const cols = Math.max(36, Math.min(165, Math.round(rows * aspectRatio)));

  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cols, rows);
  ctx.drawImage(img, 0, 0, cols, rows);

  const imgData = ctx.getImageData(0, 0, cols, rows);
  const data = imgData.data;

  // Build grayscale buffer with gentle auto-contrast stretch for crisp laser photo engraving
  const gray = new Float32Array(cols * rows);
  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < cols * rows; i++) {
    const alpha = data[i * 4 + 3] / 255;
    const r = data[i * 4] * alpha + 255 * (1 - alpha);
    const g = data[i * 4 + 1] * alpha + 255 * (1 - alpha);
    const b = data[i * 4 + 2] * alpha + 255 * (1 - alpha);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const val = options.invert ? 255 - lum : lum;
    gray[i] = val;
    if (val < minLum) minLum = val;
    if (val > maxLum) maxLum = val;
  }

  const range = Math.max(20, maxLum - minLum);
  const errBuf = new Float32Array(cols * rows);
  for (let i = 0; i < cols * rows; i++) {
    errBuf[i] = ((gray[i] - minLum) / range) * 255;
  }

  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = cols;
  previewCanvas.height = rows;
  const pCtx = previewCanvas.getContext('2d')!;
  const pImg = pCtx.createImageData(cols, rows);
  const binary = new Uint8Array(cols * rows);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const idx = y * cols + x;
      const oldVal = errBuf[idx];
      const isDark = oldVal < options.threshold;
      const newVal = isDark ? 0 : 255;
      binary[idx] = isDark ? 1 : 0;
      const err = oldVal - newVal;

      const px = idx * 4;
      pImg.data[px] = newVal;
      pImg.data[px + 1] = newVal;
      pImg.data[px + 2] = newVal;
      pImg.data[px + 3] = 255;

      if (x + 1 < cols) errBuf[idx + 1] += (err * 7) / 16;
      if (y + 1 < rows) {
        if (x > 0) errBuf[idx + cols - 1] += (err * 3) / 16;
        errBuf[idx + cols] += (err * 5) / 16;
        if (x + 1 < cols) errBuf[idx + cols + 1] += (err * 1) / 16;
      }
    }
  }

  pCtx.putImageData(pImg, 0, 0);
  const previewDataUrl = previewCanvas.toDataURL('image/png');

  // Extract bidirectional (serpentine) horizontal engraving scanlines, merging 1px gaps only if segment budget is high
  const normalizedPaths: NormalizedArtworkPath[] = [];
  const maxSegments = 2400;

  for (let y = 0; y < rows; y++) {
    if (normalizedPaths.length >= maxSegments) break;
    const ny = Number(((y + 0.5) / rows).toFixed(4));
    const rowRuns: Array<{ x0: number; x1: number }> = [];

    let x = 0;
    while (x < cols) {
      if (binary[y * cols + x] === 1) {
        const startX = x;
        while (x < cols && binary[y * cols + x] === 1) {
          x++;
        }
        rowRuns.push({
          x0: Number((startX / cols).toFixed(4)),
          x1: Number((x / cols).toFixed(4)),
        });
      } else {
        x++;
      }
    }

    // Serpentine alternating direction for faster laser traversal
    if (y % 2 === 1) {
      rowRuns.reverse();
    }

    for (const run of rowRuns) {
      if (normalizedPaths.length >= maxSegments) break;
      const pts: Point2D[] =
        y % 2 === 1
          ? [
              { x: run.x1, y: ny },
              { x: run.x0, y: ny },
            ]
          : [
              { x: run.x0, y: ny },
              { x: run.x1, y: ny },
            ];
      normalizedPaths.push({
        closed: false,
        points: pts,
      });
    }
  }

  return {
    normalizedPaths,
    aspectRatio,
    previewDataUrl,
    pathCount: normalizedPaths.length,
  };
}

/**
 * Parses an imported SVG drawing into normalized 0..1 vector paths ready to overlay on any panel/model.
 */
export function processSvgToNormalizedArtwork(
  svgText: string,
  filename: string
): ProcessedArtworkResult {
  const panels = parseSvgToPanels(svgText, filename);
  if (panels.length === 0) {
    throw new Error('Nenhum contorno vetorial encontrado neste arquivo SVG.');
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const rawPaths: Array<{ points: Point2D[]; closed: boolean; isHole?: boolean }> = [];
  for (const panel of panels) {
    for (const path of panel.paths) {
      if (path.points.length < 2) continue;
      const gPts = path.points.map((pt) => ({
        x: panel.nestedX + pt.x,
        y: panel.nestedY + pt.y,
      }));
      for (const p of gPts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      rawPaths.push({
        points: gPts,
        closed: path.closed,
        isHole: path.isHole,
      });
    }
  }

  const w = Math.max(0.1, maxX - minX);
  const h = Math.max(0.1, maxY - minY);
  const aspectRatio = Math.max(0.15, Math.min(6, w / h));

  const normalizedPaths: NormalizedArtworkPath[] = rawPaths.map((p) => ({
    closed: p.closed,
    isHole: p.isHole,
    points: p.points.map((pt) => ({
      x: Number(((pt.x - minX) / w).toFixed(4)),
      y: Number(((pt.y - minY) / h).toFixed(4)),
    })),
  }));

  // Render a lightweight SVG data URL preview
  const previewSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ${Math.round(
    100 / aspectRatio
  )}" width="120" height="${Math.round(120 / aspectRatio)}"><rect width="100%" height="100%" fill="#0f172a"/>${normalizedPaths
    .slice(0, 400)
    .map((np) => {
      const d = np.points
        .map(
          (pt, idx) =>
            `${idx === 0 ? 'M' : 'L'}${(pt.x * 100).toFixed(1)} ${(
              (pt.y * 100) /
              aspectRatio
            ).toFixed(1)}`
        )
        .join(' ');
      return `<path d="${d}${np.closed ? ' Z' : ''}" fill="none" stroke="#38bdf8" stroke-width="0.9"/>`;
    })
    .join('')}</svg>`;

  const previewDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewSvg)}`;

  return {
    normalizedPaths,
    aspectRatio,
    previewDataUrl,
    pathCount: normalizedPaths.length,
  };
}

/**
 * Projects a CadArtworkElement's normalized 0..1 paths into real millimeter sheet coordinates,
 * applying manual position (x, y), dimensions (widthMm, heightMm), rotationDeg, and laser role.
 */
export function buildArtworkElementPaths(art: CadArtworkElement): VectorPath[] {
  if (!art.enabled || art.normalizedPaths.length === 0) return [];

  const layerId =
    art.role === 'engrave'
      ? 'layer-engrave'
      : art.role === 'score'
        ? 'layer-score'
        : 'layer-cut';

  const cx = art.x + art.widthMm / 2;
  const cy = art.y + art.heightMm / 2;
  const rad = (art.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const transformPoint = (nx: number, ny: number): Point2D => {
    const lx = (nx - 0.5) * art.widthMm;
    const ly = (ny - 0.5) * art.heightMm;
    if (Math.abs(art.rotationDeg) < 0.01) {
      return {
        x: Number((cx + lx).toFixed(3)),
        y: Number((cy + ly).toFixed(3)),
      };
    }
    return {
      x: Number((cx + lx * cos - ly * sin).toFixed(3)),
      y: Number((cy + lx * sin + ly * cos).toFixed(3)),
    };
  };

  // When a contour artwork is set to 'cut' inside a model panel, treat its shapes as inner cutouts
  // so the CAM engine cuts them BEFORE the outer panel perimeter.
  const isInnerCutout = art.role === 'cut' && Boolean(art.attachedPanelId);

  return art.normalizedPaths.map((np, idx) => ({
    id: `art-${art.id}-${idx}`,
    layerId,
    role: art.role as LayerRole,
    closed: np.closed,
    isHole: isInnerCutout ? true : np.isHole,
    source: 'artwork',
    label: art.name,
    points: np.points.map((pt) => transformPoint(pt.x, pt.y)),
  }));
}
