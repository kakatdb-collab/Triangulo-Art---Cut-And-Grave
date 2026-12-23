import {
  CadPanel,
  CostAndTimeMetrics,
  CutLayerConfig,
  GCodeProgram,
  MachineProfile,
  MaterialPreset,
  Point2D,
  PreCutGateBlocker,
  PreCutGatePillar,
  PreCutGateReport,
  SheetConfig,
  ValidationIssue,
  VectorPath,
} from '../types/cad';
import { computeSafeSlotWidthMm } from './boxGenerator';
import { chainOpenContours, tagInnerHoles } from './cadParsers';
import { DEFAULT_SHEET_CONFIG, getTotalSheetCount, packPanelsIntoSheets } from './sheetEngine';
import {
  analyzePanelCutouts,
  getPathBounds,
  insertStencilSupportBridge,
  isOpenCutPath,
  isTrueRectangularSlot,
  listOpenCutEndpoints,
  pointInPolygon,
  polygonSignedArea,
  removeMicroSegments,
  repairPanelBridgeRisks,
  simplifyCollinearPoints,
  stitchOpenContoursAcrossPanels,
  stripDuplicateCutPaths,
} from './vectorRepair';

function isDecorativeSource(src?: VectorPath['source']): boolean {
  return (
    src === 'pattern' ||
    src === 'text' ||
    src === 'artwork' ||
    src === 'qrcode' ||
    src === 'calibration'
  );
}

function isTSlotBoltHole(path: VectorPath): boolean {
  return path.label === 't-slot-bolt' || /-m3-/.test(path.id);
}

function canFitHoleInsidePanel(
  bw: number,
  bh: number,
  panelW: number,
  panelH: number,
  safeMargin: number
): boolean {
  return bw + safeMargin * 2 <= panelW && bh + safeMargin * 2 <= panelH;
}

function segKey(ax: number, ay: number, bx: number, by: number): string {
  const p1 = `${ax.toFixed(1)},${ay.toFixed(1)}`;
  const p2 = `${bx.toFixed(1)},${by.toFixed(1)}`;
  return p1 < p2 ? `${p1}|${p2}` : `${p2}|${p1}`;
}

function stripClosingPoint(pts: Point2D[]): Point2D[] {
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-3) {
      return pts.slice(0, -1);
    }
  }
  return pts;
}

function segmentsCrossStrict(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): boolean {
  const ccw = (p: Point2D, q: Point2D, r: Point2D) =>
    (r.y - p.y) * (q.x - p.x) > (q.y - p.y) * (r.x - p.x);
  return ccw(a1, b1, b2) !== ccw(a2, b1, b2) && ccw(a1, a2, b1) !== ccw(a1, a2, b2);
}

function getPanelOuterContourWorld(panel: CadPanel): Point2D[] | null {
  let bestPoly: Point2D[] | null = null;
  let bestArea = -1;
  for (const path of panel.paths) {
    if (path.ignored || path.role !== 'cut' || path.points.length < 3) continue;
    if (path.isHole) continue;
    const ring = stripClosingPoint(path.points);
    if (ring.length < 3) continue;
    const area = Math.abs(polygonSignedArea(ring));
    if (area > bestArea) {
      bestArea = area;
      bestPoly = ring.map((pt) => ({ x: panel.nestedX + pt.x, y: panel.nestedY + pt.y }));
    }
  }
  return bestPoly;
}

function polygonsOverlapWorld(polyA: Point2D[], polyB: Point2D[]): boolean {
  const nA = polyA.length;
  const nB = polyB.length;
  if (nA < 3 || nB < 3) return false;
  const strideA = nA > 80 ? Math.ceil(nA / 60) : 1;
  const strideB = nB > 80 ? Math.ceil(nB / 60) : 1;

  for (let i = 0; i < nA; i += strideA) {
    const a1 = polyA[i];
    const a2 = polyA[(i + strideA) % nA];
    for (let j = 0; j < nB; j += strideB) {
      const b1 = polyB[j];
      const b2 = polyB[(j + strideB) % nB];
      if (segmentsCrossStrict(a1, a2, b1, b2)) return true;
    }
  }

  // Containment check (one panel completely inside another)
  if (pointInPolygon(polyA[0], polyB) || pointInPolygon(polyB[0], polyA)) {
    return true;
  }
  return false;
}

function isCalibrationOrTestPanel(panel: CadPanel): boolean {
  return (
    panel.processTag === 'Calibração' ||
    panel.id.includes('cal-') ||
    /pente kerf|grade teste|calibr/i.test(panel.label)
  );
}

interface DetectedEdgeTab {
  panelId: string;
  panelLabel: string;
  sheetIndex: number;
  depthMm: number;
  widthMm: number;
  cx: number;
  cy: number;
}

interface DetectedMortiseSlot {
  panelId: string;
  panelLabel: string;
  pathId: string;
  sheetIndex: number;
  lengthMm: number;
  widthMm: number;
  minMarginMm: number;
  cx: number;
  cy: number;
  isRectLike: boolean;
}

/**
 * Extracts protruding finger/chamfered/flex tabs along the 4 boundary edges of a panel.
 * Uses boundary shoulder-to-tip-to-shoulder spans so chamfered 45° corners and flex-tab
 * internal spring relief slits report their true outer depth (= material thickness) and
 * exact base span (= matching mortise slot length).
 */
function extractPanelOrthogonalTabs(panel: CadPanel): DetectedEdgeTab[] {
  const tabs: DetectedEdgeTab[] = [];
  if (panel.hidden || isCalibrationOrTestPanel(panel)) return tabs;

  let outerRing: Point2D[] | null = null;
  let bestArea = -1;
  for (const path of panel.paths) {
    if (path.ignored || path.role !== 'cut' || path.isHole || !path.closed || path.points.length < 6) {
      continue;
    }
    const ring = stripClosingPoint(path.points);
    if (ring.length < 6) continue;
    const area = Math.abs(polygonSignedArea(ring));
    if (area > bestArea) {
      bestArea = area;
      outerRing = ring;
    }
  }
  if (!outerRing) return tabs;

  // Deduplicate tiny vertices (< 0.04 mm)
  const pts: Point2D[] = [];
  for (const p of outerRing) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 0.04) {
      pts.push(p);
    }
  }
  const n = pts.length;
  if (n < 6) return tabs;

  const sheetIndex = panel.sheetIndex ?? 0;
  const W = panel.widthMm;
  const H = panel.heightMm;

  // Inspect each of the 4 outer panel boundary lines:
  // top (y=0), bottom (y=H), left (x=0), right (x=W)
  const sides: Array<{
    distToEdge: (p: Point2D) => number;
    alongCoord: (p: Point2D) => number;
    spanMax: number;
  }> = [
    { distToEdge: (p) => p.y, alongCoord: (p) => p.x, spanMax: W },
    { distToEdge: (p) => H - p.y, alongCoord: (p) => p.x, spanMax: W },
    { distToEdge: (p) => p.x, alongCoord: (p) => p.y, spanMax: H },
    { distToEdge: (p) => W - p.x, alongCoord: (p) => p.y, spanMax: H },
  ];

  for (const side of sides) {
    const tipMask = pts.map((p) => side.distToEdge(p) <= 0.14);
    const tipCount = tipMask.filter(Boolean).length;
    if (tipCount < 2 || tipCount === n) continue;

    // Find a starting index that is NOT on the tip line so circular runs don't split
    const nonTipStart = tipMask.findIndex((t) => !t);
    if (nonTipStart < 0) continue;

    // Collect contiguous tip runs along this edge
    interface TipRun {
      startIdx: number;
      endIdx: number;
      minAlong: number;
      maxAlong: number;
    }
    const rawRuns: TipRun[] = [];
    let k = 0;
    while (k < n) {
      const idx = (nonTipStart + k) % n;
      if (!tipMask[idx]) {
        k++;
        continue;
      }
      const runStart = k;
      let minA = Infinity;
      let maxA = -Infinity;
      while (k < n && tipMask[(nonTipStart + k) % n]) {
        const p = pts[(nonTipStart + k) % n];
        const a = side.alongCoord(p);
        if (a < minA) minA = a;
        if (a > maxA) maxA = a;
        k++;
      }
      rawRuns.push({
        startIdx: runStart,
        endIdx: k - 1,
        minAlong: minA,
        maxAlong: maxA,
      });
    }

    // Merge consecutive tip runs separated ONLY by a narrow flex-tab relief slit (<= 1.0 mm along-gap)
    const mergedRuns: TipRun[] = [];
    for (const run of rawRuns) {
      const prev = mergedRuns[mergedRuns.length - 1];
      if (prev) {
        const gapAlong = Math.min(
          Math.abs(run.minAlong - prev.maxAlong),
          Math.abs(prev.minAlong - run.maxAlong)
        );
        const vertGap = run.startIdx - prev.endIdx - 1;
        if (gapAlong <= 1.05 && vertGap <= 4) {
          prev.endIdx = run.endIdx;
          prev.minAlong = Math.min(prev.minAlong, run.minAlong);
          prev.maxAlong = Math.max(prev.maxAlong, run.maxAlong);
          continue;
        }
      }
      mergedRuns.push({ ...run });
    }

    for (const run of mergedRuns) {
      // Skip full-edge straight sides (not protruding tabs)
      const tipSpan = run.maxAlong - run.minAlong;
      if (tipSpan < 1.5 || tipSpan > side.spanMax * 0.72) continue;

      // Walk backward from run.startIdx and forward from run.endIdx to find shoulder corners (step back)
      const findShoulder = (stepDir: -1 | 1, fromK: number): Point2D | null => {
        for (let step = 1; step <= 3; step++) {
          const p = pts[(nonTipStart + fromK + stepDir * step + n) % n];
          const d = side.distToEdge(p);
          if (d >= 1.15 && d <= 16.5) {
            return p;
          }
        }
        return null;
      };

      const shStart = findShoulder(-1, run.startIdx);
      const shEnd = findShoulder(1, run.endIdx);
      if (!shStart || !shEnd) continue;

      const dStart = side.distToEdge(shStart);
      const dEnd = side.distToEdge(shEnd);
      if (Math.abs(dStart - dEnd) > 0.25) continue;

      const depthMm = (dStart + dEnd) / 2;
      const tipStartPt = pts[(nonTipStart + run.startIdx) % n];
      const tipEndPt = pts[(nonTipStart + run.endIdx) % n];
      const driftStart = Math.abs(side.alongCoord(shStart) - side.alongCoord(tipStartPt));
      const driftEnd = Math.abs(side.alongCoord(shEnd) - side.alongCoord(tipEndPt));
      // Real mechanical tabs (90° straight, flex-tabs, or 45° chamfered) step inward steeply;
      // gentle rounded corners drift far along the edge relative to depth (e.g., > 2.5× depth).
      const maxChamferDrift = depthMm * 1.35 + 0.5;
      if (driftStart > maxChamferDrift || driftEnd > maxChamferDrift) continue;

      const baseSpan = Math.abs(side.alongCoord(shEnd) - side.alongCoord(shStart));
      if (baseSpan < 2.2 || baseSpan > side.spanMax * 0.78) continue;

      const pTipMid = pts[(nonTipStart + Math.floor((run.startIdx + run.endIdx) / 2)) % n];
      tabs.push({
        panelId: panel.id,
        panelLabel: panel.label,
        sheetIndex,
        depthMm,
        widthMm: baseSpan,
        cx: panel.nestedX + pTipMid.x,
        cy: panel.nestedY + pTipMid.y,
      });
    }
  }

  return tabs;
}

export function validatePanels(
  panels: CadPanel[],
  material: MaterialPreset,
  machine: MachineProfile,
  sheetConfig: SheetConfig = DEFAULT_SHEET_CONFIG
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seenSegments = new Set<string>();
  let dupCount = 0;
  let microCount = 0;

  const visiblePanels = panels.filter((p) => !p.hidden);

  // Precompute all open cut endpoints so we know if an open segment is stitchable to another
  const allOpenEndpoints = listOpenCutEndpoints(visiblePanels);

  // Collect assembly joints across panels for Rule 10 (cross-panel mating validation)
  const allTabs: DetectedEdgeTab[] = [];
  const allSlots: DetectedMortiseSlot[] = [];

  for (const panel of visiblePanels) {
    const pSheet = panel.sheetIndex ?? 0;
    const maxX = panel.nestedX + panel.widthMm;
    const maxY = panel.nestedY + panel.heightMm;

    // Rule 6A: Out of configured Sheet bounds (e.g. 400x400 mm)
    const fitsSheet =
      (panel.widthMm <= sheetConfig.widthMm && panel.heightMm <= sheetConfig.heightMm) ||
      (panel.heightMm <= sheetConfig.widthMm && panel.widthMm <= sheetConfig.heightMm);
    if (
      panel.nestedX < -0.05 ||
      panel.nestedY < -0.05 ||
      maxX > sheetConfig.widthMm + 0.05 ||
      maxY > sheetConfig.heightMm + 0.05
    ) {
      issues.push({
        id: `sheet-${panel.id}`,
        ruleCode: 'OUT_OF_SHEET',
        severity: 'critical',
        title: `Peça excede a chapa ${sheetConfig.widthMm}×${sheetConfig.heightMm} mm (Chapa ${pSheet + 1})`,
        message: `"${panel.label}" alcança ${maxX.toFixed(0)}×${maxY.toFixed(0)} mm na Chapa ${pSheet + 1}.`,
        suggestedFix: fitsSheet
          ? 'Clique em Auto-Corrigir para distribuir (com rotação 90° se necessário) em chapas sem cortar fora da borda.'
          : 'Reduza as dimensões da peça ou aumente o tamanho da chapa configurada.',
        locationMm: { x: panel.nestedX + panel.widthMm / 2, y: panel.nestedY + panel.heightMm / 2 },
        panelId: panel.id,
        sheetIndex: pSheet,
        autoFixable: fitsSheet,
      });
    }

    // Rule 6B: Out of physical machine bed bounds
    const fitsBed =
      (panel.widthMm <= machine.bedWidthMm && panel.heightMm <= machine.bedHeightMm) ||
      (panel.heightMm <= machine.bedWidthMm && panel.widthMm <= machine.bedHeightMm);
    if (
      panel.nestedX < -0.05 ||
      panel.nestedY < -0.05 ||
      maxX > machine.bedWidthMm + 0.05 ||
      maxY > machine.bedHeightMm + 0.05
    ) {
      issues.push({
        id: `bed-${panel.id}`,
        ruleCode: 'OUT_OF_BED',
        severity: 'critical',
        title: `Peça fora da área útil da máquina (${machine.bedWidthMm}×${machine.bedHeightMm} mm)`,
        message: `"${panel.label}" na Chapa ${pSheet + 1} ultrapassa a mesa física da ${machine.name}.`,
        suggestedFix: fitsBed
          ? 'Clique em Auto-Corrigir para reposicionar (ou rotacionar 90°) a peça dentro da mesa útil.'
          : 'Reduza a peça para caber na área útil da sua máquina laser.',
        locationMm: { x: panel.nestedX + panel.widthMm / 2, y: panel.nestedY + panel.heightMm / 2 },
        panelId: panel.id,
        sheetIndex: pSheet,
        autoFixable: fitsBed,
      });
    }

    // Rule 8 & 9: Structural Cutout Analysis (Floating Islands without support & Overlapping/Thin Bridges)
    const minSafeBridgeMm = Math.max(1.0, material.thicknessMm * 0.35);
    const { floatingIslands, bridgeRisks } = analyzePanelCutouts(panel, minSafeBridgeMm);

    for (const island of floatingIslands) {
      issues.push({
        id: `island-${panel.id}-${island.islandPathId}`,
        ruleCode: 'FLOATING_ISLAND',
        severity: 'critical',
        title: 'Vazado sem sustentação (miolo vai cair)',
        message: `Em "${panel.label}", o detalhe interno (${island.islandWidthMm.toFixed(1)}×${island.islandHeightMm.toFixed(1)} mm) está totalmente solto dentro do corte vazado e cairá após o corte.`,
        suggestedFix: 'Clique em Auto-Corrigir para criar uma ponte estrutural (stencil) segurando o miolo.',
        locationMm: island.locationMm,
        panelId: panel.id,
        pathId: island.islandPathId,
        sheetIndex: pSheet,
        autoFixable: true,
      });
    }

    for (const risk of bridgeRisks) {
      const pA = panel.paths.find((p) => p.id === risk.pathAId);
      const pB = panel.paths.find((p) => p.id === risk.pathBId);
      const bothSlots =
        Boolean(pA && isTrueRectangularSlot(pA.points)) &&
        Boolean(pB && isTrueRectangularSlot(pB.points));
      issues.push({
        id: `bridge-${panel.id}-${risk.pathAId}-${risk.pathBId}`,
        ruleCode: 'OVERLAPPING_CUTOUTS',
        severity: risk.overlapping ? 'critical' : 'warning',
        title: risk.overlapping
          ? 'Vazados se cruzam (risco de buraco único)'
          : 'Ponte fina demais entre vazados',
        message: risk.overlapping
          ? `Dois cortes vazados em "${panel.label}" se sobrepõem — a parede entre eles desaparecerá no corte.`
          : `Distância de apenas ${risk.minDistanceMm.toFixed(2)} mm entre dois vazados em "${panel.label}" (mínimo seguro: ${minSafeBridgeMm.toFixed(1)} mm). Risco de queimar e romper a ponte.`,
        suggestedFix: bothSlots
          ? 'Reposicione ou regenere a peça para aumentar a ponte entre os rasgos estruturais.'
          : risk.overlapping
            ? 'Clique em Auto-Corrigir para unir os vazados sobrepostos em um único contorno limpo.'
            : 'Clique em Auto-Corrigir para afastar os vazados e preservar a resistência do material.',
        locationMm: risk.locationMm,
        panelId: panel.id,
        pathId: risk.pathBId,
        sheetIndex: pSheet,
        autoFixable: !bothSlots,
      });
    }

    // Extract orthogonal tabs on this panel for Rule 10 (Joint integrity)
    const panelTabs = extractPanelOrthogonalTabs(panel);
    allTabs.push(...panelTabs);

    // Rule 10A: Tab/notch depth vs selected material thickness
    if (panelTabs.length >= 2) {
      const sortedDepths = panelTabs.map((t) => t.depthMm).sort((a, b) => a - b);
      const medianDepth = sortedDepths[Math.floor(sortedDepths.length / 2)];
      const depthDiff = Math.abs(medianDepth - material.thicknessMm);
      if (depthDiff > 0.65) {
        issues.push({
          id: `joint-depth-${panel.id}`,
          ruleCode: 'JOINT_MISMATCH',
          severity: 'critical',
          title: 'Profundidade do encaixe incompatível com o material',
          message: `Em "${panel.label}", as abas de encaixe medem ${medianDepth.toFixed(2)} mm, mas o material configurado tem ${material.thicknessMm.toFixed(2)} mm (diferença de ${depthDiff.toFixed(2)} mm). A peça não encaixará faceada.`,
          suggestedFix: `Selecione material de ${medianDepth.toFixed(1)} mm ou gere novamente o projeto para ${material.thicknessMm.toFixed(1)} mm antes de cortar.`,
          locationMm: { x: panelTabs[0].cx, y: panelTabs[0].cy },
          panelId: panel.id,
          detectedThicknessMm: Number(medianDepth.toFixed(2)),
          sheetIndex: pSheet,
          autoFixable: false,
        });
      }
    }

    for (const path of panel.paths) {
      if (path.ignored) continue;
      const pts = path.points;
      if (pts.length < 2) continue;

      const first = pts[0];
      const last = pts[pts.length - 1];
      const gap = Math.hypot(first.x - last.x, first.y - last.y);

      // Rule 1: Open cut path — ZERO TOLERANCE (always critical!)
      if (isOpenCutPath(path)) {
        const wStart = { x: panel.nestedX + first.x, y: panel.nestedY + first.y };
        const wEnd = { x: panel.nestedX + last.x, y: panel.nestedY + last.y };
        let nearestOtherDist = Infinity;
        for (const ep of allOpenEndpoints) {
          if (ep.sheetIndex !== pSheet) continue;
          if (ep.panelId === panel.id && ep.pathId === path.id) continue;
          const d1 = Math.hypot(ep.worldPt.x - wStart.x, ep.worldPt.y - wStart.y);
          const d2 = Math.hypot(ep.worldPt.x - wEnd.x, ep.worldPt.y - wEnd.y);
          if (d1 < nearestOtherDist) nearestOtherDist = d1;
          if (d2 < nearestOtherDist) nearestOtherDist = d2;
        }
        const segLen = pts.length === 2 ? gap : Infinity;
        const isTinyNoise = pts.length === 2 && segLen < 1.5;
        const stitchable = gap <= 25.0 || nearestOtherDist <= 12.0 || isTinyNoise;

        issues.push({
          id: `open-${panel.id}-${path.id}`,
          ruleCode: 'OPEN_PATH',
          severity: 'critical',
          title: 'Vetor de corte em aberto (fechamento incompleto)',
          message:
            nearestOtherDist < gap && nearestOtherDist < 50
              ? `Em "${panel.label}", vetor de corte desconectado a ${nearestOtherDist.toFixed(2)} mm de outro segmento — a peça não destacará da chapa.`
              : `Em "${panel.label}", contorno de corte aberto com falha de ${gap.toFixed(2)} mm — o laser pararia antes de fechar a peça.`,
          suggestedFix: stitchable
            ? 'Clique em Auto-Corrigir para fechar automaticamente com precisão de 0.00 mm ou use o Laço Unir.'
            : 'Use a ferramenta Laço Unir no canvas 2D circulando as pontas vermelhas para soldar o contorno.',
          locationMm: { x: panel.nestedX + last.x, y: panel.nestedY + last.y },
          panelId: panel.id,
          pathId: path.id,
          sheetIndex: pSheet,
          autoFixable: stitchable,
        });
      }

      // Compute path bounding box for hole/slot checks
      let pMinX = Infinity, pMinY = Infinity, pMaxX = -Infinity, pMaxY = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        if (pt.x < pMinX) pMinX = pt.x;
        if (pt.y < pMinY) pMinY = pt.y;
        if (pt.x > pMaxX) pMaxX = pt.x;
        if (pt.y > pMaxY) pMaxY = pt.y;

        if (i > 0) {
          const prev = pts[i - 1];
          const segLen = Math.hypot(pt.x - prev.x, pt.y - prev.y);

          // Rule 3: Micro-segments
          if (segLen > 0.001 && segLen < 0.18 && path.role === 'cut') {
            microCount++;
            if (microCount <= 3) {
              issues.push({
                id: `micro-${panel.id}-${path.id}-${i}`,
                ruleCode: 'MICRO_SEGMENT',
                severity: 'warning',
                title: 'Micro-segmento detectado (< 0.18 mm)',
                message: `Segmento de ${segLen.toFixed(3)} mm em "${panel.label}" desacelera o GRBL e pode carbonizar a borda.`,
                suggestedFix: 'Clique em Auto-Corrigir para limpar micro-segmentos e suavizar o corte.',
                locationMm: { x: panel.nestedX + pt.x, y: panel.nestedY + pt.y },
                panelId: panel.id,
                pathId: path.id,
                sheetIndex: pSheet,
                autoFixable: true,
              });
            }
          }

          // Rule 2: Duplicate overlapping lines (scoped per sheet!)
          if (segLen >= 0.4 && path.role === 'cut') {
            const key = `s${pSheet}:${segKey(
              panel.nestedX + prev.x,
              panel.nestedY + prev.y,
              panel.nestedX + pt.x,
              panel.nestedY + pt.y
            )}`;
            if (seenSegments.has(key)) {
              dupCount++;
              if (dupCount <= 4) {
                issues.push({
                  id: `dup-${panel.id}-${path.id}-${i}`,
                  ruleCode: 'DUPLICATE_SEGMENT',
                  severity: 'critical',
                  title: 'Linha de corte duplicada / sobreposta',
                  message: `Corte duplo detectado em "${panel.label}" — risco de queimadura excessiva e folga nos encaixes.`,
                  suggestedFix: 'Clique em Auto-Corrigir para eliminar linhas duplicadas mantendo apenas um passe limpo.',
                  locationMm: {
                    x: panel.nestedX + (prev.x + pt.x) / 2,
                    y: panel.nestedY + (prev.y + pt.y) / 2,
                  },
                  panelId: panel.id,
                  pathId: path.id,
                  sheetIndex: pSheet,
                  autoFixable: true,
                });
              }
            } else {
              seenSegments.add(key);
            }
          }
        }
      }

      const bw = pMaxX - pMinX;
      const bh = pMaxY - pMinY;

      // Rule 7: Tiny hole
      if (path.role === 'cut' && path.isHole && Math.max(bw, bh) < 1.2 && Math.max(bw, bh) > 0.05) {
        issues.push({
          id: `tiny-${panel.id}-${path.id}`,
          ruleCode: 'TINY_HOLE',
          severity: 'warning',
          title: 'Furo muito pequeno (< 1.2 mm)',
          message: `Furo de ${bw.toFixed(2)}×${bh.toFixed(2)} mm em "${panel.label}" pode fundir ou perder precisão com kerf de ${material.kerfMm} mm.`,
          suggestedFix: 'Clique em Auto-Corrigir para converter este micro-furo em gravação (evita fundir o material).',
          locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
          panelId: panel.id,
          pathId: path.id,
          sheetIndex: pSheet,
          autoFixable: true,
        });
      }

      const isDecor = isDecorativeSource(path.source);
      const isStructuralSlot =
        path.role === 'cut' &&
        Boolean(path.isHole) &&
        !isCalibrationOrTestPanel(panel) &&
        !isDecor &&
        isTrueRectangularSlot(pts) &&
        Math.abs(Math.min(bw, bh) - material.thicknessMm) < 1.1;

      // Rule 5: Slot vs material thickness/kerf compatibility (strictly true rectangular slots!)
      if (isStructuralSlot) {
        const minDim = Math.min(bw, bh);
        const maxDim = Math.max(bw, bh);
        const minMargin = Math.min(pMinX, pMinY, panel.widthMm - pMaxX, panel.heightMm - pMaxY);

        if (maxDim > minDim * 1.8) {
          // GOLDEN RULE: mortise slots MUST NEVER be smaller than programmed material thickness,
          // and must carry a light positive clearance (target = thickness + 0.10 mm).
          const targetSlotW = computeSafeSlotWidthMm(material.thicknessMm, 0.10);
          const clearanceOverMat = minDim - material.thicknessMm;

          allSlots.push({
            panelId: panel.id,
            panelLabel: panel.label,
            pathId: path.id,
            sheetIndex: pSheet,
            lengthMm: maxDim,
            widthMm: minDim,
            minMarginMm: minMargin,
            cx: panel.nestedX + (pMinX + pMaxX) / 2,
            cy: panel.nestedY + (pMinY + pMaxY) / 2,
            isRectLike: true,
          });

          if (clearanceOverMat < -0.005) {
            issues.push({
              id: `slot-tight-${panel.id}-${path.id}`,
              ruleCode: 'SLOT_KERF_MISMATCH',
              severity: 'critical',
              title: 'Furo/rasgo menor que a espessura da madeira (bloqueado)',
              message: `Rasgo de ${minDim.toFixed(2)} mm em "${panel.label}" está ${Math.abs(clearanceOverMat).toFixed(2)} mm abaixo da espessura programada (${material.thicknessMm.toFixed(2)} mm) — o encaixe ficará apertado ou vai quebrar a peça.`,
              suggestedFix: `Clique em Auto-Corrigir para abrir o rasgo para ${targetSlotW.toFixed(2)} mm (${material.thicknessMm.toFixed(2)} mm + folga leve de 0,10 mm).`,
              locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
              panelId: panel.id,
              pathId: path.id,
              sheetIndex: pSheet,
              autoFixable: true,
            });
          } else if (clearanceOverMat < 0.03) {
            issues.push({
              id: `slot-snug-${panel.id}-${path.id}`,
              ruleCode: 'SLOT_KERF_MISMATCH',
              severity: 'warning',
              title: 'Furo/rasgo muito justo (sem folga leve)',
              message: `Rasgo de ${minDim.toFixed(2)} mm em "${panel.label}" está praticamente sem folga para ${material.name} (${material.thicknessMm.toFixed(2)} mm).`,
              suggestedFix: `Clique em Auto-Corrigir para aplicar folga leve padrão (${targetSlotW.toFixed(2)} mm).`,
              locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
              panelId: panel.id,
              pathId: path.id,
              sheetIndex: pSheet,
              autoFixable: true,
            });
          } else if (clearanceOverMat > 0.55) {
            issues.push({
              id: `slot-loose-crit-${panel.id}-${path.id}`,
              ruleCode: 'SLOT_KERF_MISMATCH',
              severity: 'critical',
              title: 'Rasgo folgado demais (encaixe não trava)',
              message: `Rasgo de ${minDim.toFixed(2)} mm em "${panel.label}" para ${material.name} (${material.thicknessMm.toFixed(2)} mm) tem folga excessiva de +${clearanceOverMat.toFixed(2)} mm.`,
              suggestedFix: `Clique em Auto-Corrigir para ajustar o rasgo para ${targetSlotW.toFixed(2)} mm com folga leve controlada.`,
              locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
              panelId: panel.id,
              pathId: path.id,
              sheetIndex: pSheet,
              autoFixable: true,
            });
          }

          // Rule 10B: Slot dangerously close to or breaking through panel edge
          if (minMargin < 0.85) {
            issues.push({
              id: `slot-edge-${panel.id}-${path.id}`,
              ruleCode: 'JOINT_MISMATCH',
              severity: 'critical',
              title: 'Rasgo de encaixe rompe ou fragiliza a borda',
              message: `Rasgo em "${panel.label}" está a apenas ${Math.max(0, minMargin).toFixed(2)} mm da borda da peça — o encaixe vai quebrar ao montar.`,
              suggestedFix: 'Aumente a margem do rasgo ou regenere a peça com proporções seguras.',
              locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
              panelId: panel.id,
              pathId: path.id,
              sheetIndex: pSheet,
              autoFixable: false,
            });
          }
        }
      }

      // Rule 4: Thin bridge / wall near panel edge (excludes intentional T-slot bolt holes & already-reported slots)
      if (path.role === 'cut' && path.isHole && !isTSlotBoltHole(path) && !isStructuralSlot) {
        const minMargin = Math.min(pMinX, pMinY, panel.widthMm - pMaxX, panel.heightMm - pMaxY);
        const minSafeWall = Math.max(1.4, material.thicknessMm * 0.45);
        const canShift = !isDecor && canFitHoleInsidePanel(bw, bh, panel.widthMm, panel.heightMm, minSafeWall + 0.15);
        if (minMargin < 0.85) {
          issues.push({
            id: `wall-crit-${panel.id}-${path.id}`,
            ruleCode: 'THIN_WALL',
            severity: 'critical',
            title: 'Furo rompe ou encosta na borda externa',
            message: `Furo em "${panel.label}" está a apenas ${Math.max(0, minMargin).toFixed(2)} mm da borda externa (mínimo seguro: ${minSafeWall.toFixed(1)} mm) — risco de rasgar a peça.`,
            suggestedFix: canShift
              ? 'Clique em Auto-Corrigir para afastar o furo para dentro da margem segura.'
              : 'Reduza ou reposicione o furo manualmente para longe da borda.',
            locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
            panelId: panel.id,
            pathId: path.id,
            sheetIndex: pSheet,
            autoFixable: canShift,
          });
        } else if (minMargin < minSafeWall) {
          issues.push({
            id: `wall-${panel.id}-${path.id}`,
            ruleCode: 'THIN_WALL',
            severity: 'warning',
            title: 'Parede / ponte fina próxima à borda',
            message: `Distância de ${minMargin.toFixed(2)} mm entre furo e borda em "${panel.label}" (recomendado ≥ ${minSafeWall.toFixed(1)} mm para ${material.name}).`,
            suggestedFix: canShift
              ? 'Clique em Auto-Corrigir para afastar o furo para dentro da margem segura.'
              : 'Afaste o corte interno da borda para evitar que a parede parta no destaque.',
            locationMm: { x: panel.nestedX + pMinX, y: panel.nestedY + pMinY },
            panelId: panel.id,
            pathId: path.id,
            sheetIndex: pSheet,
            autoFixable: canShift,
          });
        }
      }
    }
  }

  // Rule 10C: Cross-panel mortise slot vs protruding tab width verification
  // Only evaluate when project has multi-panel tab-and-slot assembly (>= 2 panels with tabs AND >= 1 panel with slots)
  const panelsWithTabs = new Set(allTabs.map((t) => t.panelId));
  if (panelsWithTabs.size >= 2 && allSlots.length > 0) {
    let mismatchReported = 0;
    for (const slot of allSlots) {
      // Skip tiny fastener pockets (< 6.5 mm, e.g. M3 captive nut slots)
      if (slot.lengthMm < 6.5) continue;
      const otherTabs = allTabs.filter((t) => t.panelId !== slot.panelId);
      if (otherTabs.length === 0) continue;

      const hasMatchingTab = otherTabs.some((t) => Math.abs(t.widthMm - slot.lengthMm) <= 0.65);
      if (!hasMatchingTab) {
        let closestTab: DetectedEdgeTab | null = null;
        let closestRelDiff = Infinity;
        for (const tab of otherTabs) {
          const rel = Math.abs(tab.widthMm - slot.lengthMm) / Math.max(tab.widthMm, slot.lengthMm);
          if (rel < closestRelDiff) {
            closestRelDiff = rel;
            closestTab = tab;
          }
        }
        const canAutoCalibrate = Boolean(closestTab && closestRelDiff <= 0.22);
        mismatchReported++;
        if (mismatchReported <= 3) {
          issues.push({
            id: `joint-pair-${slot.panelId}-${slot.pathId}`,
            ruleCode: 'JOINT_MISMATCH',
            severity: 'critical',
            title: 'Rasgo sem aba correspondente nas outras peças',
            message: `Rasgo de ${slot.lengthMm.toFixed(1)}×${slot.widthMm.toFixed(2)} mm em "${slot.panelLabel}" não bate com nenhuma aba das outras peças — provável redimensionamento fora de proporção.`,
            suggestedFix:
              canAutoCalibrate && closestTab
                ? `Clique em Auto-Corrigir para recalibrar o comprimento do rasgo para ${(closestTab.widthMm + 0.10).toFixed(2)} mm (aba correspondente de ${closestTab.widthMm.toFixed(1)} mm).`
                : 'Desfaça o redimensionamento individual ou gere novamente o conjunto paramétrico para sincronizar todos os encaixes.',
            locationMm: { x: slot.cx, y: slot.cy },
            panelId: slot.panelId,
            pathId: slot.pathId,
            sheetIndex: slot.sheetIndex,
            autoFixable: canAutoCalibrate,
          });
        }
      }
    }
  }

  // Rule 11: Panel-to-Panel Overlap / Collision on the same cutting sheet
  const panelsBySheet = new Map<number, CadPanel[]>();
  for (const panel of visiblePanels) {
    const s = panel.sheetIndex ?? 0;
    const arr = panelsBySheet.get(s) ?? [];
    arr.push(panel);
    panelsBySheet.set(s, arr);
  }

  for (const [sheetIdx, sheetPanels] of panelsBySheet.entries()) {
    if (sheetPanels.length < 2) continue;
    const worldPolys = sheetPanels.map((p) => getPanelOuterContourWorld(p));
    let overlapCount = 0;

    for (let i = 0; i < sheetPanels.length; i++) {
      for (let j = i + 1; j < sheetPanels.length; j++) {
        const a = sheetPanels[i];
        const b = sheetPanels[j];
        const overlapX =
          Math.min(a.nestedX + a.widthMm, b.nestedX + b.widthMm) - Math.max(a.nestedX, b.nestedX);
        const overlapY =
          Math.min(a.nestedY + a.heightMm, b.nestedY + b.heightMm) - Math.max(a.nestedY, b.nestedY);
        if (overlapX <= 0.35 || overlapY <= 0.35) continue;

        const polyA = worldPolys[i];
        const polyB = worldPolys[j];
        const collides = polyA && polyB ? polygonsOverlapWorld(polyA, polyB) : true;
        if (!collides) continue;

        overlapCount++;
        if (overlapCount <= 4) {
          const midX =
            (Math.max(a.nestedX, b.nestedX) + Math.min(a.nestedX + a.widthMm, b.nestedX + b.widthMm)) / 2;
          const midY =
            (Math.max(a.nestedY, b.nestedY) + Math.min(a.nestedY + a.heightMm, b.nestedY + b.heightMm)) / 2;
          issues.push({
            id: `overlap-${a.id}-${b.id}`,
            ruleCode: 'PANEL_OVERLAP',
            severity: 'critical',
            title: `Peças sobrepostas na Chapa ${sheetIdx + 1}`,
            message: `"${a.label}" e "${b.label}" estão colidindo na Chapa ${sheetIdx + 1} (${overlapX.toFixed(1)}×${overlapY.toFixed(1)} mm) — o laser cortaria uma peça por cima da outra.`,
            suggestedFix: 'Clique em Auto-Corrigir para reorganizar todas as peças com espaçamento seguro.',
            locationMm: { x: midX, y: midY },
            panelId: a.id,
            sheetIndex: sheetIdx,
            autoFixable: true,
          });
        }
      }
    }
  }

  return issues;
}

export interface AutoFixResult {
  panels: CadPanel[];
  fixedCount: number;
  fixDetails: string[];
  resolvedCount: number;
  remainingCount: number;
}

function buildFallbackMaterial(material?: MaterialPreset): MaterialPreset {
  if (material) return material;
  return {
    id: 'fallback-mdf-3',
    name: 'MDF 3mm',
    category: 'mdf',
    thicknessMm: 3,
    kerfMm: 0.14,
    cutSpeedMmMin: 600,
    cutPowerPct: 85,
    cutPasses: 1,
    zStepMm: 0,
    engraveSpeedMmMin: 3000,
    engravePowerPct: 25,
    sheetCostPerM2: 45,
    colorHex: '#c8a675',
    edgeBurnHex: '#3b2410',
  };
}

function adjustSlotDimension(
  path: VectorPath,
  targetNarrowMm?: number,
  targetLongMm?: number
): VectorPath {
  const b = getPathBounds(path.points);
  const narrowIsX = b.width < b.height;
  const scaleX = narrowIsX
    ? targetNarrowMm !== undefined
      ? targetNarrowMm / Math.max(0.1, b.width)
      : 1
    : targetLongMm !== undefined
      ? targetLongMm / Math.max(0.1, b.width)
      : 1;
  const scaleY = !narrowIsX
    ? targetNarrowMm !== undefined
      ? targetNarrowMm / Math.max(0.1, b.height)
      : 1
    : targetLongMm !== undefined
      ? targetLongMm / Math.max(0.1, b.height)
      : 1;
  const adjusted = path.points.map((pt) => ({
    x: Number((b.cx + (pt.x - b.cx) * scaleX).toFixed(3)),
    y: Number((b.cy + (pt.y - b.cy) * scaleY).toFixed(3)),
  }));
  if (adjusted.length >= 3) {
    const first = adjusted[0];
    const last = adjusted[adjusted.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) > 0.002) {
      adjusted.push({ x: first.x, y: first.y });
    } else {
      adjusted[adjusted.length - 1] = { x: first.x, y: first.y };
    }
  }
  return { ...path, points: adjusted };
}

function shiftHoleInsideMargins(
  path: VectorPath,
  panelW: number,
  panelH: number,
  safeMargin: number
): { path: VectorPath; shifted: boolean } {
  const b = getPathBounds(path.points);
  if (!canFitHoleInsidePanel(b.width, b.height, panelW, panelH, safeMargin)) {
    return { path, shifted: false };
  }
  let dx = 0;
  let dy = 0;
  if (b.minX < safeMargin) dx = safeMargin - b.minX;
  else if (b.maxX > panelW - safeMargin) dx = panelW - safeMargin - b.maxX;
  if (b.minY < safeMargin) dy = safeMargin - b.minY;
  else if (b.maxY > panelH - safeMargin) dy = panelH - safeMargin - b.maxY;
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
    return { path, shifted: false };
  }
  const shiftedPts = path.points.map((pt) => ({
    x: Number((pt.x + dx).toFixed(3)),
    y: Number((pt.y + dy).toFixed(3)),
  }));
  if (path.closed && shiftedPts.length >= 3) {
    shiftedPts[shiftedPts.length - 1] = { ...shiftedPts[0] };
  }
  return { path: { ...path, points: shiftedPts }, shifted: true };
}

export function autoFixPanels(
  panels: CadPanel[],
  machine: MachineProfile,
  sheetConfig: SheetConfig = DEFAULT_SHEET_CONFIG,
  material?: MaterialPreset
): AutoFixResult {
  const evalMaterial = buildFallbackMaterial(material);
  const beforeIssues = validatePanels(panels, evalMaterial, machine, sheetConfig);
  const beforeCount = beforeIssues.length;

  let fixedCount = 0;
  let openStitchedCount = 0;
  let bridgesCreatedCount = 0;
  let cutoutsMergedCount = 0;
  let cutoutsSeparatedCount = 0;
  let duplicatesRemovedCount = 0;
  let slotsAdjustedCount = 0;
  let slotLengthsCalibratedCount = 0;
  let microCleanedCount = 0;
  let tinyHolesConvertedCount = 0;
  let thinWallsShiftedCount = 0;
  let sheetsRepacked = false;
  let rotatedForFit = false;
  let hadOverlapOverall = false;

  const thicknessMm = evalMaterial.thicknessMm;
  const kerfMm = evalMaterial.kerfMm;
  const minSafeBridgeMm = Math.max(1.0, thicknessMm * 0.35);
  const minSafeWall = Math.max(1.4, thicknessMm * 0.45);
  const stencilBridgeWidthMm = Math.max(2.0, thicknessMm * 0.78);
  const effW = Math.min(sheetConfig.widthMm, machine.bedWidthMm);
  const effH = Math.min(sheetConfig.heightMm, machine.bedHeightMm);

  let cleaned: CadPanel[] = panels.map((p) => ({
    ...p,
    paths: (p.paths ?? []).map((path) => ({
      ...path,
      points: (path.points ?? []).map((pt) => ({ ...pt })),
    })),
  }));

  // Multi-pass convergence loop (up to 3 passes so closing contours reveals & fixes downstream islands/micro-segments)
  for (let passIdx = 0; passIdx < 3; passIdx++) {
    let passFixed = 0;

    // 1. Order-independent duplicate & backtrack-spur removal BEFORE contour chaining!
    const dedupRes = stripDuplicateCutPaths(cleaned);
    if (dedupRes.removedCount > 0) {
      cleaned = dedupRes.panels;
      duplicatesRemovedCount += dedupRes.removedCount;
      fixedCount += dedupRes.removedCount;
      passFixed += dedupRes.removedCount;
    }

    // 2. Cross-panel open contour stitching BEFORE overlap re-nesting!
    const stitchRes = stitchOpenContoursAcrossPanels(cleaned, [0.5, 4.0, 12.0]);
    if (stitchRes.stitchedCount > 0) {
      cleaned = stitchRes.panels;
      openStitchedCount += stitchRes.stitchedCount;
      fixedCount += stitchRes.stitchedCount;
      passFixed += stitchRes.stitchedCount;
    }

    // 3. Per-panel cleanup, closure, islands, bridges, slots, tiny holes, and thin walls
    cleaned = cleaned.map((panel) => {
      try {
        let workingPaths = (panel.paths ?? [])
          .map((path) => {
            const pts = (path.points ?? []).filter(
              (pt) => pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)
            );
            if (pts.length < 2) return null;

            // Drop stray open cut noise lines (< 1.5 mm)
            if (
              isOpenCutPath(path) &&
              pts.length === 2 &&
              Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) < 1.5
            ) {
              fixedCount++;
              passFixed++;
              microCleanedCount++;
              return null;
            }

            if (path.role === 'cut' && !isDecorativeSource(path.source)) {
              const simplified = simplifyCollinearPoints(pts, Boolean(path.closed), 0.015);
              const microRes = removeMicroSegments(simplified, Boolean(path.closed), 0.20);
              if (microRes.removed > 0) {
                fixedCount += microRes.removed;
                passFixed += microRes.removed;
                microCleanedCount += microRes.removed;
              }
              return { ...path, points: microRes.points };
            }

            return { ...path, points: pts };
          })
          .filter((p): p is NonNullable<typeof p> => p !== null);

        // Stitch remaining intra-panel open cut contours (6 mm then 12 mm)
        const openBeforeStitch = workingPaths.filter((p) => isOpenCutPath(p)).length;
        if (openBeforeStitch > 0) {
          let stitched = chainOpenContours(workingPaths, 6.0);
          if (stitched.filter((p) => isOpenCutPath(p)).length > 1) {
            stitched = chainOpenContours(stitched, 12.0);
          }
          if (stitched.length < workingPaths.length) {
            const joinedDelta = workingPaths.length - stitched.length;
            fixedCount += joinedDelta;
            passFixed += joinedDelta;
            openStitchedCount += joinedDelta;
          }
          workingPaths = stitched;
        }

        // Close single remaining open cut contours with gap <= 25.0 mm (0.000 mm closure)
        workingPaths = workingPaths.map((path) => {
          if (path.role === 'cut' && path.points.length >= 3 && isOpenCutPath(path)) {
            const pts = [...path.points];
            const gap = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
            if (gap <= 25.0) {
              if (gap <= 0.6) {
                pts[pts.length - 1] = { x: pts[0].x, y: pts[0].y };
              } else {
                pts.push({ x: pts[0].x, y: pts[0].y });
              }
              fixedCount++;
              passFixed++;
              openStitchedCount++;
              return { ...path, points: pts, closed: true };
            }
          }
          return path;
        });

        // Re-tag inner holes before cutout support analysis
        workingPaths = tagInnerHoles(workingPaths);

        // 4. Auto-fix FLOATING_ISLAND (up to 40 islands per panel)
        let tempPanel: CadPanel = { ...panel, paths: workingPaths };
        for (let islandPass = 0; islandPass < 40; islandPass++) {
          const { floatingIslands } = analyzePanelCutouts(tempPanel, minSafeBridgeMm);
          if (floatingIslands.length === 0) break;

          const target = floatingIslands[0];
          const holeIdx = tempPanel.paths.findIndex((p) => p.id === target.enclosingHolePathId);
          const islandIdx = tempPanel.paths.findIndex((p) => p.id === target.islandPathId);
          if (holeIdx < 0 || islandIdx < 0) break;

          const holePath = tempPanel.paths[holeIdx];
          const islandPath = tempPanel.paths[islandIdx];
          const bridgedPts = insertStencilSupportBridge(
            holePath.points,
            islandPath.points,
            stencilBridgeWidthMm
          );

          const updatedPaths = tempPanel.paths
            .map((p, idx) =>
              idx === holeIdx ? { ...p, points: bridgedPts, closed: true, isHole: true } : p
            )
            .filter((_, idx) => idx !== islandIdx);

          tempPanel = { ...tempPanel, paths: tagInnerHoles(updatedPaths) };
          fixedCount++;
          passFixed++;
          bridgesCreatedCount++;
        }

        // 5. Auto-fix OVERLAPPING_CUTOUTS (boolean union) & thin bridges (iterative separate/shrink)
        const bridgeRes = repairPanelBridgeRisks(tempPanel, minSafeBridgeMm, thicknessMm);
        if (bridgeRes.fixedCount > 0) {
          tempPanel = bridgeRes.panel;
          fixedCount += bridgeRes.fixedCount;
          passFixed += bridgeRes.fixedCount;
          cutoutsMergedCount += bridgeRes.mergedCount;
          cutoutsSeparatedCount += bridgeRes.separatedCount;
        }

        // 6. Auto-calibrate true rectangular mortise slots (NEVER < thickness, always +0.10 mm clearance)
        if (material && !isCalibrationOrTestPanel(tempPanel)) {
          const targetSlotW = computeSafeSlotWidthMm(material.thicknessMm, 0.10);
          tempPanel = {
            ...tempPanel,
            paths: tempPanel.paths.map((p) => {
              if (
                p.role !== 'cut' ||
                !p.isHole ||
                !p.closed ||
                isDecorativeSource(p.source) ||
                !isTrueRectangularSlot(p.points)
              ) {
                return p;
              }
              const b = getPathBounds(p.points);
              const minDim = Math.min(b.width, b.height);
              const maxDim = Math.max(b.width, b.height);
              if (maxDim <= minDim * 1.8 || Math.abs(minDim - material.thicknessMm) >= 1.1) {
                return p;
              }
              const clearanceOverMat = minDim - material.thicknessMm;
              if (clearanceOverMat >= 0.03 && clearanceOverMat <= 0.55) return p;

              slotsAdjustedCount++;
              fixedCount++;
              passFixed++;
              return adjustSlotDimension(p, targetSlotW, undefined);
            }),
          };
        }

        // 7. Auto-convert TINY_HOLE (< 1.2 mm) to engrave & shift non-slot THIN_WALL holes inside safe margin
        tempPanel = {
          ...tempPanel,
          paths: tempPanel.paths.map((p) => {
            if (p.ignored || p.role !== 'cut' || !p.isHole) return p;
            const b = getPathBounds(p.points);
            if (Math.max(b.width, b.height) < 1.2 && Math.max(b.width, b.height) > 0.05) {
              tinyHolesConvertedCount++;
              fixedCount++;
              passFixed++;
              return { ...p, role: 'engrave', layerId: 'layer-engrave', isHole: false };
            }
            const isSlot =
              !isCalibrationOrTestPanel(tempPanel) &&
              !isDecorativeSource(p.source) &&
              isTrueRectangularSlot(p.points) &&
              Math.abs(Math.min(b.width, b.height) - thicknessMm) < 1.1;
            if (!isSlot && !isTSlotBoltHole(p) && !isDecorativeSource(p.source)) {
              const minMargin = Math.min(b.minX, b.minY, tempPanel.widthMm - b.maxX, tempPanel.heightMm - b.maxY);
              if (minMargin < minSafeWall) {
                const res = shiftHoleInsideMargins(p, tempPanel.widthMm, tempPanel.heightMm, minSafeWall + 0.15);
                if (res.shifted) {
                  thinWallsShiftedCount++;
                  fixedCount++;
                  passFixed++;
                  return res.path;
                }
              }
            }
            return p;
          }),
        };

        return tempPanel;
      } catch {
        return panel;
      }
    });

    // 6B. Cross-panel Rule 10C slot length calibration (only when unambiguous tab exists within ±22%)
    const allTabs: DetectedEdgeTab[] = [];
    for (const panel of cleaned) {
      allTabs.push(...extractPanelOrthogonalTabs(panel));
    }
    const panelsWithTabs = new Set(allTabs.map((t) => t.panelId));
    if (panelsWithTabs.size >= 2) {
      cleaned = cleaned.map((panel) => {
        if (panel.hidden || isCalibrationOrTestPanel(panel)) return panel;
        const otherTabs = allTabs.filter((t) => t.panelId !== panel.id);
        if (otherTabs.length === 0) return panel;
        return {
          ...panel,
          paths: panel.paths.map((p) => {
            if (
              p.ignored ||
              p.role !== 'cut' ||
              !p.isHole ||
              !p.closed ||
              isDecorativeSource(p.source) ||
              !isTrueRectangularSlot(p.points)
            ) {
              return p;
            }
            const b = getPathBounds(p.points);
            const minDim = Math.min(b.width, b.height);
            const maxDim = Math.max(b.width, b.height);
            if (maxDim < 6.5 || Math.abs(minDim - thicknessMm) >= 1.1) return p;
            if (otherTabs.some((t) => Math.abs(t.widthMm - maxDim) <= 0.65)) return p;
            let closest: DetectedEdgeTab | null = null;
            let relDiff = Infinity;
            for (const tab of otherTabs) {
              const r = Math.abs(tab.widthMm - maxDim) / Math.max(tab.widthMm, maxDim);
              if (r < relDiff) {
                relDiff = r;
                closest = tab;
              }
            }
            if (closest && relDiff <= 0.22) {
              slotLengthsCalibratedCount++;
              fixedCount++;
              passFixed++;
              return adjustSlotDimension(p, undefined, closest.widthMm + 0.10);
            }
            return p;
          }),
        };
      });
    }

    // 8. Re-nest across sheets if out of bounds OR overlapping (with 90° rotation if required to fit)
    const outOfBounds = cleaned.some(
      (p) =>
        !p.hidden &&
        (p.nestedX < -0.05 ||
          p.nestedY < -0.05 ||
          p.nestedX + p.widthMm > effW + 0.05 ||
          p.nestedY + p.heightMm > effH + 0.05)
    );

    let hasOverlap = false;
    for (let i = 0; i < cleaned.length && !hasOverlap; i++) {
      const a = cleaned[i];
      if (a.hidden) continue;
      for (let j = i + 1; j < cleaned.length; j++) {
        const b = cleaned[j];
        if (b.hidden || (a.sheetIndex ?? 0) !== (b.sheetIndex ?? 0)) continue;
        const ox =
          Math.min(a.nestedX + a.widthMm, b.nestedX + b.widthMm) - Math.max(a.nestedX, b.nestedX);
        const oy =
          Math.min(a.nestedY + a.heightMm, b.nestedY + b.heightMm) - Math.max(a.nestedY, b.nestedY);
        if (ox > 0.35 && oy > 0.35) {
          const polyA = getPanelOuterContourWorld(a);
          const polyB = getPanelOuterContourWorld(b);
          if (!polyA || !polyB || polygonsOverlapWorld(polyA, polyB)) {
            hasOverlap = true;
            break;
          }
        }
      }
    }

    if (outOfBounds || hasOverlap) {
      const needsRotation = cleaned.some(
        (p) =>
          !p.hidden &&
          (p.widthMm > effW || p.heightMm > effH) &&
          p.heightMm <= effW &&
          p.widthMm <= effH
      );
      cleaned = packPanelsIntoSheets(
        cleaned,
        {
          ...sheetConfig,
          widthMm: effW,
          heightMm: effH,
        },
        { allowRotation: needsRotation }
      );
      fixedCount++;
      passFixed++;
      sheetsRepacked = true;
      if (needsRotation) rotatedForFit = true;
      if (hasOverlap) hadOverlapOverall = true;
    }

    if (passFixed === 0) break;
    const afterPassIssues = validatePanels(cleaned, evalMaterial, machine, sheetConfig);
    if (!afterPassIssues.some((i) => i.autoFixable)) break;
  }

  const afterIssues = validatePanels(cleaned, evalMaterial, machine, sheetConfig);
  const remainingCount = afterIssues.length;
  const resolvedCount = Math.max(0, beforeCount - remainingCount);

  const fixDetails: string[] = [];
  if (openStitchedCount > 0) {
    fixDetails.push(`${openStitchedCount} vetor(es) aberto(s) fechado(s) com 0.00 mm de folga`);
  }
  if (bridgesCreatedCount > 0) {
    fixDetails.push(
      `${bridgesCreatedCount} ponte(s) de sustentação criada(s) (${stencilBridgeWidthMm.toFixed(1)} mm) para evitar miolos soltos`
    );
  }
  if (cutoutsMergedCount > 0) {
    fixDetails.push(`${cutoutsMergedCount} vazado(s) sobreposto(s) unido(s) via booleano`);
  }
  if (cutoutsSeparatedCount > 0) {
    fixDetails.push(`${cutoutsSeparatedCount} ponte(s) fina(s) entre vazados reforçada(s)`);
  }
  if (duplicatesRemovedCount > 0) {
    fixDetails.push(`${duplicatesRemovedCount} linha(s) duplicada(s)/espora(s) removida(s)`);
  }
  if (slotsAdjustedCount > 0) {
    fixDetails.push(`${slotsAdjustedCount} rasgo(s) de encaixe calibrado(s) para kerf ${kerfMm.toFixed(2)} mm`);
  }
  if (slotLengthsCalibratedCount > 0) {
    fixDetails.push(`${slotLengthsCalibratedCount} comprimento(s) de rasgo sincronizado(s) com abas correspondentes`);
  }
  if (tinyHolesConvertedCount > 0) {
    fixDetails.push(`${tinyHolesConvertedCount} micro-furo(s) (< 1.2 mm) convertido(s) em gravação`);
  }
  if (thinWallsShiftedCount > 0) {
    fixDetails.push(`${thinWallsShiftedCount} furo(s) afastado(s) da borda externa`);
  }
  if (microCleanedCount > 0) {
    fixDetails.push(`${microCleanedCount} micro-segmento(s) limpo(s)`);
  }
  if (sheetsRepacked) {
    fixDetails.push(
      rotatedForFit
        ? 'Peças reorganizadas e rotacionadas 90° para caber na chapa'
        : hadOverlapOverall
          ? 'Peças sobrepostas reorganizadas sem colisão nas chapas'
          : 'Peças redistribuídas automaticamente dentro dos limites das chapas'
    );
  }

  return { panels: cleaned, fixedCount, fixDetails, resolvedCount, remainingCount };
}

/**
 * Surgical single-issue auto-fixer invoked directly from an individual ValidationIssue card.
 */
export function autoFixSingleIssue(
  panels: CadPanel[],
  issue: ValidationIssue,
  machine: MachineProfile,
  sheetConfig: SheetConfig = DEFAULT_SHEET_CONFIG,
  material?: MaterialPreset
): AutoFixResult {
  const evalMaterial = buildFallbackMaterial(material);
  const beforeCount = validatePanels(panels, evalMaterial, machine, sheetConfig).length;

  // Cross-panel rules run full autoFixPanels so stitching/packing/matching stays consistent
  if (
    issue.ruleCode === 'OUT_OF_SHEET' ||
    issue.ruleCode === 'OUT_OF_BED' ||
    issue.ruleCode === 'PANEL_OVERLAP' ||
    issue.ruleCode === 'DUPLICATE_SEGMENT' ||
    issue.ruleCode === 'JOINT_MISMATCH' ||
    !issue.panelId
  ) {
    return autoFixPanels(panels, machine, sheetConfig, material);
  }

  const thicknessMm = evalMaterial.thicknessMm;
  const minSafeBridgeMm = Math.max(1.0, thicknessMm * 0.35);
  const minSafeWall = Math.max(1.4, thicknessMm * 0.45);
  const stencilBridgeWidthMm = Math.max(2.0, thicknessMm * 0.78);
  const targetSlotW = computeSafeSlotWidthMm(thicknessMm, 0.10);

  let fixedCount = 0;
  const fixDetails: string[] = [];

  if (issue.ruleCode === 'OPEN_PATH') {
    const stitchRes = stitchOpenContoursAcrossPanels(panels, [0.5, 4.0, 12.0]);
    let next = stitchRes.panels;
    if (stitchRes.stitchedCount > 0) {
      fixedCount += stitchRes.stitchedCount;
      fixDetails.push(`${stitchRes.stitchedCount} vetor(es) aberto(s) unido(s)`);
    }
    next = next.map((p) => {
      if (p.id !== issue.panelId) return p;
      const paths = p.paths
        .map((path) => {
          if (issue.pathId && path.id !== issue.pathId) return path;
          if (!isOpenCutPath(path)) return path;
          if (path.points.length === 2 && Math.hypot(path.points[1].x - path.points[0].x, path.points[1].y - path.points[0].y) < 1.5) {
            fixedCount++;
            fixDetails.push(`Ruído solto removido em "${p.label}"`);
            return null;
          }
          const gap = Math.hypot(
            path.points[0].x - path.points[path.points.length - 1].x,
            path.points[0].y - path.points[path.points.length - 1].y
          );
          if (path.points.length >= 3 && gap <= 25.0) {
            const pts = [...path.points];
            if (gap <= 0.6) pts[pts.length - 1] = { ...pts[0] };
            else pts.push({ ...pts[0] });
            fixedCount++;
            fixDetails.push(`Contorno fechado (0.00 mm) em "${p.label}"`);
            return { ...path, points: pts, closed: true };
          }
          return path;
        })
        .filter((x): x is VectorPath => x !== null);
      return { ...p, paths: tagInnerHoles(paths) };
    });
    const remainingCount = validatePanels(next, evalMaterial, machine, sheetConfig).length;
    return {
      panels: next,
      fixedCount,
      fixDetails,
      resolvedCount: Math.max(0, beforeCount - remainingCount),
      remainingCount,
    };
  }

  const nextPanels = panels.map((p) => {
    if (p.id !== issue.panelId) return p;
    if (issue.ruleCode === 'FLOATING_ISLAND') {
      const { floatingIslands } = analyzePanelCutouts(p, minSafeBridgeMm);
      const target =
        floatingIslands.find((f) => !issue.pathId || f.islandPathId === issue.pathId) ??
        floatingIslands[0];
      if (!target) return p;
      const holeIdx = p.paths.findIndex((x) => x.id === target.enclosingHolePathId);
      const islandIdx = p.paths.findIndex((x) => x.id === target.islandPathId);
      if (holeIdx < 0 || islandIdx < 0) return p;
      const bridgedPts = insertStencilSupportBridge(
        p.paths[holeIdx].points,
        p.paths[islandIdx].points,
        stencilBridgeWidthMm
      );
      const updated = p.paths
        .map((x, idx) => (idx === holeIdx ? { ...x, points: bridgedPts, closed: true, isHole: true } : x))
        .filter((_, idx) => idx !== islandIdx);
      fixedCount++;
      fixDetails.push(`Ponte stencil (${stencilBridgeWidthMm.toFixed(1)} mm) criada em "${p.label}"`);
      return { ...p, paths: tagInnerHoles(updated) };
    }
    if (issue.ruleCode === 'OVERLAPPING_CUTOUTS') {
      const res = repairPanelBridgeRisks(p, minSafeBridgeMm, thicknessMm);
      if (res.fixedCount > 0) {
        fixedCount += res.fixedCount;
        fixDetails.push(
          res.mergedCount > 0
            ? `Vazados sobrepostos unidos em "${p.label}"`
            : `Ponte entre vazados reforçada em "${p.label}"`
        );
      }
      return res.panel;
    }
    if (issue.ruleCode === 'MICRO_SEGMENT') {
      const paths = p.paths.map((path) => {
        if (issue.pathId && path.id !== issue.pathId) return path;
        const r = removeMicroSegments(path.points, Boolean(path.closed), 0.20);
        if (r.removed > 0) {
          fixedCount += r.removed;
          fixDetails.push(`${r.removed} micro-segmento(s) removido(s) em "${p.label}"`);
        }
        return { ...path, points: r.points };
      });
      return { ...p, paths };
    }
    if (issue.ruleCode === 'SLOT_KERF_MISMATCH') {
      const paths = p.paths.map((path) => {
        if (issue.pathId && path.id !== issue.pathId) return path;
        if (!isTrueRectangularSlot(path.points)) return path;
        fixedCount++;
        fixDetails.push(`Rasgo calibrado para ${targetSlotW.toFixed(2)} mm em "${p.label}"`);
        return adjustSlotDimension(path, targetSlotW, undefined);
      });
      return { ...p, paths };
    }
    if (issue.ruleCode === 'TINY_HOLE') {
      const paths = p.paths.map((path) => {
        if (issue.pathId && path.id !== issue.pathId) return path;
        fixedCount++;
        fixDetails.push(`Micro-furo convertido em gravação em "${p.label}"`);
        return { ...path, role: 'engrave' as const, layerId: 'layer-engrave', isHole: false };
      });
      return { ...p, paths };
    }
    if (issue.ruleCode === 'THIN_WALL') {
      const paths = p.paths.map((path) => {
        if (issue.pathId && path.id !== issue.pathId) return path;
        const r = shiftHoleInsideMargins(path, p.widthMm, p.heightMm, minSafeWall + 0.15);
        if (r.shifted) {
          fixedCount++;
          fixDetails.push(`Furo afastado da borda externa em "${p.label}"`);
        }
        return r.path;
      });
      return { ...p, paths };
    }
    return p;
  });

  const remainingCount = validatePanels(nextPanels, evalMaterial, machine, sheetConfig).length;
  return {
    panels: nextPanels,
    fixedCount,
    fixDetails,
    resolvedCount: Math.max(0, beforeCount - remainingCount),
    remainingCount,
  };
}

/**
 * Unified Pre-Cut Quality Gate:
 * Combines deterministic CAD/mechanical joint & closure validation with live G-Code verification.
 * Any critical closure, joint, structural, overlap, or bed-limit error HARD-BLOCKS cutting
 * and provides guided fixes so no material is wasted.
 */
export function evaluatePreCutSafetyGate(params: {
  validationIssues: ValidationIssue[];
  gcodeProgram: GCodeProgram;
  activeSheetIndex: number;
  material: MaterialPreset;
  machine: MachineProfile;
}): PreCutGateReport {
  const { validationIssues, gcodeProgram, activeSheetIndex, material, machine } = params;

  const blockers: PreCutGateBlocker[] = [];
  const warnings: PreCutGateBlocker[] = [];

  // Scope CAD issues for active sheet vs other sheets
  for (const issue of validationIssues) {
    const isActiveSheet =
      issue.sheetIndex === undefined || issue.sheetIndex === activeSheetIndex;
    const item: PreCutGateBlocker = {
      id: `cad-${issue.id}`,
      source: 'cad',
      code: issue.ruleCode,
      title: isActiveSheet ? issue.title : `[Chapa ${(issue.sheetIndex ?? 0) + 1}] ${issue.title}`,
      message: issue.message,
      suggestedFix:
        issue.suggestedFix ??
        (issue.autoFixable
          ? 'Clique em Auto-Corrigir para resolver automaticamente.'
          : 'Revise a geometria destacada no canvas 2D antes de cortar.'),
      autoFixable: issue.autoFixable,
      issueId: issue.id,
      panelId: issue.panelId,
      sheetIndex: issue.sheetIndex,
    };

    if (issue.severity === 'critical' && isActiveSheet) {
      blockers.push(item);
    } else if (issue.severity === 'critical' && !isActiveSheet) {
      warnings.push({
        ...item,
        message: `${issue.message} (Afeta a Chapa ${(issue.sheetIndex ?? 0) + 1}; corrija antes de cortar aquela chapa.)`,
      });
    } else if (issue.severity === 'warning' && isActiveSheet) {
      warnings.push(item);
    }
  }

  // Merge G-Code lint issues (deduplicating OPEN_CUT_LOOP if OPEN_PATH already listed on active sheet)
  const hasCadOpenPath = blockers.some((b) => b.code === 'OPEN_PATH');
  for (let idx = 0; idx < gcodeProgram.lintIssues.length; idx++) {
    const lint = gcodeProgram.lintIssues[idx];
    if (lint.code === 'OPEN_CUT_LOOP' && hasCadOpenPath) continue;

    const item: PreCutGateBlocker = {
      id: `gcode-${lint.code}-${lint.lineNumber}-${idx}`,
      source: 'gcode',
      code: lint.code,
      title:
        lint.code === 'OPEN_CUT_LOOP'
          ? 'Contorno aberto detectado no G-Code'
          : lint.code.startsWith('OUT_OF_BED')
            ? 'Trajetória G-Code fora da mesa'
            : `Alerta G-Code (${lint.code})`,
      message: `Linha ${lint.lineNumber}: ${lint.message}`,
      suggestedFix:
        lint.code === 'OPEN_CUT_LOOP'
          ? 'Use Auto-Corrigir ou o Laço Unir para fechar todos os vetores antes de cortar.'
          : lint.code.startsWith('OUT_OF_BED')
            ? 'Clique em Auto-Corrigir para enquadrar o projeto dentro da mesa útil ou mude o ponto de origem.'
            : 'Verifique a configuração da máquina/pós-processador antes de cortar.',
      autoFixable: lint.code === 'OPEN_CUT_LOOP' || lint.code.startsWith('OUT_OF_BED'),
      sheetIndex: activeSheetIndex,
    };

    if (lint.severity === 'critical') {
      blockers.push(item);
    } else if (lint.severity === 'warning') {
      warnings.push(item);
    }
  }

  const countIn = (list: PreCutGateBlocker[], codes: string[]) =>
    list.filter((x) => codes.includes(x.code)).length;

  const closureFails = countIn(blockers, ['OPEN_PATH', 'OPEN_CUT_LOOP']);
  const closureWarns = countIn(warnings, ['OPEN_PATH', 'OPEN_CUT_LOOP']);

  const jointFails = countIn(blockers, ['JOINT_MISMATCH', 'SLOT_KERF_MISMATCH']);
  const jointWarns = countIn(warnings, ['JOINT_MISMATCH', 'SLOT_KERF_MISMATCH', 'THIN_WALL']);

  const structFails = countIn(blockers, [
    'FLOATING_ISLAND',
    'OVERLAPPING_CUTOUTS',
    'DUPLICATE_SEGMENT',
    'PANEL_OVERLAP',
  ]);
  const structWarns = countIn(warnings, [
    'FLOATING_ISLAND',
    'OVERLAPPING_CUTOUTS',
    'DUPLICATE_SEGMENT',
    'PANEL_OVERLAP',
    'MICRO_SEGMENT',
    'TINY_HOLE',
  ]);

  const machineFails =
    countIn(blockers, ['OUT_OF_SHEET', 'OUT_OF_BED']) +
    blockers.filter((b) => b.source === 'gcode' && b.code !== 'OPEN_CUT_LOOP').length;
  const machineWarns =
    countIn(warnings, ['OUT_OF_SHEET', 'OUT_OF_BED']) +
    warnings.filter((w) => w.source === 'gcode' && w.code !== 'OPEN_CUT_LOOP').length;

  const pillars: PreCutGatePillar[] = [
    {
      id: 'closure',
      label: 'Fechamento de Vetores',
      status: closureFails > 0 ? 'fail' : closureWarns > 0 ? 'warning' : 'pass',
      detail:
        closureFails > 0
          ? `${closureFails} vetor(es) aberto(s) — corte bloqueado`
          : 'Todos os contornos fechados (0.00 mm)',
      issueCount: closureFails + closureWarns,
    },
    {
      id: 'joints',
      label: 'Encaixes & Kerf',
      status: jointFails > 0 ? 'fail' : jointWarns > 0 ? 'warning' : 'pass',
      detail:
        jointFails > 0
          ? `${jointFails} erro(s) crítico(s) de encaixe`
          : jointWarns > 0
            ? `${jointWarns} ajuste(s) recomendado(s) p/ ${material.thicknessMm} mm`
            : `Calibrado p/ ${material.thicknessMm} mm (kerf ${material.kerfMm.toFixed(2)} mm)`,
      issueCount: jointFails + jointWarns,
    },
    {
      id: 'structure',
      label: 'Estrutura & Chapa',
      status: structFails > 0 ? 'fail' : structWarns > 0 ? 'warning' : 'pass',
      detail:
        structFails > 0
          ? `${structFails} falha(s) (ilha solta, duplicata ou colisão)`
          : structWarns > 0
            ? `${structWarns} ponto(s) de atenção na geometria`
            : 'Sem colisão, sem corte duplo e sem miolos soltos',
      issueCount: structFails + structWarns,
    },
    {
      id: 'machine',
      label: 'Mesa & G-Code',
      status: machineFails > 0 ? 'fail' : machineWarns > 0 ? 'warning' : 'pass',
      detail:
        machineFails > 0
          ? `${machineFails} violação(ões) de limite ou segurança`
          : `Dentro de ${machine.bedWidthMm}×${machine.bedHeightMm} mm · M5 verificado`,
      issueCount: machineFails + machineWarns,
    },
  ];

  const canCut = blockers.length === 0;
  const status: PreCutGateReport['status'] =
    blockers.length > 0 ? 'blocked' : warnings.length > 0 ? 'warnings' : 'approved';
  const autoFixableCount =
    blockers.filter((b) => b.autoFixable).length + warnings.filter((w) => w.autoFixable).length;

  const summary =
    status === 'blocked'
      ? `Corte bloqueado: ${blockers.length} problema(s) crítico(s) impedem um corte seguro (zero desperdício).`
      : status === 'warnings'
        ? `Corte liberado com ${warnings.length} aviso(s) recomendados para revisão.`
        : 'Corte aprovado: fechamentos perfeitos, encaixes calibrados e trajetória verificada.';

  return {
    status,
    canCut,
    pillars,
    blockers,
    warnings,
    autoFixableCount,
    openVectorCount: closureFails + closureWarns,
    jointIssueCount: jointFails + jointWarns,
    summary,
  };
}

/**
 * Inspired by Andys-3D-World/cnc-craft (Cost Calculator) + grbl/grbl ($120 acceleration corner time)
 */
export function calculateCostAndTime(
  panels: CadPanel[],
  layers: CutLayerConfig[],
  material: MaterialPreset,
  machine: MachineProfile
): CostAndTimeMetrics {
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  let totalCutLengthMm = 0;
  let totalEngraveLengthMm = 0;
  let totalRapidLengthMm = 0;
  let estimatedSeconds = 0;
  let nodeCount = 0;

  let minX = Infinity, minY = Infinity, maxX = 0, maxY = 0;
  let lastX = 0;
  let lastY = 0;
  let panelAreaMm2 = 0;

  for (const panel of panels) {
    panelAreaMm2 += panel.widthMm * panel.heightMm;
    if (panel.nestedX < minX) minX = panel.nestedX;
    if (panel.nestedY < minY) minY = panel.nestedY;
    if (panel.nestedX + panel.widthMm > maxX) maxX = panel.nestedX + panel.widthMm;
    if (panel.nestedY + panel.heightMm > maxY) maxY = panel.nestedY + panel.heightMm;

    for (const path of panel.paths) {
      const layer = layerMap.get(path.layerId);
      if (layer && !layer.enabled) continue;
      const pts = path.points;
      if (pts.length < 2) continue;

      nodeCount += pts.length;
      const passes = layer?.passes ?? 1;
      const feedMmSec = Math.max(1, (layer?.speedMmMin ?? material.cutSpeedMmMin) / 60);
      const rapidMmSec = Math.max(10, machine.rapidSpeedMmMin / 60);

      // Rapid move to start
      const sx = panel.nestedX + pts[0].x;
      const sy = panel.nestedY + pts[0].y;
      const rapidD = Math.hypot(sx - lastX, sy - lastY);
      totalRapidLengthMm += rapidD;
      estimatedSeconds += rapidD / rapidMmSec;

      let pathLen = 0;
      let cornerCount = 0;
      for (let i = 1; i < pts.length; i++) {
        pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        if (i >= 2) cornerCount++;
      }

      const totalPassLen = pathLen * passes;
      if (path.role === 'cut') {
        totalCutLengthMm += totalPassLen;
      } else {
        totalEngraveLengthMm += totalPassLen;
      }

      // GRBL acceleration/deceleration penalty at sharp corners based on $120
      const accelPenaltyPerCorner = Math.min(0.14, feedMmSec / Math.max(50, machine.accelMmS2));
      estimatedSeconds += totalPassLen / feedMmSec + cornerCount * passes * accelPenaltyPerCorner * 0.45;

      const ex = panel.nestedX + pts[pts.length - 1].x;
      const ey = panel.nestedY + pts[pts.length - 1].y;
      lastX = ex;
      lastY = ey;
    }
  }

  const boundingWidthMm = Number.isFinite(minX) ? Math.max(0, maxX - minX) : 0;
  const boundingHeightMm = Number.isFinite(minY) ? Math.max(0, maxY - minY) : 0;
  const sheetAreaM2 = ((boundingWidthMm + 16) * (boundingHeightMm + 16)) / 1_000_000;
  const bboxAreaMm2 = Math.max(1, boundingWidthMm * boundingHeightMm);
  const sheetUtilizationPct = Math.min(100, Math.round((panelAreaMm2 / bboxAreaMm2) * 100));

  const estimatedMaterialCostBRL = sheetAreaM2 * material.sheetCostPerM2;
  const machineRatePerHourBRL = 28; // Workshop laser operating + depreciation cost
  const estimatedMachineCostBRL = (estimatedSeconds / 3600) * machineRatePerHourBRL;

  const sheetCount = getTotalSheetCount(panels);

  return {
    totalCutLengthMm: Number(totalCutLengthMm.toFixed(1)),
    totalEngraveLengthMm: Number(totalEngraveLengthMm.toFixed(1)),
    totalRapidLengthMm: Number(totalRapidLengthMm.toFixed(1)),
    estimatedSeconds: Math.max(1, Math.round(estimatedSeconds)),
    boundingWidthMm: Number(boundingWidthMm.toFixed(1)),
    boundingHeightMm: Number(boundingHeightMm.toFixed(1)),
    sheetAreaM2: Number(sheetAreaM2.toFixed(4)),
    sheetUtilizationPct,
    estimatedMaterialCostBRL: Number(estimatedMaterialCostBRL.toFixed(2)),
    estimatedMachineCostBRL: Number(estimatedMachineCostBRL.toFixed(2)),
    totalCostBRL: Number((estimatedMaterialCostBRL + estimatedMachineCostBRL).toFixed(2)),
    nodeCount,
    panelCount: panels.length,
    sheetCount,
  };
}
