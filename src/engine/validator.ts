import {
  CadPanel,
  CostAndTimeMetrics,
  CutLayerConfig,
  MachineProfile,
  MaterialPreset,
  SheetConfig,
  ValidationIssue,
} from '../types/cad';
import { chainOpenContours, tagInnerHoles } from './cadParsers';
import { DEFAULT_SHEET_CONFIG, getTotalSheetCount, packPanelsIntoSheets } from './sheetEngine';
import {
  analyzePanelCutouts,
  getPathBounds,
  insertStencilSupportBridge,
  isOpenCutPath,
  listOpenCutEndpoints,
} from './vectorRepair';

function segKey(ax: number, ay: number, bx: number, by: number): string {
  const p1 = `${ax.toFixed(1)},${ay.toFixed(1)}`;
  const p2 = `${bx.toFixed(1)},${by.toFixed(1)}`;
  return p1 < p2 ? `${p1}|${p2}` : `${p2}|${p1}`;
}

function closedPathSignature(panel: CadPanel, pts: Array<{ x: number; y: number }>): string {
  const b = getPathBounds(pts);
  return `${(panel.nestedX + b.minX).toFixed(1)},${(panel.nestedY + b.minY).toFixed(1)},${b.width.toFixed(
    1
  )},${b.height.toFixed(1)},${pts.length}`;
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

  // Precompute all open cut endpoints so we know if an open segment is stitchable to another
  const allOpenEndpoints = listOpenCutEndpoints(panels);

  for (const panel of panels) {
    const pSheet = panel.sheetIndex ?? 0;
    const maxX = panel.nestedX + panel.widthMm;
    const maxY = panel.nestedY + panel.heightMm;

    // Rule 6A: Out of configured Sheet bounds (e.g. 400x400 mm)
    if (
      panel.nestedX < 0 ||
      panel.nestedY < 0 ||
      maxX > sheetConfig.widthMm ||
      maxY > sheetConfig.heightMm
    ) {
      issues.push({
        id: `sheet-${panel.id}`,
        ruleCode: 'OUT_OF_SHEET',
        severity: 'critical',
        title: `Peça excede a chapa ${sheetConfig.widthMm}×${sheetConfig.heightMm} mm (Chapa ${pSheet + 1})`,
        message: `"${panel.label}" alcança ${maxX.toFixed(0)}×${maxY.toFixed(0)} mm na Chapa ${pSheet + 1}. Clique em Auto-Corrigir para distribuir em chapas adicionais.`,
        locationMm: { x: panel.nestedX + panel.widthMm / 2, y: panel.nestedY + panel.heightMm / 2 },
        panelId: panel.id,
        sheetIndex: pSheet,
        autoFixable: panel.widthMm <= sheetConfig.widthMm && panel.heightMm <= sheetConfig.heightMm,
      });
    }

    // Rule 6B: Out of physical machine bed bounds
    if (
      panel.nestedX < 0 ||
      panel.nestedY < 0 ||
      maxX > machine.bedWidthMm ||
      maxY > machine.bedHeightMm
    ) {
      issues.push({
        id: `bed-${panel.id}`,
        ruleCode: 'OUT_OF_BED',
        severity: 'critical',
        title: `Peça fora da área útil da máquina (${machine.bedWidthMm}×${machine.bedHeightMm} mm)`,
        message: `"${panel.label}" na Chapa ${pSheet + 1} ultrapassa a mesa física da ${machine.name}.`,
        locationMm: { x: panel.nestedX + panel.widthMm / 2, y: panel.nestedY + panel.heightMm / 2 },
        panelId: panel.id,
        sheetIndex: pSheet,
        autoFixable: true,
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
        title: 'Vazado sem sustentação (vai ficar um buraco!)',
        message: `Em "${panel.label}", o detalhe interno (${island.islandWidthMm.toFixed(1)}×${island.islandHeightMm.toFixed(1)} mm) está totalmente solto dentro do corte vazado e vai cair após o corte. Auto-Corrigir cria uma ponte estrutural de sustentação.`,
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
          ? `Dois cortes vazados em "${panel.label}" se sobrepõem — a parede entre eles desaparecerá no corte. Auto-Corrigir afasta o contorno para restaurar a sustentação.`
          : `Distância de apenas ${risk.minDistanceMm.toFixed(2)} mm entre dois vazados em "${panel.label}" (mínimo seguro: ${minSafeBridgeMm.toFixed(1)} mm). Risco de queimar e romper a ponte.`,
        locationMm: risk.locationMm,
        panelId: panel.id,
        sheetIndex: pSheet,
        autoFixable: true,
      });
    }

    for (const path of panel.paths) {
      if (path.ignored) continue;
      const pts = path.points;
      if (pts.length < 2) continue;

      const first = pts[0];
      const last = pts[pts.length - 1];
      const gap = Math.hypot(first.x - last.x, first.y - last.y);

      // Rule 1: Open cut path (single broken contour OR disconnected cut segment)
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
        const stitchable = gap <= 10 || nearestOtherDist <= 6;

        issues.push({
          id: `open-${panel.id}-${path.id}`,
          ruleCode: 'OPEN_PATH',
          severity: gap > 0.4 || nearestOtherDist > 0.4 ? 'critical' : 'warning',
          title: 'Vetor de corte em aberto',
          message:
            nearestOtherDist < gap && nearestOtherDist < 50
              ? `Em "${panel.label}", vetor de corte desconectado a ${nearestOtherDist.toFixed(2)} mm de outro segmento — use Auto-Corrigir ou a ferramenta Laço Unir no canvas.`
              : `Em "${panel.label}", contorno de corte aberto com falha de ${gap.toFixed(2)} mm — a peça pode não destacar. Use Auto-Corrigir ou o Laço Unir.`,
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
                  message: `Corte duplo detectado em "${panel.label}" — risco de queimadura excessiva e aumento de kerf.`,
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
          locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
          panelId: panel.id,
          sheetIndex: pSheet,
          autoFixable: false,
        });
      }

      // Rule 5: Slot vs material thickness/kerf compatibility
      if (path.role === 'cut' && path.isHole) {
        const minDim = Math.min(bw, bh);
        const maxDim = Math.max(bw, bh);
        const isRectLike = pts.length >= 4 && pts.length <= 6;
        if (maxDim > minDim * 1.8 && Math.abs(minDim - material.thicknessMm) < 0.8) {
          const diff = minDim - (material.thicknessMm - material.kerfMm);
          if (diff > 0.14) {
            issues.push({
              id: `slot-${panel.id}-${path.id}`,
              ruleCode: 'SLOT_KERF_MISMATCH',
              severity: 'warning',
              title: 'Rasgo sem compensação de kerf (encaixe folgado)',
              message: `Rasgo de ${minDim.toFixed(2)} mm em "${panel.label}" para material de ${material.thicknessMm.toFixed(2)} mm (kerf ${material.kerfMm.toFixed(2)} mm) ficará folgado em ~${diff.toFixed(2)} mm.`,
              locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
              panelId: panel.id,
              sheetIndex: pSheet,
              autoFixable: isRectLike,
            });
          } else if (diff < -0.25) {
            issues.push({
              id: `slot-tight-${panel.id}-${path.id}`,
              ruleCode: 'SLOT_KERF_MISMATCH',
              severity: 'critical',
              title: 'Rasgo apertado demais (risco de quebra)',
              message: `Rasgo de ${minDim.toFixed(2)} mm em "${panel.label}" está ${Math.abs(diff).toFixed(2)} mm menor que a espessura compensada — pode rachar ao montar.`,
              locationMm: { x: panel.nestedX + (pMinX + pMaxX) / 2, y: panel.nestedY + (pMinY + pMaxY) / 2 },
              panelId: panel.id,
              sheetIndex: pSheet,
              autoFixable: isRectLike,
            });
          }
        }
      }

      // Rule 4: Thin bridge / wall near panel edge
      if (path.role === 'cut' && path.isHole) {
        const minMargin = Math.min(pMinX, pMinY, panel.widthMm - pMaxX, panel.heightMm - pMaxY);
        const minSafeWall = Math.max(1.4, material.thicknessMm * 0.45);
        if (minMargin > 0.02 && minMargin < minSafeWall) {
          issues.push({
            id: `wall-${panel.id}-${path.id}`,
            ruleCode: 'THIN_WALL',
            severity: 'warning',
            title: 'Parede / ponte fina próxima à borda',
            message: `Distância de ${minMargin.toFixed(2)} mm entre furo e borda em "${panel.label}" (recomendado ≥ ${minSafeWall.toFixed(1)} mm para ${material.name}).`,
            locationMm: { x: panel.nestedX + pMinX, y: panel.nestedY + pMinY },
            panelId: panel.id,
            sheetIndex: pSheet,
            autoFixable: false,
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

  const seenGlobal = new Set<string>();
  const seenClosedSigs = new Set<string>();
  const thicknessMm = material?.thicknessMm ?? 3;
  const kerfMm = material?.kerfMm ?? 0.14;
  const minSafeBridgeMm = Math.max(1.0, thicknessMm * 0.35);
  const stencilBridgeWidthMm = Math.max(2.0, thicknessMm * 0.78);

  let cleaned = panels.map((panel) => {
    // 1. First drop exact duplicate single-segment cut lines & identical closed cut loops,
    //    and remove micro-segments (< 0.16 mm)
    let workingPaths = panel.paths
      .map((path) => {
        const pts = [...path.points];
        if (pts.length < 2) return null;

        // Drop exact duplicate single-segment paths
        if (path.role === 'cut' && pts.length === 2) {
          const key = segKey(
            panel.nestedX + pts[0].x,
            panel.nestedY + pts[0].y,
            panel.nestedX + pts[1].x,
            panel.nestedY + pts[1].y
          );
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

        // Record segment keys of multi-point paths so single-line overlays get caught
        if (path.role === 'cut' && filtered.length >= 3) {
          for (let i = 1; i < filtered.length; i++) {
            seenGlobal.add(
              segKey(
                panel.nestedX + filtered[i - 1].x,
                panel.nestedY + filtered[i - 1].y,
                panel.nestedX + filtered[i].x,
                panel.nestedY + filtered[i].y
              )
            );
          }
        }

        return { ...path, points: filtered };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    // 2. Stitch multi-segment open cut contours up to 6.0 mm tolerance
    const openBeforeStitch = workingPaths.filter((p) => isOpenCutPath(p)).length;
    if (openBeforeStitch > 0) {
      const stitched = chainOpenContours(workingPaths, 6.0);
      if (stitched.length < workingPaths.length) {
        const joinedDelta = workingPaths.length - stitched.length;
        fixedCount += joinedDelta;
        openStitchedCount += joinedDelta;
      }
      workingPaths = stitched;
    }

    // 3. Close single remaining open cut contours with gap <= 10.0 mm
    workingPaths = workingPaths.map((path) => {
      if (path.role === 'cut' && path.points.length >= 3 && isOpenCutPath(path)) {
        const pts = [...path.points];
        const gap = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
        if (gap <= 10.0) {
          if (gap <= 0.6) {
            pts[pts.length - 1] = { ...pts[0] };
          } else {
            pts.push({ ...pts[0] });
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
          idx === holeIdx
            ? { ...p, points: bridgedPts, closed: true, isHole: true }
            : p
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
          return {
            ...p,
            points: p.points.map((pt) => ({
              x: Number((b.cx + (pt.x - b.cx) * shrinkRatio).toFixed(3)),
              y: Number((b.cy + (pt.y - b.cy) * shrinkRatio).toFixed(3)),
            })),
          };
        }),
      };
    }

    // 6. Auto-compensate rectangular kerf slots (SLOT_KERF_MISMATCH)
    if (material) {
      const targetSlotW = Math.max(0.5, material.thicknessMm - material.kerfMm);
      tempPanel = {
        ...tempPanel,
        paths: tempPanel.paths.map((p) => {
          if (p.role !== 'cut' || !p.isHole || !p.closed || p.points.length < 4 || p.points.length > 6) {
            return p;
          }
          const b = getPathBounds(p.points);
          const minDim = Math.min(b.width, b.height);
          const maxDim = Math.max(b.width, b.height);
          if (maxDim <= minDim * 1.8 || Math.abs(minDim - material.thicknessMm) >= 0.8) return p;
          const diff = minDim - targetSlotW;
          if (diff <= 0.14 && diff >= -0.25) return p;

          const scaleX = b.width < b.height ? targetSlotW / Math.max(0.1, b.width) : 1;
          const scaleY = b.height <= b.width ? targetSlotW / Math.max(0.1, b.height) : 1;
          slotsAdjustedCount++;
          fixedCount++;
          return {
            ...p,
            points: p.points.map((pt) => ({
              x: Number((b.cx + (pt.x - b.cx) * scaleX).toFixed(3)),
              y: Number((b.cy + (pt.y - b.cy) * scaleY).toFixed(3)),
            })),
          };
        }),
      };
    }

    return tempPanel;
  });

  // 7. Auto re-nest across sheets if any panel exceeds sheet or bed bounds
  const effW = Math.min(sheetConfig.widthMm, machine.bedWidthMm);
  const effH = Math.min(sheetConfig.heightMm, machine.bedHeightMm);
  const outOfBounds = cleaned.some(
    (p) =>
      p.nestedX < 0 ||
      p.nestedY < 0 ||
      p.nestedX + p.widthMm > effW ||
      p.nestedY + p.heightMm > effH
  );
  let sheetsRepacked = false;
  if (outOfBounds) {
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
    fixDetails.push(`${openStitchedCount} vetor(es) aberto(s) unido(s)/fechado(s)`);
  }
  if (bridgesCreatedCount > 0) {
    fixDetails.push(
      `${bridgesCreatedCount} ponte(s) de sustentação criada(s) (${stencilBridgeWidthMm.toFixed(1)} mm) para evitar buracos`
    );
  }
  if (cutoutsSeparatedCount > 0) {
    fixDetails.push(`${cutoutsSeparatedCount} vazado(s) sobreposto(s) afastado(s)`);
  }
  if (duplicatesRemovedCount > 0) {
    fixDetails.push(`${duplicatesRemovedCount} linha(s) duplicada(s) removida(s)`);
  }
  if (slotsAdjustedCount > 0) {
    fixDetails.push(`${slotsAdjustedCount} rasgo(s) compensado(s) para kerf ${kerfMm.toFixed(2)} mm`);
  }
  if (microCleanedCount > 0) {
    fixDetails.push(`${microCleanedCount} micro-segmento(s) limpo(s)`);
  }
  if (sheetsRepacked) {
    fixDetails.push('Peças redistribuídas automaticamente dentro das chapas');
  }

  return { panels: cleaned, fixedCount, fixDetails };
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
