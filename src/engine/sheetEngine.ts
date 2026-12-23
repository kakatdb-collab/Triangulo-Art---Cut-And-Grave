import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  PatternOverlayConfig,
  SheetConfig,
  VectorPath,
} from '../types/cad';
import { buildArtworkElementPaths } from './artworkEngine';
import { getPanelSheetTransform } from './cadToolsEngine';
import { generatePatternPathsForPanel } from './patternEngine';
import { buildTextElementPaths } from './vectorFont';

export const DEFAULT_SHEET_CONFIG: SheetConfig = {
  widthMm: 400, // 40 cm padrão
  heightMm: 400, // 40 cm padrão
  marginMm: 8,
  spacingMm: 6,
};

export const SHEET_SIZE_PRESETS: Array<{ label: string; widthMm: number; heightMm: number }> = [
  { label: '40 × 40 cm (Padrão)', widthMm: 400, heightMm: 400 },
  { label: '30 × 30 cm', widthMm: 300, heightMm: 300 },
  { label: '46 × 46 cm (Mesa TTC 450 Pro)', widthMm: 460, heightMm: 460 },
  { label: '60 × 40 cm', widthMm: 600, heightMm: 400 },
  { label: '30 × 21 cm (A4)', widthMm: 300, heightMm: 210 },
];

export interface AutoNestResult {
  panels: CadPanel[];
  sheetCount: number;
  rotatedCount: number;
  utilizationPct: number;
  usedAreaM2: number;
  totalSheetAreaM2: number;
}

/**
 * Rotates a panel 90° clockwise in 2D local coordinates:
 * (x, y) -> (heightMm - y, x), swapping widthMm and heightMm.
 */
export function rotatePanel90Deg(panel: CadPanel): CadPanel {
  const prevH = panel.heightMm;
  const prevW = panel.widthMm;
  const st = getPanelSheetTransform(panel);
  const [a, b, c, d] = st.m;
  return {
    ...panel,
    widthMm: prevH,
    heightMm: prevW,
    rotationDeg: ((panel.rotationDeg ?? 0) + 90) % 360,
    sheetTransform: {
      m: [-c, -d, a, b],
      centerX: Number((prevH - st.centerY).toFixed(3)),
      centerY: Number(st.centerX.toFixed(3)),
      origW: st.origW,
      origH: st.origH,
    },
    paths: panel.paths.map((path) => ({
      ...path,
      points: path.points.map((pt) => ({
        x: Number((prevH - pt.y).toFixed(3)),
        y: Number(pt.x.toFixed(3)),
      })),
    })),
  };
}

interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 2D Guillotine Best-Short-Side-Fit Multi-Sheet Auto-Nester with optional 0° / 90° rotation.
 * Calculates exact sheet utilization % and minimizes wasted material across sheets.
 */
export function packPanelsWithRotation(
  panels: CadPanel[],
  sheet: SheetConfig,
  options?: { allowRotation?: boolean }
): AutoNestResult {
  const allowRotation = options?.allowRotation ?? true;
  const maxW = Math.max(40, sheet.widthMm);
  const maxH = Math.max(40, sheet.heightMm);
  const margin = Math.max(2, sheet.marginMm);
  const spacing = Math.max(1, sheet.spacingMm);
  const usableW = Math.max(10, maxW - margin * 2);
  const usableH = Math.max(10, maxH - margin * 2);

  if (panels.length === 0) {
    return {
      panels: [],
      sheetCount: 1,
      rotatedCount: 0,
      utilizationPct: 0,
      usedAreaM2: 0,
      totalSheetAreaM2: (maxW * maxH) / 1_000_000,
    };
  }

  // Sort copies by descending area (then longest side) for optimal 2D bin packing
  const indexed = panels.map((p, idx) => ({ panel: p, origIdx: idx }));
  indexed.sort((a, b) => {
    const areaDiff = b.panel.widthMm * b.panel.heightMm - a.panel.widthMm * a.panel.heightMm;
    if (Math.abs(areaDiff) > 1) return areaDiff;
    return Math.max(b.panel.widthMm, b.panel.heightMm) - Math.max(a.panel.widthMm, a.panel.heightMm);
  });

  const sheetBins: Array<{ freeRects: FreeRect[] }> = [
    { freeRects: [{ x: margin, y: margin, w: usableW, h: usableH }] },
  ];

  const placedByOrigIdx = new Array<CadPanel>(panels.length);
  let rotatedCount = 0;
  let usedAreaMm2 = 0;

  const findBestInSheet = (
    freeRects: FreeRect[],
    w: number,
    h: number,
    canRotate: boolean
  ): { rectIdx: number; rotated: boolean; shortSideFit: number; longSideFit: number } | null => {
    let best: { rectIdx: number; rotated: boolean; shortSideFit: number; longSideFit: number } | null = null;

    for (let i = 0; i < freeRects.length; i++) {
      const fr = freeRects[i];

      // Orientation 0°
      if (w <= fr.w + 0.01 && h <= fr.h + 0.01) {
        const remW = Math.max(0, fr.w - w);
        const remH = Math.max(0, fr.h - h);
        const shortFit = Math.min(remW, remH);
        const longFit = Math.max(remW, remH);
        if (
          !best ||
          shortFit < best.shortSideFit - 0.01 ||
          (Math.abs(shortFit - best.shortSideFit) <= 0.01 && longFit < best.longSideFit)
        ) {
          best = { rectIdx: i, rotated: false, shortSideFit: shortFit, longSideFit: longFit };
        }
      }

      // Orientation 90° (when allowed and piece isn't already square)
      if (canRotate && Math.abs(w - h) > 1 && h <= fr.w + 0.01 && w <= fr.h + 0.01) {
        const remW = Math.max(0, fr.w - h);
        const remH = Math.max(0, fr.h - w);
        const shortFit = Math.min(remW, remH);
        const longFit = Math.max(remW, remH);
        // Slightly prefer 0° on exact tie so parts stay upright unless rotation improves fit
        if (
          !best ||
          shortFit < best.shortSideFit - 0.5 ||
          (Math.abs(shortFit - best.shortSideFit) <= 0.5 && longFit < best.longSideFit - 0.5)
        ) {
          best = { rectIdx: i, rotated: true, shortSideFit: shortFit, longSideFit: longFit };
        }
      }
    }

    return best;
  };

  const splitFreeRect = (freeRects: FreeRect[], rectIdx: number, placedW: number, placedH: number) => {
    const fr = freeRects.splice(rectIdx, 1)[0];
    const rightW = fr.w - placedW - spacing;
    const bottomH = fr.h - placedH - spacing;

    // Guillotine split along the shorter leftover axis to keep largest contiguous free rect
    if (rightW >= bottomH) {
      if (rightW > 4) {
        freeRects.push({ x: fr.x + placedW + spacing, y: fr.y, w: rightW, h: fr.h });
      }
      if (bottomH > 4) {
        freeRects.push({ x: fr.x, y: fr.y + placedH + spacing, w: placedW, h: bottomH });
      }
    } else {
      if (bottomH > 4) {
        freeRects.push({ x: fr.x, y: fr.y + placedH + spacing, w: fr.w, h: bottomH });
      }
      if (rightW > 4) {
        freeRects.push({ x: fr.x + placedW + spacing, y: fr.y, w: rightW, h: placedH });
      }
    }
  };

  for (const entry of indexed) {
    const basePanel = entry.panel;
    let chosenSheet = -1;
    let chosenFit: { rectIdx: number; rotated: boolean; shortSideFit: number; longSideFit: number } | null = null;

    for (let s = 0; s < sheetBins.length; s++) {
      const fit = findBestInSheet(
        sheetBins[s].freeRects,
        basePanel.widthMm,
        basePanel.heightMm,
        allowRotation
      );
      if (fit) {
        chosenSheet = s;
        chosenFit = fit;
        break;
      }
    }

    if (chosenSheet === -1) {
      // Open a new sheet
      sheetBins.push({ freeRects: [{ x: margin, y: margin, w: usableW, h: usableH }] });
      chosenSheet = sheetBins.length - 1;
      chosenFit = findBestInSheet(
        sheetBins[chosenSheet].freeRects,
        basePanel.widthMm,
        basePanel.heightMm,
        allowRotation
      );
    }

    if (chosenFit) {
      const targetRect = sheetBins[chosenSheet].freeRects[chosenFit.rectIdx];
      const finalPanel = chosenFit.rotated ? rotatePanel90Deg(basePanel) : basePanel;
      if (chosenFit.rotated) rotatedCount++;

      placedByOrigIdx[entry.origIdx] = {
        ...finalPanel,
        sheetIndex: chosenSheet,
        nestedX: Number(targetRect.x.toFixed(2)),
        nestedY: Number(targetRect.y.toFixed(2)),
      };
      splitFreeRect(sheetBins[chosenSheet].freeRects, chosenFit.rectIdx, finalPanel.widthMm, finalPanel.heightMm);
      usedAreaMm2 += finalPanel.widthMm * finalPanel.heightMm;
    } else {
      // Piece larger than sheet — place at margin of last sheet without losing it
      const preferRot =
        allowRotation &&
        basePanel.widthMm > usableW &&
        basePanel.heightMm <= usableW &&
        basePanel.widthMm <= usableH;
      const finalPanel = preferRot ? rotatePanel90Deg(basePanel) : basePanel;
      if (preferRot) rotatedCount++;
      placedByOrigIdx[entry.origIdx] = {
        ...finalPanel,
        sheetIndex: chosenSheet,
        nestedX: Number(margin.toFixed(2)),
        nestedY: Number(margin.toFixed(2)),
      };
      usedAreaMm2 += finalPanel.widthMm * finalPanel.heightMm;
    }
  }

  const sheetCount = Math.max(1, sheetBins.length);
  const totalSheetAreaMm2 = sheetCount * maxW * maxH;
  const utilizationPct = Math.min(99.9, Number(((usedAreaMm2 / Math.max(1, totalSheetAreaMm2)) * 100).toFixed(1)));

  return {
    panels: placedByOrigIdx,
    sheetCount,
    rotatedCount,
    utilizationPct,
    usedAreaM2: Number((usedAreaMm2 / 1_000_000).toFixed(4)),
    totalSheetAreaM2: Number((totalSheetAreaMm2 / 1_000_000).toFixed(4)),
  };
}

/**
 * Multi-Sheet Auto-Packer.
 * Automatically distributes panels across Chapa 1 (sheetIndex 0), Chapa 2 (sheetIndex 1), etc.
 * whenever pieces exceed the configured sheet dimensions (e.g. 400 x 400 mm).
 */
export function packPanelsIntoSheets(
  panels: CadPanel[],
  sheet: SheetConfig,
  options?: { allowRotation?: boolean }
): CadPanel[] {
  return packPanelsWithRotation(panels, sheet, {
    allowRotation: options?.allowRotation ?? false,
  }).panels;
}

export function getTotalSheetCount(
  panels: CadPanel[],
  textElements: CadTextElement[] = [],
  artworkElements: CadArtworkElement[] = []
): number {
  let maxIdx = 0;
  for (const p of panels) {
    if ((p.sheetIndex ?? 0) > maxIdx) maxIdx = p.sheetIndex ?? 0;
  }
  for (const t of textElements) {
    if (t.sheetIndex > maxIdx) maxIdx = t.sheetIndex;
  }
  for (const a of artworkElements) {
    if (a.sheetIndex > maxIdx) maxIdx = a.sheetIndex;
  }
  return maxIdx + 1;
}

export function scalePanelGeometry(
  panel: CadPanel,
  nextWidthMm: number,
  nextHeightMm: number
): CadPanel {
  const w = Math.max(8, Number(nextWidthMm.toFixed(2)));
  const h = Math.max(8, Number(nextHeightMm.toFixed(2)));
  const sx = w / Math.max(0.01, panel.widthMm);
  const sy = h / Math.max(0.01, panel.heightMm);

  let nextSheetTransform = panel.sheetTransform;
  let nextRotationDeg = panel.rotationDeg;
  if (panel.sheetTransform) {
    const st = panel.sheetTransform;
    const [a, b] = st.m;
    if (Math.abs(a) > 0.99) {
      nextSheetTransform = {
        ...st,
        centerX: Number((st.centerX * sx).toFixed(3)),
        centerY: Number((st.centerY * sy).toFixed(3)),
        origW: Number((st.origW * sx).toFixed(3)),
        origH: Number((st.origH * sy).toFixed(3)),
      };
    } else if (Math.abs(b) > 0.99) {
      nextSheetTransform = {
        ...st,
        centerX: Number((st.centerX * sx).toFixed(3)),
        centerY: Number((st.centerY * sy).toFixed(3)),
        origW: Number((st.origW * sy).toFixed(3)),
        origH: Number((st.origH * sx).toFixed(3)),
      };
    } else {
      // Non-uniform AABB scaling shears an obliquely rotated shape into a new canonical geometry
      nextSheetTransform = undefined;
      nextRotationDeg = 0;
    }
  }

  return {
    ...panel,
    widthMm: w,
    heightMm: h,
    rotationDeg: nextRotationDeg,
    sheetTransform: nextSheetTransform,
    paths: panel.paths.map((path) => ({
      ...path,
      points: path.points.map((pt) => ({
        x: Number((pt.x * sx).toFixed(3)),
        y: Number((pt.y * sy).toFixed(3)),
      })),
    })),
  };
}

/**
 * Composes the final renderable/exportable panels by combining:
 * 1) Base panel geometry (excluding ignored paths)
 * 2) Active Pattern overlay on targeted panels
 * 3) Manual Text / Name elements (mapped to local panel space for 3D when overlapping/attached,
 *    or emitted as standalone sheet overlays for 2D/SVG/DXF/PDF/G-Code)
 * 4) Imported Photo / Drawing / SVG Artworks applied onto models or standalone on sheet
 */
export function composeEffectivePanels(
  basePanels: CadPanel[],
  patternConfig: PatternOverlayConfig,
  textElements: CadTextElement[],
  options?: { includeStandaloneTexts?: boolean },
  artworkElements: CadArtworkElement[] = []
): CadPanel[] {
  const includeStandalone = options?.includeStandaloneTexts ?? true;
  const attachedTextIds = new Set<string>();
  const attachedArtworkIds = new Set<string>();

  const composed = basePanels.map((panel) => {
    const activeBasePaths = panel.paths.filter((p) => !p.ignored);
    const extraPaths: VectorPath[] = [];

    if (
      patternConfig.enabled &&
      patternConfig.targetPanelIds.includes(panel.id)
    ) {
      extraPaths.push(...generatePatternPathsForPanel(panel, patternConfig));
    }

    // Attach texts that sit over this panel (or explicitly linked) so they also show on 3D face
    const pSheet = panel.sheetIndex ?? 0;
    for (const txt of textElements) {
      if (!txt.enabled || txt.sheetIndex !== pSheet) continue;
      const cx = txt.x + txt.widthMm / 2;
      const cy = txt.y + txt.heightMm / 2;
      const overlaps =
        txt.attachedPanelId === panel.id ||
        (cx >= panel.nestedX &&
          cx <= panel.nestedX + panel.widthMm &&
          cy >= panel.nestedY &&
          cy <= panel.nestedY + panel.heightMm);

      if (overlaps && !attachedTextIds.has(txt.id)) {
        attachedTextIds.add(txt.id);
        const sheetPaths = buildTextElementPaths(txt);
        const localPaths = sheetPaths.map((sp) => ({
          ...sp,
          points: sp.points.map((pt) => ({
            x: Number((pt.x - panel.nestedX).toFixed(3)),
            y: Number((pt.y - panel.nestedY).toFixed(3)),
          })),
        }));
        extraPaths.push(...localPaths);
      }
    }

    // Attach imported photos/drawings that sit over this panel (or explicitly attached)
    for (const art of artworkElements) {
      if (!art.enabled || art.sheetIndex !== pSheet) continue;
      const cx = art.x + art.widthMm / 2;
      const cy = art.y + art.heightMm / 2;
      const overlaps =
        art.attachedPanelId === panel.id ||
        (cx >= panel.nestedX &&
          cx <= panel.nestedX + panel.widthMm &&
          cy >= panel.nestedY &&
          cy <= panel.nestedY + panel.heightMm);

      if (overlaps && !attachedArtworkIds.has(art.id)) {
        attachedArtworkIds.add(art.id);
        const sheetPaths = buildArtworkElementPaths({ ...art, attachedPanelId: panel.id });
        const localPaths = sheetPaths.map((sp) => ({
          ...sp,
          points: sp.points.map((pt) => ({
            x: Number((pt.x - panel.nestedX).toFixed(3)),
            y: Number((pt.y - panel.nestedY).toFixed(3)),
          })),
        }));
        extraPaths.push(...localPaths);
      }
    }

    return {
      ...panel,
      sheetIndex: pSheet,
      paths: [...activeBasePaths, ...extraPaths],
    };
  });

  if (includeStandalone) {
    for (const txt of textElements) {
      if (!txt.enabled || attachedTextIds.has(txt.id)) continue;
      const sheetPaths = buildTextElementPaths(txt);
      if (sheetPaths.length === 0) continue;
      const localPaths = sheetPaths.map((sp) => ({
        ...sp,
        points: sp.points.map((pt) => ({
          x: Number((pt.x - txt.x).toFixed(3)),
          y: Number((pt.y - txt.y).toFixed(3)),
        })),
      }));
      composed.push({
        id: `text-panel-${txt.id}`,
        label: `Texto: ${txt.text}`,
        widthMm: txt.widthMm,
        heightMm: txt.heightMm,
        nestedX: txt.x,
        nestedY: txt.y,
        sheetIndex: txt.sheetIndex,
        paths: localPaths,
      });
    }

    for (const art of artworkElements) {
      if (!art.enabled || attachedArtworkIds.has(art.id)) continue;
      const sheetPaths = buildArtworkElementPaths(art);
      if (sheetPaths.length === 0) continue;
      const localPaths = sheetPaths.map((sp) => ({
        ...sp,
        points: sp.points.map((pt) => ({
          x: Number((pt.x - art.x).toFixed(3)),
          y: Number((pt.y - art.y).toFixed(3)),
        })),
      }));
      composed.push({
        id: `artwork-panel-${art.id}`,
        label: `Arte: ${art.name}`,
        widthMm: art.widthMm,
        heightMm: art.heightMm,
        nestedX: art.x,
        nestedY: art.y,
        sheetIndex: art.sheetIndex,
        paths: localPaths,
      });
    }
  }

  return composed;
}

export function filterPanelsBySheet(panels: CadPanel[], sheetIndex: number): CadPanel[] {
  return panels.filter((p) => (p.sheetIndex ?? 0) === sheetIndex);
}
