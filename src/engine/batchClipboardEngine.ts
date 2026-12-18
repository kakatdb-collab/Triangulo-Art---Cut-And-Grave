import { CadArtworkElement, CadPanel, CadTextElement, SheetConfig } from '../types/cad';
import { packPanelsWithRotation } from './sheetEngine';

export interface CadClipboardPayload {
  mode: 'copy' | 'cut';
  sourceSheetIndex: number;
  panels: CadPanel[];
  texts: CadTextElement[];
  artworks: CadArtworkElement[];
  pasteCount: number;
}

let uniqueCounter = 0;
function nextUid(prefix: string): string {
  uniqueCounter = (uniqueCounter + 1) % 100000;
  return `${prefix}-${Date.now().toString(36)}-${uniqueCounter.toString(36)}`;
}

export function deepClonePanel(panel: CadPanel, newId?: string): CadPanel {
  const id = newId ?? nextUid('pnl');
  return {
    ...panel,
    id,
    paths: panel.paths.map((pt, idx) => ({
      ...pt,
      id: `${id}-p${idx}`,
      points: pt.points.map((p) => ({ x: p.x, y: p.y })),
    })),
    transform3D: undefined,
  };
}

export function deepCloneText(txt: CadTextElement, newId?: string): CadTextElement {
  return {
    ...txt,
    id: newId ?? nextUid('txt'),
    cachedNormalizedPaths: txt.cachedNormalizedPaths
      ? txt.cachedNormalizedPaths.map((poly) => ({
          ...poly,
          points: poly.points.map((p) => ({ x: p.x, y: p.y })),
        }))
      : undefined,
  };
}

export function deepCloneArtwork(art: CadArtworkElement, newId?: string): CadArtworkElement {
  return {
    ...art,
    id: newId ?? nextUid('art'),
    normalizedPaths: art.normalizedPaths
      ? art.normalizedPaths.map((poly) => ({
          ...poly,
          points: poly.points.map((p) => ({ x: p.x, y: p.y })),
        }))
      : art.normalizedPaths,
  };
}

/**
 * Captures the currently selected panels (plus any attached texts/artworks) OR selected text/artwork
 * into an immutable clipboard payload ready for Ctrl+C / Ctrl+X / Ctrl+V across any sheet.
 */
export function buildClipboardPayload(opts: {
  mode: 'copy' | 'cut';
  sourceSheetIndex: number;
  allPanels: CadPanel[];
  allTexts: CadTextElement[];
  allArtworks: CadArtworkElement[];
  selectedPanelIds: string[];
  selectedTextId: string | null;
  selectedArtworkId: string | null;
}): CadClipboardPayload | null {
  const {
    mode,
    sourceSheetIndex,
    allPanels,
    allTexts,
    allArtworks,
    selectedPanelIds,
    selectedTextId,
    selectedArtworkId,
  } = opts;

  if (selectedPanelIds.length > 0) {
    const idSet = new Set(selectedPanelIds);
    const pickedPanels = allPanels.filter((p) => idSet.has(p.id));
    if (pickedPanels.length === 0) return null;

    // Also include any text/artwork explicitly attached to those selected panels
    const attachedTexts = allTexts.filter((t) => t.attachedPanelId && idSet.has(t.attachedPanelId));
    const attachedArtworks = allArtworks.filter(
      (a) => a.attachedPanelId && idSet.has(a.attachedPanelId)
    );

    return {
      mode,
      sourceSheetIndex,
      panels: pickedPanels.map((p) => deepClonePanel(p, p.id)),
      texts: attachedTexts.map((t) => deepCloneText(t, t.id)),
      artworks: attachedArtworks.map((a) => deepCloneArtwork(a, a.id)),
      pasteCount: 0,
    };
  }

  if (selectedTextId) {
    const txt = allTexts.find((t) => t.id === selectedTextId);
    if (!txt) return null;
    return {
      mode,
      sourceSheetIndex: txt.sheetIndex,
      panels: [],
      texts: [deepCloneText(txt, txt.id)],
      artworks: [],
      pasteCount: 0,
    };
  }

  if (selectedArtworkId) {
    const art = allArtworks.find((a) => a.id === selectedArtworkId);
    if (!art) return null;
    return {
      mode,
      sourceSheetIndex: art.sheetIndex,
      panels: [],
      texts: [],
      artworks: [deepCloneArtwork(art, art.id)],
      pasteCount: 0,
    };
  }

  return null;
}

/**
 * Computes new cloned panels/texts/artworks positioned cleanly on targetSheetIndex,
 * preserving relative spacing between multi-selected pieces and staying within sheet bounds.
 */
export function materializeClipboardPaste(opts: {
  clipboard: CadClipboardPayload;
  targetSheetIndex: number;
  sheetConfig: SheetConfig;
}): {
  newPanels: CadPanel[];
  newTexts: CadTextElement[];
  newArtworks: CadArtworkElement[];
  nextPasteCount: number;
} {
  const { clipboard, targetSheetIndex, sheetConfig } = opts;
  const sameSheet = clipboard.sourceSheetIndex === targetSheetIndex;
  const nextPasteCount = clipboard.pasteCount + 1;
  const margin = Math.max(2, sheetConfig.marginMm);
  const maxSheetW = Math.max(40, sheetConfig.widthMm);
  const maxSheetH = Math.max(40, sheetConfig.heightMm);

  const stepOffset = sameSheet && clipboard.mode === 'copy' ? 12 * nextPasteCount : sameSheet && nextPasteCount > 1 ? 12 * (nextPasteCount - 1) : 0;

  // Compute bounding box of all pasted panels so multi-selection stays intact as a rigid block
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of clipboard.panels) {
    minX = Math.min(minX, p.nestedX);
    minY = Math.min(minY, p.nestedY);
    maxX = Math.max(maxX, p.nestedX + p.widthMm);
    maxY = Math.max(maxY, p.nestedY + p.heightMm);
  }

  let shiftX = stepOffset;
  let shiftY = stepOffset;

  if (clipboard.panels.length > 0 && Number.isFinite(minX)) {
    const blockW = maxX - minX;
    const blockH = maxY - minY;
    // If pasting to a DIFFERENT sheet and block starts far away or outside bounds, anchor neatly near margin if needed
    const targetMinX = minX + shiftX;
    const targetMinY = minY + shiftY;
    if (targetMinX + blockW > maxSheetW - margin) {
      shiftX = Math.max(margin, maxSheetW - margin - blockW) - minX;
    }
    if (targetMinY + blockH > maxSheetH - margin) {
      shiftY = Math.max(margin, maxSheetH - margin - blockH) - minY;
    }
    if (minX + shiftX < margin) {
      shiftX = margin - minX;
    }
    if (minY + shiftY < margin) {
      shiftY = margin - minY;
    }
  }

  // Remap panel IDs & group IDs cleanly
  const panelIdMap = new Map<string, string>();
  const groupIdMap = new Map<string, string>();

  const newPanels: CadPanel[] = clipboard.panels.map((src) => {
    const newId = nextUid('pnl');
    panelIdMap.set(src.id, newId);
    let nextGroupId = src.groupId;
    if (src.groupId) {
      if (!groupIdMap.has(src.groupId)) {
        groupIdMap.set(src.groupId, nextUid('grp'));
      }
      nextGroupId = groupIdMap.get(src.groupId);
    }
    const baseLabel = src.label.replace(/\s*\(Cópia(?:\s+\d+)?\)$/i, '').trim();
    const label =
      clipboard.mode === 'cut' && nextPasteCount === 1
        ? src.label
        : `${baseLabel} (Cópia)`;
    const cloned = deepClonePanel(src, newId);
    return {
      ...cloned,
      label,
      groupId: nextGroupId,
      sheetIndex: targetSheetIndex,
      nestedX: Number((src.nestedX + shiftX).toFixed(1)),
      nestedY: Number((src.nestedY + shiftY).toFixed(1)),
    };
  });

  const standaloneOffset = clipboard.panels.length === 0 ? (sameSheet ? 10 * nextPasteCount : 0) : 0;

  const newTexts: CadTextElement[] = clipboard.texts.map((src) => {
    const cloned = deepCloneText(src);
    const mappedPanelId = src.attachedPanelId ? panelIdMap.get(src.attachedPanelId) : undefined;
    const dx = clipboard.panels.length > 0 ? shiftX : standaloneOffset;
    const dy = clipboard.panels.length > 0 ? shiftY : standaloneOffset;
    return {
      ...cloned,
      sheetIndex: targetSheetIndex,
      attachedPanelId: mappedPanelId,
      x: Number(Math.max(margin, Math.min(maxSheetW - margin - src.widthMm, src.x + dx)).toFixed(1)),
      y: Number(Math.max(margin, Math.min(maxSheetH - margin - src.heightMm, src.y + dy)).toFixed(1)),
    };
  });

  const newArtworks: CadArtworkElement[] = clipboard.artworks.map((src) => {
    const cloned = deepCloneArtwork(src);
    const mappedPanelId = src.attachedPanelId ? panelIdMap.get(src.attachedPanelId) : undefined;
    const dx = clipboard.panels.length > 0 ? shiftX : standaloneOffset;
    const dy = clipboard.panels.length > 0 ? shiftY : standaloneOffset;
    return {
      ...cloned,
      sheetIndex: targetSheetIndex,
      attachedPanelId: mappedPanelId,
      x: Number(Math.max(margin, Math.min(maxSheetW - margin - src.widthMm, src.x + dx)).toFixed(1)),
      y: Number(Math.max(margin, Math.min(maxSheetH - margin - src.heightMm, src.y + dy)).toFixed(1)),
    };
  });

  return { newPanels, newTexts, newArtworks, nextPasteCount };
}

/**
 * Multiplies the current project (or active sheet) by `copiesCount` (2x, 3x, ... Nx)
 * and packs all copies automatically across sheets with rotation optimization.
 * Works identically for parametric boxes, decorative trays, models, AND imported SVG/DXF/AI projects!
 */
export function multiplyPanelsForBatch(opts: {
  sourcePanels: CadPanel[];
  sourceTexts: CadTextElement[];
  sourceArtworks: CadArtworkElement[];
  copiesCount: number;
  scope: 'all-project' | 'active-sheet';
  activeSheetIndex: number;
  sheetConfig: SheetConfig;
}): {
  panels: CadPanel[];
  texts: CadTextElement[];
  artworks: CadArtworkElement[];
  sheetCount: number;
  utilizationPct: number;
  addedCopies: number;
} {
  const safeCopies = Math.max(1, Math.min(50, Math.round(opts.copiesCount)));
  const { sourcePanels, sourceTexts, sourceArtworks, scope, activeSheetIndex, sheetConfig } = opts;

  const basePanels =
    scope === 'active-sheet'
      ? sourcePanels.filter((p) => (p.sheetIndex ?? 0) === activeSheetIndex)
      : sourcePanels;

  if (basePanels.length === 0 || safeCopies <= 1) {
    return {
      panels: sourcePanels,
      texts: sourceTexts,
      artworks: sourceArtworks,
      sheetCount: Math.max(1, ...sourcePanels.map((p) => (p.sheetIndex ?? 0) + 1)),
      utilizationPct: 0,
      addedCopies: 0,
    };
  }

  const basePanelIds = new Set(basePanels.map((p) => p.id));
  const baseTexts = sourceTexts.filter((t) =>
    scope === 'active-sheet' ? t.sheetIndex === activeSheetIndex : true
  );
  const baseArtworks = sourceArtworks.filter((a) =>
    scope === 'active-sheet' ? a.sheetIndex === activeSheetIndex : true
  );

  // Remember relative offset of attached texts/artworks to their parent panel BEFORE re-packing
  const textOffsets = new Map<string, { dx: number; dy: number }>();
  for (const t of baseTexts) {
    if (t.attachedPanelId && basePanelIds.has(t.attachedPanelId)) {
      const parent = basePanels.find((p) => p.id === t.attachedPanelId);
      if (parent) {
        textOffsets.set(t.id, { dx: t.x - parent.nestedX, dy: t.y - parent.nestedY });
      }
    }
  }
  const artOffsets = new Map<string, { dx: number; dy: number }>();
  for (const a of baseArtworks) {
    if (a.attachedPanelId && basePanelIds.has(a.attachedPanelId)) {
      const parent = basePanels.find((p) => p.id === a.attachedPanelId);
      if (parent) {
        artOffsets.set(a.id, { dx: a.x - parent.nestedX, dy: a.y - parent.nestedY });
      }
    }
  }

  const extraPanels: CadPanel[] = [];
  const extraTexts: CadTextElement[] = [];
  const extraArtworks: CadArtworkElement[] = [];

  for (let copyIdx = 2; copyIdx <= safeCopies; copyIdx++) {
    const idMap = new Map<string, string>();
    const grpMap = new Map<string, string>();

    for (const p of basePanels) {
      const newId = nextUid(`lot${copyIdx}`);
      idMap.set(p.id, newId);
      let nextGroupId = p.groupId;
      if (p.groupId) {
        if (!grpMap.has(p.groupId)) grpMap.set(p.groupId, nextUid(`grp${copyIdx}`));
        nextGroupId = grpMap.get(p.groupId);
      }
      const cleanLabel = p.label.replace(/\s*\[Lote\s+#\d+\]$/i, '').trim();
      const cloned = deepClonePanel(p, newId);
      extraPanels.push({
        ...cloned,
        label: `${cleanLabel} [Lote #${copyIdx}]`,
        groupId: nextGroupId,
      });
    }

    for (const t of baseTexts) {
      if (t.attachedPanelId && idMap.has(t.attachedPanelId)) {
        const cloned = deepCloneText(t);
        cloned.attachedPanelId = idMap.get(t.attachedPanelId);
        // Temporarily stash original text id offset mapping using cloned.id
        const off = textOffsets.get(t.id);
        if (off) textOffsets.set(cloned.id, off);
        extraTexts.push(cloned);
      }
    }

    for (const a of baseArtworks) {
      if (a.attachedPanelId && idMap.has(a.attachedPanelId)) {
        const cloned = deepCloneArtwork(a);
        cloned.attachedPanelId = idMap.get(a.attachedPanelId);
        const off = artOffsets.get(a.id);
        if (off) artOffsets.set(cloned.id, off);
        extraArtworks.push(cloned);
      }
    }
  }

  const combinedPanels = [...sourcePanels, ...extraPanels];
  const packed = packPanelsWithRotation(combinedPanels, sheetConfig, { allowRotation: true });
  const packedById = new Map(packed.panels.map((p) => [p.id, p]));

  // Re-anchor all attached texts/artworks cleanly onto their newly nested panel positions & sheets
  const allTexts = [...sourceTexts, ...extraTexts].map((t) => {
    if (t.attachedPanelId) {
      const parent = packedById.get(t.attachedPanelId);
      const off = textOffsets.get(t.id);
      if (parent && off) {
        return {
          ...t,
          sheetIndex: parent.sheetIndex ?? 0,
          x: Number((parent.nestedX + off.dx).toFixed(1)),
          y: Number((parent.nestedY + off.dy).toFixed(1)),
        };
      }
    }
    return t;
  });

  const allArtworks = [...sourceArtworks, ...extraArtworks].map((a) => {
    if (a.attachedPanelId) {
      const parent = packedById.get(a.attachedPanelId);
      const off = artOffsets.get(a.id);
      if (parent && off) {
        return {
          ...a,
          sheetIndex: parent.sheetIndex ?? 0,
          x: Number((parent.nestedX + off.dx).toFixed(1)),
          y: Number((parent.nestedY + off.dy).toFixed(1)),
        };
      }
    }
    return a;
  });

  const sheetCount = Math.max(1, ...packed.panels.map((p) => (p.sheetIndex ?? 0) + 1));

  return {
    panels: packed.panels,
    texts: allTexts,
    artworks: allArtworks,
    sheetCount,
    utilizationPct: packed.utilizationPct,
    addedCopies: safeCopies - 1,
  };
}
