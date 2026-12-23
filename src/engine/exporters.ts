import { jsPDF } from 'jspdf';
import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  CncRouter25DConfig,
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
  RotaryAxisConfig,
  SheetConfig,
  StartFromMode,
} from '../types/cad';
import {
  applyDirectionalKerfOffset,
  applyOvercutToClosedLoop,
  computeLeadInOut,
  computeTrapezoidalSegmentKinematics,
  deduplicateCommonLines,
} from './camAdvancedEngine';
import { transformPointForRotary } from './rotaryEngine';
import { emitCnc25DPathGCode, generatePocketToolpaths } from './cncRouter25DEngine';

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

function offsetPanelsBySheet(panels: CadPanel[], sheetGapMm = 20): CadPanel[] {
  const sheetIndices = Array.from(new Set(panels.map((p) => p.sheetIndex ?? 0))).sort(
    (a, b) => a - b
  );
  if (sheetIndices.length <= 1) return panels;

  const sheetOffsetX = new Map<number, number>();
  let cursorX = 0;
  for (const sIdx of sheetIndices) {
    sheetOffsetX.set(sIdx, cursorX);
    let sheetMinX = Infinity;
    let sheetMaxX = -Infinity;
    for (const p of panels) {
      if ((p.sheetIndex ?? 0) !== sIdx) continue;
      const pMin = p.nestedX;
      const pMax = p.nestedX + p.widthMm;
      if (pMin < sheetMinX) sheetMinX = pMin;
      if (pMax > sheetMaxX) sheetMaxX = pMax;
    }
    const span = Number.isFinite(sheetMaxX) && Number.isFinite(sheetMinX) ? Math.max(10, sheetMaxX) : 0;
    cursorX += span + sheetGapMm;
  }

  return panels.map((p) => {
    const offX = sheetOffsetX.get(p.sheetIndex ?? 0) ?? 0;
    if (offX === 0) return p;
    return { ...p, nestedX: p.nestedX + offX };
  });
}

/**
 * 1:1 Millimeter SVG compatible with LightBurn, RDWorks, and LaserGRBL
 */
export function exportToSvg(panels: CadPanel[], layers: CutLayerConfig[]): string {
  const laidOut = offsetPanelsBySheet(panels);
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  const b = getGlobalBounds(laidOut);
  const pad = 5;
  const w = Number((b.maxX - b.minX + pad * 2).toFixed(2));
  const h = Number((b.maxY - b.minY + pad * 2).toFixed(2));

  const layerColorMap: Record<string, string> = {
    cut: '#FF0000',
    engrave: '#0000FF',
    score: '#00AA00',
  };

  const groups: string[] = [];
  for (const panel of laidOut) {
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
  const laidOut = offsetPanelsBySheet(panels);
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  const b = getGlobalBounds(laidOut);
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

  for (const panel of laidOut) {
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
    rotaryConfig?: RotaryAxisConfig;
    cnc25DConfig?: CncRouter25DConfig;
    materialKerfMm?: number;
  }
): GCodeProgram {
  const startFrom = options?.startFrom ?? 'absolute';
  const jobOrigin = options?.jobOrigin ?? 'bottom-left';
  const includeFrame = options?.includeFrameMacro ?? false;
  const rotaryConfig = options?.rotaryConfig;
  const rotaryActive = Boolean(rotaryConfig?.enabled);
  const cnc25DConfig = options?.cnc25DConfig;
  const materialKerfMm = Math.max(0, options?.materialKerfMm ?? 0.14);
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
    const base =
      startFrom === 'absolute'
        ? { x: cleanZero(gx), y: cleanZero(gy) }
        : { x: cleanZero(gx - originOffsetX), y: cleanZero(gy - (originSheetH - originOffsetY)) };
    if (rotaryActive && rotaryConfig && rotaryConfig.axis === 'Y') {
      const rp = transformPointForRotary(base, rotaryConfig, 0);
      return { x: cleanZero(rp.x), y: cleanZero(rp.y) };
    }
    return base;
  };

  const formatMoveCoords = (pt: Point2D): string => {
    if (rotaryActive && rotaryConfig?.axis === 'A') {
      const rp = transformPointForRotary(pt, rotaryConfig, 0);
      return `X${rp.x.toFixed(3)} A${(rp.aDeg ?? 0).toFixed(3)}`;
    }
    return `X${pt.x.toFixed(3)} Y${pt.y.toFixed(3)}`;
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
  let commonLinesMerged = 0;
  let kerfCompensatedCount = 0;
  let overcutAppliedCount = 0;
  let cnc25DEnabled = false;

  const rapidMmSec = Math.max(10, machine.rapidSpeedMmMin / 60);
  const isMarlin = machine.postProcessor === 'marlin';
  const isCncSpindle = machine.equipmentType === 'cnc-spindle' || !machine.laserMode;
  const laserOnCmd = isMarlin ? 'M106' : isCncSpindle ? 'M3' : 'M4'; // M4 = GRBL Dynamic Laser Power; M3 = CNC Spindle
  const laserOffCmd = isMarlin ? 'M107' : 'M5';

  const clampBedX = (x: number): number => {
    if (startFrom !== 'absolute') return Number(x.toFixed(3));
    return Number(Math.max(0.1, Math.min(machine.bedWidthMm - 0.1, x)).toFixed(3));
  };

  // Splits a closed outer contour into sub-polylines separated by uncut holding tabs (bridges).
  // When `manualFractions` is supplied, honors exact user-placed tab positions along perimeter.
  const splitClosedPathWithHoldingTabs = (
    pts: Point2D[],
    tabsCount: number,
    tabWidthMm: number,
    manualFractions?: number[]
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

    const useManual = Array.isArray(manualFractions) && manualFractions.length > 0;
    // Do not insert auto tabs on tiny paths where bridges would destroy geometry
    if (!useManual && totalLen < Math.max(24, safeCount * safeWidth * 3)) {
      return { subPaths: [pts], tabsCountUsed: 0 };
    }
    if (useManual && totalLen < Math.max(10, safeWidth * 2)) {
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

    const centers = useManual
      ? [...manualFractions!]
          .filter((f) => Number.isFinite(f) && f >= 0.02 && f <= 0.98)
          .sort((a, bF) => a - bF)
          .map((f) => f * totalLen)
      : Array.from({ length: safeCount }, (_, i) => ((i + 0.5) * totalLen) / safeCount);

    const halfTab = safeWidth / 2;
    const cutIntervals: Array<[number, number]> = [];
    let cursor = 0;
    for (const center of centers) {
      const gapStart = Math.max(cursor + 0.3, center - halfTab);
      const gapEnd = Math.min(totalLen - 0.3, center + halfTab);
      if (gapStart > cursor + 0.3) {
        cutIntervals.push([cursor, gapStart]);
      }
      cursor = Math.max(cursor, gapEnd);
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
      tabsCountUsed: subPaths.length > 1 ? centers.length : 0,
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
  const skipClosureCheckSegIdx = new Set<number>();

  for (const layer of orderedLayers) {
    // Collect all paths on this layer, sorting Inner Holes BEFORE Outer Perimeters (OpenCAMStudio Hole Nesting)
    type JobItem = {
      id: string;
      panel: CadPanel;
      points: Point2D[];
      closed: boolean;
      isHole: boolean;
      isIntentionalSlit: boolean;
      manualTabFractions?: number[];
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
          const isIntentionalSlit =
            p.source === 'pattern' &&
            (p.label === 'open-pattern-slit' || p.id.includes('-pat-living-hinge-'));
          let mapped = normalizeCutPoints(
            p.points.map((pt) => mapPoint(panel, pt)),
            Boolean(p.closed)
          );
          if (mapped.length < 2) continue;

          // Directional kerf compensation (Golden Rule safe: structural mortise slots protected!)
          if (
            layer.role === 'cut' &&
            layer.applyKerfOffset &&
            p.closed &&
            !isIntentionalSlit &&
            materialKerfMm > 0.01
          ) {
            const compensated = applyDirectionalKerfOffset(
              mapped,
              Boolean(p.isHole),
              materialKerfMm,
              true
            );
            if (compensated !== mapped) {
              mapped = compensated;
              kerfCompensatedCount++;
            }
          }

          // CNC 2.5D pocket clearing strokes for closed shapes
          if (
            cnc25DConfig?.enabled &&
            isCncSpindle &&
            layer.cncOperation === 'pocket' &&
            p.closed &&
            !isIntentionalSlit
          ) {
            cnc25DEnabled = true;
            const toolDia = layer.toolDiameterMm ?? cnc25DConfig.toolDiameterMm ?? 3.175;
            const stepover = layer.stepoverPct ?? cnc25DConfig.stepoverPct ?? 45;
            const pocketStrokes = generatePocketToolpaths(mapped, toolDia, stepover);
            pocketStrokes.forEach((stroke, sIdx) => {
              items.push({
                id: `${p.id}-pkt-${sIdx}`,
                panel,
                points: stroke,
                closed: false,
                isHole: true,
                isIntentionalSlit: true,
                role: p.role,
                powerPct: p.powerPctOverride ?? layer.powerPct,
                speedMmMin: p.speedMmMinOverride ?? layer.speedMmMin,
                passes: 1,
              });
            });
            continue;
          }

          items.push({
            id: p.id,
            panel,
            points: mapped,
            closed: Boolean(p.closed),
            isHole: Boolean(p.isHole),
            isIntentionalSlit,
            manualTabFractions: p.manualTabFractions,
            role: p.role,
            powerPct: p.powerPctOverride ?? layer.powerPct,
            speedMmMin: p.speedMmMinOverride ?? layer.speedMmMin,
            passes: p.passesOverride ?? layer.passes,
          });
        }
      }
    }
    if (items.length === 0) continue;

    // Common-Line Cutting deduplication for shared outer cut edges
    let workingItems = items;
    if (layer.role === 'cut' && layer.commonLineCutting) {
      const clRes = deduplicateCommonLines(items, 0.2);
      if (clRes.mergedSegments > 0) {
        workingItems = clRes.items;
        commonLinesMerged += clRes.mergedSegments;
        cutLengthMm -= 0; // saved length reflected naturally by removed segments
      }
    }

    // Extract dense horizontal raster scanline blocks per panel BEFORE O(N^2) vector optimizeGroup
    // so wood photos emit smooth single-sweep rows with inline S0 blanking and 1 overscan ramp per row!
    const isRasterEnabled =
      layer.role === 'engrave' && !isCncSpindle && !(rotaryActive && rotaryConfig?.axis === 'A');
    const rasterByPanel = new Map<string, JobItem[]>();
    const nonRasterItems: JobItem[] = [];

    if (isRasterEnabled) {
      const candidateByPanel = new Map<string, JobItem[]>();
      for (const it of workingItems) {
        const isHorizRun =
          !it.closed &&
          !it.isHole &&
          it.points.length === 2 &&
          Math.abs(it.points[1].y - it.points[0].y) <= 0.025 &&
          Math.abs(it.points[1].x - it.points[0].x) >= 0.03;
        if (isHorizRun) {
          const arr = candidateByPanel.get(it.panel.id) ?? [];
          arr.push(it);
          candidateByPanel.set(it.panel.id, arr);
        } else {
          nonRasterItems.push(it);
        }
      }
      for (const [panelId, group] of candidateByPanel.entries()) {
        if (group.length >= 10) {
          rasterByPanel.set(panelId, group);
        } else {
          nonRasterItems.push(...group);
        }
      }
    } else {
      nonRasterItems.push(...workingItems);
    }

    // Split holes vs perimeters and optimize each group with bidirectional reversal & vertex rotation
    const holes = nonRasterItems.filter((it) => it.isHole);
    const outers = nonRasterItems.filter((it) => !it.isHole);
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
    const maxRasterPasses = Array.from(rasterByPanel.values()).reduce(
      (acc, grp) => Math.max(acc, ...grp.map((it) => it.passes)),
      1
    );
    const maxLayerPasses = Math.max(
      1,
      layer.passes,
      maxRasterPasses,
      ...orderedItems.map((it) => it.passes)
    );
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

      // Emit true single-sweep horizontal raster scanline blocks (1 overscan ramp per row!)
      for (const rasterItems of rasterByPanel.values()) {
        const passRuns = rasterItems.filter((it) => pass < Math.max(1, it.passes));
        if (passRuns.length === 0) continue;

        const firstPanel = passRuns[0].panel;
        const itemPartLabel = firstPanel.label || firstPanel.id || 'Peça';
        lines.push(`; @PART:${itemPartLabel} | ${layer.name}`);

        const rowsMap = new Map<
          number,
          { rowY: number; runs: Array<{ xMin: number; xMax: number; powerPct: number; speedMmMin: number }> }
        >();
        for (const it of passRuns) {
          const p0 = it.points[0];
          const p1 = it.points[1];
          const yMid = (p0.y + p1.y) * 0.5;
          const rowKey = Math.round(yMid * 50); // 0.02 mm tolerance
          let bucket = rowsMap.get(rowKey);
          if (!bucket) {
            bucket = { rowY: Number(yMid.toFixed(3)), runs: [] };
            rowsMap.set(rowKey, bucket);
          }
          bucket.runs.push({
            xMin: Math.min(p0.x, p1.x),
            xMax: Math.max(p0.x, p1.x),
            powerPct: it.powerPct,
            speedMmMin: it.speedMmMin,
          });
        }

        const sortedRows = Array.from(rowsMap.values()).sort((a, bRow) => a.rowY - bRow.rowY);
        for (let rIdx = 0; rIdx < sortedRows.length; rIdx++) {
          const row = sortedRows[rIdx];
          const dir = rIdx % 2 === 0 ? 1 : -1;
          const rowY = row.rowY;
          const runs = [...row.runs].sort((a, bRun) =>
            dir === 1 ? a.xMin - bRun.xMin : bRun.xMax - a.xMax
          );
          const feed = Math.round(runs[0].speedMmMin);
          const rowFeedMmSec = Math.max(1, feed / 60);
          const firstStart = dir === 1 ? runs[0].xMin : runs[0].xMax;
          const lastEnd = dir === 1 ? runs[runs.length - 1].xMax : runs[runs.length - 1].xMin;
          const leadInX =
            layerOverscanMm > 0.05 ? clampBedX(firstStart - dir * layerOverscanMm) : firstStart;
          const leadOutX =
            layerOverscanMm > 0.05 ? clampBedX(lastEnd + dir * layerOverscanMm) : lastEnd;

          const rDist = Math.hypot(leadInX - curX, rowY - curY);
          if (rDist > 0.01) {
            const rIdxLine = lines.length;
            lines.push(`G0 X${leadInX.toFixed(3)} Y${rowY.toFixed(3)}`);
            segments.push({
              lineIndex: rIdxLine,
              type: 'rapid',
              from: { x: curX, y: curY },
              to: { x: leadInX, y: rowY },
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
            curY = rowY;
          }

          // Arm laser at S0 before sweeping row
          lines.push(isMarlin ? 'M106 S0' : `${laserOnCmd} S0`);
          if (Math.abs(firstStart - leadInX) > 0.02) {
            const liDist = Math.abs(firstStart - leadInX);
            lines.push(`G1 X${firstStart.toFixed(3)} Y${rowY.toFixed(3)} F${feed}${isMarlin ? '' : ' S0'}`);
            estimatedSeconds += liDist / rowFeedMmSec;
            curX = firstStart;
            curY = rowY;
          }

          for (const run of runs) {
            const rStart = dir === 1 ? run.xMin : run.xMax;
            const rEnd = dir === 1 ? run.xMax : run.xMin;

            // Blank move across white gap with inline S0 at constant speed
            if (Math.abs(rStart - curX) > 0.015) {
              const gapDist = Math.abs(rStart - curX);
              if (isMarlin) {
                lines.push('M106 S0');
                lines.push(`G1 X${rStart.toFixed(3)} Y${rowY.toFixed(3)} F${feed}`);
              } else {
                lines.push(`G1 X${rStart.toFixed(3)} Y${rowY.toFixed(3)} F${feed} S0`);
              }
              estimatedSeconds += gapDist / rowFeedMmSec;
              curX = rStart;
            }

            if (Math.abs(rEnd - curX) <= 0.005) continue;
            const burnS = Math.round((run.powerPct / 100) * (isMarlin ? 255 : machine.sMax));
            if (isMarlin) {
              lines.push(`M106 S${burnS}`);
            }
            const burnIdx = lines.length;
            lines.push(
              `G1 X${rEnd.toFixed(3)} Y${rowY.toFixed(3)} F${feed}${isMarlin ? '' : ` S${burnS}`}`
            );
            const burnDist = Math.abs(rEnd - curX);
            segments.push({
              lineIndex: burnIdx,
              type: 'engrave',
              from: { x: curX, y: rowY },
              to: { x: rEnd, y: rowY },
              z: curZ,
              powerPct: run.powerPct,
              feedMmMin: feed,
              layerId: layer.id,
              panelLabel: itemPartLabel,
              layerName: layer.name,
            });
            cutLengthMm += burnDist;
            estimatedSeconds += burnDist / rowFeedMmSec;
            curX = rEnd;
            curY = rowY;
          }

          if (Math.abs(leadOutX - curX) > 0.02) {
            const loDist = Math.abs(leadOutX - curX);
            if (isMarlin) {
              lines.push('M106 S0');
              lines.push(`G1 X${leadOutX.toFixed(3)} Y${rowY.toFixed(3)} F${feed}`);
            } else {
              lines.push(`G1 X${leadOutX.toFixed(3)} Y${rowY.toFixed(3)} F${feed} S0`);
            }
            estimatedSeconds += loDist / rowFeedMmSec;
            curX = leadOutX;
            curY = rowY;
            overscanLines++;
          }
          lines.push(laserOffCmd);
        }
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

        // Record any cut path that entered G-Code unclosed (skip intentional living-hinge slits & common-line split runs)
        if (
          pass === 0 &&
          item.role === 'cut' &&
          !item.isIntentionalSlit &&
          !layer.commonLineCutting &&
          item.points.length >= 2
        ) {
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

        // CNC Router 2.5D multi-stepdown emission (replaces laser M4 pass)
        if (cnc25DConfig?.enabled && isCncSpindle && pass === 0) {
          cnc25DEnabled = true;
          const cncRes = emitCnc25DPathGCode(item.points, layer, cnc25DConfig);
          lines.push(...cncRes.lines);
          const pEnd = item.points[item.points.length - 1];
          const pStart = item.points[0];
          const lineIdx = lines.length - cncRes.lines.length;
          segments.push({
            lineIndex: lineIdx,
            type: 'rapid',
            from: { x: curX, y: curY },
            to: { x: pStart.x, y: pStart.y },
            z: layer.safeZMm ?? cnc25DConfig.safeZMm,
            powerPct: 0,
            feedMmMin: machine.rapidSpeedMmMin,
            layerId: layer.id,
            panelLabel: itemPartLabel,
            layerName: layer.name,
          });
          for (let k = 1; k < item.points.length; k++) {
            const segDist = Math.hypot(
              item.points[k].x - item.points[k - 1].x,
              item.points[k].y - item.points[k - 1].y
            );
            segments.push({
              lineIndex: Math.min(lines.length - 1, lineIdx + k + 2),
              type: item.role,
              from: item.points[k - 1],
              to: item.points[k],
              z: -(layer.cutDepthMm ?? cnc25DConfig.cutDepthMm),
              powerPct: item.powerPct,
              feedMmMin: item.speedMmMin,
              layerId: layer.id,
              panelLabel: itemPartLabel,
              layerName: layer.name,
            });
            skipClosureCheckSegIdx.add(segments.length - 1);
            cutLengthMm += segDist * cncRes.depthPasses;
            estimatedSeconds += (segDist * cncRes.depthPasses) / itemFeedMmSec;
          }
          curX = pEnd.x;
          curY = pEnd.y;
          curZ = layer.safeZMm ?? cnc25DConfig.safeZMm;
          continue;
        }

        // Apply optional Overcut on closed cut contours (helps detach fibrous MDF/plywood cleanly)
        let activePts = item.points;
        let hasOvercut = false;
        if (
          layer.role === 'cut' &&
          !item.isIntentionalSlit &&
          item.closed &&
          (layer.overcutMm ?? 0) >= 0.05 &&
          (!item.manualTabFractions || item.manualTabFractions.length === 0)
        ) {
          const overcutPts = applyOvercutToClosedLoop(activePts, layer.overcutMm ?? 0);
          if (overcutPts.length > activePts.length) {
            activePts = overcutPts;
            hasOvercut = true;
            if (pass === 0) overcutAppliedCount++;
          }
        }

        // Apply Holding Tabs / Bridges on closed outer cut perimeters (manual tabs take priority!)
        const hasManualTabs = Boolean(item.manualTabFractions && item.manualTabFractions.length > 0);
        let subPolylines: Point2D[][] = [activePts];
        if ((layerTabsActive || hasManualTabs) && !item.isHole && item.closed) {
          const tabResult = splitClosedPathWithHoldingTabs(
            activePts,
            layerTabsCount,
            layerTabWidthMm,
            hasManualTabs ? item.manualTabFractions : undefined
          );
          subPolylines = tabResult.subPaths;
          if (pass === 0 && tabResult.tabsCountUsed > 0) {
            tabsInserted += tabResult.tabsCountUsed;
          }
        }

        // Optional angled Lead-In entry point in waste material
        const leadIn =
          layer.role === 'cut' &&
          !item.isIntentionalSlit &&
          (layer.leadInMm ?? 0) >= 0.2 &&
          subPolylines.length > 0 &&
          subPolylines[0].length >= 3
            ? computeLeadInOut(subPolylines[0], item.isHole, layer.leadInMm ?? 0)
            : null;
        const skipClosureForItem =
          item.isIntentionalSlit ||
          Boolean(layer.commonLineCutting) ||
          leadIn !== null ||
          hasOvercut;

        for (let subIdx = 0; subIdx < subPolylines.length; subIdx++) {
          const pts = subPolylines[subIdx];
          if (pts.length < 2) continue;
          const p0 = pts[0];
          const entryPt = subIdx === 0 && leadIn ? leadIn.entry : p0;
          const rDist = Math.hypot(entryPt.x - curX, entryPt.y - curY);
          if (rDist > 0.01) {
            const lineIdx = lines.length;
            const bridgeNote = subIdx > 0 ? ' ; Ponte de retenção (Tab)' : '';
            lines.push(`G0 ${formatMoveCoords(entryPt)}${bridgeNote}`);
            segments.push({
              lineIndex: lineIdx,
              type: 'rapid',
              from: { x: curX, y: curY },
              to: { x: entryPt.x, y: entryPt.y },
              z: curZ,
              powerPct: 0,
              feedMmMin: machine.rapidSpeedMmMin,
              layerId: layer.id,
              panelLabel: itemPartLabel,
              layerName: layer.name,
            });
            rapidLengthMm += rDist;
            estimatedSeconds += rDist / rapidMmSec;
            curX = entryPt.x;
            curY = entryPt.y;
          }

          lines.push(
            isMarlin ? `M106 S${Math.round((item.powerPct / 100) * 255)}` : `${laserOnCmd} S${itemSValue}`
          );

          // Optional Lead-In cut move from waste into contour start
          if (subIdx === 0 && leadIn) {
            const liIdx = lines.length;
            lines.push(`G1 ${formatMoveCoords(p0)} F${Math.round(item.speedMmMin)} ; Lead-in`);
            const liDist = Math.hypot(p0.x - curX, p0.y - curY);
            segments.push({
              lineIndex: liIdx,
              type: item.role,
              from: { x: curX, y: curY },
              to: { x: p0.x, y: p0.y },
              z: curZ,
              powerPct: item.powerPct,
              feedMmMin: item.speedMmMin,
              layerId: layer.id,
              panelLabel: itemPartLabel,
              layerName: layer.name,
            });
            skipClosureCheckSegIdx.add(segments.length - 1);
            cutLengthMm += liDist;
            estimatedSeconds += liDist / itemFeedMmSec;
            curX = p0.x;
            curY = p0.y;
          }

          for (let k = 1; k < pts.length; k++) {
            const pk = pts[k];
            const segDist = Math.hypot(pk.x - curX, pk.y - curY);
            const lineIdx = lines.length;
            const feedToken = k === 1 && !(subIdx === 0 && leadIn) ? ` F${Math.round(item.speedMmMin)}` : '';
            lines.push(`G1 ${formatMoveCoords(pk)}${feedToken}`);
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
            if (skipClosureForItem) {
              skipClosureCheckSegIdx.add(segments.length - 1);
            }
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

    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
      if (skipClosureCheckSegIdx.has(sIdx)) {
        flushChain();
        continue;
      }
      const seg = segments[sIdx];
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

  // Compute GRBL trapezoidal acceleration kinematics ($120/$121) + M4 thermal burn intensity
  const accelMmS2 = 500;
  let kinematicSeconds = 0;
  const segDir = (idx: number): Point2D | null => {
    const s = segments[idx];
    if (!s || s.type === 'rapid') return null;
    const dx = s.to.x - s.from.x;
    const dy = s.to.y - s.from.y;
    const l = Math.hypot(dx, dy);
    return l > 1e-4 ? { x: dx / l, y: dy / l } : null;
  };
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.type === 'rapid') {
      const dist = Math.hypot(seg.to.x - seg.from.x, seg.to.y - seg.from.y);
      kinematicSeconds += dist / rapidMmSec;
      continue;
    }
    const kin = computeTrapezoidalSegmentKinematics(
      seg.from,
      seg.to,
      i > 0 ? segDir(i - 1) : null,
      i < segments.length - 1 ? segDir(i + 1) : null,
      seg.feedMmMin,
      accelMmS2,
      seg.powerPct,
      1
    );
    seg.effectiveSpeedMmMin = kin.effectiveSpeedMmMin;
    seg.heatIntensity = kin.heatIntensity;
    kinematicSeconds += kin.durationSec;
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
    commonLinesMerged,
    kerfCompensatedCount,
    overcutAppliedCount,
    rotaryEnabled: rotaryActive,
    cnc25DEnabled,
    kinematicSeconds: Math.max(1, Math.round(kinematicSeconds)),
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
