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
        if (path.closed && path.points.length >= 3) {
          const first = path.points[0];
          const last = path.points[path.points.length - 1];
          if (Math.hypot(first.x - last.x, first.y - last.y) > 0.002) {
            pdf.line(
              panel.nestedX + last.x + ox,
              panel.nestedY + last.y + oy,
              panel.nestedX + first.x + ox,
              panel.nestedY + first.y + oy
            );
          }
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
    sheetHeightMm?: number;
  }
): GCodeProgram {
  const startFrom = options?.startFrom ?? 'absolute';
  const jobOrigin = options?.jobOrigin ?? 'bottom-left';
  const includeFrame = options?.includeFrameMacro ?? false;
  // Home-Anchored Virtual Sheet: bottom-left corner of the cutting sheet (0, originSheetH)
  // coincides 1:1 with Machine Home (X=0, Y=0) in GRBL Cartesian space (+X right, +Y up)
  const originSheetH =
    options?.sheetHeightMm && options.sheetHeightMm > 0
      ? options.sheetHeightMm
      : machine.bedHeightMm;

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
    // Machine Home Y=0 is at the bottom-left of the virtual cutting sheet (screen Y = originSheetH)
    const gy = originSheetH - (panel.nestedY + pt.y);
    const cleanZero = (v: number) => (Math.abs(v) < 0.0005 ? 0 : Number(v.toFixed(3)));
    if (startFrom === 'absolute') {
      return { x: cleanZero(gx), y: cleanZero(gy) };
    }
    const baseY = originSheetH - originOffsetY;
    return {
      x: cleanZero(gx - originOffsetX),
      y: cleanZero(gy - baseY),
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
  let tabsInserted = 0;
  let overscanLines = 0;
  let rapidSavedMm = 0;

  const rapidMmSec = Math.max(10, machine.rapidSpeedMmMin / 60);
  const isMarlin = machine.postProcessor === 'marlin';
  const isCncSpindle = machine.equipmentType === 'cnc-spindle' || !machine.laserMode;
  const laserOnCmd = isMarlin ? 'M106' : isCncSpindle ? 'M3' : 'M4'; // M4 = GRBL Dynamic Laser Power; M3 = CNC Spindle
  const laserOffCmd = isMarlin ? 'M107' : 'M5';

  const clampBedX = (x: number): number => {
    if (startFrom !== 'absolute') return Number(x.toFixed(3));
    return Number(Math.max(0.1, Math.min(machine.bedWidthMm - 0.1, x)).toFixed(3));
  };

  // Splits a closed outer contour into sub-polylines separated by uncut holding tabs (bridges)
  const splitClosedPathWithHoldingTabs = (
    pts: Point2D[],
    tabsCount: number,
    tabWidthMm: number
  ): { subPaths: Point2D[][]; tabsCountUsed: number } => {
    if (pts.length < 3) return { subPaths: [pts], tabsCountUsed: 0 };
    const first = pts[0];
    const last = pts[pts.length - 1];
    const isClosedLoop = Math.hypot(first.x - last.x, first.y - last.y) < 0.6;
    if (!isClosedLoop) return { subPaths: [pts], tabsCountUsed: 0 };

    const safeCount = Math.max(2, Math.min(12, Math.round(tabsCount)));
    const safeWidth = Math.max(0.6, Math.min(6, tabWidthMm));

    // Build cumulative arc length table
    const cumLen: number[] = [0];
    let totalLen = 0;
    for (let i = 1; i < pts.length; i++) {
      totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      cumLen.push(totalLen);
    }

    // Do not insert tabs on tiny paths where bridges would destroy geometry
    if (totalLen < Math.max(24, safeCount * safeWidth * 3)) {
      return { subPaths: [pts], tabsCountUsed: 0 };
    }

    const sampleAt = (dist: number): Point2D => {
      const target = Math.max(0, Math.min(totalLen, dist));
      for (let i = 1; i < cumLen.length; i++) {
        if (cumLen[i] >= target) {
          const segLen = Math.max(1e-6, cumLen[i] - cumLen[i - 1]);
          const t = (target - cumLen[i - 1]) / segLen;
          return {
            x: Number((pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t).toFixed(3)),
            y: Number((pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t).toFixed(3)),
          };
        }
      }
      return pts[pts.length - 1];
    };

    const step = totalLen / safeCount;
    const halfTab = safeWidth / 2;
    const cutIntervals: Array<[number, number]> = [];
    let cursor = 0;
    for (let i = 0; i < safeCount; i++) {
      const center = (i + 0.5) * step;
      const gapStart = Math.max(cursor + 0.5, center - halfTab);
      const gapEnd = Math.min(totalLen - 0.5, center + halfTab);
      if (gapStart > cursor + 0.3) {
        cutIntervals.push([cursor, gapStart]);
      }
      cursor = gapEnd;
    }
    if (totalLen - cursor > 0.3) {
      cutIntervals.push([cursor, totalLen]);
    }

    const subPaths: Point2D[][] = [];
    for (const [s0, s1] of cutIntervals) {
      const sub: Point2D[] = [sampleAt(s0)];
      for (let i = 1; i < cumLen.length - 1; i++) {
        if (cumLen[i] > s0 + 0.05 && cumLen[i] < s1 - 0.05) {
          sub.push(pts[i]);
        }
      }
      sub.push(sampleAt(s1));
      if (sub.length >= 2) subPaths.push(sub);
    }

    return {
      subPaths: subPaths.length > 0 ? subPaths : [pts],
      tabsCountUsed: subPaths.length > 1 ? safeCount : 0,
    };
  };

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
    const fx0 = startFrom === 'absolute' ? Math.max(0, b.minX) : b.minX - originOffsetX;
    const fx1 = startFrom === 'absolute' ? Math.min(machine.bedWidthMm, b.maxX) : b.maxX - originOffsetX;
    const fy0 =
      startFrom === 'absolute'
        ? Math.max(0, originSheetH - b.maxY)
        : originSheetH - b.maxY - (originSheetH - originOffsetY);
    const fy1 =
      startFrom === 'absolute'
        ? Math.min(machine.bedHeightMm, originSheetH - b.minY)
        : originSheetH - b.minY - (originSheetH - originOffsetY);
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

  const preTabOpenCutLoops: Array<{ lineNumber: number; gapMm: number; label: string }> = [];

  for (const layer of orderedLayers) {
    // Collect all paths on this layer, sorting Inner Holes BEFORE Outer Perimeters (OpenCAMStudio Hole Nesting)
    type JobItem = {
      panel: CadPanel;
      points: Point2D[];
      closed: boolean;
      isHole: boolean;
      role: 'cut' | 'engrave' | 'score';
      powerPct: number;
      speedMmMin: number;
      passes: number;
    };
    const normalizeCutPoints = (rawPts: Point2D[], isClosed: boolean): Point2D[] => {
      const cleaned: Point2D[] = [];
      for (const pt of rawPts) {
        if (
          cleaned.length === 0 ||
          Math.hypot(pt.x - cleaned[cleaned.length - 1].x, pt.y - cleaned[cleaned.length - 1].y) > 0.001
        ) {
          cleaned.push(pt);
        }
      }
      if (isClosed && cleaned.length >= 2) {
        const first = cleaned[0];
        const last = cleaned[cleaned.length - 1];
        if (Math.hypot(first.x - last.x, first.y - last.y) > 0.002) {
          cleaned.push({ x: first.x, y: first.y });
        }
      }
      return cleaned;
    };

    const items: JobItem[] = [];
    for (const panel of panels) {
      if (panel.hidden) continue;
      for (const p of panel.paths) {
        if (p.ignored) continue;
        if (p.layerId === layer.id && p.points.length >= 2) {
          const mapped = normalizeCutPoints(
            p.points.map((pt) => mapPoint(panel, pt)),
            Boolean(p.closed)
          );
          if (mapped.length < 2) continue;
          items.push({
            panel,
            points: mapped,
            closed: Boolean(p.closed),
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

    // Split holes vs perimeters and optimize each group with bidirectional reversal & vertex rotation
    const holes = items.filter((it) => it.isHole);
    const outers = items.filter((it) => !it.isHole);
    const shouldOptimize = layer.optimizePaths !== false;

    const measureRapid = (list: JobItem[], startX: number, startY: number): number => {
      let rx = startX;
      let ry = startY;
      let sum = 0;
      for (const it of list) {
        sum += Math.hypot(it.points[0].x - rx, it.points[0].y - ry);
        const end = it.points[it.points.length - 1];
        rx = end.x;
        ry = end.y;
      }
      return sum;
    };

    const optimizeGroup = (list: JobItem[], startX: number, startY: number): { sorted: JobItem[]; endX: number; endY: number; saved: number } => {
      if (!shouldOptimize || list.length <= 1) {
        const last = list[list.length - 1];
        const endPt = last ? last.points[last.points.length - 1] : { x: startX, y: startY };
        return { sorted: list, endX: endPt.x, endY: endPt.y, saved: 0 };
      }

      const baseline = measureRapid(list, startX, startY);
      const rem = [...list];
      const sorted: JobItem[] = [];
      let rx = startX;
      let ry = startY;
      let optRapid = 0;

      while (rem.length > 0) {
        let bestIdx = 0;
        let bestDist = Infinity;
        let bestReverse = false;
        let bestClosedRot = 0;

        for (let i = 0; i < rem.length; i++) {
          const pts = rem[i].points;
          const dStart = Math.hypot(pts[0].x - rx, pts[0].y - ry);
          if (dStart < bestDist) {
            bestDist = dStart;
            bestIdx = i;
            bestReverse = false;
            bestClosedRot = 0;
          }

          if (!rem[i].closed) {
            const lastPt = pts[pts.length - 1];
            const dEnd = Math.hypot(lastPt.x - rx, lastPt.y - ry);
            if (dEnd < bestDist) {
              bestDist = dEnd;
              bestIdx = i;
              bestReverse = true;
              bestClosedRot = 0;
            }
          } else if (pts.length > 3 && pts.length <= 120) {
            // For closed loops, check if starting from a closer vertex saves rapid travel
            const closedLoop = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.6;
            if (closedLoop) {
              for (let v = 1; v < pts.length - 1; v++) {
                const dv = Math.hypot(pts[v].x - rx, pts[v].y - ry);
                if (dv < bestDist) {
                  bestDist = dv;
                  bestIdx = i;
                  bestReverse = false;
                  bestClosedRot = v;
                }
              }
            }
          }
        }

        const picked = rem.splice(bestIdx, 1)[0];
        let finalPts = picked.points;
        if (bestReverse) {
          finalPts = [...picked.points].reverse();
        } else if (bestClosedRot > 0) {
          const ring = picked.points.slice(0, -1);
          const rotated = [...ring.slice(bestClosedRot), ...ring.slice(0, bestClosedRot)];
          rotated.push(rotated[0]);
          finalPts = rotated;
        }

        sorted.push({ ...picked, points: finalPts });
        optRapid += bestDist;
        const lastP = finalPts[finalPts.length - 1];
        rx = lastP.x;
        ry = lastP.y;
      }

      return { sorted, endX: rx, endY: ry, saved: Math.max(0, baseline - optRapid) };
    };

    const optHoles = optimizeGroup(holes, curX, curY);
    const optOuters = optimizeGroup(outers, optHoles.endX, optHoles.endY);
    rapidSavedMm += optHoles.saved + optOuters.saved;

    const orderedItems = [...optHoles.sorted, ...optOuters.sorted];
    const maxLayerPasses = Math.max(1, layer.passes, ...orderedItems.map((it) => it.passes));
    const layerOverscanMm =
      layer.role === 'engrave' && !isCncSpindle ? Math.max(0, Math.min(6, layer.overscanMm ?? 0)) : 0;
    const layerTabsActive = layer.role === 'cut' && Boolean(layer.tabsEnabled);
    const layerTabsCount = layer.tabsCount ?? 4;
    const layerTabWidthMm = layer.tabWidthMm ?? 1.5;

    lines.push('');
    lines.push(
      `; --- CAMADA: ${layer.name} (${layer.speedMmMin} mm/min · ${layer.powerPct}% · ${layer.passes}x${
        layerTabsActive ? ` · Tabs ${layerTabsCount}x${layerTabWidthMm}mm` : ''
      }${layerOverscanMm > 0 ? ` · Overscan ${layerOverscanMm.toFixed(1)}mm` : ''}) ---`
    );
    if (layer.airAssist && machine.airAssist && !isMarlin) {
      lines.push('M8 ; Ligar Air Assist');
    }

    for (let pass = 0; pass < maxLayerPasses; pass++) {
      const targetZ = Number((pass * layer.zStepMm).toFixed(3));
      if (pass > 0 && Math.abs(layer.zStepMm) > 0.001 && machine.zTravelMm > 0) {
        lines.push(`G0 Z${targetZ} ; Z-Step passe ${pass + 1} (${layer.zStepMm} mm)`);
        curZ = targetZ;
      }

      let lastPartTag = '';
      for (const item of orderedItems) {
        if (pass >= Math.max(1, item.passes)) continue;
        const itemPartLabel = item.panel.label || item.panel.id || 'Peça';
        const partTag = `${itemPartLabel} | ${layer.name}`;
        if (partTag !== lastPartTag) {
          lines.push(`; @PART:${partTag}`);
          lastPartTag = partTag;
        }
        const itemSValue = Math.round((item.powerPct / 100) * machine.sMax);
        const itemFeedMmSec = Math.max(1, item.speedMmMin / 60);

        // Raster Overscan for horizontal engraving scanlines (prevents dark burnt edges at turnaround)
        if (
          layerOverscanMm > 0.05 &&
          item.points.length === 2 &&
          Math.abs(item.points[1].y - item.points[0].y) <= 0.15 &&
          Math.abs(item.points[1].x - item.points[0].x) >= 0.25
        ) {
          const p0 = item.points[0];
          const p1 = item.points[1];
          const dir = p1.x >= p0.x ? 1 : -1;
          const leadInX = clampBedX(p0.x - dir * layerOverscanMm);
          const leadOutX = clampBedX(p1.x + dir * layerOverscanMm);

          const rDist = Math.hypot(leadInX - curX, p0.y - curY);
          if (rDist > 0.01) {
            const rIdx = lines.length;
            lines.push(`G0 X${leadInX.toFixed(3)} Y${p0.y.toFixed(3)}`);
            segments.push({
              lineIndex: rIdx,
              type: 'rapid',
              from: { x: curX, y: curY },
              to: { x: leadInX, y: p0.y },
              z: curZ,
              powerPct: 0,
              feedMmMin: machine.rapidSpeedMmMin,
              layerId: layer.id,
              panelLabel: itemPartLabel,
              layerName: layer.name,
            });
            rapidLengthMm += rDist;
            estimatedSeconds += rDist / rapidMmSec;
            curX = leadInX;
            curY = p0.y;
          }

          // Lead-in ramp with S0 (laser off while accelerating)
          if (Math.abs(p0.x - leadInX) > 0.05) {
            const liDist = Math.abs(p0.x - leadInX);
            lines.push(isMarlin ? 'M106 S0' : `${laserOnCmd} S0`);
            lines.push(`G1 X${p0.x.toFixed(3)} Y${p0.y.toFixed(3)} F${Math.round(item.speedMmMin)} S0`);
            estimatedSeconds += liDist / itemFeedMmSec;
            curX = p0.x;
            curY = p0.y;
          }

          // Burn active scanline
          lines.push(
            isMarlin ? `M106 S${Math.round((item.powerPct / 100) * 255)}` : `${laserOnCmd} S${itemSValue}`
          );
          const burnIdx = lines.length;
          lines.push(
            `G1 X${p1.x.toFixed(3)} Y${p1.y.toFixed(3)} F${Math.round(item.speedMmMin)}${isMarlin ? '' : ` S${itemSValue}`}`
          );
          const burnDist = Math.hypot(p1.x - curX, p1.y - curY);
          segments.push({
            lineIndex: burnIdx,
            type: item.role,
            from: { x: curX, y: curY },
            to: { x: p1.x, y: p1.y },
            z: curZ,
            powerPct: item.powerPct,
            feedMmMin: item.speedMmMin,
            layerId: layer.id,
            panelLabel: itemPartLabel,
            layerName: layer.name,
          });
          cutLengthMm += burnDist;
          estimatedSeconds += burnDist / itemFeedMmSec;
          curX = p1.x;
          curY = p1.y;

          // Lead-out deceleration ramp with S0
          if (Math.abs(leadOutX - p1.x) > 0.05) {
            const loDist = Math.abs(leadOutX - p1.x);
            if (isMarlin) lines.push('M106 S0');
            lines.push(`G1 X${leadOutX.toFixed(3)} Y${p1.y.toFixed(3)} S0`);
            estimatedSeconds += loDist / itemFeedMmSec;
            curX = leadOutX;
            curY = p1.y;
          }
          lines.push(laserOffCmd);
          overscanLines++;
          continue;
        }

        // Record any cut path that entered G-Code unclosed (even if holding tabs are enabled on other contours)
        if (pass === 0 && item.role === 'cut' && item.points.length >= 2) {
          const pFirst = item.points[0];
          const pLast = item.points[item.points.length - 1];
          const preTabGap = Math.hypot(pLast.x - pFirst.x, pLast.y - pFirst.y);
          if (!item.closed || preTabGap > 0.15) {
            preTabOpenCutLoops.push({
              lineNumber: lines.length + 1,
              gapMm: preTabGap,
              label: itemPartLabel,
            });
          }
        }

        // Apply Holding Tabs / Bridges on closed outer cut perimeters (keeps small parts anchored!)
        let subPolylines: Point2D[][] = [item.points];
        if (layerTabsActive && !item.isHole && item.closed) {
          const tabResult = splitClosedPathWithHoldingTabs(
            item.points,
            layerTabsCount,
            layerTabWidthMm
          );
          subPolylines = tabResult.subPaths;
          if (pass === 0 && tabResult.tabsCountUsed > 0) {
            tabsInserted += tabResult.tabsCountUsed;
          }
        }

        for (let subIdx = 0; subIdx < subPolylines.length; subIdx++) {
          const pts = subPolylines[subIdx];
          if (pts.length < 2) continue;
          const p0 = pts[0];
          const rDist = Math.hypot(p0.x - curX, p0.y - curY);
          if (rDist > 0.01) {
            const lineIdx = lines.length;
            const bridgeNote = subIdx > 0 ? ' ; Ponte de retenção (Tab)' : '';
            lines.push(`G0 X${p0.x.toFixed(3)} Y${p0.y.toFixed(3)}${bridgeNote}`);
            segments.push({
              lineIndex: lineIdx,
              type: 'rapid',
              from: { x: curX, y: curY },
              to: { x: p0.x, y: p0.y },
              z: curZ,
              powerPct: 0,
              feedMmMin: machine.rapidSpeedMmMin,
              layerId: layer.id,
              panelLabel: itemPartLabel,
              layerName: layer.name,
            });
            rapidLengthMm += rDist;
            estimatedSeconds += rDist / rapidMmSec;
            curX = p0.x;
            curY = p0.y;
          }

          lines.push(
            isMarlin ? `M106 S${Math.round((item.powerPct / 100) * 255)}` : `${laserOnCmd} S${itemSValue}`
          );

          for (let k = 1; k < pts.length; k++) {
            const pk = pts[k];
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
              panelLabel: itemPartLabel,
              layerName: layer.name,
            });
            cutLengthMm += segDist;
            estimatedSeconds += segDist / itemFeedMmSec;
            curX = pk.x;
            curY = pk.y;
          }

          lines.push(laserOffCmd);
        }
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
  lines.push(
    `; Resumo CAM: Corte ${cutLengthMm.toFixed(1)}mm | G0 ${rapidLengthMm.toFixed(1)}mm (economia G0: ${rapidSavedMm.toFixed(1)}mm) | Tabs: ${tabsInserted} | Overscan: ${overscanLines} linhas`
  );

  // Map raw lineIndex -> 1-based executable line count (matches grblController.jobLineCurrent)
  const rawLineToExecIdx = new Int32Array(lines.length);
  let executableLineCount = 0;
  for (let i = 0; i < lines.length; i++) {
    const clean = lines[i].split(';')[0].trim();
    if (clean.length > 0) {
      executableLineCount++;
    }
    rawLineToExecIdx[i] = executableLineCount;
  }
  for (let s = 0; s < segments.length; s++) {
    const idx = segments[s].lineIndex;
    segments[s].execLineIndex =
      idx >= 0 && idx < rawLineToExecIdx.length ? rawLineToExecIdx[idx] : 0;
  }

  // UGS-inspired Pre-Flight G-Code Linter + Closed-Cut-Loop Integrity Check
  const lintIssues = lintGCodeLines(lines, machine, startFrom);

  // 1) Report any cut path that entered G-Code unclosed (works even when holding tabs are active)
  if (preTabOpenCutLoops.length > 0) {
    for (const item of preTabOpenCutLoops.slice(0, 3)) {
      lintIssues.push({
        lineNumber: item.lineNumber,
        severity: 'critical',
        code: 'OPEN_CUT_LOOP',
        message: `Vetor de corte aberto em "${item.label}" (falha de ${item.gapMm.toFixed(2)} mm) — feche com Auto-Corrigir ou Laço antes de cortar.`,
      });
    }
  } else if (tabsInserted === 0) {
    // 2) Also verify every emitted laser-on cut chain closes cleanly to <= 0.15 mm
    let openChainCount = 0;
    let chainStart: Point2D | null = null;
    let chainEnd: Point2D | null = null;
    let chainLine = 1;
    const flushChain = () => {
      if (chainStart && chainEnd) {
        const gap = Math.hypot(chainEnd.x - chainStart.x, chainEnd.y - chainStart.y);
        if (gap > 0.15) {
          openChainCount++;
          if (openChainCount <= 3) {
            lintIssues.push({
              lineNumber: chainLine,
              severity: 'critical',
              code: 'OPEN_CUT_LOOP',
              message: `Contorno de corte no G-Code ficou aberto (falha de ${gap.toFixed(2)} mm) — use Auto-Corrigir antes de cortar.`,
            });
          }
        }
      }
      chainStart = null;
      chainEnd = null;
    };

    for (const seg of segments) {
      if (seg.type === 'cut') {
        if (!chainStart) {
          chainStart = seg.from;
          chainLine = seg.lineIndex + 1;
        } else if (chainEnd && Math.hypot(seg.from.x - chainEnd.x, seg.from.y - chainEnd.y) > 0.05) {
          flushChain();
          chainStart = seg.from;
          chainLine = seg.lineIndex + 1;
        }
        chainEnd = seg.to;
      } else {
        flushChain();
      }
    }
    flushChain();
  }

  return {
    lines,
    segments,
    boundsMm: b,
    cutLengthMm: Number(cutLengthMm.toFixed(1)),
    rapidLengthMm: Number(rapidLengthMm.toFixed(1)),
    estimatedSeconds: Math.max(1, Math.round(estimatedSeconds)),
    lintIssues,
    tabsInserted,
    overscanLines,
    rapidSavedMm: Number(rapidSavedMm.toFixed(1)),
    executableLineCount,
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
