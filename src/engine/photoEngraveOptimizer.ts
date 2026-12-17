import {
  MachineProfile,
  MaterialPreset,
  PhotoDitheringAlgorithm,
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
  scanlineDensity: number; // 45..105 rows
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
}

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
  const total = w * h;
  const gray = new Float32Array(total);
  const hist = new Uint32Array(256);

  let sum = 0;
  let shadowCount = 0;
  let highlightCount = 0;

  for (let i = 0; i < total; i++) {
    const alpha = data[i * 4 + 3] / 255;
    const r = data[i * 4] * alpha + 255 * (1 - alpha);
    const g = data[i * 4 + 1] * alpha + 255 * (1 - alpha);
    const b = data[i * 4 + 2] * alpha + 255 * (1 - alpha);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[i] = lum;
    sum += lum;
    const bin = clamp(Math.round(lum), 0, 255);
    hist[bin]++;
    if (lum < 28) shadowCount++;
    if (lum > 235) highlightCount++;
  }

  const mean = sum / Math.max(1, total);
  let varSum = 0;
  for (let i = 0; i < total; i++) {
    const d = gray[i] - mean;
    varSum += d * d;
  }
  const stdDev = Math.sqrt(varSum / Math.max(1, total));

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

  switch (material.category) {
    case 'mdf':
      gamma = clamp(gamma + 0.16, 0.85, 1.85);
      contrast = clamp(contrast + 8, -20, 65);
      threshold = 132;
      dithering = 'jarvis';
      dpiMaterialFactor = 0.92;
      reasons.push(
        `Material ${material.name}: gama ajustada para compensar o fundo marrom do MDF com retícula Jarvis anti-carbonização.`
      );
      break;
    case 'plywood':
      gamma = clamp(gamma + 0.1, 0.85, 1.75);
      contrast = clamp(contrast + 14, -20, 70);
      sharpen = clamp(sharpen + 12, 15, 85);
      threshold = 128;
      dithering = 'stucki';
      dpiMaterialFactor = 0.96;
      reasons.push(
        `Material ${material.name}: contraste extra e retícula Stucki para vencer os veios naturais da madeira.`
      );
      break;
    case 'acrylic':
      if (darkSubstrate) {
        gamma = clamp(gamma - 0.08, 0.75, 1.45);
        contrast = clamp(contrast + 16, 0, 70);
        threshold = 126;
        dithering = 'atkinson';
        dpiMaterialFactor = 1.04;
        reasons.push(
          `Substrato escuro (${material.name}): inversão automática ativada (laser marca branco fosco) + retícula Atkinson limpa.`
        );
      } else {
        contrast = clamp(contrast + 10, 0, 65);
        threshold = 134;
        dithering = 'jarvis';
        dpiMaterialFactor = 1.0;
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
      reasons.push(
        `Couro (${material.name}): densidade reduzida e sombras abertas para evitar espalhamento térmico e queima profunda.`
      );
      break;
    case 'cardboard':
      gamma = clamp(gamma + 0.15, 0.9, 1.8);
      contrast = clamp(contrast + 4, -10, 50);
      threshold = 138;
      dithering = 'floyd-steinberg';
      dpiMaterialFactor = 0.72;
      reasons.push(
        `Papelão (${material.name}): contraste suave e menor densidade de pontos para não perfurar a camada superior.`
      );
      break;
    default:
      dithering = darkSubstrate ? 'atkinson' : 'jarvis';
      dpiMaterialFactor = 0.92;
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

  // Map spot DPI smoothly into serpentine scanlineDensity (55..100 rows for crisp interactive G-Code)
  const scanlineDensity = Math.round(clamp(50 + ((recommendedDpi - 127) / 191) * 48, 52, 98));

  // Calibrate engraving speed & power for active machine wattage vs 20W reference preset
  const watts = Math.max(2.5, machine.laserPowerWatts || 20);
  const powerScale = 20 / watts; // e.g., 20W => 1.0, 10W => 2.0 (slower / more power), 40W => 0.5 (faster / less power)
  const baseSpeed = material.engraveSpeedMmMin || 3600;
  const basePower = material.engravePowerPct || 32;

  let recommendedSpeedMmMin = Math.round(
    clamp(baseSpeed * Math.pow(watts / 20, 0.42), 900, Math.min(machine.rapidSpeedMmMin || 9000, 9000)) / 50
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
    `Laser ${machine.name} (${watts}W · foco ${spotMm.toFixed(2)} mm): ${recommendedDpi} DPI ideais · ${recommendedSpeedMmMin} mm/min a ${recommendedPowerPct}% de potência.`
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
  const summary = `${DITHERING_LABELS[dithering].split(' ')[0]} · Contraste ${recipe.contrast >= 0 ? '+' : ''}${recipe.contrast}% · Gama ${recipe.gamma.toFixed(2)}${recipe.invert ? ' · Invertido (fundo escuro)' : ''} · ${recommendedSpeedMmMin} mm/min @ ${recommendedPowerPct}%`;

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
 * Applies Unsharp Mask, Brightness, Contrast, Gamma, Inversion, and Selected Dithering Algorithm,
 * returning both the binary laser-firing buffer and realistic material-tinted burn previews.
 */
export function renderPhotoEngraveOutputs(
  img: HTMLImageElement,
  recipe: Pick<
    PhotoEngraveRecipe,
    'contrast' | 'brightness' | 'gamma' | 'sharpen' | 'threshold' | 'invert' | 'dithering'
  >,
  material: MaterialPreset,
  cols: number,
  rows: number
): RenderedPhotoOutputs {
  const safeCols = Math.max(24, Math.min(360, Math.round(cols)));
  const safeRows = Math.max(24, Math.min(360, Math.round(rows)));
  const total = safeCols * safeRows;

  const canvas = document.createElement('canvas');
  canvas.width = safeCols;
  canvas.height = safeRows;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, safeCols, safeRows);
  ctx.drawImage(img, 0, 0, safeCols, safeRows);

  const srcData = ctx.getImageData(0, 0, safeCols, safeRows).data;
  const rawGray = new Float32Array(total);
  const hist = new Uint32Array(256);

  for (let i = 0; i < total; i++) {
    const alpha = srcData[i * 4 + 3] / 255;
    const r = srcData[i * 4] * alpha + 255 * (1 - alpha);
    const g = srcData[i * 4 + 1] * alpha + 255 * (1 - alpha);
    const b = srcData[i * 4 + 2] * alpha + 255 * (1 - alpha);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    rawGray[i] = lum;
    hist[clamp(Math.round(lum), 0, 255)]++;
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

  // Optional 3x3 Unsharp Mask sharpening
  let working = normalized;
  if (recipe.sharpen > 1) {
    const amount = (recipe.sharpen / 100) * 1.45;
    const sharp = new Float32Array(total);
    for (let y = 0; y < safeRows; y++) {
      for (let x = 0; x < safeCols; x++) {
        const idx = y * safeCols + x;
        if (x === 0 || y === 0 || x === safeCols - 1 || y === safeRows - 1) {
          sharp[idx] = normalized[idx];
          continue;
        }
        const blur =
          (normalized[idx - safeCols - 1] +
            2 * normalized[idx - safeCols] +
            normalized[idx - safeCols + 1] +
            2 * normalized[idx - 1] +
            4 * normalized[idx] +
            2 * normalized[idx + 1] +
            normalized[idx + safeCols - 1] +
            2 * normalized[idx + safeCols] +
            normalized[idx + safeCols + 1]) /
          16;
        sharp[idx] = clamp(normalized[idx] + (normalized[idx] - blur) * amount, 0, 255);
      }
    }
    working = sharp;
  }

  // Apply Brightness, Contrast, Gamma, and Inversion
  const contrastFactor = Math.pow((100 + recipe.contrast) / 100, 1.35);
  const invGamma = 1 / clamp(recipe.gamma || 1, 0.45, 2.4);
  const treated = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    let v = working[i] + recipe.brightness;
    v = (v - 128) * contrastFactor + 128;
    v = clamp(v, 0, 255);
    v = Math.pow(v / 255, invGamma) * 255;
    if (recipe.invert) v = 255 - v;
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

  for (let y = 0; y < safeRows; y++) {
    for (let x = 0; x < safeCols; x++) {
      const idx = y * safeCols + x;

      if (recipe.dithering === 'halftone') {
        const bVal = ((bayer4[y & 3][x & 3] + 0.5) / 16) * 255;
        const shiftedThresh = clamp(bVal + (thresh - 128) * 0.65, 8, 248);
        binary[idx] = errBuf[idx] < shiftedThresh ? 1 : 0;
        continue;
      }

      const oldVal = errBuf[idx];
      const fire = oldVal < thresh;
      const newVal = fire ? 0 : 255;
      binary[idx] = fire ? 1 : 0;
      const err = oldVal - newVal;

      if (recipe.dithering === 'floyd-steinberg') {
        distribute(x + 1, y, err, 7 / 16);
        distribute(x - 1, y + 1, err, 3 / 16);
        distribute(x, y + 1, err, 5 / 16);
        distribute(x + 1, y + 1, err, 1 / 16);
      } else if (recipe.dithering === 'jarvis') {
        // Jarvis-Judice-Ninke (/48)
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
        // Stucki (/42)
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
        // Atkinson (6 neighbors × 1/8 = 75% error diffused -> crisp airy highlights!)
        distribute(x + 1, y, err, 1 / 8);
        distribute(x + 2, y, err, 1 / 8);
        distribute(x - 1, y + 1, err, 1 / 8);
        distribute(x, y + 1, err, 1 / 8);
        distribute(x + 1, y + 1, err, 1 / 8);
        distribute(x, y + 2, err, 1 / 8);
      }
      // 'threshold' does no error diffusion
    }
  }

  // Render crisp Laser B&W preview + Realistic Material Burn Simulation preview
  const laserCanvas = document.createElement('canvas');
  laserCanvas.width = safeCols;
  laserCanvas.height = safeRows;
  const lCtx = laserCanvas.getContext('2d')!;
  const lImg = lCtx.createImageData(safeCols, safeRows);

  const matCanvas = document.createElement('canvas');
  matCanvas.width = safeCols;
  matCanvas.height = safeRows;
  const mCtx = matCanvas.getContext('2d')!;
  const mImg = mCtx.createImageData(safeCols, safeRows);

  const darkSub = isDarkLaserSubstrate(material);
  const [baseR, baseG, baseB] = hexToRgb(material.colorHex);
  const [burnR, burnG, burnB] = darkSub
    ? [228, 234, 242] // Frosty white-silver laser mark on black acrylic / slate / metal
    : hexToRgb(material.edgeBurnHex || '#3b2412');

  const isWood = material.category === 'mdf' || material.category === 'plywood';

  for (let y = 0; y < safeRows; y++) {
    const grainWave = isWood ? Math.sin(y * 0.42) * 5 + Math.cos(y * 0.17) * 4 : 0;
    for (let x = 0; x < safeCols; x++) {
      const idx = y * safeCols + x;
      const fire = binary[idx] === 1;
      const px = idx * 4;

      // Monochrome laser firing map
      const mono = fire ? 14 : 246;
      lImg.data[px] = mono;
      lImg.data[px + 1] = mono;
      lImg.data[px + 2] = mono;
      lImg.data[px + 3] = 255;

      // Realistic material burn simulation
      if (fire) {
        mImg.data[px] = clamp(burnR, 0, 255);
        mImg.data[px + 1] = clamp(burnG, 0, 255);
        mImg.data[px + 2] = clamp(burnB, 0, 255);
      } else {
        mImg.data[px] = clamp(baseR + grainWave, 0, 255);
        mImg.data[px + 1] = clamp(baseG + grainWave * 0.85, 0, 255);
        mImg.data[px + 2] = clamp(baseB + grainWave * 0.65, 0, 255);
      }
      mImg.data[px + 3] = 255;
    }
  }

  lCtx.putImageData(lImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);

  return {
    cols: safeCols,
    rows: safeRows,
    binary,
    laserPreviewDataUrl: laserCanvas.toDataURL('image/png'),
    materialPreviewDataUrl: matCanvas.toDataURL('image/png'),
    afterBins32,
  };
}
