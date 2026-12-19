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
} from '../types/cad';
import { computeSafeSlotWidthMm } from './boxGenerator';
import { chainOpenContours, tagInnerHoles } from './cadParsers';
import { DEFAULT_SHEET_CONFIG, getTotalSheetCount, packPanelsIntoSheets } from './sheetEngine';
import {
  analyzePanelCutouts,
  getPathBounds,
  insertStencilSupportBridge,
  isOpenCutPath,
  listOpenCutEndpoints,
  pointInPolygon,
  polygonSignedArea,
} from './vectorRepair';

function segKey(ax: number, ay: number, bx: number, by: number): string {
  const p1 = `${ax.toFixed(1)},${ay.toFixed(1)}`;
  const p2 = `${bx.toFixed(1)},${by.toFixed(1)}`;
  return p1 < p2 ? `${p1}|${p2}` : `${p2}|${p1}`;
}

function closedPathSignature(panel: CadPanel, pts: Array<{ x: number; y: number }>): string {
  const b = getPathBounds(pts);
  const sheet = panel.sheetIndex ?? 0;
  return `s${sheet}:${(panel.nestedX + b.minX).toFixed(1)},${(panel.nestedY + b.minY).toFixed(1)},${b.width.toFixed(
    1
  )},${b.height.toFixed(1)},${pts.length}`;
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
        suggestedFix:
          panel.widthMm <= sheetConfig.widthMm && panel.heightMm <= sheetConfig.heightMm
            ? 'Clique em Auto-Corrigir para distribuir automaticamente em chapas sem cortar fora da borda.'
            : 'Reduza as dimensões da peça ou aumente o tamanho da chapa configurada.',
        locationMm: { x: panel.nestedX + panel.widthMm / 2, y: panel.nestedY + panel.heightMm / 2 },
        panelId: panel.id,
        sheetIndex: pSheet,
        autoFixable: panel.widthMm <= sheetConfig.widthMm && panel.heightMm <= sheetConfig.heightMm,
      });
    }

    // Rule 6B: Out of physical machine bed bounds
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
        suggestedFix:
          panel.widthMm <= machine.bedWidthMm && panel.heightMm <= machine.bedHeightMm
            ? 'Clique em Auto-Corrigir para reposicionar a peça dentro da mesa útil.'
            : 'Reduza a peça para caber na área útil da sua máquina laser.',
        locationMm: { x: panel.nestedX + panel.widthMm / 2, y: panel.nestedY + panel.heightMm / 2 },
        panelId: panel.id,
        sheetIndex: pSheet,
        autoFixable: panel.widthMm <= machine.bedWidthMm && panel.heightMm <= machine.bedHeightMm,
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
        sheetIndex: pSheet,
        autoFixable: true,
      });
    }

    for (const risk of bridgeRisks) {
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
        suggestedFix: 'Clique em Auto-Corrigir para afastar os vazados e preservar a resistência do material.',
        locationMm: risk.locationMm,
        panelId: panel.id,
        sheetIndex: pSheet,
        autoFixable: true,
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
        const stitchable = gap <= 15.0 || nearestOtherDist <= 12.0;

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
          suggestedFix: 'Aumente o diâmetro do furo acima de 1.5 mm ou converta este detalhe para gravação.',
          locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
          panelId: panel.id,
          sheetIndex: pSheet,
          autoFixable: false,
        });
      }

      // Rule 5: Slot vs material thickness/kerf compatibility
      if (path.role === 'cut' && path.isHole && !isCalibrationOrTestPanel(panel)) {
        const minDim = Math.min(bw, bh);
        const maxDim = Math.max(bw, bh);
        const isRectLike = pts.length >= 4 && pts.length <= 6;
        const minMargin = Math.min(pMinX, pMinY, panel.widthMm - pMaxX, panel.heightMm - pMaxY);

        if (maxDim > minDim * 1.8 && Math.abs(minDim - material.thicknessMm) < 1.1) {
          // GOLDEN RULE: mortise slots MUST NEVER be smaller than programmed material thickness,
          // and must carry a light positive clearance (target = thickness + 0.10 mm).
          const targetSlotW = computeSafeSlotWidthMm(material.thicknessMm, 0.10);
          const clearanceOverMat = minDim - material.thicknessMm;

          if (isRectLike) {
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
              isRectLike,
            });
          }

          if (clearanceOverMat < -0.005) {
            issues.push({
              id: `slot-tight-${panel.id}-${path.id}`,
              ruleCode: 'SLOT_KERF_MISMATCH',
              severity: 'critical',
              title: 'Furo/rasgo menor que a espessura da madeira (bloqueado)',
              message: `Rasgo de ${minDim.toFixed(2)} mm em "${panel.label}" está ${Math.abs(clearanceOverMat).toFixed(2)} mm abaixo da espessura programada (${material.thicknessMm.toFixed(2)} mm) — o encaixe ficará apertado ou vai quebrar a peça.`,
              suggestedFix: isRectLike
                ? `Clique em Auto-Corrigir para abrir o rasgo para ${targetSlotW.toFixed(2)} mm (${material.thicknessMm.toFixed(2)} mm + folga leve de 0,10 mm).`
                : `Aumente a largura do rasgo para no mínimo ${targetSlotW.toFixed(2)} mm.`,
              locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
              panelId: panel.id,
              sheetIndex: pSheet,
              autoFixable: isRectLike,
            });
          } else if (clearanceOverMat < 0.03) {
            issues.push({
              id: `slot-snug-${panel.id}-${path.id}`,
              ruleCode: 'SLOT_KERF_MISMATCH',
              severity: 'warning',
              title: 'Furo/rasgo muito justo (sem folga leve)',
              message: `Rasgo de ${minDim.toFixed(2)} mm em "${panel.label}" está praticamente sem folga para ${material.name} (${material.thicknessMm.toFixed(2)} mm).`,
              suggestedFix: isRectLike
                ? `Clique em Auto-Corrigir para aplicar folga leve padrão (${targetSlotW.toFixed(2)} mm).`
                : `Adicione folga leve de +0,05 a +0,15 mm acima da espessura da madeira.`,
              locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
              panelId: panel.id,
              sheetIndex: pSheet,
              autoFixable: isRectLike,
            });
          } else if (clearanceOverMat > 0.55) {
            issues.push({
              id: `slot-loose-crit-${panel.id}-${path.id}`,
              ruleCode: 'SLOT_KERF_MISMATCH',
              severity: 'critical',
              title: 'Rasgo folgado demais (encaixe não trava)',
              message: `Rasgo de ${minDim.toFixed(2)} mm em "${panel.label}" para ${material.name} (${material.thicknessMm.toFixed(2)} mm) tem folga excessiva de +${clearanceOverMat.toFixed(2)} mm.`,
              suggestedFix: isRectLike
                ? `Clique em Auto-Corrigir para ajustar o rasgo para ${targetSlotW.toFixed(2)} mm com folga leve controlada.`
                : 'Reduza a largura do rasgo para a espessura da madeira + folga leve.',
              locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
              panelId: panel.id,
              sheetIndex: pSheet,
              autoFixable: isRectLike,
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
              sheetIndex: pSheet,
              autoFixable: false,
            });
          }
        }
      }

      // Rule 4: Thin bridge / wall near panel edge
      if (path.role === 'cut' && path.isHole) {
        const minMargin = Math.min(pMinX, pMinY, panel.widthMm - pMaxX, panel.heightMm - pMaxY);
        const minSafeWall = Math.max(1.4, material.thicknessMm * 0.45);
        if (minMargin >= 0.85 && minMargin < minSafeWall) {
          issues.push({
            id: `wall-${panel.id}-${path.id}`,
            ruleCode: 'THIN_WALL',
            severity: 'warning',
            title: 'Parede / ponte fina próxima à borda',
            message: `Distância de ${minMargin.toFixed(2)} mm entre furo e borda em "${panel.label}" (recomendado ≥ ${minSafeWall.toFixed(1)} mm para ${material.name}).`,
            suggestedFix: 'Afaste o corte interno da borda para evitar que a parede parta no destaque.',
            locationMm: { x: panel.nestedX + pMinX, y: panel.nestedY + pMinY },
            panelId: panel.id,
            sheetIndex: pSheet,
            autoFixable: false,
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
        mismatchReported++;
        if (mismatchReported <= 3) {
          issues.push({
            id: `joint-pair-${slot.panelId}-${slot.pathId}`,
            ruleCode: 'JOINT_MISMATCH',
            severity: 'critical',
            title: 'Rasgo sem aba correspondente nas outras peças',
            message: `Rasgo de ${slot.lengthMm.toFixed(1)}×${slot.widthMm.toFixed(2)} mm em "${slot.panelLabel}" não bate com nenhuma aba das outras peças — provável redimensionamento fora de proporção.`,
            suggestedFix:
              'Desfaça o redimensionamento individual ou gere novamente o conjunto paramétrico para sincronizar todos os encaixes.',
            locationMm: { x: slot.cx, y: slot.cy },
            panelId: slot.panelId,
            sheetIndex: slot.sheetIndex,
            autoFixable: false,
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

export function autoFixPanels(
  panels: CadPanel[],
  machine: MachineProfile,
  sheetConfig: SheetConfig = DEFAULT_SHEET_CONFIG,
  material?: MaterialPreset
): { panels: CadPanel[]; fixedCount: number; fixDetails: string[] } {
  let fixedCount = 0;
  let openStitchedCount = 0;
  let bridgesCreatedCount = 0;
  let cutoutsSeparatedCount = 0;
  let duplicatesRemovedCount = 0;
  let slotsAdjustedCount = 0;
  let microCleanedCount = 0;

  const thicknessMm = material?.thicknessMm ?? 3;
  const kerfMm = material?.kerfMm ?? 0.14;
  const minSafeBridgeMm = Math.max(1.0, thicknessMm * 0.35);
  const stencilBridgeWidthMm = Math.max(2.0, thicknessMm * 0.78);

  const seenGlobal = new Set<string>();
  const seenClosedSigs = new Set<string>();

  let cleaned = panels.map((panel) => {
    try {
      const pSheet = panel.sheetIndex ?? 0;

      // 1. Drop exact duplicate single-segment cut lines & identical closed cut loops (scoped per sheet),
      //    sanitize non-finite points, and remove micro-segments (< 0.16 mm) while preserving exact closure
      let workingPaths = (panel.paths ?? [])
        .map((path) => {
          const pts = (path.points ?? []).filter(
            (pt) => pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)
          );
          if (pts.length < 2) return null;

          // Drop exact duplicate single-segment paths
          if (path.role === 'cut' && pts.length === 2) {
            const key = `s${pSheet}:${segKey(
              panel.nestedX + pts[0].x,
              panel.nestedY + pts[0].y,
              panel.nestedX + pts[1].x,
              panel.nestedY + pts[1].y
            )}`;
            if (seenGlobal.has(key)) {
              fixedCount++;
              duplicatesRemovedCount++;
              return null;
            }
            seenGlobal.add(key);
          }

        // Drop exact duplicate closed cut paths
        if (path.role === 'cut' && path.closed && pts.length >= 3) {
          const sig = closedPathSignature(panel, pts);
          if (seenClosedSigs.has(sig)) {
            fixedCount++;
            duplicatesRemovedCount++;
            return null;
          }
          seenClosedSigs.add(sig);
        }

        // Remove micro-segments (< 0.16 mm)
        const filtered = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
          const lastKept = filtered[filtered.length - 1];
          if (Math.hypot(pts[i].x - lastKept.x, pts[i].y - lastKept.y) >= 0.16 || i === pts.length - 1) {
            filtered.push(pts[i]);
          } else {
            fixedCount++;
            microCleanedCount++;
          }
        }

        // Guarantee exact closure vertex when path is already flagged closed and gap is tiny
        if (path.closed && filtered.length >= 3) {
          const f0 = filtered[0];
          const fLast = filtered[filtered.length - 1];
          const cGap = Math.hypot(f0.x - fLast.x, f0.y - fLast.y);
          if (cGap > 0.002 && cGap <= 0.18) {
            filtered[filtered.length - 1] = { x: f0.x, y: f0.y };
          }
        }

        // Record segment keys of multi-point paths so single-line overlays get caught
        if (path.role === 'cut' && filtered.length >= 3) {
          for (let i = 1; i < filtered.length; i++) {
            seenGlobal.add(
              `s${pSheet}:${segKey(
                panel.nestedX + filtered[i - 1].x,
                panel.nestedY + filtered[i - 1].y,
                panel.nestedX + filtered[i].x,
                panel.nestedY + filtered[i].y
              )}`
            );
          }
        }

        return { ...path, points: filtered };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    // 2. Stitch multi-segment open cut contours (first strict 6 mm, then 12 mm if still open)
    const openBeforeStitch = workingPaths.filter((p) => isOpenCutPath(p)).length;
    if (openBeforeStitch > 0) {
      let stitched = chainOpenContours(workingPaths, 6.0);
      if (stitched.filter((p) => isOpenCutPath(p)).length > 1) {
        stitched = chainOpenContours(stitched, 12.0);
      }
      if (stitched.length < workingPaths.length) {
        const joinedDelta = workingPaths.length - stitched.length;
        fixedCount += joinedDelta;
        openStitchedCount += joinedDelta;
      }
      workingPaths = stitched;
    }

    // 3. Close single remaining open cut contours with gap <= 20.0 mm (guaranteeing 0.000 mm closure)
    workingPaths = workingPaths.map((path) => {
      if (path.role === 'cut' && path.points.length >= 3 && isOpenCutPath(path)) {
        const pts = [...path.points];
        const gap = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
        if (gap <= 20.0) {
          if (gap <= 0.6) {
            pts[pts.length - 1] = { x: pts[0].x, y: pts[0].y };
          } else {
            pts.push({ x: pts[0].x, y: pts[0].y });
          }
          fixedCount++;
          openStitchedCount++;
          return { ...path, points: pts, closed: true };
        }
      }
      return path;
    });

    // Re-tag inner holes before cutout support analysis
    workingPaths = tagInnerHoles(workingPaths);

    // 4. Auto-fix FLOATING_ISLAND: insert solid stencil support bridges connecting islands to enclosing cutout!
    let tempPanel: CadPanel = { ...panel, paths: workingPaths };
    for (let pass = 0; pass < 12; pass++) {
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
      bridgesCreatedCount++;
    }

    // 5. Auto-fix OVERLAPPING_CUTOUTS / too-thin bridges between adjacent holes
    const { bridgeRisks } = analyzePanelCutouts(tempPanel, minSafeBridgeMm);
    if (bridgeRisks.length > 0) {
      const shrinkIds = new Set<string>();
      for (const risk of bridgeRisks) {
        shrinkIds.add(risk.pathBId);
      }
      tempPanel = {
        ...tempPanel,
        paths: tempPanel.paths.map((p) => {
          if (!shrinkIds.has(p.id)) return p;
          const b = getPathBounds(p.points);
          const minSpan = Math.min(b.width, b.height);
          if (minSpan < 2.2) return p;
          const shrinkRatio = Math.max(0.76, (minSpan - minSafeBridgeMm * 1.15) / minSpan);
          cutoutsSeparatedCount++;
          fixedCount++;
          const scaledPts = p.points.map((pt) => ({
            x: Number((b.cx + (pt.x - b.cx) * shrinkRatio).toFixed(3)),
            y: Number((b.cy + (pt.y - b.cy) * shrinkRatio).toFixed(3)),
          }));
          if (p.closed && scaledPts.length >= 3) {
            scaledPts[scaledPts.length - 1] = { ...scaledPts[0] };
          }
          return {
            ...p,
            points: scaledPts,
          };
        }),
      };
    }

    // 6. Auto-calibrate rectangular mortise slots (NEVER < thickness, always light positive clearance +0.10 mm!)
    if (material && !isCalibrationOrTestPanel(tempPanel)) {
      const targetSlotW = computeSafeSlotWidthMm(material.thicknessMm, 0.10);
      tempPanel = {
        ...tempPanel,
        paths: tempPanel.paths.map((p) => {
          if (p.role !== 'cut' || !p.isHole || !p.closed || p.points.length < 4 || p.points.length > 6) {
            return p;
          }
          const b = getPathBounds(p.points);
          const minDim = Math.min(b.width, b.height);
          const maxDim = Math.max(b.width, b.height);
          if (maxDim <= minDim * 1.8 || Math.abs(minDim - material.thicknessMm) >= 1.1) return p;
          const clearanceOverMat = minDim - material.thicknessMm;
          // Only adjust if undersized/too tight (< +0.03 mm) or excessively loose (> +0.55 mm)
          if (clearanceOverMat >= 0.03 && clearanceOverMat <= 0.55) return p;

          const scaleX = b.width < b.height ? targetSlotW / Math.max(0.1, b.width) : 1;
          const scaleY = b.height <= b.width ? targetSlotW / Math.max(0.1, b.height) : 1;
          slotsAdjustedCount++;
          fixedCount++;
          const adjusted = p.points.map((pt) => ({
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
          return {
            ...p,
            points: adjusted,
          };
        }),
      };
    }

    return tempPanel;
    } catch {
      return panel;
    }
  });

  // 7. Auto re-nest across sheets if any panel exceeds sheet/bed bounds OR collides with another panel
  const effW = Math.min(sheetConfig.widthMm, machine.bedWidthMm);
  const effH = Math.min(sheetConfig.heightMm, machine.bedHeightMm);
  const outOfBounds = cleaned.some(
    (p) =>
      !p.hidden &&
      (p.nestedX < -0.05 ||
        p.nestedY < -0.05 ||
        p.nestedX + p.widthMm > effW + 0.05 ||
        p.nestedY + p.heightMm > effH + 0.05)
  );

  // Check for panel-to-panel overlap on same sheet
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

  let sheetsRepacked = false;
  if (outOfBounds || hasOverlap) {
    cleaned = packPanelsIntoSheets(cleaned, {
      ...sheetConfig,
      widthMm: effW,
      heightMm: effH,
    });
    fixedCount++;
    sheetsRepacked = true;
  }

  const fixDetails: string[] = [];
  if (openStitchedCount > 0) {
    fixDetails.push(`${openStitchedCount} vetor(es) aberto(s) fechado(s) com 0.00 mm de folga`);
  }
  if (bridgesCreatedCount > 0) {
    fixDetails.push(
      `${bridgesCreatedCount} ponte(s) de sustentação criada(s) (${stencilBridgeWidthMm.toFixed(1)} mm) para evitar miolos soltos`
    );
  }
  if (cutoutsSeparatedCount > 0) {
    fixDetails.push(`${cutoutsSeparatedCount} vazado(s) sobreposto(s) afastado(s)`);
  }
  if (duplicatesRemovedCount > 0) {
    fixDetails.push(`${duplicatesRemovedCount} linha(s) duplicada(s) removida(s)`);
  }
  if (slotsAdjustedCount > 0) {
    fixDetails.push(`${slotsAdjustedCount} rasgo(s) de encaixe calibrado(s) para kerf ${kerfMm.toFixed(2)} mm`);
  }
  if (microCleanedCount > 0) {
    fixDetails.push(`${microCleanedCount} micro-segmento(s) limpo(s)`);
  }
  if (sheetsRepacked) {
    fixDetails.push(
      hasOverlap
        ? 'Peças sobrepostas reorganizadas sem colisão nas chapas'
        : 'Peças redistribuídas automaticamente dentro dos limites das chapas'
    );
  }

  return { panels: cleaned, fixedCount, fixDetails };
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
