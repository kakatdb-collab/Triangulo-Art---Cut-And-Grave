import {
  CadArtworkElement,
  CadTextElement,
  MachineProfile,
  MaterialPreset,
  NormalizedArtworkPath,
  Point2D,
} from '../types/cad';
import { ensureFontFamilyLoaded } from '../data/laserFonts';
import { loadImageFromDataUrl, processImageToNormalizedArtwork } from './artworkEngine';
import { computeOptimalPhotoRecipe } from './photoEngraveOptimizer';
import { vectorizeImageElement } from './vectorizer';

export interface RenderedStyledText {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  aspectRatio: number;
  inkWidthPx: number;
  inkHeightPx: number;
}

/**
 * Renders any CadTextElement using an installed computer font, uploaded font, or public laser font
 * onto a high-DPI offscreen canvas with optional extra thick stroke (strokeWeightMm),
 * cropped cleanly around the rendered ink bounding box.
 */
export async function renderStyledTextToCanvas(
  el: CadTextElement,
  options?: { highRes?: boolean }
): Promise<RenderedStyledText> {
  const text = (el.text || 'TEXTO').trim() || 'TEXTO';
  const family = (el.fontFamily || 'Montserrat').trim();
  const weight = el.fontWeight || 700;
  const italic = Boolean(el.italic);

  await ensureFontFamilyLoaded(family, weight, italic);

  const fontPx = options?.highRes ? 220 : 140;
  const strokeMm = Math.max(0, Math.min(4, el.strokeWeightMm ?? 0));
  const safeHeightMm = Math.max(4, el.heightMm || 20);
  // Convert extra thick stroke from millimeters to canvas pixels proportional to glyph height
  const extraStrokePx = strokeMm > 0 ? Math.min(fontPx * 0.42, (strokeMm / safeHeightMm) * fontPx * 1.45) : 0;

  const fontSpec = `${italic ? 'italic ' : ''}${weight} ${fontPx}px "${family.replace(/"/g, '')}", "Montserrat", sans-serif`;

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = 64;
  measureCanvas.height = 64;
  const mCtx = measureCanvas.getContext('2d')!;
  mCtx.font = fontSpec;
  const metrics = mCtx.measureText(text);

  const pad = Math.ceil(fontPx * 0.45 + extraStrokePx * 2);
  const rawW = Math.min(2600, Math.max(120, Math.ceil(metrics.width + pad * 2)));
  const rawH = Math.min(1200, Math.max(120, Math.ceil(fontPx * 1.7 + pad * 2)));

  const canvas = document.createElement('canvas');
  canvas.width = rawW;
  canvas.height = rawH;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, rawW, rawH);

  ctx.font = fontSpec;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const cx = rawW / 2;
  const cy = rawH / 2;

  if (extraStrokePx > 0.25) {
    ctx.lineWidth = extraStrokePx * 2;
    ctx.strokeText(text, cx, cy);
  }
  ctx.fillText(text, cx, cy);

  // Tightly crop to actual black ink pixels with a small safety margin
  const imgData = ctx.getImageData(0, 0, rawW, rawH).data;
  let minX = rawW;
  let minY = rawH;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < rawH; y++) {
    const rowOff = y * rawW * 4;
    for (let x = 0; x < rawW; x++) {
      const r = imgData[rowOff + x * 4];
      if (r < 210) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found) {
    minX = Math.round(rawW * 0.15);
    maxX = Math.round(rawW * 0.85);
    minY = Math.round(rawH * 0.25);
    maxY = Math.round(rawH * 0.75);
  }

  const margin = Math.max(6, Math.round(fontPx * 0.05));
  const cropX = Math.max(0, minX - margin);
  const cropY = Math.max(0, minY - margin);
  const cropW = Math.min(rawW - cropX, maxX - minX + 1 + margin * 2);
  const cropH = Math.min(rawH - cropY, maxY - minY + 1 + margin * 2);

  const cropped = document.createElement('canvas');
  cropped.width = Math.max(16, cropW);
  cropped.height = Math.max(16, cropH);
  const cCtx = cropped.getContext('2d')!;
  cCtx.fillStyle = '#ffffff';
  cCtx.fillRect(0, 0, cropped.width, cropped.height);
  cCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropped.width, cropped.height);

  return {
    canvas: cropped,
    dataUrl: cropped.toDataURL('image/png'),
    aspectRatio: Math.max(0.2, Math.min(12, cropped.width / Math.max(1, cropped.height))),
    inkWidthPx: cropped.width,
    inkHeightPx: cropped.height,
  };
}

/**
 * Generates serpentine horizontal hatch scanline paths inside dark glyph ink
 * for solid filled laser engraving of thick strokes.
 */
function generateFilledHatchPaths(
  canvas: HTMLCanvasElement,
  heightMm: number,
  hatchSpacingMm: number,
  maxSegments = 2200
): NormalizedArtworkPath[] {
  const safeHeightMm = Math.max(4, heightMm || 20);
  const safeSpacingMm = Math.max(0.18, Math.min(2.0, hatchSpacingMm || 0.45));
  const desiredRows = Math.max(12, Math.min(110, Math.round(safeHeightMm / safeSpacingMm)));
  const aspect = canvas.width / Math.max(1, canvas.height);
  const cols = Math.max(48, Math.min(340, Math.round(desiredRows * aspect * 1.35)));

  const sample = document.createElement('canvas');
  sample.width = cols;
  sample.height = desiredRows;
  const ctx = sample.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cols, desiredRows);
  ctx.drawImage(canvas, 0, 0, cols, desiredRows);

  const data = ctx.getImageData(0, 0, cols, desiredRows).data;
  const paths: NormalizedArtworkPath[] = [];

  for (let y = 0; y < desiredRows; y++) {
    if (paths.length >= maxSegments) break;
    const ny = Number(((y + 0.5) / desiredRows).toFixed(4));
    const runs: Array<{ x0: number; x1: number }> = [];

    let x = 0;
    while (x < cols) {
      const lum = data[(y * cols + x) * 4];
      if (lum < 155) {
        const startX = x;
        while (x < cols && data[(y * cols + x) * 4] < 155) {
          x++;
        }
        if (x - startX >= 1) {
          runs.push({
            x0: Number((startX / cols).toFixed(4)),
            x1: Number((x / cols).toFixed(4)),
          });
        }
      } else {
        x++;
      }
    }

    if (y % 2 === 1) runs.reverse();

    for (const run of runs) {
      if (paths.length >= maxSegments) break;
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
      paths.push({ closed: false, points: pts });
    }
  }

  return paths;
}

/**
 * Vectorizes a styled text element into normalized 0..1 paths supporting:
 * - 'outline': crisp closed Marching-Squares + Douglas-Peucker outlines (ideal for cut & score)
 * - 'filled-hatch': serpentine horizontal laser fill scanlines (solid thick strokes)
 * - 'filled-and-outline': LightBurn-style Fill + Line (solid fill + crisp outer contour)
 */
export async function vectorizeTextElementToNormalizedPaths(
  el: CadTextElement
): Promise<{
  normalizedPaths: NormalizedArtworkPath[];
  aspectRatio: number;
  previewDataUrl: string;
}> {
  const rendered = await renderStyledTextToCanvas(el, { highRes: false });
  const fillMode = el.fillMode ?? (el.role === 'cut' ? 'outline' : 'filled-and-outline');
  const hatchSpacingMm = el.hatchSpacingMm ?? 0.45;

  const normalizedPaths: NormalizedArtworkPath[] = [];

  if (fillMode === 'filled-hatch' || fillMode === 'filled-and-outline') {
    const hatchPaths = generateFilledHatchPaths(
      rendered.canvas,
      el.heightMm,
      hatchSpacingMm,
      fillMode === 'filled-and-outline' ? 1700 : 2300
    );
    normalizedPaths.push(...hatchPaths);
  }

  if (fillMode === 'outline' || fillMode === 'filled-and-outline') {
    const img = await loadImageFromDataUrl(rendered.dataUrl);
    const refW = 100;
    const vec = await vectorizeImageElement(img, {
      threshold: 148,
      invert: false,
      simplifyToleranceMm: 0.34,
      minAreaPx: 8,
      targetWidthMm: refW,
      role: el.role,
      ditheringMode: 'none',
    });
    const refH = Math.max(1, vec.panel.heightMm);
    for (const p of vec.panel.paths) {
      normalizedPaths.push({
        closed: p.closed,
        isHole: p.isHole,
        points: p.points.map((pt) => ({
          x: Number((pt.x / refW).toFixed(4)),
          y: Number((pt.y / refH).toFixed(4)),
        })),
      });
    }
  }

  return {
    normalizedPaths,
    aspectRatio: rendered.aspectRatio,
    previewDataUrl: rendered.dataUrl,
  };
}

/**
 * Converts a styled CadTextElement into a rasterized Photo/Image Engraving Artwork element
 * (high-DPI photo-scanline ready to burn with exact thick stroke & material optimization).
 */
export async function convertTextElementToPhotoArtwork(
  el: CadTextElement,
  material: MaterialPreset,
  machine: MachineProfile
): Promise<CadArtworkElement> {
  const rendered = await renderStyledTextToCanvas(el, { highRes: true });
  const img = await loadImageFromDataUrl(rendered.dataUrl);
  const analysis = computeOptimalPhotoRecipe(img, material, machine);

  const density = Math.max(58, Math.min(96, analysis.recipe.scanlineDensity));
  const processed = await processImageToNormalizedArtwork(img, {
    mode: 'photo-scanline',
    threshold: 145,
    invert: analysis.recipe.invert,
    scanlineDensity: density,
    contrast: 25,
    brightness: 0,
    gamma: 1.0,
    sharpen: 45,
    dithering: 'threshold',
    material,
  });

  return {
    id: `art-txt-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `Foto Texto: ${el.text.trim().slice(0, 22) || 'Texto'}`,
    sourceKind: 'image',
    mode: 'photo-scanline',
    role: 'engrave',
    sheetIndex: el.sheetIndex,
    x: el.x,
    y: el.y,
    widthMm: el.widthMm,
    heightMm: el.heightMm,
    rotationDeg: el.rotationDeg,
    enabled: true,
    aspectRatio: rendered.aspectRatio,
    threshold: 145,
    invert: analysis.recipe.invert,
    scanlineDensity: density,
    contrast: 25,
    brightness: 0,
    gamma: 1.0,
    sharpen: 45,
    dithering: 'threshold',
    analysisSummary: analysis.summary,
    recommendedDpi: analysis.recipe.recommendedDpi,
    recommendedSpeedMmMin: analysis.recipe.recommendedSpeedMmMin,
    recommendedPowerPct: analysis.recipe.recommendedPowerPct,
    sourceDataUrl: rendered.dataUrl,
    previewDataUrl: processed.previewDataUrl,
    materialPreviewDataUrl: processed.materialPreviewDataUrl,
    normalizedPaths: processed.normalizedPaths,
  };
}

/**
 * Bakes a styled CadTextElement into a permanent Vector Artwork element (outline or filled hatch + outline)
 * ready to cut, score, or engrave directly on the piece.
 */
export async function convertTextElementToVectorArtwork(
  el: CadTextElement
): Promise<CadArtworkElement> {
  const vec = await vectorizeTextElementToNormalizedPaths(el);
  const fillMode = el.fillMode ?? (el.role === 'cut' ? 'outline' : 'filled-and-outline');
  const aspect = Math.max(0.2, Math.min(12, vec.aspectRatio));

  const previewSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 ${Math.max(
    18,
    Math.round(120 / aspect)
  )}" width="140" height="${Math.max(
    22,
    Math.round(140 / aspect)
  )}"><rect width="100%" height="100%" fill="#0f172a"/>${vec.normalizedPaths
    .slice(0, 600)
    .map((np) => {
      const d = np.points
        .map(
          (pt, idx) =>
            `${idx === 0 ? 'M' : 'L'}${(pt.x * 120).toFixed(1)} ${(
              (pt.y * 120) /
              aspect
            ).toFixed(1)}`
        )
        .join(' ');
      return `<path d="${d}${np.closed ? ' Z' : ''}" fill="none" stroke="#38bdf8" stroke-width="${
        np.closed ? '0.9' : '0.65'
      }"/>`;
    })
    .join('')}</svg>`;

  const previewDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewSvg)}`;

  return {
    id: `art-txt-vec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `Vetor Texto: ${el.text.trim().slice(0, 22) || 'Texto'}`,
    sourceKind: 'svg',
    mode: fillMode === 'outline' ? 'contour' : 'svg-vector',
    role: el.role,
    sheetIndex: el.sheetIndex,
    x: el.x,
    y: el.y,
    widthMm: el.widthMm,
    heightMm: el.heightMm,
    rotationDeg: el.rotationDeg,
    enabled: true,
    aspectRatio: aspect,
    threshold: 148,
    invert: false,
    scanlineDensity: 68,
    previewDataUrl,
    normalizedPaths: vec.normalizedPaths,
  };
}
