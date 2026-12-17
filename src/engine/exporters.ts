import { jsPDF } from 'jspdf';
import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  CutLayerConfig,
  GCodeLintIssue,
  GCodeProgram,
  GCodeSegment,
  JobOriginAnchor,
  MachineProfile,
  MaterialPreset,
  ParametricBoxSpec,
  PatternOverlayConfig,
  Point2D,
  SheetConfig,
  StartFromMode,
} from '../types/cad';

function getGlobalBounds(panels: CadPanel[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const panel of panels) {
    for (const path of panel.paths) {
      for (const pt of path.points) {
        const gx = panel.nestedX + pt.x;
        const gy = panel.nestedY + pt.y;
        if (gx < minX) minX = gx;
        if (gy < minY) minY = gy;
        if (gx > maxX) maxX = gx;
        if (gy > maxY) maxY = gy;
      }
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  return { minX, minY, maxX, maxY };
}

/**
 * 1:1 Millimeter SVG compatible with LightBurn, RDWorks, and LaserGRBL
 */
export function exportToSvg(panels: CadPanel[], layers: CutLayerConfig[]): string {
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  const b = getGlobalBounds(panels);
  const pad = 5;
  const w = Number((b.maxX - b.minX + pad * 2).toFixed(2));
  const h = Number((b.maxY - b.minY + pad * 2).toFixed(2));

  const layerColorMap: Record<string, string> = {
    cut: '#FF0000',
    engrave: '#0000FF',
    score: '#00AA00',
  };

  const groups: string[] = [];
  for (const panel of panels) {
    const pathEls: string[] = [];
    for (const path of panel.paths) {
      const l = layerMap.get(path.layerId);
      if (l && !l.enabled) continue;
      if (path.points.length < 2) continue;

      const d =
        path.points
          .map((pt, idx) => {
            const x = (panel.nestedX + pt.x - b.minX + pad).toFixed(3);
            const y = (panel.nestedY + pt.y - b.minY + pad).toFixed(3);
            return `${idx === 0 ? 'M' : 'L'}${x} ${y}`;
          })
          .join(' ') + (path.closed ? ' Z' : '');

      const stroke = layerColorMap[path.role] || '#FF0000';
      pathEls.push(
        `    <path id="${path.id}" d="${d}" fill="none" stroke="${stroke}" stroke-width="0.1" data-role="${path.role}" />`
      );
    }
    groups.push(`  <g id="${panel.id}" data-label="${panel.label}">\n${pathEls.join('\n')}\n  </g>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Gerado por Cut And Grave — Escala real 1:1 mm (Vermelho=Corte, Azul=Gravação, Verde=Marcação) -->
<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">
${groups.join('\n')}
</svg>`;
}

/**
 * DXF R12 / LWPOLYLINE exporter in millimeters ($INSUNITS = 4)
 */
export function exportToDxf(panels: CadPanel[], layers: CutLayerConfig[]): string {
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  const b = getGlobalBounds(panels);
  const out: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1015',
    '9', '$INSUNITS', '70', '4', // 4 = Millimeters
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', '3',
    '0', 'LAYER', '2', 'CUT', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'ENGRAVE', '70', '0', '62', '5', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'SCORE', '70', '0', '62', '3', '6', 'CONTINUOUS',
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
  ];

  for (const panel of panels) {
    for (const path of panel.paths) {
      const l = layerMap.get(path.layerId);
      if (l && !l.enabled) continue;
      if (path.points.length < 2) continue;

      const dxfLayer = path.role === 'engrave' ? 'ENGRAVE' : path.role === 'score' ? 'SCORE' : 'CUT';
      out.push(
        '0', 'LWPOLYLINE',
        '8', dxfLayer,
        '90', String(path.points.length),
        '70', path.closed ? '1' : '0'
      );
      for (const pt of path.points) {
        const x = (panel.nestedX + pt.x - b.minX).toFixed(3);
        // Flip Y for standard CAD positive-Y-up DXF coordinates
        const y = (b.maxY - (panel.nestedY + pt.y)).toFixed(3);
        out.push('10', x, '20', y);
      }
    }
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

/**
 * Vector PDF 1:1 mm using jsPDF — supports multi-sheet documents (1 page per sheet)
 */
export function exportToVectorPdfBlob(
  panels: CadPanel[],
  layers: CutLayerConfig[],
  projectName: string,
  sheetConfig?: SheetConfig
): Blob {
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  const sheetIndices = Array.from(
    new Set(panels.map((p) => p.sheetIndex ?? 0))
  ).sort((a, b) => a - b);
  if (sheetIndices.length === 0) sheetIndices.push(0);

  const firstSheetPanels = panels.filter((p) => (p.sheetIndex ?? 0) === sheetIndices[0]);
  const b0 = getGlobalBounds(firstSheetPanels);
  const pad = 10;
  const pageW = sheetConfig ? sheetConfig.widthMm : Math.max(60, Math.ceil(b0.maxX - b0.minX + pad * 2));
  const pageH = sheetConfig ? sheetConfig.heightMm : Math.max(60, Math.ceil(b0.maxY - b0.minY + pad * 2));

  const pdf = new jsPDF({
    orientation: pageW >= pageH ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageW, pageH],
  });

  pdf.setProperties({
    title: `${projectName} — Cut And Grave (1:1 mm)`,
    creator: 'Cut And Grave',
  });

  sheetIndices.forEach((sIdx, pageIdx) => {
    if (pageIdx > 0) {
      pdf.addPage([pageW, pageH], pageW >= pageH ? 'landscape' : 'portrait');
    }
    const sheetPanels = panels.filter((p) => (p.sheetIndex ?? 0) === sIdx);
    const b = getGlobalBounds(sheetPanels);
    const ox = sheetConfig ? 0 : -b.minX + pad;
    const oy = sheetConfig ? 0 : -b.minY + pad;

    pdf.setLineWidth(0.1);

    for (const panel of sheetPanels) {
      for (const path of panel.paths) {
        const l = layerMap.get(path.layerId);
        if (l && !l.enabled) continue;
        if (path.points.length < 2) continue;

        if (path.role === 'cut') pdf.setDrawColor(239, 68, 68);
        else if (path.role === 'engrave') pdf.setDrawColor(59, 130, 246);
        else pdf.setDrawColor(16, 185, 129);

        for (let i = 1; i < path.points.length; i++) {
          const p0 = path.points[i - 1];
          const p1 = path.points[i];
          pdf.line(
            panel.nestedX + p0.x + ox,
            panel.nestedY + p0.y + oy,
            panel.nestedX + p1.x + ox,
            panel.nestedY + p1.y + oy
          );
        }
      }
    }
  });

  return pdf.output('blob');
}

/**
 * Multi-Post-Processor G-Code Generator + UGS-style Linter
 * Incorporates: OpenPostPro dialects, OpenCAMStudio Hole Nesting (inner before outer),
 * GRBL v1.1+ ($32=1 / M4 dynamic power / $30 S-max), ioSender Air Assist & Frame macros,
 * and TwoTrees TTC 450 Pro motorized Z-step per pass!
 */
export function generateGCodeProgram(
  panels: CadPanel[],
  layers: CutLayerConfig[],
  machine: MachineProfile,
  options?: {
    startFrom?: StartFromMode;
    jobOrigin?: JobOriginAnchor;
    includeFrameMacro?: boolean;
  }
): GCodeProgram {
  const startFrom = options?.startFrom ?? 'absolute';
  const jobOrigin = options?.jobOrigin ?? 'bottom-left';
  const includeFrame = options?.includeFrameMacro ?? false;

  const b = getGlobalBounds(panels);

  // Origin offset for Current Position / User Origin with 9-point anchor (LightBurn style)
  let originOffsetX = 0;
  let originOffsetY = 0;
  if (startFrom !== 'absolute') {
    const bw = b.maxX - b.minX;
    const bh = b.maxY - b.minY;
    const col = jobOrigin.includes('left') ? 0 : jobOrigin.includes('right') ? 1 : 0.5;
    const row = jobOrigin.includes('bottom') ? 0 : jobOrigin.includes('top') ? 1 : 0.5;
    originOffsetX = b.minX + bw * col;
    originOffsetY = b.minY + bh * (1 - row);
  }

  const mapPoint = (panel: CadPanel, pt: Point2D): Point2D => {
    const gx = panel.nestedX + pt.x;
    // Machine bed Y=0 is bottom-left in GRBL; convert screen Y down to machine Y up
    const gy = machine.bedHeightMm - (panel.nestedY + pt.y);
    if (startFrom === 'absolute') {
      return { x: Number(gx.toFixed(3)), y: Number(gy.toFixed(3)) };
    }
    const baseY = machine.bedHeightMm - originOffsetY;
    return {
      x: Number((gx - originOffsetX).toFixed(3)),
      y: Number((gy - baseY).toFixed(3)),
    };
  };

  const lines: string[] = [];
  const segments: GCodeSegment[] = [];
  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let cutLengthMm = 0;
  let rapidLengthMm = 0;
  let estimatedSeconds = 0;

  const rapidMmSec = Math.max(10, machine.rapidSpeedMmMin / 60);
  const isMarlin = machine.postProcessor === 'marlin';
  const isCncSpindle = machine.equipmentType === 'cnc-spindle' || !machine.laserMode;
  const laserOnCmd = isMarlin ? 'M106' : isCncSpindle ? 'M3' : 'M4'; // M4 = GRBL Dynamic Laser Power; M3 = CNC Spindle
  const laserOffCmd = isMarlin ? 'M107' : 'M5';

  lines.push(`; ========================================================`);
  lines.push(`; Cut And Grave — Pós-Processador: ${machine.postProcessor.toUpperCase()}`);
  lines.push(`; Máquina: ${machine.name} (${machine.bedWidthMm}x${machine.bedHeightMm} mm)`);
  lines.push(`; Módulo: ${machine.moduleName} | Potência: ${machine.laserPowerWatts}W | S-Max: ${machine.sMax}`);
  lines.push(`; Origem: ${startFrom.toUpperCase()} | Âncora: ${jobOrigin.toUpperCase()} | Dimensão: ${(b.maxX - b.minX).toFixed(1)}x${(b.maxY - b.minY).toFixed(1)} mm`);
  lines.push(`; ORDEM CAM SEGURA: 1º Gravação -> 2º Marcação/Risco -> 3º Corte (Furos internos -> Contorno externo)`);
  lines.push(`; ========================================================`);
  lines.push('G21 ; Unidades em milímetros');
  lines.push('G90 ; Coordenadas absolutas');
  if (startFrom === 'current-position' && !isMarlin) {
    lines.push(`G92 X0 Y0 ; Define a posição atual do cabeçote como âncora (${jobOrigin})`);
  }
  lines.push(`${laserOffCmd} ; ${isCncSpindle ? 'Spindle' : 'Laser'} desligado (segurança)`);
  if (!isMarlin) {
    lines.push(
      isCncSpindle
        ? `; Modo CNC Spindle ativo: verifique $32=0 e $30=${machine.sMax}`
        : `; Certifique-se de que $32=1 (Modo Laser) e $30=${machine.sMax}`
    );
  }

  // Optional Frame Macro (LightBurn / ioSender bounding box dry-run)
  if (includeFrame) {
    const fx0 = startFrom === 'absolute' ? b.minX : b.minX - originOffsetX;
    const fx1 = startFrom === 'absolute' ? b.maxX : b.maxX - originOffsetX;
    const fy0 =
      startFrom === 'absolute'
        ? machine.bedHeightMm - b.maxY
        : machine.bedHeightMm - b.maxY - (machine.bedHeightMm - originOffsetY);
    const fy1 =
      startFrom === 'absolute'
        ? machine.bedHeightMm - b.minY
        : machine.bedHeightMm - b.minY - (machine.bedHeightMm - originOffsetY);
    const frameS = Math.round((machine.frameMacroPowerPct / 100) * machine.sMax);
    lines.push('; --- MACRO DE ENQUADRAMENTO (FRAME) ---');
    lines.push(`G0 X${fx0.toFixed(2)} Y${fy0.toFixed(2)}`);
    if (frameS > 0 && !isMarlin) lines.push(`M3 S${frameS}`);
    lines.push(`G1 X${fx1.toFixed(2)} Y${fy0.toFixed(2)} F${machine.rapidSpeedMmMin}`);
    lines.push(`G1 X${fx1.toFixed(2)} Y${fy1.toFixed(2)}`);
    lines.push(`G1 X${fx0.toFixed(2)} Y${fy1.toFixed(2)}`);
    lines.push(`G1 X${fx0.toFixed(2)} Y${fy0.toFixed(2)}`);
    lines.push(laserOffCmd);
  }

  // Strict CAM safety invariant: ALWAYS Engrave -> Score -> Cut (never cut piece loose before engraving!)
  const ROLE_PRIORITY: Record<'engrave' | 'score' | 'cut', number> = {
    engrave: 1,
    score: 2,
    cut: 3,
  };
  const orderedLayers = [...layers]
    .filter((l) => l.enabled)
    .sort((a, bL) => {
      const pDiff = ROLE_PRIORITY[a.role] - ROLE_PRIORITY[bL.role];
      return pDiff !== 0 ? pDiff : a.order - bL.order;
    });

  for (const layer of orderedLayers) {
    // Collect all paths on this layer, sorting Inner Holes BEFORE Outer Perimeters (OpenCAMStudio Hole Nesting)
    type JobItem = {
      panel: CadPanel;
      points: Point2D[];
      isHole: boolean;
      role: 'cut' | 'engrave' | 'score';
      powerPct: number;
      speedMmMin: number;
      passes: number;
    };
    const items: JobItem[] = [];
    for (const panel of panels) {
      if (panel.hidden) continue;
      for (const p of panel.paths) {
        if (p.ignored) continue;
        if (p.layerId === layer.id && p.points.length >= 2) {
          items.push({
            panel,
            points: p.points.map((pt) => mapPoint(panel, pt)),
            isHole: Boolean(p.isHole),
            role: p.role,
            powerPct: p.powerPctOverride ?? layer.powerPct,
            speedMmMin: p.speedMmMinOverride ?? layer.speedMmMin,
            passes: p.passesOverride ?? layer.passes,
          });
        }
      }
    }
    if (items.length === 0) continue;

    // Split holes vs perimeters and order each group by Nearest-Neighbor
    const holes = items.filter((it) => it.isHole);
    const outers = items.filter((it) => !it.isHole);

    const sortNearest = (list: JobItem[]): JobItem[] => {
      const rem = [...list];
      const sorted: JobItem[] = [];
      let rx = curX;
      let ry = curY;
      while (rem.length > 0) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < rem.length; i++) {
          const p0 = rem[i].points[0];
          const d = Math.hypot(p0.x - rx, p0.y - ry);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const picked = rem.splice(bestIdx, 1)[0];
        sorted.push(picked);
        const lastP = picked.points[picked.points.length - 1];
        rx = lastP.x;
        ry = lastP.y;
      }
      return sorted;
    };

    const orderedItems = [...sortNearest(holes), ...sortNearest(outers)];
    const maxLayerPasses = Math.max(1, layer.passes, ...orderedItems.map((it) => it.passes));

    lines.push('');
    lines.push(`; --- CAMADA: ${layer.name} (${layer.speedMmMin} mm/min · ${layer.powerPct}% · ${layer.passes}x) ---`);
    if (layer.airAssist && machine.airAssist && !isMarlin) {
      lines.push('M8 ; Ligar Air Assist');
    }

    for (let pass = 0; pass < maxLayerPasses; pass++) {
      const targetZ = Number((pass * layer.zStepMm).toFixed(3));
      if (pass > 0 && Math.abs(layer.zStepMm) > 0.001 && machine.zTravelMm > 0) {
        lines.push(`G0 Z${targetZ} ; Z-Step passe ${pass + 1} (${layer.zStepMm} mm)`);
        curZ = targetZ;
      }

      for (const item of orderedItems) {
        if (pass >= Math.max(1, item.passes)) continue;
        const itemSValue = Math.round((item.powerPct / 100) * machine.sMax);
        const itemFeedMmSec = Math.max(1, item.speedMmMin / 60);

        const p0 = item.points[0];
        const rDist = Math.hypot(p0.x - curX, p0.y - curY);
        if (rDist > 0.01) {
          const lineIdx = lines.length;
          lines.push(`G0 X${p0.x.toFixed(3)} Y${p0.y.toFixed(3)}`);
          segments.push({
            lineIndex: lineIdx,
            type: 'rapid',
            from: { x: curX, y: curY },
            to: { x: p0.x, y: p0.y },
            z: curZ,
            powerPct: 0,
            feedMmMin: machine.rapidSpeedMmMin,
            layerId: layer.id,
          });
          rapidLengthMm += rDist;
          estimatedSeconds += rDist / rapidMmSec;
          curX = p0.x;
          curY = p0.y;
        }

        lines.push(
          isMarlin ? `M106 S${Math.round((item.powerPct / 100) * 255)}` : `${laserOnCmd} S${itemSValue}`
        );

        for (let k = 1; k < item.points.length; k++) {
          const pk = item.points[k];
          const segDist = Math.hypot(pk.x - curX, pk.y - curY);
          const lineIdx = lines.length;
          const feedToken = k === 1 ? ` F${Math.round(item.speedMmMin)}` : '';
          lines.push(`G1 X${pk.x.toFixed(3)} Y${pk.y.toFixed(3)}${feedToken}`);
          segments.push({
            lineIndex: lineIdx,
            type: item.role,
            from: { x: curX, y: curY },
            to: { x: pk.x, y: pk.y },
            z: curZ,
            powerPct: item.powerPct,
            feedMmMin: item.speedMmMin,
            layerId: layer.id,
          });
          cutLengthMm += segDist;
          estimatedSeconds += segDist / itemFeedMmSec;
          curX = pk.x;
          curY = pk.y;
        }

        lines.push(laserOffCmd);
      }
    }

    if (curZ !== 0 && machine.zTravelMm > 0) {
      lines.push('G0 Z0 ; Retornar eixo Z ao foco inicial');
      curZ = 0;
    }
    if (layer.airAssist && machine.airAssist && !isMarlin) {
      lines.push('M9 ; Desligar Air Assist');
    }
  }

  lines.push('');
  lines.push('; --- FINALIZAÇÃO SEGURA ---');
  lines.push(laserOffCmd);
  lines.push(
    startFrom === 'current-position'
      ? `G0 X0 Y0 ; Retornar ao ponto de referência (${jobOrigin})`
      : 'G0 X0 Y0 ; Retornar à origem'
  );
  if (startFrom === 'current-position' && !isMarlin) {
    lines.push('G92.1 ; Restaurar coordenadas originais da máquina');
  }

  // UGS-inspired Pre-Flight G-Code Linter
  const lintIssues = lintGCodeLines(lines, machine, startFrom);

  return {
    lines,
    segments,
    boundsMm: b,
    cutLengthMm: Number(cutLengthMm.toFixed(1)),
    rapidLengthMm: Number(rapidLengthMm.toFixed(1)),
    estimatedSeconds: Math.max(1, Math.round(estimatedSeconds)),
    lintIssues,
  };
}

export function lintGCodeLines(
  lines: string[],
  machine: MachineProfile,
  startFrom: StartFromMode = 'absolute'
): GCodeLintIssue[] {
  const issues: GCodeLintIssue[] = [];
  let hasG21 = false;
  let hasG90 = false;
  let hasFinalM5 = false;
  let outOfBoundsReported = false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  lines.forEach((raw, idx) => {
    const line = raw.split(';')[0].trim().toUpperCase();
    if (!line) return;
    if (line.includes('G21')) hasG21 = true;
    if (line.includes('G90')) hasG90 = true;
    if (line.includes('M5') || line.includes('M107')) hasFinalM5 = true;

    const sMatch = line.match(/S(\d+(?:\.\d+)?)/);
    if (sMatch && machine.postProcessor !== 'marlin') {
      const sVal = parseFloat(sMatch[1]);
      if (sVal > machine.sMax) {
        issues.push({
          lineNumber: idx + 1,
          severity: 'critical',
          code: 'S_EXCEEDS_MAX',
          message: `Valor S${sVal} excede $30=${machine.sMax} configurado na máquina.`,
        });
      }
    }

    const xMatch = line.match(/X(-?\d+(?:\.\d+)?)/);
    const yMatch = line.match(/Y(-?\d+(?:\.\d+)?)/);
    if (xMatch || yMatch) {
      const xv = xMatch ? parseFloat(xMatch[1]) : 0;
      const yv = yMatch ? parseFloat(yMatch[1]) : 0;
      if (xv < minX) minX = xv;
      if (xv > maxX) maxX = xv;
      if (yv < minY) minY = yv;
      if (yv > maxY) maxY = yv;

      if (
        startFrom === 'absolute' &&
        !outOfBoundsReported &&
        (xv < -0.5 || yv < -0.5 || xv > machine.bedWidthMm + 0.5 || yv > machine.bedHeightMm + 0.5)
      ) {
        outOfBoundsReported = true;
        issues.push({
          lineNumber: idx + 1,
          severity: 'critical',
          code: 'SOFT_LIMIT_BREACH',
          message: `Movimento (X=${xv.toFixed(1)}, Y=${yv.toFixed(1)}) ultrapassa a área útil ${machine.bedWidthMm}×${machine.bedHeightMm} mm (risco de Alarm 2).`,
        });
      }
    }
  });

  if (
    startFrom !== 'absolute' &&
    Number.isFinite(minX) &&
    (maxX - minX > machine.bedWidthMm + 0.5 || maxY - minY > machine.bedHeightMm + 0.5)
  ) {
    issues.push({
      lineNumber: 1,
      severity: 'critical',
      code: 'SOFT_LIMIT_BREACH',
      message: `Dimensão total do desenho (${(maxX - minX).toFixed(1)}×${(maxY - minY).toFixed(1)} mm) ultrapassa a área útil da máquina (${machine.bedWidthMm}×${machine.bedHeightMm} mm).`,
    });
  }

  if (!hasG21) {
    issues.push({
      lineNumber: 1,
      severity: 'warning',
      code: 'MISSING_G21',
      message: 'Ausência de G21 (milímetros) no cabeçalho.',
    });
  }
  if (!hasG90) {
    issues.push({
      lineNumber: 1,
      severity: 'warning',
      code: 'MISSING_G90',
      message: 'Ausência de G90 (coordenadas absolutas).',
    });
  }
  if (!hasFinalM5) {
    issues.push({
      lineNumber: lines.length,
      severity: 'critical',
      code: 'MISSING_M5',
      message: 'Comando de desligamento seguro do laser (M5) não encontrado.',
    });
  }

  return issues;
}

export function buildEditableProjectJson(payload: {
  name: string;
  material: MaterialPreset;
  machine: MachineProfile;
  layers: CutLayerConfig[];
  boxSpec?: ParametricBoxSpec;
  sheetConfig?: SheetConfig;
  patternConfig?: PatternOverlayConfig;
  textElements?: CadTextElement[];
  artworkElements?: CadArtworkElement[];
  panels: CadPanel[];
}): string {
  return JSON.stringify(
    {
      format: 'cut-and-grave-project',
      version: 2,
      exportedAt: new Date().toISOString(),
      ...payload,
    },
    null,
    2
  );
}

export function downloadTextFile(content: string, filename: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  downloadBlob(blob, filename);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
