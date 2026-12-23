import { Point2D, RotaryAxisConfig } from '../types/cad';

export const DEFAULT_ROTARY_CONFIG: RotaryAxisConfig = {
  enabled: false,
  mode: 'roller',
  objectDiameterMm: 75,
  rollerDiameterMm: 16,
  stepsPerRotationMm: Number((Math.PI * 16).toFixed(2)), // 50.27 mm/volta (padrão LightBurn p/ rolete Ø16mm)
  axis: 'Y',
  splitWidthMm: 0,
  invertDirection: false,
};

export interface RotaryMetrics {
  circumferenceMm: number;
  effectiveMmPerDeg: number;
  stepsPerMm: number;
  yScaleFactor: number;
  recommendedStep101: number;
}

/**
 * Computes exact rotary circumference, angular scale, and GRBL $101 calibration hint.
 */
export function computeRotaryMetrics(config: RotaryAxisConfig): RotaryMetrics {
  const objDia = Math.max(5, Number.isFinite(config.objectDiameterMm) ? config.objectDiameterMm : 75);
  const rollerDia = Math.max(4, Number.isFinite(config.rollerDiameterMm) ? config.rollerDiameterMm : 16);
  const stepsPerRot = Math.max(1, Number.isFinite(config.stepsPerRotationMm) ? config.stepsPerRotationMm : 50.27);

  const circumferenceMm = Number((Math.PI * objDia).toFixed(3));
  const effectiveMmPerDeg = Number((circumferenceMm / 360).toFixed(5));
  const stepsPerMm = Number((stepsPerRot / circumferenceMm).toFixed(3));

  const yScaleFactor =
    config.mode === 'roller'
      ? Number((stepsPerRot / (Math.PI * rollerDia)).toFixed(4))
      : Number((stepsPerRot / circumferenceMm).toFixed(4));

  const recommendedStep101 =
    config.mode === 'roller'
      ? Number((stepsPerRot / (Math.PI * rollerDia)).toFixed(3))
      : Number((stepsPerRot / 360).toFixed(3));

  return {
    circumferenceMm,
    effectiveMmPerDeg,
    stepsPerMm,
    yScaleFactor,
    recommendedStep101,
  };
}

/**
 * Transforms a 2D bed coordinate into rotary coordinates (`Y` scaled or `A` degrees).
 */
export function transformPointForRotary(
  pt: Point2D,
  config: RotaryAxisConfig,
  originY = 0
): { x: number; y: number; aDeg?: number } {
  if (!config.enabled) return { x: pt.x, y: pt.y };
  const metrics = computeRotaryMetrics(config);
  const dir = config.invertDirection ? -1 : 1;
  const relY = (pt.y - originY) * dir;

  if (config.axis === 'A') {
    const aDeg = Number(((relY / metrics.circumferenceMm) * 360).toFixed(3));
    return { x: Number(pt.x.toFixed(3)), y: Number(originY.toFixed(3)), aDeg };
  }

  return {
    x: Number(pt.x.toFixed(3)),
    y: Number((originY + relY * metrics.yScaleFactor).toFixed(3)),
  };
}

/**
 * Builds a single-revolution rotary calibration macro to verify circumference & alignment.
 */
export function buildRotaryTestMacro(config: RotaryAxisConfig): string[] {
  const m = computeRotaryMetrics(config);
  const dir = config.invertDirection ? '-' : '';
  const inv = config.invertDirection ? '' : '-';
  const lines = [
    '; === TESTE DE CALIBRAÇÃO ROTATIVA (Cut And Grave) ===',
    `; Modo: ${config.mode === 'roller' ? 'Roletes (Roller)' : 'Mandril (Chuck)'} | Ø Peça: ${config.objectDiameterMm} mm`,
    `; Circunferência: ${m.circumferenceMm.toFixed(2)} mm | $101 sugerido: ${m.recommendedStep101}`,
    'G21',
    'G91',
  ];
  if (config.axis === 'A') {
    lines.push(`G0 A${dir}360 F1800 ; 1 volta completa no eixo A`);
    lines.push(`G0 A${inv}360 F1800 ; Retorno à posição zero`);
  } else {
    lines.push(`G0 Y${dir}${m.circumferenceMm.toFixed(3)} F1800 ; Avançar 1 volta completa`);
    lines.push(`G0 Y${inv}${m.circumferenceMm.toFixed(3)} F1800 ; Retorno ao zero`);
  }
  lines.push('G90');
  return lines;
}
