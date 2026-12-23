import { CadPanel, Point2D, ScrapFreeZone, SheetConfig } from '../types/cad';

export interface RegistrationDetectionResult {
  found: boolean;
  confidencePct: number;
  cornersPx: Point2D[];
  message: string;
}

/**
 * Generates an SVG calibration/print sheet with 4 high-contrast corner fiducial registration marks
 * surrounding the project artwork for camera-based Print & Cut alignment.
 */
export function generateRegistrationSheetSvg(
  panels: CadPanel[],
  sheet: SheetConfig,
  markMarginMm = 12,
  markSizeMm = 8
): string {
  const w = Math.max(80, sheet.widthMm);
  const h = Math.max(80, sheet.heightMm);
  const m = Math.max(6, Math.min(30, markMarginMm));
  const s = Math.max(5, Math.min(16, markSizeMm));
  const r = s * 0.42;

  const marks = [
    { x: m, y: m, label: 'M1' },
    { x: w - m, y: m, label: 'M2' },
    { x: w - m, y: h - m, label: 'M3' },
    { x: m, y: h - m, label: 'M4' },
  ];

  const markSvg = marks
    .map(
      (pt) => `
    <g id="reg-${pt.label}">
      <circle cx="${pt.x.toFixed(2)}" cy="${pt.y.toFixed(2)}" r="${r.toFixed(2)}" fill="none" stroke="#000" stroke-width="0.9"/>
      <circle cx="${pt.x.toFixed(2)}" cy="${pt.y.toFixed(2)}" r="${(r * 0.35).toFixed(2)}" fill="#000"/>
      <line x1="${(pt.x - s * 0.65).toFixed(2)}" y1="${pt.y.toFixed(2)}" x2="${(pt.x + s * 0.65).toFixed(2)}" y2="${pt.y.toFixed(2)}" stroke="#000" stroke-width="0.5"/>
      <line x1="${pt.x.toFixed(2)}" y1="${(pt.y - s * 0.65).toFixed(2)}" x2="${pt.x.toFixed(2)}" y2="${(pt.y + s * 0.65).toFixed(2)}" stroke="#000" stroke-width="0.5"/>
    </g>`
    )
    .join('\n');

  const pathSvg = panels
    .filter((p) => !p.hidden && (p.sheetIndex ?? 0) === 0)
    .flatMap((panel) =>
      panel.paths
        .filter((vp) => !vp.ignored && vp.points.length >= 2)
        .map((vp) => {
          const d = vp.points
            .map(
              (pt, idx) =>
                `${idx === 0 ? 'M' : 'L'}${(panel.nestedX + pt.x).toFixed(2)},${(panel.nestedY + pt.y).toFixed(2)}`
            )
            .join(' ');
          const stroke = vp.role === 'cut' ? '#d92626' : vp.role === 'score' ? '#2563eb' : '#111827';
          return `<path d="${d}${vp.closed ? ' Z' : ''}" fill="none" stroke="${stroke}" stroke-width="${vp.role === 'cut' ? '0.35' : '0.25'}"/>`;
        })
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">
  <rect x="0" y="0" width="${w}" height="${h}" fill="#ffffff" stroke="#e5e7eb" stroke-width="0.4"/>
  <!-- 4 Miras de Registro Print & Cut (Cut And Grave) -->
  ${markSvg}
  <!-- Contornos do Projeto -->
  ${pathSvg}
</svg>`;
}

/**
 * Scans an RGBA ImageData buffer in each corner quadrant for dark fiducial targets.
 */
export function detectRegistrationMarksFromImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number
): RegistrationDetectionResult {
  if (width < 40 || height < 40 || data.length < width * height * 4) {
    return {
      found: false,
      confidencePct: 0,
      cornersPx: [],
      message: 'Imagem muito pequena para detectar marcas de registro.',
    };
  }

  const quads: Array<{ x0: number; y0: number; x1: number; y1: number }> = [
    { x0: 0, y0: 0, x1: Math.floor(width * 0.35), y1: Math.floor(height * 0.35) },
    { x0: Math.floor(width * 0.65), y0: 0, x1: width, y1: Math.floor(height * 0.35) },
    { x0: Math.floor(width * 0.65), y0: Math.floor(height * 0.65), x1: width, y1: height },
    { x0: 0, y0: Math.floor(height * 0.65), x1: Math.floor(width * 0.35), y1: height },
  ];

  const cornersPx: Point2D[] = [];
  let hits = 0;

  for (const q of quads) {
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    let minLum = 255;

    for (let y = q.y0; y < q.y1; y += 2) {
      for (let x = q.x0; x < q.x1; x += 2) {
        const idx = (y * width + x) * 4;
        const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        if (lum < minLum) minLum = lum;
        if (lum < 85) {
          sumX += x;
          sumY += y;
          count++;
        }
      }
    }

    if (count >= 4 && count <= (q.x1 - q.x0) * (q.y1 - q.y0) * 0.08) {
      cornersPx.push({
        x: Math.round(sumX / count),
        y: Math.round(sumY / count),
      });
      hits++;
    } else if (minLum < 95 && count > 0) {
      cornersPx.push({
        x: Math.round(sumX / count),
        y: Math.round(sumY / count),
      });
      hits += 0.5;
    } else {
      cornersPx.push({
        x: Math.round((q.x0 + q.x1) * 0.5),
        y: Math.round((q.y0 + q.y1) * 0.5),
      });
    }
  }

  const confidencePct = Math.round((hits / 4) * 100);
  const found = hits >= 3;

  return {
    found,
    confidencePct,
    cornersPx,
    message: found
      ? `${hits >= 4 ? '4' : '3'} miras detectadas (${confidencePct}% confiança). Perspectiva alinhada.`
      : `Apenas ${Math.floor(hits)} mira(s) clara(s) encontrada(s). Melhore a iluminação ou use a folha SVG.`,
  };
}

/**
 * Finds usable rectangular free zones (unburned/uncut scrap regions) on a sheet photo
 * using a coarse luminance-occupancy grid and maximal free rectangle merging.
 */
export function detectScrapFreeZonesFromImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  bedWidthMm: number,
  bedHeightMm: number,
  cols = 20,
  rows = 16
): ScrapFreeZone[] {
  if (width < 20 || height < 20 || data.length < width * height * 4) return [];

  const cellW = width / cols;
  const cellH = height / rows;

  // Estimate dominant background (wood/acrylic sheet) luminance using median
  const samples: number[] = [];
  for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 32))) {
    for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 32))) {
      const idx = (y * width + x) * 4;
      samples.push(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
    }
  }
  samples.sort((a, b) => a - b);
  const bgLum = samples[Math.floor(samples.length * 0.65)] ?? 190;

  // Build free mask (1 = intact scrap area close to background luminance, 0 = dark cut/hole/edge)
  const free: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx0 = Math.floor(c * cellW);
      const sy0 = Math.floor(r * cellH);
      const sx1 = Math.min(width, Math.floor((c + 1) * cellW));
      const sy1 = Math.min(height, Math.floor((r + 1) * cellH));
      let ok = 0;
      let total = 0;
      for (let y = sy0; y < sy1; y += 2) {
        for (let x = sx0; x < sx1; x += 2) {
          const idx = (y * width + x) * 4;
          const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          if (Math.abs(lum - bgLum) < 42 && lum > 70) {
            ok++;
          }
          total++;
        }
      }
      free[r][c] = total > 0 && ok / total >= 0.72;
    }
  }

  // Greedy extraction of disjoint largest free rectangles
  const used: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));
  const zones: ScrapFreeZone[] = [];
  const mmPerCol = bedWidthMm / cols;
  const mmPerRow = bedHeightMm / rows;

  for (let iter = 0; iter < 6; iter++) {
    let bestArea = 0;
    let best = { r0: 0, c0: 0, r1: 0, c1: 0 };

    for (let r0 = 0; r0 < rows; r0++) {
      for (let c0 = 0; c0 < cols; c0++) {
        if (!free[r0][c0] || used[r0][c0]) continue;
        let maxC = cols;
        for (let r1 = r0; r1 < rows; r1++) {
          let c = c0;
          while (c < maxC && free[r1][c] && !used[r1][c]) c++;
          maxC = c;
          if (maxC <= c0) break;
          const area = (r1 - r0 + 1) * (maxC - c0);
          if (area > bestArea) {
            bestArea = area;
            best = { r0, c0, r1: r1 + 1, c1: maxC };
          }
        }
      }
    }

    if (bestArea < 4) break;
    const zW = Number(((best.c1 - best.c0) * mmPerCol).toFixed(1));
    const zH = Number(((best.r1 - best.r0) * mmPerRow).toFixed(1));
    if (zW < 25 || zH < 25) break;

    for (let r = best.r0; r < best.r1; r++) {
      for (let c = best.c0; c < best.c1; c++) {
        used[r][c] = true;
      }
    }

    zones.push({
      id: `scrap-${iter + 1}`,
      x: Number((best.c0 * mmPerCol).toFixed(1)),
      y: Number((best.r0 * mmPerRow).toFixed(1)),
      widthMm: zW,
      heightMm: zH,
      areaMm2: Number((zW * zH).toFixed(1)),
      confidence: Number(Math.min(0.98, 0.65 + bestArea / (rows * cols)).toFixed(2)),
    });
  }

  return zones;
}
