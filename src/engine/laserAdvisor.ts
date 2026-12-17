import {
  CutLayerConfig,
  EquipmentType,
  LaserPresetMode,
  MachineProfile,
  MaterialPreset,
} from '../types/cad';

export interface LaserJobContext {
  hasPhotoScanline?: boolean;
  hasIntricatePattern?: boolean;
  hasVectorArtwork?: boolean;
  hasSmallText?: boolean;
}

export interface LayerParamSuggestion {
  speedMmMin: number;
  powerPct: number;
  passes: number;
  zStepMm: number;
  airAssist: boolean;
}

export interface LaserRecommendation {
  mode: LaserPresetMode;
  title: string;
  shortLabel: string;
  badge: string;
  summary: string;
  lifespanNote: string;
  warning?: string;
  cut: LayerParamSuggestion;
  engrave: LayerParamSuggestion;
  score: LayerParamSuggestion;
}

export const LASER_PRESET_MODE_META: Record<
  LaserPresetMode,
  { label: string; shortLabel: string; description: string }
> = {
  'best-for-job': {
    label: 'Melhor p/ esta Opção',
    shortLabel: 'Ideal p/ Projeto',
    description: 'Equilíbrio automático de nitidez, baixa carbonização e acabamento conforme foto/padrão/corte ativo.',
  },
  longevity: {
    label: 'Conservar Vida Útil',
    shortLabel: 'Vida Útil',
    description: 'Limita o laser a ≤ 75–80% de potência com Air Assist ativo, multiplicando a vida útil do diodo/tubo.',
  },
  speed: {
    label: 'Máxima Velocidade',
    shortLabel: 'Velocidade',
    description: 'Prioriza o menor tempo de produção com potência alta e mínimo número de passadas seguras.',
  },
  manual: {
    label: 'Configuração Manual',
    shortLabel: 'Manual',
    description: 'Controle total sobre velocidade, potência, passadas e Z-Step sem sobrescrita automática.',
  },
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function roundStep(val: number, step: number): number {
  return Math.max(step, Math.round(val / step) * step);
}

function inferEquipmentType(machine: MachineProfile): EquipmentType {
  if (machine.equipmentType) return machine.equipmentType;
  if (!machine.laserMode) return 'cnc-spindle';
  if (machine.name.toLowerCase().includes('co2') || machine.moduleName.toLowerCase().includes('co2')) {
    return 'co2';
  }
  return 'diode';
}

/**
 * Computes physically grounded Laser / CNC speed, power, passes, and Z-step recommendations
 * calibrated from a 20W optical diode baseline across 5W–100W diodes, CO2 tubes, and CNC spindles.
 */
export function computeLaserRecommendation(params: {
  machine: MachineProfile;
  material: MaterialPreset;
  mode: LaserPresetMode;
  context?: LaserJobContext;
}): LaserRecommendation {
  const { machine, material, mode, context = {} } = params;
  const eqType = inferEquipmentType(machine);
  const watts = Math.max(2.5, machine.laserPowerWatts || 20);
  const hasZ = machine.zTravelMm > 0;
  const maxSafeSpeed = Math.max(1200, Math.min(12000, machine.rapidSpeedMmMin));

  // CNC Spindle mode: feed rate and RPM % instead of optical laser burn
  if (eqType === 'cnc-spindle') {
    const baseFeed = material.category === 'acrylic' ? 650 : material.category === 'mdf' ? 900 : 800;
    const depthPerPass = material.thicknessMm <= 3 ? 1.5 : 2.0;
    const basePasses = Math.max(1, Math.ceil(material.thicknessMm / depthPerPass));

    const modeFactor =
      mode === 'speed' ? 1.25 : mode === 'longevity' ? 0.78 : 1.0;
    const rpmPct =
      mode === 'speed' ? 92 : mode === 'longevity' ? 70 : 82;
    const passes =
      mode === 'longevity' ? basePasses + 1 : basePasses;
    const zStep = Number((-(material.thicknessMm / passes)).toFixed(2));

    return {
      mode,
      title: LASER_PRESET_MODE_META[mode].label,
      shortLabel: LASER_PRESET_MODE_META[mode].shortLabel,
      badge: `CNC Spindle ${watts}W`,
      summary:
        mode === 'longevity'
          ? `Avanço suave (${roundStep(baseFeed * modeFactor, 25)} mm/min) e ${passes} passadas leves para poupar a fresa e rolamentos.`
          : mode === 'speed'
            ? `Avanço produtivo (${roundStep(baseFeed * modeFactor, 25)} mm/min) em ${passes} passadas para usinagem rápida.`
            : `Usinagem balanceada para ${material.name} com Z-Step de ${zStep} mm/passe (gravação sempre antes do corte).`,
      lifespanNote: 'Preserva o fio da fresa e evita vibração/quebra no spindle.',
      cut: {
        speedMmMin: roundStep(clamp(baseFeed * modeFactor, 250, 2200), 25),
        powerPct: rpmPct,
        passes,
        zStepMm: hasZ ? zStep : 0,
        airAssist: false,
      },
      engrave: {
        speedMmMin: roundStep(clamp(baseFeed * 1.15 * modeFactor, 300, 2400), 25),
        powerPct: Math.max(55, rpmPct - 10),
        passes: 1,
        zStepMm: 0,
        airAssist: false,
      },
      score: {
        speedMmMin: roundStep(clamp(baseFeed * 1.1 * modeFactor, 300, 2200), 25),
        powerPct: Math.max(55, rpmPct - 8),
        passes: 1,
        zStepMm: 0,
        airAssist: false,
      },
    };
  }

  // Optical power scaling relative to 20W diode baseline
  // CO2 10600nm is significantly more efficient on wood/MDF/acrylic per nominal watt than blue diode
  const effectiveWatts = eqType === 'co2' ? watts * 1.45 : watts;
  const powerScale = clamp(effectiveWatts / 20, 0.22, 4.5);

  let warning: string | undefined;
  if (eqType === 'diode' && watts <= 7 && material.thicknessMm >= 5) {
    warning = `Laser de ${watts}W em ${material.name}: requer múltiplas passadas lentas e Air Assist obrigatório.`;
  } else if (eqType === 'diode' && material.category === 'acrylic' && material.opacity && material.opacity < 0.7) {
    warning = 'Diodo azul (450 nm) tem menor absorção em acrílicos translúcidos/claros; faça teste em retalho.';
  }

  // Baseline calibrated for 20W diode
  const baseCutSpeed = material.cutSpeedMmMin * Math.pow(powerScale, 0.85);
  const baseCutPasses =
    powerScale < 0.55
      ? Math.max(2, Math.ceil(material.cutPasses / Math.max(0.32, powerScale * 0.9)))
      : powerScale < 0.85
        ? Math.max(material.cutPasses, material.thicknessMm >= 4 ? material.cutPasses + 1 : material.cutPasses)
        : powerScale >= 1.75
          ? 1
          : material.cutPasses;

  const baseEngraveSpeed = material.engraveSpeedMmMin * Math.pow(powerScale, 0.45);
  const baseEngravePower =
    eqType === 'co2'
      ? clamp(material.engravePowerPct * 0.75, 14, 45)
      : clamp(material.engravePowerPct / Math.pow(powerScale, 0.35), 15, 70);

  // Fine-tune per selected optimization mode
  let cutSpeed = baseCutSpeed;
  let cutPower = material.cutPowerPct;
  let cutPasses = baseCutPasses;
  let engraveSpeed = baseEngraveSpeed;
  let engravePower = baseEngravePower;
  let scoreSpeed = baseCutSpeed * 3.0;
  let scorePower = Math.max(18, Math.round(baseEngravePower * 0.95));
  let airAssistCut = machine.airAssist;
  let airAssistEngrave = false;

  if (mode === 'speed') {
    cutPower = eqType === 'co2' ? 88 : 98;
    cutSpeed = baseCutSpeed * 1.22;
    cutPasses = Math.max(1, cutPasses > 2 ? cutPasses - 1 : cutPasses);
    engraveSpeed = baseEngraveSpeed * 1.3;
    engravePower = clamp(baseEngravePower * 1.2, 20, eqType === 'co2' ? 60 : 85);
    scoreSpeed = baseCutSpeed * 3.8;
    scorePower = clamp(scorePower * 1.15, 20, 70);
  } else if (mode === 'longevity') {
    // Hard ceiling on optical power (<= 75% diode / <= 68% CO2 tube) drastically extends tube/diode lifetime!
    cutPower = eqType === 'co2' ? 65 : 75;
    // Compensate gentler power with slower feed or an extra clean pass
    if (material.thicknessMm >= 4.5 || watts <= 10) {
      cutPasses = baseCutPasses + 1;
      cutSpeed = baseCutSpeed * 1.05;
    } else {
      cutSpeed = baseCutSpeed * 0.78;
    }
    engravePower = clamp(baseEngravePower * 0.85, 14, 55);
    engraveSpeed = baseEngraveSpeed * 0.88;
    scorePower = clamp(scorePower * 0.8, 15, 45);
    scoreSpeed = baseCutSpeed * 2.6;
    airAssistCut = true;
  } else {
    // 'best-for-job' (and reference for 'manual')
    cutPower = eqType === 'co2' ? 78 : clamp(material.cutPowerPct - 5, 75, 92);
    cutSpeed = baseCutSpeed * 0.95;

    if (context.hasPhotoScanline) {
      // Crisp grayscale dithering needs controlled speed & moderate power so dots don't blur/char
      engraveSpeed = baseEngraveSpeed * 0.82;
      engravePower = clamp(baseEngravePower * 0.88, 15, 58);
      airAssistEngrave = false; // No strong air blast during photo engraving keeps rich dark tone
    } else if (context.hasIntricatePattern || context.hasSmallText) {
      // Delicate patterns/bridges benefit from slightly gentler cut speed & clean Air Assist
      cutSpeed = baseCutSpeed * 0.9;
      cutPower = eqType === 'co2' ? 75 : clamp(cutPower - 3, 72, 88);
      engraveSpeed = baseEngraveSpeed * 0.9;
    }
  }

  const finalCutSpeed = roundStep(clamp(cutSpeed, 80, maxSafeSpeed * 0.65), 10);
  const finalEngraveSpeed = roundStep(clamp(engraveSpeed, 400, maxSafeSpeed), 50);
  const finalScoreSpeed = roundStep(clamp(scoreSpeed, 300, maxSafeSpeed * 0.85), 50);
  const finalZStep =
    hasZ && cutPasses > 1
      ? Number((-Math.min(2.0, material.thicknessMm / cutPasses)).toFixed(2))
      : 0;

  let summary = '';
  if (mode === 'longevity') {
    summary = `Potência limitada a ${Math.round(cutPower)}% (${eqType === 'co2' ? 'preserva o tubo CO2' : 'dobra a vida útil do diodo ' + watts + 'W'}) com corte limpo em ${cutPasses}x.`;
  } else if (mode === 'speed') {
    summary = `Máxima produtividade para ${watts}W em ${material.name}: corte a ${finalCutSpeed} mm/min (${Math.round(cutPower)}%) e gravação a ${finalEngraveSpeed} mm/min.`;
  } else if (mode === 'best-for-job') {
    if (context.hasPhotoScanline) {
      summary = `Calibrado para Foto/Gravura + Corte em ${material.name} (${watts}W): gravação nítida sem borramento antes do corte limpo.`;
    } else if (context.hasIntricatePattern) {
      summary = `Calibrado para Padrões Vazados em ${material.name} (${watts}W): bordas limpas sem queimar pontes finas.`;
    } else {
      summary = `Equilíbrio ideal para seu laser de ${watts}W em ${material.name}: acabamento limpo, baixo amarelamento e ótima durabilidade.`;
    }
  } else {
    summary = `Modo Manual ativo — ajuste cada camada livremente ou clique em uma sugestão para recalibrar para ${watts}W.`;
  }

  return {
    mode,
    title: LASER_PRESET_MODE_META[mode].label,
    shortLabel: LASER_PRESET_MODE_META[mode].shortLabel,
    badge: `${eqType === 'co2' ? 'CO2' : 'Laser'} ${watts}W`,
    summary,
    lifespanNote:
      mode === 'longevity'
        ? `Excelente conservação térmica: operando abaixo de ${eqType === 'co2' ? '70%' : '78%'} da potência nominal.`
        : mode === 'speed'
          ? 'Uso em potência alta: mantenha lente limpa e Air Assist ligado para evitar superaquecimento.'
          : 'Operação segura com folga térmica e qualidade de borda superior.',
    warning,
    cut: {
      speedMmMin: finalCutSpeed,
      powerPct: Math.round(clamp(cutPower, 15, 100)),
      passes: cutPasses,
      zStepMm: finalZStep,
      airAssist: airAssistCut,
    },
    engrave: {
      speedMmMin: finalEngraveSpeed,
      powerPct: Math.round(clamp(engravePower, 10, 95)),
      passes: 1,
      zStepMm: 0,
      airAssist: airAssistEngrave,
    },
    score: {
      speedMmMin: finalScoreSpeed,
      powerPct: Math.round(clamp(scorePower, 10, 85)),
      passes: 1,
      zStepMm: 0,
      airAssist: machine.airAssist,
    },
  };
}

/**
 * Applies a LaserRecommendation cleanly to CutLayerConfig[], guaranteeing strict
 * Engrave (1) -> Score (2) -> Cut (3) ordering.
 */
export function applyRecommendationToLayers(
  layers: CutLayerConfig[],
  rec: LaserRecommendation
): CutLayerConfig[] {
  return layers.map((layer) => {
    if (layer.role === 'engrave') {
      return {
        ...layer,
        order: 1,
        speedMmMin: rec.engrave.speedMmMin,
        powerPct: rec.engrave.powerPct,
        passes: rec.engrave.passes,
        zStepMm: rec.engrave.zStepMm,
        airAssist: rec.engrave.airAssist,
      };
    }
    if (layer.role === 'score') {
      return {
        ...layer,
        order: 2,
        speedMmMin: rec.score.speedMmMin,
        powerPct: rec.score.powerPct,
        passes: rec.score.passes,
        zStepMm: rec.score.zStepMm,
        airAssist: rec.score.airAssist,
      };
    }
    return {
      ...layer,
      order: 3,
      speedMmMin: rec.cut.speedMmMin,
      powerPct: rec.cut.powerPct,
      passes: rec.cut.passes,
      zStepMm: rec.cut.zStepMm,
      airAssist: rec.cut.airAssist,
    };
  });
}
