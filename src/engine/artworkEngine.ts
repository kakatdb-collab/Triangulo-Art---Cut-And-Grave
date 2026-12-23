import {
  ArtworkImportMode,
  CadArtworkElement,
  LayerRole,
  MaterialPreset,
  NormalizedArtworkPath,
  PhotoDitheringAlgorithm,
  Point2D,
  VectorPath,
  WoodPhotoPresetId,
} from '../types/cad';
import { parseSvgToPanels } from './cadParsers';
import {
  renderPhotoEngraveFromRgba,
  renderPhotoEngraveOutputs,
} from './photoEngraveOptimizer';
import { vectorizeImageElement } from './vectorizer';

export interface ProcessedArtworkResult {
  normalizedPaths: NormalizedArtworkPath[];
  aspectRatio: number;
  previewDataUrl: string;
  materialPreviewDataUrl?: string;
  afterBins32?: number[];
  pathCount: number;
  firingRatioPct?: number;
}

const FALLBACK_MDF_MATERIAL: MaterialPreset = {
  id: 'fallback-mdf',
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

export function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível decodificar a imagem selecionada.'));
    img.src = dataUrl;
  });
}

/**
 * Converts a binary laser-firing buffer (1 = fire, 0 = off) into serpentine horizontal
 * scanlines with full top-to-bottom coverage (never truncates mid-image!).
 */
export function buildNormalizedScanlinesFromBinary(
  binary: Uint8Array,
  cols: number,
  rows: number,
  minGapPx?: number
): NormalizedArtworkPath[] {
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const extractWithGap = (gapLimit: number): NormalizedArtworkPath[] => {
    const out: NormalizedArtworkPath[] = [];
    for (let y = 0; y < safeRows; y++) {
      const ny = Number(((y + 0.5) / safeRows).toFixed(4));
      const rowRuns: Array<{ x0: number; x1: number }> = [];
      let x = 0;
      while (x < safeCols) {
        if (binary[y * safeCols + x] === 1) {
          const startX = x;
          let endX = x + 1;
          x++;
          while (x < safeCols) {
            if (binary[y * safeCols + x] === 1) {
              endX = x + 1;
              x++;
            } else if (gapLimit > 0) {
              let gapEnd = x;
              while (
                gapEnd < safeCols &&
                binary[y * safeCols + gapEnd] === 0 &&
                gapEnd - x <= gapLimit
              ) {
                gapEnd++;
              }
              if (
                gapEnd < safeCols &&
                gapEnd - x <= gapLimit &&
                binary[y * safeCols + gapEnd] === 1
              ) {
                endX = gapEnd + 1;
                x = gapEnd + 1;
              } else {
                break;
              }
            } else {
              break;
            }
          }
          rowRuns.push({
            x0: Number((startX / safeCols).toFixed(4)),
            x1: Number((endX / safeCols).toFixed(4)),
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
        out.push({
          closed: false,
          points: pts,
        });
      }
    }
    return out;
  };

  const defaultGap = minGapPx !== undefined ? Math.max(0, Math.round(minGapPx)) : safeCols >= 180 ? 1 : 0;
  let paths = extractWithGap(defaultGap);
  // Guarantee full 0..1 vertical coverage even on extremely noisy photos by bridging 2px gaps across ALL rows
  if (paths.length > 28000 && defaultGap < 2) {
    paths = extractWithGap(2);
  }
  return paths;
}

/**
 * Pure Node/Browser photo-to-scanline converter for deterministic testing & wood engraving verification.
 */
export function processRgbaToNormalizedPhotoScanlines(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  options: {
    threshold: number;
    invert: boolean;
    scanlineDensity: number;
    contrast?: number;
    brightness?: number;
    gamma?: number;
    sharpen?: number;
    dithering?: PhotoDitheringAlgorithm;
    dotGainCompPct?: number;
    localDetailPct?: number;
    material?: MaterialPreset;
  }
): {
  cols: number;
  rows: number;
  aspectRatio: number;
  normalizedPaths: NormalizedArtworkPath[];
  afterBins32: number[];
  firingRatioPct: number;
} {
  const aspectRatio = Math.max(0.15, Math.min(6, srcW / Math.max(1, srcH)));
  const activeMat = options.material ?? FALLBACK_MDF_MATERIAL;
  const rows = Math.max(36, Math.min(240, Math.round(options.scanlineDensity)));
  const cols = Math.max(36, Math.min(340, Math.round(rows * aspectRatio)));

  const rendered = renderPhotoEngraveFromRgba(
    rgba,
    srcW,
    srcH,
    {
      contrast: options.contrast ?? 18,
      brightness: options.brightness ?? 0,
      gamma: options.gamma ?? 1.12,
      sharpen: options.sharpen ?? 32,
      threshold: options.threshold,
      invert: options.invert,
      dithering: options.dithering ?? 'jarvis',
      dotGainCompPct: options.dotGainCompPct,
      localDetailPct: options.localDetailPct,
    },
    activeMat,
    cols,
    rows
  );

  const normalizedPaths = buildNormalizedScanlinesFromBinary(
    rendered.binary,
    rendered.cols,
    rendered.rows
  );

  return {
    cols: rendered.cols,
    rows: rendered.rows,
    aspectRatio,
    normalizedPaths,
    afterBins32: rendered.afterBins32,
    firingRatioPct: rendered.firingRatioPct,
  };
}

/**
 * Converts a photo or drawing image into normalized 0..1 vector paths:
 * - 'photo-scanline': Calibrated contrast/gamma/sharpen + local detail + thermal dot-gain + dithering -> full-coverage serpentine raster scanlines
 * - 'contour': Marching-Squares + Douglas-Peucker crisp outlines (great for logos, silhouettes, drawings & cutouts)
 */
export async function processImageToNormalizedArtwork(
  img: HTMLImageElement,
  options: {
    mode: Exclude<ArtworkImportMode, 'svg-vector'>;
    threshold: number;
    invert: boolean;
    scanlineDensity: number;
    contrast?: number;
    brightness?: number;
    gamma?: number;
    sharpen?: number;
    dithering?: PhotoDitheringAlgorithm;
    dotGainCompPct?: number;
    localDetailPct?: number;
    woodPresetId?: WoodPhotoPresetId;
    material?: MaterialPreset;
  }
): Promise<ProcessedArtworkResult> {
  const aspectRatio = Math.max(
    0.15,
    Math.min(6, img.naturalWidth / Math.max(1, img.naturalHeight))
  );
  const activeMat = options.material ?? FALLBACK_MDF_MATERIAL;

  if (options.mode === 'contour') {
    const refW = 100;
    const vec = await vectorizeImageElement(img, {
      threshold: options.threshold,
      invert: options.invert,
      simplifyToleranceMm: 0.45,
      minAreaPx: 14,
      targetWidthMm: refW,
      role: 'cut',
      ditheringMode: options.dithering ?? 'jarvis',
      contrast: options.contrast ?? 0,
      brightness: options.brightness ?? 0,
      gamma: options.gamma ?? 1,
      sharpen: options.sharpen ?? 0,
      material: activeMat,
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
      materialPreviewDataUrl: vec.materialPreviewDataUrl,
      afterBins32: vec.afterBins32,
      pathCount: normalizedPaths.length,
    };
  }

  // Photo-scanline mode: Full laser-calibrated image enhancement + thermal dot-gain + dithering -> full-coverage serpentine horizontal runs
  const rows = Math.max(36, Math.min(240, Math.round(options.scanlineDensity)));
  const cols = Math.max(36, Math.min(340, Math.round(rows * aspectRatio)));

  const tuneRecipe = {
    contrast: options.contrast ?? 18,
    brightness: options.brightness ?? 0,
    gamma: options.gamma ?? 1.12,
    sharpen: options.sharpen ?? 32,
    threshold: options.threshold,
    invert: options.invert,
    dithering: options.dithering ?? 'jarvis',
    dotGainCompPct: options.dotGainCompPct,
    localDetailPct: options.localDetailPct,
  };

  const rendered = renderPhotoEngraveOutputs(img, tuneRecipe, activeMat, cols, rows);

  // Also generate a sharper high-res preview (up to 320px) so the material burn simulator looks crisp in the panel
  const previewRows = Math.max(
    140,
    Math.min(260, Math.round(240 / Math.max(0.5, aspectRatio)))
  );
  const previewCols = Math.max(140, Math.min(320, Math.round(previewRows * aspectRatio)));
  const hiResPreview = renderPhotoEngraveOutputs(
    img,
    tuneRecipe,
    activeMat,
    previewCols,
    previewRows
  );

  const normalizedPaths = buildNormalizedScanlinesFromBinary(
    rendered.binary,
    rendered.cols,
    rendered.rows
  );

  return {
    normalizedPaths,
    aspectRatio,
    previewDataUrl: hiResPreview.laserPreviewDataUrl,
    materialPreviewDataUrl: hiResPreview.materialPreviewDataUrl,
    afterBins32: hiResPreview.afterBins32,
    pathCount: normalizedPaths.length,
    firingRatioPct: rendered.firingRatioPct,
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
