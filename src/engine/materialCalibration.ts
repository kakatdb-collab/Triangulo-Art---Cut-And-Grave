import { CadPanel, LayerRole, VectorPath } from '../types/cad';
import { buildTextElementPaths } from './vectorFont';

export interface MaterialCalibrationMatrixConfig {
  processMode: LayerRole; // 'engrave' | 'cut' | 'score'
  materialName: string;
  cols: number; // X axis count (Power %)
  powerMinPct: number;
  powerMaxPct: number;
  rows: number; // Y axis count (Speed mm/s)
  speedMinMmS: number;
  speedMaxMmS: number;
  passes: number;
  cellSizeMm: number;
  cellGapMm: number;
  includeLabels: boolean;
  includeOuterCut: boolean;
  labelPowerPct: number;
  labelSpeedMmS: number;
}

export const DEFAULT_CALIBRATION_MATRIX_CONFIG: MaterialCalibrationMatrixConfig = {
  processMode: 'engrave',
  materialName: 'MDF 3mm (Personalizado)',
  cols: 6,
  powerMinPct: 10,
  powerMaxPct: 100,
  rows: 6,
  speedMinMmS: 10,
  speedMaxMmS: 300,
  passes: 1,
  cellSizeMm: 10,
  cellGapMm: 3,
  includeLabels: true,
  includeOuterCut: true,
  labelPowerPct: 35,
  labelSpeedMmS: 120,
};

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function layerIdForRole(role: LayerRole): string {
  if (role === 'cut') return 'layer-cut';
  if (role === 'engrave') return 'layer-engrave';
  return 'layer-score';
}

/**
 * Generates a real Material Calibration Test Matrix CadPanel (Power % × Speed mm/s)
 * matching the studio calibration workflow. Each square embeds `powerPctOverride`,
 * `speedMmMinOverride`, and `passesOverride` so G-Code export fires each cell
 * at its exact test power and feedrate.
 */
export function generateMaterialCalibrationMatrixPanel(
  cfg: MaterialCalibrationMatrixConfig,
  x: number,
  y: number,
  sheetIndex: number
): CadPanel {
  const cols = Math.max(2, Math.min(12, Math.round(cfg.cols)));
  const rows = Math.max(2, Math.min(12, Math.round(cfg.rows)));
  const cell = Math.max(5, Math.min(30, cfg.cellSizeMm));
  const gap = Math.max(1.5, Math.min(10, cfg.cellGapMm));
  const passes = Math.max(1, Math.min(10, Math.round(cfg.passes)));

  const leftMargin = cfg.includeLabels ? 20 : 6;
  const topMargin = cfg.includeLabels ? 18 : 6;
  const rightMargin = 6;
  const bottomMargin = 6;

  const gridW = cols * cell + (cols - 1) * gap;
  const gridH = rows * cell + (rows - 1) * gap;
  const totalW = round3(leftMargin + gridW + rightMargin);
  const totalH = round3(topMargin + gridH + bottomMargin);

  const id = `calib-matrix-${Date.now()}`;
  const paths: VectorPath[] = [];
  const role = cfg.processMode;
  const cellLayerId = layerIdForRole(role);

  const labelSpeedMmMin = Math.max(120, Math.round(cfg.labelSpeedMmS * 60));

  // Optional title + axis labels (engraved with safe legible settings)
  if (cfg.includeLabels) {
    const modeLabel =
      role === 'cut' ? 'CORTE' : role === 'score' ? 'MARCA' : 'GRAVA';
    const title = `TESTE ${modeLabel} ${cfg.materialName.slice(0, 14).toUpperCase()} (${passes}P)`;
    const titlePaths = buildTextElementPaths({
      id: `${id}-title`,
      text: title,
      x: leftMargin,
      y: 3.5,
      widthMm: Math.min(gridW, Math.max(38, title.length * 2.5)),
      heightMm: 3.8,
      rotationDeg: 0,
      fontStyle: 'single-stroke',
      role: 'engrave',
      sheetIndex,
      enabled: true,
    }).map((p) => ({
      ...p,
      source: 'calibration' as const,
      powerPctOverride: cfg.labelPowerPct,
      speedMmMinOverride: labelSpeedMmMin,
      passesOverride: 1,
    }));
    paths.push(...titlePaths);

    // Axis captions
    const colValues: number[] = [];
    for (let c = 0; c < cols; c++) {
      const t = cols === 1 ? 0 : c / (cols - 1);
      const pwr = Math.round(cfg.powerMinPct + t * (cfg.powerMaxPct - cfg.powerMinPct));
      colValues.push(pwr);
      const cx = leftMargin + c * (cell + gap);
      const lblPaths = buildTextElementPaths({
        id: `${id}-col-${c}`,
        text: `${pwr}%`,
        x: cx + 0.5,
        y: topMargin - 5.2,
        widthMm: Math.max(5, cell - 1),
        heightMm: 3.2,
        rotationDeg: 0,
        fontStyle: 'single-stroke',
        role: 'engrave',
        sheetIndex,
        enabled: true,
      }).map((p) => ({
        ...p,
        source: 'calibration' as const,
        powerPctOverride: cfg.labelPowerPct,
        speedMmMinOverride: labelSpeedMmMin,
        passesOverride: 1,
      }));
      paths.push(...lblPaths);
    }

    for (let r = 0; r < rows; r++) {
      const t = rows === 1 ? 0 : r / (rows - 1);
      const spdMmS = Math.round(cfg.speedMinMmS + t * (cfg.speedMaxMmS - cfg.speedMinMmS));
      const ry = topMargin + r * (cell + gap);
      const lblPaths = buildTextElementPaths({
        id: `${id}-row-${r}`,
        text: `${spdMmS}`,
        x: 3.5,
        y: ry + cell / 2 - 1.6,
        widthMm: leftMargin - 6,
        heightMm: 3.2,
        rotationDeg: 0,
        fontStyle: 'single-stroke',
        role: 'engrave',
        sheetIndex,
        enabled: true,
      }).map((p) => ({
        ...p,
        source: 'calibration' as const,
        powerPctOverride: cfg.labelPowerPct,
        speedMmMinOverride: labelSpeedMmMin,
        passesOverride: 1,
      }));
      paths.push(...lblPaths);
    }
  }

  // Generate matrix cells (Power X × Speed Y)
  for (let r = 0; r < rows; r++) {
    const ty = rows === 1 ? 0 : r / (rows - 1);
    const spdMmS = Math.round(cfg.speedMinMmS + ty * (cfg.speedMaxMmS - cfg.speedMinMmS));
    const spdMmMin = Math.max(60, spdMmS * 60);

    for (let c = 0; c < cols; c++) {
      const tx = cols === 1 ? 0 : c / (cols - 1);
      const pwrPct = Math.round(cfg.powerMinPct + tx * (cfg.powerMaxPct - cfg.powerMinPct));

      const x0 = round3(leftMargin + c * (cell + gap));
      const y0 = round3(topMargin + r * (cell + gap));
      const x1 = round3(x0 + cell);
      const y1 = round3(y0 + cell);

      // Cell outline
      paths.push({
        id: `${id}-cell-${r}-${c}`,
        layerId: cellLayerId,
        role,
        closed: true,
        source: 'calibration',
        label: `P${pwrPct}% · ${spdMmS}mm/s`,
        powerPctOverride: pwrPct,
        speedMmMinOverride: spdMmMin,
        passesOverride: passes,
        points: [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
          { x: x0, y: y0 },
        ],
      });

      // For engraving mode, add dense internal hatch fill lines so the user can visually compare darkness/depth!
      if (role === 'engrave') {
        const lineSpacing = Math.max(0.8, cell / 9);
        let flip = false;
        const hatchPts: Array<{ x: number; y: number }> = [];
        for (let hy = y0 + lineSpacing; hy < y1 - 0.3; hy += lineSpacing) {
          const yVal = round3(hy);
          if (!flip) {
            hatchPts.push({ x: round3(x0 + 0.4), y: yVal }, { x: round3(x1 - 0.4), y: yVal });
          } else {
            hatchPts.push({ x: round3(x1 - 0.4), y: yVal }, { x: round3(x0 + 0.4), y: yVal });
          }
          flip = !flip;
        }
        if (hatchPts.length >= 2) {
          paths.push({
            id: `${id}-hatch-${r}-${c}`,
            layerId: cellLayerId,
            role: 'engrave',
            closed: false,
            source: 'calibration',
            label: `Fill P${pwrPct}% · ${spdMmS}mm/s`,
            powerPctOverride: pwrPct,
            speedMmMinOverride: spdMmMin,
            passesOverride: passes,
            points: hatchPts,
          });
        }
      }
    }
  }

  // Outer card cut contour (cut last!)
  if (cfg.includeOuterCut) {
    paths.push({
      id: `${id}-outer-cut`,
      layerId: 'layer-cut',
      role: 'cut',
      closed: true,
      source: 'calibration',
      label: 'Contorno externo cartão calibração',
      points: [
        { x: 0, y: 0 },
        { x: totalW, y: 0 },
        { x: totalW, y: totalH },
        { x: 0, y: totalH },
        { x: 0, y: 0 },
      ],
    });
  }

  const modeName = role === 'cut' ? 'Corte' : role === 'score' ? 'Marcação' : 'Gravação';
  return {
    id,
    label: `Calibração ${modeName} (${cols}×${rows})`,
    widthMm: totalW,
    heightMm: totalH,
    nestedX: round3(x),
    nestedY: round3(y),
    sheetIndex,
    processTag: 'Matriz de Calibração',
    paths,
  };
}
