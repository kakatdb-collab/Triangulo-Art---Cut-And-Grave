import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  PatternOverlayConfig,
  SheetConfig,
  VectorPath,
} from '../types/cad';
import { buildArtworkElementPaths } from './artworkEngine';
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

/**
 * Multi-Sheet Shelf Bin Packer.
 * Automatically distributes panels across Chapa 1 (sheetIndex 0), Chapa 2 (sheetIndex 1), etc.
 * whenever pieces exceed the configured sheet dimensions (e.g. 400 x 400 mm).
 */
export function packPanelsIntoSheets(
  panels: CadPanel[],
  sheet: SheetConfig
): CadPanel[] {
  const maxW = Math.max(40, sheet.widthMm);
  const maxH = Math.max(40, sheet.heightMm);
  const margin = Math.max(2, sheet.marginMm);
  const spacing = Math.max(1, sheet.spacingMm);

  let sheetIndex = 0;
  let cursorX = margin;
  let cursorY = margin;
  let shelfHeight = 0;

  return panels.map((panel) => {
    // Wrap to next row if piece doesn't fit horizontally on current shelf
    if (cursorX + panel.widthMm + margin > maxW && cursorX > margin) {
      cursorX = margin;
      cursorY += shelfHeight + spacing;
      shelfHeight = 0;
    }

    // Wrap to next sheet if piece doesn't fit vertically on current sheet
    if (cursorY + panel.heightMm + margin > maxH && (cursorY > margin || cursorX > margin)) {
      sheetIndex += 1;
      cursorX = margin;
      cursorY = margin;
      shelfHeight = 0;
    }

    const packed: CadPanel = {
      ...panel,
      sheetIndex,
      nestedX: Number(cursorX.toFixed(2)),
      nestedY: Number(cursorY.toFixed(2)),
    };

    cursorX += panel.widthMm + spacing;
    if (panel.heightMm > shelfHeight) {
      shelfHeight = panel.heightMm;
    }
    return packed;
  });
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

  return {
    ...panel,
    widthMm: w,
    heightMm: h,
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
