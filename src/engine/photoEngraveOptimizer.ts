import {
  MachineProfile,
  MaterialPreset,
  PhotoDitheringAlgorithm,
  WoodPhotoPresetId,
} from '../types/cad';

export interface ImageHistogramStats {
  mean: number;
  stdDev: number;
  p2: number;
  p98: number;
  shadowCrushPct: number;
  highlightClipPct: number;
  edgeDetailScore: number; // 0..100
  bins32: number[]; // Normalized 0..1
  exposureDiagnosis:
    | 'subexposta'
    | 'superexposta'
    | 'baixo-contraste'
    | 'alto-contraste'
    | 'equilibrada';
}

export interface PhotoEngraveRecipe {
  contrast: number; // -60..+80
  brightness: number; // -60..+60
  gamma: number; // 0.5..2.2
  sharpen: number; // 0..100
  threshold: number; // 60..200
  invert: boolean;
  dithering: PhotoDitheringAlgorithm;
  scanlineDensity: number; // 45..220 rows
  dotGainCompPct?: number; // 0..100 thermal dot-gain anti-charring compensation
  localDetailPct?: number; // 0..100 integral-image local micro-contrast boost
  recommendedDpi: number; // 120..350
  recommendedSpeedMmMin: number;
  recommendedPowerPct: number;
  isDarkSubstrate: boolean;
}

export interface PhotoOptimizationAnalysis {
  stats: ImageHistogramStats;
  recipe: PhotoEngraveRecipe;
  headline: string;
  summary: string;
  reasons: string[];
  materialKey: string;
  qualityScorePct: number; // 0..100 predicted engraving clarity score
}

export interface RenderedPhotoOutputs {
  cols: number;
  rows: number;
  binary: Uint8Array; // 1 = laser fires, 0 = laser off
  laserPreviewDataUrl: string;
  materialPreviewDataUrl: string;
  afterBins32: number[];
  firingRatioPct: number;
}

export interface RenderedPhotoBufferOutputs {
  cols: number;
  rows: number;
  binary: Uint8Array; // 1 = laser fires, 0 = laser off
  afterBins32: number[];
  laserRgba: Uint8ClampedArray;
  materialRgba: Uint8ClampedArray;
  firingRatioPct: number;
}

export const WOOD_PHOTO_PRESETS: Array<{
  id: WoodPhotoPresetId;
  label: string;
  shortLabel: string;
  description: string;
  patch: Partial<PhotoEngraveRecipe>;
}> = [
  {
    id: 'auto-wood',
    label: 'Auto IA (Material × Laser)',
    shortLabel: 'Auto IA',
    description: 'Calibração automática pelo histograma da foto, material e foco do laser.',
    patch: {},
  },
  {
    id: 'mdf-portrait',
    label: 'Retrato MDF Cru (Jarvis · Anti-Carbonização)',
    shortLabel: 'Retrato MDF',
    description: 'Abre sombras e reduz ganho térmico para evitar borrão escuro no MDF.',
    patch: {
      gamma: 1.28,
      contrast: 24,
      brightness: 4,
      sharpen: 46,
      threshold: 134,
      invert: false,
      dithering: 'jarvis',
      dotGainCompPct: 46,
      localDetailPct: 45,
      scanlineDensity: 150,
    },
  },
  {
    id: 'plywood-high-clarity',
    label: 'Compensado / Pinus (Stucki · Vence Veios)',
    shortLabel: 'Compensado',
    description: 'Contraste e nitidez reforçados para destacar rostos sobre veios naturais.',
    patch: {
      gamma: 1.2,
      contrast: 32,
      brightness: 2,
      sharpen: 56,
      threshold: 130,
      invert: false,
      dithering: 'stucki',
      dotGainCompPct: 38,
      localDetailPct: 52,
      scanlineDensity: 160,
    },
  },
  {
    id: 'hardwood-bamboo',
    label: 'Madeira Dura / Bambu (Stucki · Alta Definição)',
    shortLabel: 'Madeira Dura',
    description: 'Maior densidade de linhas e micro-detalhes precisos em madeiras densas.',
    patch: {
      gamma: 1.15,
      contrast: 28,
      brightness: 0,
      sharpen: 52,
      threshold: 128,
      invert: false,
      dithering: 'stucki',
      dotGainCompPct: 28,
      localDetailPct: 42,
      scanlineDensity: 180,
    },
  },
  {
    id: 'wood-logo-lineart',
    label: 'Brasão / Gravura Limpa (Atkinson)',
    shortLabel: 'Brasão',
    description: 'Altas luzes bem abertas e traços definidos para logotipos e gravuras.',
    patch: {
      gamma: 1.08,
      contrast: 42,
      brightness: 0,
      sharpen: 60,
      threshold: 132,
      invert: false,
      dithering: 'atkinson',
      dotGainCompPct: 20,
      localDetailPct: 30,
      scanlineDensity: 160,
    },
  },
];

export const DITHERING_LABELS: Record<PhotoDitheringAlgorithm, string> = {
  jarvis: 'Jarvis (Madeira / MDF / Couro)',
  stucki: 'Stucki (Compensado / Alta Nitidez)',
  'floyd-steinberg': 'Floyd-Steinberg (Clássico)',
  atkinson: 'Atkinson (Acrílico Preto / Metal)',
  halftone: 'Meio-Tom (Pontos Reticulados)',
  threshold: 'Limiar Puro (Logotipos / Traços)',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 180,
      parseInt(clean[1] + clean[1], 16) || 140,
      parseInt(clean[2] + clean[2], 16) || 100,
    ];
  }
  if (clean.length === 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 180,
      parseInt(clean.slice(2, 4), 16) || 140,
      parseInt(clean.slice(4, 6), 16) || 100,
    ];
  }
  return [196, 154, 108];
}

function rgbLuminance([r, g, b]: [number, number, number]): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Determines whether the laser produces a LIGHTER mark on a DARK substrate
 * (e.g., black acrylic, dark slate, anodized aluminum, coated metal).
 */
export function isDarkLaserSubstrate(material: MaterialPreset): boolean {
  if (material.category === 'metal-mark') return true;
  const lum = rgbLuminance(hexToRgb(material.colorHex));
  if (material.category === 'acrylic' && lum < 110) return true;
  if (material.category === 'custom' && lum < 75) return true;
  return false;
}

function buildBins32(values: Float32Array): number[] {
  const counts = new Float32Array(32);
  for (let i = 0; i < values.length; i++) {
    const b = clamp(Math.floor((values[i] / 256) * 32), 0, 31);
    counts[b]++;
  }
  let maxC = 1;
  for (let i = 0; i < 32; i++) {
    if (counts[i] > maxC) maxC = counts[i];
  }
  return Array.from(counts, (c) => Number((c / maxC).toFixed(3)));
}

/**
 * Pure Node/Browser histogram & Laplacian edge-detail analyzer for RGBA pixel buffers.
 */
export function analyzeRgbaBuffer(
  rgba: Uint8ClampedArray,
  w: number,
  h: number
): ImageHistogramStats {
  const total = Math.max(1, w * h);
  const gray = new Float32Array(total);
  const hist = new Uint32Array(256);

  let sum = 0;
  let shadowCount = 0;
  let highlightCount = 0;

  for (let i = 0; i < total; i++) {
    const alpha = (rgba[i * 4 + 3] ?? 255) / 255;
    const r = rgba[i * 4] * alpha + 255 * (1 - alpha);
    const g = rgba[i * 4 + 1] * alpha + 255 * (1 - alpha);
    const b = rgba[i * 4 + 2] * alpha + 255 * (1 - alpha);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[i] = lum;
    sum += lum;
    const bin = clamp(Math.round(lum), 0, 255);
    hist[bin]++;
    if (lum < 28) shadowCount++;
    if (lum > 235) highlightCount++;
  }

  const mean = sum / total;
  let varSum = 0;
  for (let i = 0; i < total; i++) {
    const d = gray[i] - mean;
    varSum += d * d;
  }
  const stdDev = Math.sqrt(varSum / total);

  // Percentiles P2 & P98
  let cum = 0;
  let p2 = 0;
  let p98 = 255;
  const targetP2 = total * 0.02;
  const targetP98 = total * 0.98;
  for (let b = 0; b < 256; b++) {
    cum += hist[b];
    if (cum >= targetP2 && p2 === 0) p2 = b;
    if (cum >= targetP98) {
      p98 = b;
      break;
    }
  }

  // Laplacian edge-detail metric (measures micro-contrast & portrait sharpness)
  let edgeAccum = 0;
  let edgeSamples = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap = Math.abs(
        4 * gray[idx] - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w]
      );
      edgeAccum += lap;
      edgeSamples++;
    }
  }
  const meanLap = edgeAccum / Math.max(1, edgeSamples);
  const edgeDetailScore = clamp(Math.round((meanLap / 26) * 100), 5, 100);

  const shadowCrushPct = Number(((shadowCount / total) * 100).toFixed(1));
  const highlightClipPct = Number(((highlightCount / total) * 100).toFixed(1));

  let exposureDiagnosis: ImageHistogramStats['exposureDiagnosis'] = 'equilibrada';
  if (mean < 92) exposureDiagnosis = 'subexposta';
  else if (mean > 182) exposureDiagnosis = 'superexposta';
  else if (stdDev < 44 || p98 - p2 < 145) exposureDiagnosis = 'baixo-contraste';
  else if (stdDev > 82) exposureDiagnosis = 'alto-contraste';

  return {
    mean: Number(mean.toFixed(1)),
    stdDev: Number(stdDev.toFixed(1)),
    p2,
    p98,
    shadowCrushPct,
    highlightClipPct,
    edgeDetailScore,
    bins32: buildBins32(gray),
    exposureDiagnosis,
  };
}

/**
 * Extracts statistical luminance distribution, dynamic range, clipping, and Laplacian edge clarity.
 */
export function analyzeImageHistogram(img: HTMLImageElement): ImageHistogramStats {
  const maxDim = 260;
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const w = aspect >= 1 ? maxDim : Math.max(32, Math.round(maxDim * aspect));
  const h = aspect >= 1 ? Math.max(32, Math.round(maxDim / aspect)) : maxDim;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const data = ctx.getImageData(0, 0, w, h).data;
  return analyzeRgbaBuffer(data, w, h);
}

/**
 * Pure Node/Browser laser photo recipe optimizer combining histogram stats,
 * material thermal/optical properties, and active laser machine optics.
 */
export function computeOptimalPhotoRecipeFromStats(
  stats: ImageHistogramStats,
  material: MaterialPreset,
  machine: MachineProfile
): PhotoOptimizationAnalysis {
  const darkSubstrate = isDarkLaserSubstrate(material);
  const reasons: string[] = [];

  // 1. Base tonal corrections derived directly from photo histogram
  let brightness = 0;
  let contrast = 16;
  let gamma = 1.05;
  let sharpen = 34;
  let threshold = 128;

  if (stats.exposureDiagnosis === 'subexposta') {
    brightness = Math.round(clamp((118 - stats.mean) * 0.42, 10, 28));
    gamma = 1.24;
    contrast = 20;
    reasons.push(
      `Foto escura (brilho médio ${stats.mean.toFixed(0)}/255): elevação de meios-tons e gama para evitar borrão queimado.`
    );
  } else if (stats.exposureDiagnosis === 'superexposta') {
    brightness = -Math.round(clamp((stats.mean - 155) * 0.35, 8, 24));
    gamma = 0.92;
    contrast = 22;
    reasons.push(
      `Foto muito clara (média ${stats.mean.toFixed(0)}/255): redução suave de brilho para recuperar detalhes nas altas luzes.`
    );
  } else if (stats.exposureDiagnosis === 'baixo-contraste') {
    contrast = Math.round(clamp(46 - stats.stdDev * 0.45, 24, 44));
    gamma = 1.08;
    reasons.push(
      `Baixo contraste nativo (faixa P2–P98 de ${stats.p2} a ${stats.p98}): reforço de contraste (+${contrast}%) e expansão tonal.`
    );
  } else if (stats.exposureDiagnosis === 'alto-contraste') {
    contrast = 8;
    gamma = 1.04;
    reasons.push(
      `Foto já possui alto contraste nativo (σ=${stats.stdDev.toFixed(0)}): preservando transições suaves sem estourar pretos.`
    );
  } else {
    contrast = 18;
    gamma = 1.08;
    reasons.push(
      `Exposição equilibrada (média ${stats.mean.toFixed(0)}/255): ajuste fino de contraste para realçar profundidade no laser.`
    );
  }

  // Sharpening calibrated to edge detail score
  if (stats.edgeDetailScore < 28) {
    sharpen = 58;
    reasons.push('Bordas suaves detectadas: aplicado Unsharp Mask reforçado para nitidez de rostos e texturas.');
  } else if (stats.edgeDetailScore > 68) {
    sharpen = 20;
  } else {
    sharpen = 38;
  }

  // 2. Material physics tuning
  let dithering: PhotoDitheringAlgorithm = 'jarvis';
  let dpiMaterialFactor = 1.0;
  let dotGainCompPct = darkSubstrate ? 0 : 20;
  let localDetailPct = 30;

  switch (material.category) {
    case 'mdf':
      gamma = clamp(gamma + 0.16, 0.85, 1.85);
      contrast = clamp(contrast + 8, -20, 65);
      threshold = 132;
      dithering = 'jarvis';
      dpiMaterialFactor = 0.92;
      dotGainCompPct = 42;
      localDetailPct = 44;
      reasons.push(
        `Material ${material.name}: gama ajustada + compensação térmica anti-carbonização (${dotGainCompPct}%) com retícula Jarvis.`
      );
      break;
    case 'plywood':
      gamma = clamp(gamma + 0.1, 0.85, 1.75);
      contrast = clamp(contrast + 14, -20, 70);
      sharpen = clamp(sharpen + 12, 15, 85);
      threshold = 128;
      dithering = 'stucki';
      dpiMaterialFactor = 0.96;
      dotGainCompPct = 36;
      localDetailPct = 44;
      reasons.push(
        `Material ${material.name}: contraste extra, micro-detalhe local (${localDetailPct}%) e retícula Stucki para vencer os veios naturais da madeira.`
      );
      break;
    case 'acrylic':
      if (darkSubstrate) {
        gamma = clamp(gamma - 0.08, 0.75, 1.45);
        contrast = clamp(contrast + 16, 0, 70);
        threshold = 126;
        dithering = 'atkinson';
        dpiMaterialFactor = 1.04;
        dotGainCompPct = 0;
        localDetailPct = 30;
        reasons.push(
          `Substrato escuro (${material.name}): inversão automática ativada (laser marca branco fosco) + retícula Atkinson limpa.`
        );
      } else {
        contrast = clamp(contrast + 10, 0, 65);
        threshold = 134;
        dithering = 'jarvis';
        dpiMaterialFactor = 1.0;
        dotGainCompPct = 20;
        localDetailPct = 30;
        reasons.push(`Acrílico claro (${material.name}): retícula Jarvis calibrada para marcação fosca uniforme.`);
      }
      break;
    case 'metal-mark':
      gamma = clamp(gamma - 0.1, 0.72, 1.4);
      contrast = clamp(contrast + 18, 5, 75);
      sharpen = clamp(sharpen + 16, 20, 90);
      threshold = 124;
      dithering = 'atkinson';
      dpiMaterialFactor = 1.08;
      dotGainCompPct = 0;
      localDetailPct = 30;
      reasons.push(
        `Metal / Ardósia (${material.name}): inversão automática + retícula Atkinson de alta definição para marcação clara.`
      );
      break;
    case 'leather':
      gamma = clamp(gamma + 0.2, 0.9, 1.9);
      contrast = clamp(contrast + 4, -10, 55);
      threshold = 136;
      dithering = 'jarvis';
      dpiMaterialFactor = 0.78;
      dotGainCompPct = 45;
      localDetailPct = 30;
      reasons.push(
        `Couro (${material.name}): densidade reduzida e compensação térmica (${dotGainCompPct}%) para evitar espalhamento e queima profunda.`
      );
      break;
    case 'cardboard':
      gamma = clamp(gamma + 0.15, 0.9, 1.8);
      contrast = clamp(contrast + 4, -10, 50);
      threshold = 138;
      dithering = 'floyd-steinberg';
      dpiMaterialFactor = 0.72;
      dotGainCompPct = 28;
      localDetailPct = 30;
      reasons.push(
        `Papelão (${material.name}): contraste suave e menor densidade de pontos para não perfurar a camada superior.`
      );
      break;
    default:
      dithering = darkSubstrate ? 'atkinson' : 'jarvis';
      dpiMaterialFactor = 0.92;
      dotGainCompPct = darkSubstrate ? 0 : 20;
      localDetailPct = 30;
      if (darkSubstrate) {
        reasons.push(
          `Material escuro (${material.name}): inversão automática ativada para manter tons naturais na gravação.`
        );
      }
      break;
  }

  // 3. Laser Hardware Physics (Spot Size -> DPI, Wattage -> Speed & Power)
  const spotMm = Math.max(0.05, machine.spotSizeMm || 0.08);
  const rawSpotDpi = 25.4 / (spotMm * 1.15);
  const recommendedDpi = Math.round(clamp(rawSpotDpi * dpiMaterialFactor, 127, 318));

  // Map spot DPI into high-detail serpentine scanlineDensity (105..190 rows)
  const scanlineDensity = Math.round(clamp(110 + ((recommendedDpi - 127) / 191) * 75, 105, 190));

  // Calibrate engraving speed & power for active machine wattage vs 20W reference preset
  const watts = Math.max(2.5, machine.laserPowerWatts || 20);
  const powerScale = 20 / watts;
  const baseSpeed = material.engraveSpeedMmMin || 3600;
  const basePower = material.engravePowerPct || 32;

  let recommendedSpeedMmMin =
    Math.round(
      clamp(baseSpeed * Math.pow(watts / 20, 0.42), 900, Math.min(machine.rapidSpeedMmMin || 9000, 9000)) /
        50
    ) * 50;
  let recommendedPowerPct = Math.round(clamp(basePower * Math.pow(powerScale, 0.38), 8, 85));

  if (material.category === 'leather' || material.category === 'cardboard') {
    recommendedPowerPct = Math.min(recommendedPowerPct, 28);
  }
  if (machine.equipmentType === 'co2') {
    recommendedSpeedMmMin = Math.min(9000, Math.round((recommendedSpeedMmMin * 1.35) / 50) * 50);
    recommendedPowerPct = Math.max(12, Math.round(recommendedPowerPct * 0.72));
  }

  reasons.push(
    `Laser ${machine.name} (${watts}W · foco ${spotMm.toFixed(2)} mm): ${recommendedDpi} DPI (${scanlineDensity} linhas) · ${recommendedSpeedMmMin} mm/min a ${recommendedPowerPct}% de potência.`
  );

  const recipe: PhotoEngraveRecipe = {
    contrast: Math.round(clamp(contrast, -60, 80)),
    brightness: Math.round(clamp(brightness, -60, 60)),
    gamma: Number(clamp(gamma, 0.5, 2.2).toFixed(2)),
    sharpen: Math.round(clamp(sharpen, 0, 100)),
    threshold: Math.round(clamp(threshold, 60, 200)),
    invert: darkSubstrate,
    dithering,
    scanlineDensity,
    dotGainCompPct,
    localDetailPct,
    recommendedDpi,
    recommendedSpeedMmMin,
    recommendedPowerPct,
    isDarkSubstrate: darkSubstrate,
  };

  // Quality readiness indicator
  const rangeQuality = clamp(((stats.p98 - stats.p2) / 210) * 45, 18, 45);
  const detailQuality = clamp((stats.edgeDetailScore / 70) * 35, 15, 35);
  const clipPenalty = Math.min(18, (stats.shadowCrushPct + stats.highlightClipPct) * 0.25);
  const qualityScorePct = Math.round(clamp(rangeQuality + detailQuality + 22 - clipPenalty, 58, 99));

  const headline = `Otimizado para ${material.name} · ${watts}W (${recommendedDpi} DPI)`;
  const summary = `${DITHERING_LABELS[dithering].split(' ')[0]} · Contraste ${recipe.contrast >= 0 ? '+' : ''}${recipe.contrast}% · Gama ${recipe.gamma.toFixed(2)}${dotGainCompPct > 0 ? ` · Anti-Queima ${dotGainCompPct}%` : ''}${recipe.invert ? ' · Invertido (fundo escuro)' : ''} · ${recommendedSpeedMmMin} mm/min @ ${recommendedPowerPct}%`;

  return {
    stats,
    recipe,
    headline,
    summary,
    reasons,
    materialKey: `${material.id}|${machine.id}|${machine.laserPowerWatts}|${machine.spotSizeMm}`,
    qualityScorePct,
  };
}

/**
 * Computes the scientifically calibrated laser photo engraving recipe combining:
 * 1) Real photo histogram & edge-detail metrics
 * 2) Physical thermal/optical properties of the selected MaterialPreset
 * 3) Optical spot size (mm) & wattage (W) of the active MachineProfile
 */
export function computeOptimalPhotoRecipe(
  img: HTMLImageElement,
  material: MaterialPreset,
  machine: MachineProfile
): PhotoOptimizationAnalysis {
  const stats = analyzeImageHistogram(img);
  return computeOptimalPhotoRecipeFromStats(stats, material, machine);
}

/**
 * Bilinearly resamples an RGBA buffer onto a grayscale Float32Array (white-composited alpha).
 */
function resampleRgbaToGray(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Float32Array {
  const out = new Float32Array(dstW * dstH);
  const sxRatio = srcW / dstW;
  const syRatio = srcH / dstH;

  const sampleLum = (ix: number, iy: number): number => {
    const cx = clamp(ix, 0, srcW - 1);
    const cy = clamp(iy, 0, srcH - 1);
    const off = (cy * srcW + cx) * 4;
    const alpha = (rgba[off + 3] ?? 255) / 255;
    const r = rgba[off] * alpha + 255 * (1 - alpha);
    const g = rgba[off + 1] * alpha + 255 * (1 - alpha);
    const b = rgba[off + 2] * alpha + 255 * (1 - alpha);
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };

  for (let y = 0; y < dstH; y++) {
    const fy = (y + 0.5) * syRatio - 0.5;
    const y0 = Math.floor(fy);
    const y1 = y0 + 1;
    const ty = fy - y0;
    for (let x = 0; x < dstW; x++) {
      const fx = (x + 0.5) * sxRatio - 0.5;
      const x0 = Math.floor(fx);
      const x1 = x0 + 1;
      const tx = fx - x0;

      const v00 = sampleLum(x0, y0);
      const v10 = sampleLum(x1, y0);
      const v01 = sampleLum(x0, y1);
      const v11 = sampleLum(x1, y1);
      const top = v00 + (v10 - v00) * tx;
      const bot = v01 + (v11 - v01) * tx;
      out[y * dstW + x] = top + (bot - top) * ty;
    }
  }
  return out;
}

/**
 * Pure Node/Browser photo enhancement & dithering pipeline:
 * auto-levels -> integral-image local micro-contrast -> 3x3 Unsharp Mask ->
 * brightness/contrast/gamma/inversion -> thermal dot-gain anti-charring -> dithering.
 */
export function renderPhotoEngraveFromRgba(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  recipe: Pick<
    PhotoEngraveRecipe,
    'contrast' | 'brightness' | 'gamma' | 'sharpen' | 'threshold' | 'invert' | 'dithering'
  > & { dotGainCompPct?: number; localDetailPct?: number },
  material: MaterialPreset,
  cols: number,
  rows: number
): RenderedPhotoBufferOutputs {
  const safeCols = Math.max(24, Math.min(480, Math.round(cols)));
  const safeRows = Math.max(24, Math.min(480, Math.round(rows)));
  const total = safeCols * safeRows;

  const rawGray =
    srcW === safeCols && srcH === safeRows
      ? (() => {
          const g = new Float32Array(total);
          for (let i = 0; i < total; i++) {
            const alpha = (rgba[i * 4 + 3] ?? 255) / 255;
            const r = rgba[i * 4] * alpha + 255 * (1 - alpha);
            const gg = rgba[i * 4 + 1] * alpha + 255 * (1 - alpha);
            const b = rgba[i * 4 + 2] * alpha + 255 * (1 - alpha);
            g[i] = 0.299 * r + 0.587 * gg + 0.114 * b;
          }
          return g;
        })()
      : resampleRgbaToGray(rgba, srcW, srcH, safeCols, safeRows);

  const hist = new Uint32Array(256);
  for (let i = 0; i < total; i++) {
    hist[clamp(Math.round(rawGray[i]), 0, 255)]++;
  }

  // Gentle auto-levels using P1.5 and P98.5 (blended 65% so natural exposure cues remain)
  let cum = 0;
  let lo = 0;
  let hi = 255;
  for (let b = 0; b < 256; b++) {
    cum += hist[b];
    if (cum >= total * 0.015 && lo === 0) lo = b;
    if (cum >= total * 0.985) {
      hi = b;
      break;
    }
  }
  const span = Math.max(30, hi - lo);
  const normalized = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const stretched = clamp(((rawGray[i] - lo) / span) * 255, 0, 255);
    normalized[i] = rawGray[i] * 0.35 + stretched * 0.65;
  }

  // Local micro-contrast boost using O(cols * rows) integral image (summed-area table)
  let detailed = normalized;
  const localDetail = clamp(recipe.localDetailPct ?? 0, 0, 100);
  if (localDetail > 1) {
    const radius = Math.max(2, Math.round(Math.min(safeCols, safeRows) * 0.04));
    const stride = safeCols + 1;
    const sat = new Float64Array(stride * (safeRows + 1));
    for (let y = 0; y < safeRows; y++) {
      let rowSum = 0;
      const srcRow = y * safeCols;
      const satRow = (y + 1) * stride;
      const satPrev = y * stride;
      for (let x = 0; x < safeCols; x++) {
        rowSum += normalized[srcRow + x];
        sat[satRow + x + 1] = sat[satPrev + x + 1] + rowSum;
      }
    }
    const boost = (localDetail / 100) * 0.9;
    const next = new Float32Array(total);
    for (let y = 0; y < safeRows; y++) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(safeRows - 1, y + radius);
      for (let x = 0; x < safeCols; x++) {
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(safeCols - 1, x + radius);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum =
          sat[(y1 + 1) * stride + (x1 + 1)] -
          sat[y0 * stride + (x1 + 1)] -
          sat[(y1 + 1) * stride + x0] +
          sat[y0 * stride + x0];
        const localMean = sum / Math.max(1, area);
        const v = normalized[y * safeCols + x];
        next[y * safeCols + x] = clamp(v + (v - localMean) * boost, 0, 255);
      }
    }
    detailed = next;
  }

  // Optional 3x3 Unsharp Mask sharpening
  let working = detailed;
  if (recipe.sharpen > 1) {
    const amount = (recipe.sharpen / 100) * 1.45;
    const sharp = new Float32Array(total);
    for (let y = 0; y < safeRows; y++) {
      for (let x = 0; x < safeCols; x++) {
        const idx = y * safeCols + x;
        if (x === 0 || y === 0 || x === safeCols - 1 || y === safeRows - 1) {
          sharp[idx] = detailed[idx];
          continue;
        }
        const blur =
          (detailed[idx - safeCols - 1] +
            2 * detailed[idx - safeCols] +
            detailed[idx - safeCols + 1] +
            2 * detailed[idx - 1] +
            4 * detailed[idx] +
            2 * detailed[idx + 1] +
            detailed[idx + safeCols - 1] +
            2 * detailed[idx + safeCols] +
            detailed[idx + safeCols + 1]) /
          16;
        sharp[idx] = clamp(detailed[idx] + (detailed[idx] - blur) * amount, 0, 255);
      }
    }
    working = sharp;
  }

  // Apply Brightness, Contrast, Gamma, Inversion, and Wood Thermal Dot-Gain Compensation
  const contrastFactor = Math.pow((100 + recipe.contrast) / 100, 1.35);
  const invGamma = 1 / clamp(recipe.gamma || 1, 0.45, 2.4);
  const dotGain = clamp(recipe.dotGainCompPct ?? 0, 0, 100);
  const shadowFloor = (dotGain / 100) * 34;
  const antiBurnExp = 1 / (1 + (dotGain / 100) * 0.28);
  const treated = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    let v = working[i] + recipe.brightness;
    v = (v - 128) * contrastFactor + 128;
    v = clamp(v, 0, 255);
    v = Math.pow(v / 255, invGamma) * 255;
    if (recipe.invert) {
      v = 255 - v;
    } else if (dotGain > 0) {
      v = shadowFloor + (255 - shadowFloor) * Math.pow(clamp(v, 0, 255) / 255, antiBurnExp);
    }
    treated[i] = clamp(v, 0, 255);
  }

  const afterBins32 = buildBins32(treated);
  const errBuf = new Float32Array(treated);
  const binary = new Uint8Array(total);
  const thresh = clamp(recipe.threshold || 128, 30, 225);

  // 4x4 Bayer ordered halftone matrix (0..15)
  const bayer4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];

  const distribute = (x: number, y: number, err: number, weight: number) => {
    if (x >= 0 && x < safeCols && y >= 0 && y < safeRows) {
      errBuf[y * safeCols + x] += err * weight;
    }
  };

  let fireCount = 0;
  for (let y = 0; y < safeRows; y++) {
    for (let x = 0; x < safeCols; x++) {
      const idx = y * safeCols + x;

      if (recipe.dithering === 'halftone') {
        const bVal = ((bayer4[y & 3][x & 3] + 0.5) / 16) * 255;
        const shiftedThresh = clamp(bVal + (thresh - 128) * 0.65, 8, 248);
        const fire = errBuf[idx] < shiftedThresh ? 1 : 0;
        binary[idx] = fire;
        fireCount += fire;
        continue;
      }

      const oldVal = errBuf[idx];
      const fire = oldVal < thresh;
      const newVal = fire ? 0 : 255;
      binary[idx] = fire ? 1 : 0;
      if (fire) fireCount++;
      const err = oldVal - newVal;

      if (recipe.dithering === 'floyd-steinberg') {
        distribute(x + 1, y, err, 7 / 16);
        distribute(x - 1, y + 1, err, 3 / 16);
        distribute(x, y + 1, err, 5 / 16);
        distribute(x + 1, y + 1, err, 1 / 16);
      } else if (recipe.dithering === 'jarvis') {
        distribute(x + 1, y, err, 7 / 48);
        distribute(x + 2, y, err, 5 / 48);
        distribute(x - 2, y + 1, err, 3 / 48);
        distribute(x - 1, y + 1, err, 5 / 48);
        distribute(x, y + 1, err, 7 / 48);
        distribute(x + 1, y + 1, err, 5 / 48);
        distribute(x + 2, y + 1, err, 3 / 48);
        distribute(x - 2, y + 2, err, 1 / 48);
        distribute(x - 1, y + 2, err, 3 / 48);
        distribute(x, y + 2, err, 5 / 48);
        distribute(x + 1, y + 2, err, 3 / 48);
        distribute(x + 2, y + 2, err, 1 / 48);
      } else if (recipe.dithering === 'stucki') {
        distribute(x + 1, y, err, 8 / 42);
        distribute(x + 2, y, err, 4 / 42);
        distribute(x - 2, y + 1, err, 2 / 42);
        distribute(x - 1, y + 1, err, 4 / 42);
        distribute(x, y + 1, err, 8 / 42);
        distribute(x + 1, y + 1, err, 4 / 42);
        distribute(x + 2, y + 1, err, 2 / 42);
        distribute(x - 2, y + 2, err, 1 / 42);
        distribute(x - 1, y + 2, err, 2 / 42);
        distribute(x, y + 2, err, 4 / 42);
        distribute(x + 1, y + 2, err, 2 / 42);
        distribute(x + 2, y + 2, err, 1 / 42);
      } else if (recipe.dithering === 'atkinson') {
        distribute(x + 1, y, err, 1 / 8);
        distribute(x + 2, y, err, 1 / 8);
        distribute(x - 1, y + 1, err, 1 / 8);
        distribute(x, y + 1, err, 1 / 8);
        distribute(x + 1, y + 1, err, 1 / 8);
        distribute(x, y + 2, err, 1 / 8);
      }
    }
  }

  const laserRgba = new Uint8ClampedArray(total * 4);
  const materialRgba = new Uint8ClampedArray(total * 4);

  const darkSub = isDarkLaserSubstrate(material);
  const [baseR, baseG, baseB] = hexToRgb(material.colorHex);
  const [burnR, burnG, burnB] = darkSub
    ? [228, 234, 242]
    : hexToRgb(material.edgeBurnHex || '#3b2412');

  const isWood = material.category === 'mdf' || material.category === 'plywood';

  for (let y = 0; y < safeRows; y++) {
    const grainWave = isWood ? Math.sin(y * 0.42) * 5 + Math.cos(y * 0.17) * 4 : 0;
    for (let x = 0; x < safeCols; x++) {
      const idx = y * safeCols + x;
      const fire = binary[idx] === 1;
      const px = idx * 4;

      const mono = fire ? 14 : 246;
      laserRgba[px] = mono;
      laserRgba[px + 1] = mono;
      laserRgba[px + 2] = mono;
      laserRgba[px + 3] = 255;

      if (fire) {
        materialRgba[px] = clamp(burnR, 0, 255);
        materialRgba[px + 1] = clamp(burnG, 0, 255);
        materialRgba[px + 2] = clamp(burnB, 0, 255);
      } else {
        materialRgba[px] = clamp(baseR + grainWave, 0, 255);
        materialRgba[px + 1] = clamp(baseG + grainWave * 0.85, 0, 255);
        materialRgba[px + 2] = clamp(baseB + grainWave * 0.65, 0, 255);
      }
      materialRgba[px + 3] = 255;
    }
  }

  return {
    cols: safeCols,
    rows: safeRows,
    binary,
    afterBins32,
    laserRgba,
    materialRgba,
    firingRatioPct: Number(((fireCount / Math.max(1, total)) * 100).toFixed(1)),
  };
}

/**
 * Applies local micro-contrast, Unsharp Mask, Brightness, Contrast, Gamma, Inversion,
 * Thermal Dot-Gain Compensation, and Selected Dithering Algorithm,
 * returning both the binary laser-firing buffer and realistic material-tinted burn previews.
 */
export function renderPhotoEngraveOutputs(
  img: HTMLImageElement,
  recipe: Pick<
    PhotoEngraveRecipe,
    'contrast' | 'brightness' | 'gamma' | 'sharpen' | 'threshold' | 'invert' | 'dithering'
  > & { dotGainCompPct?: number; localDetailPct?: number },
  material: MaterialPreset,
  cols: number,
  rows: number
): RenderedPhotoOutputs {
  const safeCols = Math.max(24, Math.min(480, Math.round(cols)));
  const safeRows = Math.max(24, Math.min(480, Math.round(rows)));

  const canvas = document.createElement('canvas');
  canvas.width = safeCols;
  canvas.height = safeRows;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, safeCols, safeRows);
  ctx.drawImage(img, 0, 0, safeCols, safeRows);

  const srcData = ctx.getImageData(0, 0, safeCols, safeRows).data;
  const bufRes = renderPhotoEngraveFromRgba(srcData, safeCols, safeRows, recipe, material, safeCols, safeRows);

  const laserCanvas = document.createElement('canvas');
  laserCanvas.width = safeCols;
  laserCanvas.height = safeRows;
  const lCtx = laserCanvas.getContext('2d')!;
  const lImg = lCtx.createImageData(safeCols, safeRows);
  lImg.data.set(bufRes.laserRgba);
  lCtx.putImageData(lImg, 0, 0);

  const matCanvas = document.createElement('canvas');
  matCanvas.width = safeCols;
  matCanvas.height = safeRows;
  const mCtx = matCanvas.getContext('2d')!;
  const mImg = mCtx.createImageData(safeCols, safeRows);
  mImg.data.set(bufRes.materialRgba);
  mCtx.putImageData(mImg, 0, 0);

  return {
    cols: safeCols,
    rows: safeRows,
    binary: bufRes.binary,
    laserPreviewDataUrl: laserCanvas.toDataURL('image/png'),
    materialPreviewDataUrl: matCanvas.toDataURL('image/png'),
    afterBins32: bufRes.afterBins32,
    firingRatioPct: bufRes.firingRatioPct,
  };
}

/**
 * Generates a rich photographic portrait/medallion calibration scene in RGBA format
 * (3D shaded sphere portrait with specular & iris detail, radial sunbeams, layered
 * mountain/pine woodcut silhouettes, 10-step grayscale ramp, and fine line-pair target).
 */
export function generateWoodSamplePhotoRgba(
  width = 320,
  height = 240
): { width: number; height: number; rgba: Uint8ClampedArray } {
  const w = Math.max(64, Math.round(width));
  const h = Math.max(64, Math.round(height));
  const rgba = new Uint8ClampedArray(w * h * 4);

  const cx = w * 0.5;
  const cy = h * 0.43;
  const rad = Math.min(w, h) * 0.34;
  const grayBarY0 = Math.round(h * 0.85);
  const grayBarY1 = Math.round(h * 0.96);

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      let lum = 225 - ny * 40;

      // Medallion sky & radial sunbeams behind central silhouette
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      if (ny < 0.78) {
        const beam = 0.5 + 0.5 * Math.cos(angle * 16);
        const skyFade = clamp(1 - dist / (Math.min(w, h) * 0.62), 0, 1);
        lum = 212 - beam * 26 * skyFade - ny * 38;
      }

      // Layered distant mountain & pine silhouettes
      const mtnBack = 0.58 + 0.08 * Math.sin(nx * 10.5 + 0.4) + 0.04 * Math.sin(nx * 23);
      if (ny > mtnBack && ny < 0.83) {
        lum = 128 - (ny - mtnBack) * 120;
      }
      const mtnMid = 0.65 + 0.05 * Math.cos(nx * 14 - 0.8) + 0.025 * Math.sin(nx * 39);
      if (ny > mtnMid && ny < 0.83) {
        lum = 72 - (ny - mtnMid) * 90;
      }

      // Pine tree peaks along bottom-left / bottom-right slopes
      const pineEnv = Math.sin(nx * Math.PI * 18);
      if (ny < 0.82 && ny > 0.62 && (nx < 0.24 || nx > 0.76)) {
        const treeTop = 0.64 + (1 - Math.abs(pineEnv)) * 0.14;
        if (ny > treeTop) {
          lum = 34 + (ny - treeTop) * 40;
        }
      }

      // Outer circular engraved medallion ring
      if (dist > rad * 1.03 && dist < rad * 1.1) {
        lum = 32;
      } else if (dist > rad * 1.12 && dist < rad * 1.15) {
        lum = 85;
      }

      // Central 3D shaded portrait / owl-emblem medallion sphere
      if (dist < rad) {
        const sx = dx / rad;
        const sy = dy / rad;
        const sz = Math.sqrt(Math.max(0, 1 - sx * sx - sy * sy));
        // Key light from top-left + soft fill
        const keyDot = clamp(-sx * 0.48 - sy * 0.52 + sz * 0.7, 0, 1);
        const rim = Math.pow(1 - sz, 2.2) * 0.35;
        let sphereLum = 38 + keyDot * 195 + rim * 65;

        // Specular highlight
        const spec = Math.pow(clamp(-sx * 0.35 - sy * 0.42 + sz * 0.84, 0, 1), 22);
        sphereLum = clamp(sphereLum + spec * 70, 0, 255);

        // Delicate portrait eyes/iris micro-detail + nose bridge shading
        const leftEyeDist = Math.hypot((sx + 0.3) * 1.05, (sy + 0.12) * 1.45);
        const rightEyeDist = Math.hypot((sx - 0.3) * 1.05, (sy + 0.12) * 1.45);
        const eyeDist = Math.min(leftEyeDist, rightEyeDist);
        if (eyeDist < 0.21) {
          sphereLum = eyeDist < 0.095 ? 24 : eyeDist < 0.14 ? 92 : 218;
          // Crisp catchlight dot inside iris
          const catchL = Math.min(
            Math.hypot(sx + 0.33, sy + 0.15),
            Math.hypot(sx - 0.27, sy + 0.15)
          );
          if (catchL < 0.035) sphereLum = 252;
        }
        // Subtle smile / crescent & brow arch
        if (Math.abs(sy - (0.28 + sx * sx * 0.55)) < 0.028 && Math.abs(sx) < 0.32) {
          sphereLum = Math.min(sphereLum, 52);
        }
        if (Math.abs(sy + 0.38 - Math.pow(Math.abs(sx) - 0.28, 2) * 1.8) < 0.025 && Math.abs(sx) > 0.1 && Math.abs(sx) < 0.52) {
          sphereLum = Math.min(sphereLum, 58);
        }

        // Soft feathery texture bands around portrait silhouette
        sphereLum += Math.sin(sx * 24) * Math.cos(sy * 18) * 6;
        lum = clamp(sphereLum, 8, 250);
      }

      // Fine line-pair resolution target (top-left & top-right corners)
      if (ny > 0.06 && ny < 0.22 && nx > 0.05 && nx < 0.2) {
        const freq = nx < 0.1 ? 3 : nx < 0.15 ? 2 : 1;
        lum = Math.floor(x / freq) % 2 === 0 ? 22 : 242;
      }
      if (ny > 0.06 && ny < 0.22 && nx > 0.8 && nx < 0.95) {
        const freq = ny < 0.11 ? 3 : ny < 0.165 ? 2 : 1;
        lum = Math.floor(y / freq) % 2 === 0 ? 24 : 240;
      }

      // 10-step tonal grayscale calibration bar at bottom
      if (y >= grayBarY0 && y <= grayBarY1 && nx >= 0.05 && nx <= 0.95) {
        const step = clamp(Math.floor(((nx - 0.05) / 0.9) * 10), 0, 9);
        lum = Math.round(18 + (step / 9) * 224);
      }

      // Crisp thin outer frame border
      if (x < 3 || x >= w - 3 || y < 3 || y >= h - 3) {
        lum = 40;
      }

      const v = Math.round(clamp(lum, 0, 255));
      const idx = (y * w + x) * 4;
      rgba[idx] = v;
      rgba[idx + 1] = Math.round(clamp(v * 0.98, 0, 255));
      rgba[idx + 2] = Math.round(clamp(v * 0.94, 0, 255));
      rgba[idx + 3] = 255;
    }
  }

  return { width: w, height: h, rgba };
}

/**
 * Browser helper returning the built-in wood calibration portrait/medallion photo as a PNG Data URL.
 */
export function generateWoodSamplePhotoDataUrl(width = 320, height = 240): string {
  const sample = generateWoodSamplePhotoRgba(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = sample.width;
  canvas.height = sample.height;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(sample.width, sample.height);
  imgData.data.set(sample.rgba);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}
