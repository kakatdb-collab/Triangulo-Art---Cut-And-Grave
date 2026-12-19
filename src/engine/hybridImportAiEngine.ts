import {
  AiAuditReport,
  AiChangeProposal,
  AiImportAnalysisResult,
  CadPanel,
  LayerRole,
  MachineProfile,
  MaterialPreset,
  ProjectReferenceContext,
} from '../types/cad';
import { ReassemblyMode } from './projectReassembler';
import { scalePanelsUniformly } from './universalImporter';

export const EMPTY_PROJECT_REFERENCE_CONTEXT: ProjectReferenceContext = {
  referencePhotoDataUrl: undefined,
  referencePhotoName: undefined,
  description: '',
  caliperThicknessMm: null,
  targetWidthMm: null,
  targetDepthMm: null,
  targetHeightMm: null,
  mechanicalNotes: '',
};

export function hasReferenceContextData(ctx?: ProjectReferenceContext | null): boolean {
  if (!ctx) return false;
  return Boolean(
    ctx.referencePhotoDataUrl ||
      ctx.description.trim() ||
      (typeof ctx.caliperThicknessMm === 'number' && ctx.caliperThicknessMm > 0) ||
      (typeof ctx.targetWidthMm === 'number' && ctx.targetWidthMm > 0) ||
      (typeof ctx.targetDepthMm === 'number' && ctx.targetDepthMm > 0) ||
      (typeof ctx.targetHeightMm === 'number' && ctx.targetHeightMm > 0) ||
      ctx.mechanicalNotes.trim()
  );
}

/**
 * Extracts raw base64 and mimeType from a data URL.
 */
export function parseDataUrl(
  dataUrl?: string | null
): { base64: string; mimeType: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

/**
 * Compresses an uploaded/pasted reference photo client-side into a crisp lightweight JPEG
 * (max 1024px longest edge) for fast AI vision requests without bloating memory or Firestore.
 */
export async function compressReferencePhotoFile(
  file: File | Blob,
  maxDim = 1024,
  quality = 0.82
): Promise<{ dataUrl: string; base64: string; mimeType: 'image/jpeg'; width: number; height: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem de referência.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexto 2D indisponível para comprimir a imagem.');
    }

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const parsed = parseDataUrl(dataUrl);
    if (!parsed) {
      throw new Error('Falha ao codificar imagem de referência.');
    }
    return {
      dataUrl,
      base64: parsed.base64,
      mimeType: 'image/jpeg',
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Renders a numbered 2D blueprint PNG (`P1`, `P2`, ...) showing all imported pieces,
 * dimensions in mm, and color-coded cut/engrave/score paths so Gemini Vision can
 * directly identify each piece and compare against a finished-product photo.
 */
export function renderNumberedBlueprintPng(panels: CadPanel[]): string | null {
  if (typeof document === 'undefined' || panels.length === 0) return null;

  const visible = panels.slice(0, 36);
  const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(visible.length))));
  const rows = Math.ceil(visible.length / cols);
  const cellW = 240;
  const cellH = 210;
  const headerH = 44;
  const pad = 16;

  const canvas = document.createElement('canvas');
  canvas.width = cols * cellW + pad * 2;
  canvas.height = headerH + rows * cellH + pad * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Dark drafting background for crisp contrast
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header & legend
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 14px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(`MAPA DE PEÇAS IMPORTADAS (${panels.length} peças)`, pad, 26);

  ctx.font = '12px ui-monospace, monospace';
  ctx.fillStyle = '#fb7185';
  ctx.fillText('■ CORTE', canvas.width - 260, 26);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('■ GRAVAÇÃO', canvas.width - 180, 26);
  ctx.fillStyle = '#34d399';
  ctx.fillText('■ MARCAÇÃO', canvas.width - 88, 26);

  visible.forEach((panel, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x0 = pad + col * cellW;
    const y0 = headerH + pad + row * cellH;

    // Cell border
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 4, y0 + 4, cellW - 8, cellH - 8);

    // Piece label
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px ui-monospace, monospace';
    const shortName = panel.label.length > 22 ? `${panel.label.slice(0, 21)}…` : panel.label;
    ctx.fillText(`P${idx + 1} · ${shortName}`, x0 + 12, y0 + 22);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText(`${panel.widthMm.toFixed(1)} × ${panel.heightMm.toFixed(1)} mm`, x0 + 12, y0 + 38);

    // Draw scaled panel geometry
    const drawAreaX = x0 + 16;
    const drawAreaY = y0 + 48;
    const drawAreaW = cellW - 32;
    const drawAreaH = cellH - 60;
    const pw = Math.max(1, panel.widthMm);
    const ph = Math.max(1, panel.heightMm);
    const scale = Math.min(drawAreaW / pw, drawAreaH / ph);
    const ox = drawAreaX + (drawAreaW - pw * scale) / 2;
    const oy = drawAreaY + (drawAreaH - ph * scale) / 2;

    for (const path of panel.paths) {
      if (path.points.length < 2 || path.ignored) continue;
      ctx.beginPath();
      ctx.moveTo(ox + path.points[0].x * scale, oy + path.points[0].y * scale);
      for (let i = 1; i < path.points.length; i++) {
        ctx.lineTo(ox + path.points[i].x * scale, oy + path.points[i].y * scale);
      }
      if (path.closed) ctx.closePath();

      if (path.role === 'cut') {
        ctx.strokeStyle = path.isHole ? '#fda4af' : '#fb7185';
        ctx.lineWidth = path.isHole ? 1.2 : 1.7;
      } else if (path.role === 'engrave') {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.2;
      } else {
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 1.1;
      }
      ctx.stroke();
    }
  });

  const dataUrl = canvas.toDataURL('image/png');
  return parseDataUrl(dataUrl)?.base64 ?? null;
}

export interface ImportGeometricSummary {
  projectName: string;
  formatLabel: string;
  pieceCount: number;
  detectedThicknessMm: number | null;
  maxWidthMm: number;
  maxHeightMm: number;
  totalCutPaths: number;
  totalEngravePaths: number;
  totalScorePaths: number;
  internalSlotStats: {
    count: number;
    minThinMm: number | null;
    medianThinMm: number | null;
    maxThinMm: number | null;
  };
  pieces: Array<{
    pieceIndex: number; // 1-based matching P1..Pn
    id: string;
    label: string;
    widthMm: number;
    heightMm: number;
    cutPaths: number;
    engravePaths: number;
    scorePaths: number;
    holeCount: number;
    openPathCount: number;
    slotWidthsMm: number[];
  }>;
  material?: {
    name: string;
    thicknessMm: number;
    kerfMm: number;
    cutSpeedMmMin: number;
    cutPowerPct: number;
    cutPasses: number;
  };
  machine?: {
    name: string;
    bedWidthMm: number;
    bedHeightMm: number;
    laserPowerWatts: number;
  };
}

/**
 * Inspects rectangular internal slots and collects exact geometric telemetry per piece.
 */
export function buildImportGeometricSummary(
  panels: CadPanel[],
  opts: {
    projectName: string;
    formatLabel: string;
    detectedThicknessMm: number | null;
    material?: MaterialPreset;
    machine?: MachineProfile;
  }
): ImportGeometricSummary {
  let maxWidthMm = 0;
  let maxHeightMm = 0;
  let totalCutPaths = 0;
  let totalEngravePaths = 0;
  let totalScorePaths = 0;
  const allSlotWidths: number[] = [];

  const pieces = panels.slice(0, 48).map((panel, idx) => {
    if (panel.widthMm > maxWidthMm) maxWidthMm = panel.widthMm;
    if (panel.heightMm > maxHeightMm) maxHeightMm = panel.heightMm;

    let cutPaths = 0;
    let engravePaths = 0;
    let scorePaths = 0;
    let holeCount = 0;
    let openPathCount = 0;
    const slotWidthsMm: number[] = [];

    for (const path of panel.paths) {
      if (path.ignored) continue;
      if (path.role === 'cut') cutPaths++;
      else if (path.role === 'engrave') engravePaths++;
      else scorePaths++;
      if (!path.closed) openPathCount++;
      if (path.isHole && path.role === 'cut') {
        holeCount++;
        const slot = measureRectangularSlot(path.points);
        if (slot) {
          slotWidthsMm.push(Number(slot.thinMm.toFixed(2)));
          allSlotWidths.push(slot.thinMm);
        }
      }
    }

    totalCutPaths += cutPaths;
    totalEngravePaths += engravePaths;
    totalScorePaths += scorePaths;

    return {
      pieceIndex: idx + 1,
      id: panel.id,
      label: panel.label,
      widthMm: Number(panel.widthMm.toFixed(2)),
      heightMm: Number(panel.heightMm.toFixed(2)),
      cutPaths,
      engravePaths,
      scorePaths,
      holeCount,
      openPathCount,
      slotWidthsMm: slotWidthsMm.slice(0, 8),
    };
  });

  const sortedSlots = [...allSlotWidths].sort((a, b) => a - b);
  const medianThinMm =
    sortedSlots.length > 0
      ? Number(sortedSlots[Math.floor(sortedSlots.length / 2)].toFixed(2))
      : null;

  return {
    projectName: opts.projectName,
    formatLabel: opts.formatLabel,
    pieceCount: panels.length,
    detectedThicknessMm: opts.detectedThicknessMm,
    maxWidthMm: Number(maxWidthMm.toFixed(2)),
    maxHeightMm: Number(maxHeightMm.toFixed(2)),
    totalCutPaths,
    totalEngravePaths,
    totalScorePaths,
    internalSlotStats: {
      count: sortedSlots.length,
      minThinMm: sortedSlots.length > 0 ? Number(sortedSlots[0].toFixed(2)) : null,
      medianThinMm,
      maxThinMm:
        sortedSlots.length > 0 ? Number(sortedSlots[sortedSlots.length - 1].toFixed(2)) : null,
    },
    pieces,
    material: opts.material
      ? {
          name: opts.material.name,
          thicknessMm: opts.material.thicknessMm,
          kerfMm: opts.material.kerfMm,
          cutSpeedMmMin: opts.material.cutSpeedMmMin,
          cutPowerPct: opts.material.cutPowerPct,
          cutPasses: opts.material.cutPasses,
        }
      : undefined,
    machine: opts.machine
      ? {
          name: opts.machine.name,
          bedWidthMm: opts.machine.bedWidthMm,
          bedHeightMm: opts.machine.bedHeightMm,
          laserPowerWatts: opts.machine.laserPowerWatts,
        }
      : undefined,
  };
}

interface SlotMeasurement {
  axis: 'x' | 'y'; // axis of the thin dimension
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  thinMm: number;
  longMm: number;
}

function measureRectangularSlot(points: Array<{ x: number; y: number }>): SlotMeasurement | null {
  if (points.length < 4) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const thin = Math.min(w, h);
  const long = Math.max(w, h);
  // Recognize standard laser-cut timber slots (1.4mm..12.5mm wide, elongated)
  if (thin < 1.4 || thin > 12.5 || long < thin * 1.45) return null;
  return {
    axis: w <= h ? 'x' : 'y',
    minX,
    maxX,
    minY,
    maxY,
    thinMm: thin,
    longMm: long,
  };
}

/**
 * Adjusts internal rectangular slot cutouts so their thin dimension matches
 * the real wood thickness measured with a caliper PLUS safe positive clearance.
 *
 * CRITICAL SAFETY RULE:
 * Holes and slots MUST NEVER be shrunk below `caliperThicknessMm + safeClearanceMm`!
 * Any slot matching the nominal thickness band that is tighter than target is widened cleanly
 * symmetrically around its centerline; slots already comfortably wide for non-joint cutouts are left untouched.
 */
export function adjustSlotsForCaliperThickness(
  panels: CadPanel[],
  detectedThicknessMm: number | null,
  caliperThicknessMm: number,
  extraClearanceMm = 0.08
): { panels: CadPanel[]; adjustedSlotCount: number; targetSlotMm: number } {
  const safeCaliper = Math.max(1.2, Math.min(20, caliperThicknessMm));
  const safeClearance = Math.max(0.04, Math.min(0.45, extraClearanceMm));
  // Never smaller than caliper thickness + positive clearance
  const targetSlotMm = Number((safeCaliper + safeClearance).toFixed(3));
  const referenceBand = detectedThicknessMm ?? safeCaliper;

  let adjustedSlotCount = 0;

  const updated = panels.map((panel) => ({
    ...panel,
    paths: panel.paths.map((path) => {
      if (path.role !== 'cut' || !path.isHole || !path.closed || path.ignored) {
        return path;
      }
      const slot = measureRectangularSlot(path.points);
      if (!slot) return path;

      // Match slots whose width is close to detected/nominal material thickness
      const nearNominalBand = Math.abs(slot.thinMm - referenceBand) <= Math.max(0.85, referenceBand * 0.25);
      const isTightForRealWood = slot.thinMm < targetSlotMm - 0.015;
      // Never narrow a slot below targetSlotMm; widen tight slots or adapt nominal slots to real wood
      if (!nearNominalBand && !isTightForRealWood) return path;

      // Strict non-shrinking guard: final slot width is ALWAYS >= targetSlotMm
      const finalWidth = Math.max(targetSlotMm, slot.thinMm < targetSlotMm ? targetSlotMm : slot.thinMm);
      // Only skip if already at target within 0.01mm
      if (Math.abs(finalWidth - slot.thinMm) < 0.01) return path;

      const centerX = (slot.minX + slot.maxX) / 2;
      const centerY = (slot.minY + slot.maxY) / 2;
      const scaleAxis = finalWidth / Math.max(0.01, slot.thinMm);

      adjustedSlotCount++;
      return {
        ...path,
        points: path.points.map((pt) =>
          slot.axis === 'x'
            ? { x: Number((centerX + (pt.x - centerX) * scaleAxis).toFixed(3)), y: pt.y }
            : { x: pt.x, y: Number((centerY + (pt.y - centerY) * scaleAxis).toFixed(3)) }
        ),
      };
    }),
  }));

  return { panels: updated, adjustedSlotCount, targetSlotMm };
}

const MODE_LABELS: Record<ReassemblyMode, string> = {
  auto: 'Auto 3D',
  box: 'Caixa / Estrutura',
  slotted: 'Encaixe Cruzado',
  stacked: 'Camadas / Relevo',
  flat: 'Planificado',
};

const ROLE_LABELS: Record<LayerRole, string> = {
  cut: 'Corte',
  engrave: 'Gravação',
  score: 'Marcação',
};

/**
 * Converts a structured AI Import Analysis into human-readable Before → After
 * change proposals so the user can review and apply with 1 click.
 */
export function buildImportChangeProposals(
  analysis: AiImportAnalysisResult,
  currentState: {
    panels: CadPanel[];
    currentScaleFactor: number;
    currentReassemblyMode: ReassemblyMode;
    detectedThicknessMm: number | null;
    referenceContext: ProjectReferenceContext;
    material?: MaterialPreset;
  }
): AiChangeProposal[] {
  const proposals: AiChangeProposal[] = [];

  // 1. Scale correction
  if (
    analysis.scaleCorrection?.needed &&
    Number.isFinite(analysis.scaleCorrection.factor) &&
    Math.abs(analysis.scaleCorrection.factor - 1) >= 0.02
  ) {
    const f = Math.max(0.05, Math.min(30, analysis.scaleCorrection.factor));
    const currentMaxW = Math.max(...currentState.panels.map((p) => p.widthMm), 0);
    const nextMaxW = currentMaxW * f;
    proposals.push({
      id: 'prop-import-scale',
      category: 'scale',
      title: 'Corrigir escala do arquivo para dimensão real',
      beforeLabel: `Escala ${(currentState.currentScaleFactor * 100).toFixed(0)}% (maior peça ${Math.round(currentMaxW)} mm)`,
      afterLabel: `Escala ${(currentState.currentScaleFactor * f * 100).toFixed(0)}% (maior peça ${Math.round(nextMaxW)} mm)`,
      reason: analysis.scaleCorrection.reason,
      selected: true,
      impactLevel: 'review',
      payload: { scaleFactor: f },
    });
  }

  // 2. Caliper thickness & safe slot clearance
  const caliperMm =
    analysis.slotFitAdjustment?.caliperThicknessMm ??
    currentState.referenceContext.caliperThicknessMm;
  if (caliperMm && caliperMm > 0) {
    const clearance = Math.max(
      0.06,
      Math.min(0.35, analysis.slotFitAdjustment?.recommendedClearanceMm ?? 0.08)
    );
    const targetSlot = Number((caliperMm + clearance).toFixed(2));
    const beforeThick = currentState.detectedThicknessMm
      ? `${currentState.detectedThicknessMm.toFixed(2)} mm detectado`
      : `${(currentState.material?.thicknessMm ?? 3).toFixed(2)} mm padrão`;
    const needsFit =
      Boolean(analysis.slotFitAdjustment?.needed) ||
      !currentState.detectedThicknessMm ||
      Math.abs(caliperMm - currentState.detectedThicknessMm) >= 0.05;

    if (needsFit) {
      proposals.push({
        id: 'prop-import-caliper-fit',
        category: 'thickness_fit',
        title: 'Calibrar furos e encaixes para espessura real (paquímetro)',
        beforeLabel: `Material ${beforeThick} (risco de rasgo apertado < ${caliperMm.toFixed(2)} mm)`,
        afterLabel: `Chapa ${caliperMm.toFixed(2)} mm · rasgos >= ${targetSlot.toFixed(2)} mm (+${clearance.toFixed(2)} mm folga)`,
        reason:
          analysis.slotFitAdjustment?.reason ||
          'Garante leve folga segura para a madeira real sem reduzir nenhum furo abaixo da espessura medida.',
        selected: true,
        impactLevel: 'safe',
        payload: {
          caliperThicknessMm: caliperMm,
          extraClearanceMm: clearance,
        },
      });
    }
  }

  // 3. Layer separation (cut / engrave / score)
  if (analysis.layerReclassifications && analysis.layerReclassifications.length > 0) {
    const summaryTargets = analysis.layerReclassifications
      .slice(0, 3)
      .map((r) => {
        const who = r.pieceIndex ? `P${r.pieceIndex}` : r.panelLabel || 'Peças';
        return `${who} → ${ROLE_LABELS[r.toRole]}`;
      })
      .join(', ');

    proposals.push({
      id: 'prop-import-layers',
      category: 'layers',
      title: `Separar camadas automaticamente (${analysis.layerReclassifications.length} regra(s))`,
      beforeLabel: 'Traços agrupados conforme importação original',
      afterLabel: summaryTargets,
      reason: analysis.layerReclassifications[0]?.reason || 'Evita cortar detalhes que devem apenas gravar ou marcar.',
      selected: true,
      impactLevel: 'review',
      payload: {
        layerReclassifications: analysis.layerReclassifications,
      },
    });
  }

  // 4. Piece naming & 3D reassembly mode
  const renameList = (analysis.pieceAssignments ?? []).filter(
    (a) => a.pieceIndex >= 1 && a.pieceIndex <= currentState.panels.length && a.suggestedName.trim()
  );
  const modeDiffers = analysis.recommendedReassemblyMode !== currentState.currentReassemblyMode;
  if (renameList.length > 0 || modeDiffers) {
    proposals.push({
      id: 'prop-import-pieces-3d',
      category: 'pieces_3d',
      title: 'Nomear peças pela foto e ajustar montagem 3D',
      beforeLabel: `${MODE_LABELS[currentState.currentReassemblyMode]} · nomes genéricos`,
      afterLabel: `${MODE_LABELS[analysis.recommendedReassemblyMode]} · ${renameList.length} peça(s) identificada(s)`,
      reason: analysis.reassemblyReason || 'Facilita conferência visual na montagem 3D e na chapa 2D.',
      selected: true,
      impactLevel: 'safe',
      payload: {
        reassemblyMode: analysis.recommendedReassemblyMode,
        pieceNames: renameList.map((a) => ({
          pieceIndex: a.pieceIndex,
          newLabel: a.suggestedName.trim(),
        })),
      },
    });
  }

  // 5. CAM cutting parameters
  const cam = analysis.camRecommendations;
  if (cam && (cam.kerfMm || cam.cutSpeedMmMin || cam.cutPowerPct || cam.cutPasses)) {
    const beforeParts: string[] = [];
    const afterParts: string[] = [];
    if (cam.kerfMm) {
      beforeParts.push(`Kerf ${(currentState.material?.kerfMm ?? 0.15).toFixed(2)} mm`);
      afterParts.push(`Kerf ${cam.kerfMm.toFixed(2)} mm`);
    }
    if (cam.cutSpeedMmMin) {
      beforeParts.push(`${currentState.material?.cutSpeedMmMin ?? 300} mm/min`);
      afterParts.push(`${Math.round(cam.cutSpeedMmMin)} mm/min`);
    }
    if (cam.cutPowerPct) {
      beforeParts.push(`${currentState.material?.cutPowerPct ?? 85}%`);
      afterParts.push(`${Math.round(cam.cutPowerPct)}%`);
    }
    if (cam.cutPasses) {
      beforeParts.push(`${currentState.material?.cutPasses ?? 1} passe(s)`);
      afterParts.push(`${Math.round(cam.cutPasses)} passe(s)`);
    }

    proposals.push({
      id: 'prop-import-cam',
      category: 'cam_params',
      title: 'Aplicar velocidade, potência, passes e kerf sugeridos',
      beforeLabel: beforeParts.join(' · '),
      afterLabel: afterParts.join(' · '),
      reason:
        cam.cutOrderNotes ||
        'Parâmetros recomendados pela IA para o material e geometria do projeto.',
      selected: true,
      impactLevel: 'safe',
      payload: {
        kerfMm: cam.kerfMm,
        cutSpeedMmMin: cam.cutSpeedMmMin,
        cutPowerPct: cam.cutPowerPct,
        cutPasses: cam.cutPasses,
      },
    });
  }

  return proposals;
}

export interface AppliedImportProposalsResult {
  panels: CadPanel[];
  scaleMultiplierApplied: number;
  recommendedReassemblyMode?: ReassemblyMode;
  appliedThicknessMm: number | null;
  camParams: {
    kerfMm?: number;
    cutSpeedMmMin?: number;
    cutPowerPct?: number;
    cutPasses?: number;
  } | null;
  appliedLog: string[];
}

function layerIdForRole(role: LayerRole): string {
  if (role === 'engrave') return 'layer-engrave';
  if (role === 'score') return 'layer-score';
  return 'layer-cut';
}

/**
 * Applies ONLY the proposals explicitly checked by the user in a deterministic,
 * traceable way without mutating the source array.
 */
export function applySelectedImportProposals(
  basePanels: CadPanel[],
  proposals: AiChangeProposal[],
  detectedThicknessMm: number | null
): AppliedImportProposalsResult {
  let working: CadPanel[] = basePanels.map((p) => ({
    ...p,
    paths: p.paths.map((pt) => ({ ...pt, points: pt.points.map((xy) => ({ ...xy })) })),
  }));
  let scaleMultiplierApplied = 1;
  let recommendedReassemblyMode: ReassemblyMode | undefined;
  let appliedThicknessMm: number | null = null;
  let camParams: AppliedImportProposalsResult['camParams'] = null;
  const appliedLog: string[] = [];

  const selected = proposals.filter((p) => p.selected);

  // 1. Scale first so subsequent slot/thickness adjustments measure true scaled dimensions
  for (const prop of selected) {
    if (prop.category === 'scale' && prop.payload?.scaleFactor) {
      const f = Math.max(0.05, Math.min(30, prop.payload.scaleFactor));
      working = scalePanelsUniformly(working, f);
      scaleMultiplierApplied *= f;
      appliedLog.push(`Escala ajustada em ${(f * 100).toFixed(0)}%.`);
    }
  }

  // 2. Layer reclassifications
  for (const prop of selected) {
    if (prop.category === 'layers' && prop.payload?.layerReclassifications?.length) {
      let changedPaths = 0;
      for (const rule of prop.payload.layerReclassifications) {
        working = working.map((panel, idx) => {
          const matchesPanel =
            (rule.pieceIndex !== undefined && rule.pieceIndex === idx + 1) ||
            (rule.panelLabel &&
              panel.label.toLowerCase().includes(rule.panelLabel.toLowerCase())) ||
            (rule.pieceIndex === undefined && !rule.panelLabel);

          if (!matchesPanel) return panel;

          // Find outer perimeter path (largest bounding box cut path) to avoid accidentally removing outer contour
          let outerPathId: string | null = null;
          let maxArea = -1;
          for (const path of panel.paths) {
            if (path.isHole || !path.closed) continue;
            let minX = Infinity,
              maxX = -Infinity,
              minY = Infinity,
              maxY = -Infinity;
            for (const pt of path.points) {
              if (pt.x < minX) minX = pt.x;
              if (pt.x > maxX) maxX = pt.x;
              if (pt.y < minY) minY = pt.y;
              if (pt.y > maxY) maxY = pt.y;
            }
            const area = (maxX - minX) * (maxY - minY);
            if (area > maxArea) {
              maxArea = area;
              outerPathId = path.id;
            }
          }

          return {
            ...panel,
            paths: panel.paths.map((path) => {
              if (rule.fromRole && rule.fromRole !== 'any' && path.role !== rule.fromRole) {
                return path;
              }
              let matchesScope = false;
              if (rule.targetScope === 'all_paths') {
                matchesScope = true;
              } else if (rule.targetScope === 'open_paths') {
                matchesScope = !path.closed;
              } else if (rule.targetScope === 'internal_paths') {
                matchesScope = path.id !== outerPathId;
              } else if (rule.targetScope === 'non_cut_detail') {
                // Non-slot internal details (small or open artwork lines inside the outer contour)
                const isSlot = path.isHole && measureRectangularSlot(path.points) !== null;
                matchesScope = path.id !== outerPathId && !isSlot;
              }

              if (!matchesScope || path.role === rule.toRole) return path;
              changedPaths++;
              return {
                ...path,
                role: rule.toRole,
                layerId: layerIdForRole(rule.toRole),
                isHole: rule.toRole === 'cut' ? path.isHole : false,
              };
            }),
          };
        });
      }
      if (changedPaths > 0) {
        appliedLog.push(`${changedPaths} traço(s) reclassificado(s) entre corte/gravação/marcação.`);
      }
    }
  }

  // 3. Caliper thickness & safe positive slot clearance (NEVER shrinks holes below caliper + clearance)
  for (const prop of selected) {
    if (prop.category === 'thickness_fit' && prop.payload?.caliperThicknessMm) {
      const { panels: fitted, adjustedSlotCount, targetSlotMm } = adjustSlotsForCaliperThickness(
        working,
        detectedThicknessMm,
        prop.payload.caliperThicknessMm,
        prop.payload.extraClearanceMm ?? 0.08
      );
      working = fitted;
      appliedThicknessMm = prop.payload.caliperThicknessMm;
      appliedLog.push(
        adjustedSlotCount > 0
          ? `${adjustedSlotCount} rasgo(s) calibrado(s) para >= ${targetSlotMm.toFixed(2)} mm (madeira ${appliedThicknessMm.toFixed(2)} mm).`
          : `Espessura real ${appliedThicknessMm.toFixed(2)} mm aplicada (rasgos já respeitam folga segura >= ${targetSlotMm.toFixed(2)} mm).`
      );
    }
  }

  // 4. Piece naming & 3D reassembly mode
  for (const prop of selected) {
    if (prop.category === 'pieces_3d') {
      if (prop.payload?.reassemblyMode) {
        recommendedReassemblyMode = prop.payload.reassemblyMode;
      }
      if (prop.payload?.pieceNames?.length) {
        let renamed = 0;
        const map = new Map(prop.payload.pieceNames.map((n) => [n.pieceIndex, n.newLabel]));
        working = working.map((panel, idx) => {
          const nextName = map.get(idx + 1);
          if (!nextName) return panel;
          renamed++;
          return { ...panel, label: nextName };
        });
        if (renamed > 0) {
          appliedLog.push(`${renamed} peça(s) renomeada(s) conforme a foto de referência.`);
        }
      }
      if (recommendedReassemblyMode) {
        appliedLog.push(`Montagem 3D definida para "${MODE_LABELS[recommendedReassemblyMode]}".`);
      }
    }
  }

  // 5. CAM parameters
  for (const prop of selected) {
    if (prop.category === 'cam_params' && prop.payload) {
      camParams = {
        kerfMm: prop.payload.kerfMm,
        cutSpeedMmMin: prop.payload.cutSpeedMmMin,
        cutPowerPct: prop.payload.cutPowerPct,
        cutPasses: prop.payload.cutPasses,
      };
      appliedLog.push('Parâmetros de corte CAM (kerf/velocidade/potência) preparados para aplicar.');
    }
  }

  return {
    panels: working,
    scaleMultiplierApplied,
    recommendedReassemblyMode,
    appliedThicknessMm,
    camParams,
    appliedLog,
  };
}

/**
 * Builds unified Before → After proposals inside ValidatorPanel combining
 * deterministic auto-fixes, caliper slot calibration, layer adjustments, and AI CAM params.
 */
export function buildAuditChangeProposals(
  audit: AiAuditReport,
  opts: {
    fixableIssueCount: number;
    material: MaterialPreset;
    referenceContext: ProjectReferenceContext;
  }
): AiChangeProposal[] {
  const proposals: AiChangeProposal[] = [];

  if (opts.fixableIssueCount > 0) {
    proposals.push({
      id: 'audit-prop-autofix',
      category: 'geometry_fix',
      title: `Corrigir ${opts.fixableIssueCount} falha(s) geométrica(s) do motor CAD`,
      beforeLabel: `${opts.fixableIssueCount} alerta(s) corrigível(is) (fechamento, duplicatas, ilhas, rasgos)`,
      afterLabel: 'Vetores fechados, duplicatas removidas e furos protegidos com folga segura',
      reason: 'Executa o motor matemático determinístico antes de gerar o G-Code.',
      selected: true,
      impactLevel: 'safe',
      payload: { runAutoFix: true },
    });
  }

  const caliperMm = opts.referenceContext.caliperThicknessMm;
  if (caliperMm && caliperMm > 0) {
    const clearance = Math.max(0.06, Math.min(0.35, audit.recommendedClearanceMm ?? 0.08));
    const targetSlot = Number((caliperMm + clearance).toFixed(2));
    if (
      Math.abs(caliperMm - opts.material.thicknessMm) >= 0.04 ||
      Boolean(audit.slotFitNote)
    ) {
      proposals.push({
        id: 'audit-prop-caliper',
        category: 'thickness_fit',
        title: 'Ajustar espessura e folga dos rasgos para madeira real',
        beforeLabel: `Material ${opts.material.thicknessMm.toFixed(2)} mm`,
        afterLabel: `Paquímetro ${caliperMm.toFixed(2)} mm · rasgos >= ${targetSlot.toFixed(2)} mm (+${clearance.toFixed(2)} mm)`,
        reason:
          audit.slotFitNote ||
          'Evita rasgos menores que a madeira real medida no paquímetro mantendo folga positiva.',
        selected: true,
        impactLevel: 'safe',
        payload: {
          caliperThicknessMm: caliperMm,
          extraClearanceMm: clearance,
        },
      });
    }
  }

  if (audit.layerReclassifications && audit.layerReclassifications.length > 0) {
    proposals.push({
      id: 'audit-prop-layers',
      category: 'layers',
      title: `Reclassificar camadas sugeridas (${audit.layerReclassifications.length} ajuste(s))`,
      beforeLabel: 'Atribuição atual de camadas corte/gravação',
      afterLabel: audit.layerReclassifications
        .slice(0, 2)
        .map((r) => `${r.panelLabel || (r.pieceIndex ? `P${r.pieceIndex}` : 'Peça')} → ${ROLE_LABELS[r.toRole]}`)
        .join(' · '),
      reason: audit.layerReclassifications[0]?.reason || 'Separação de linhas internas sugerida pela IA.',
      selected: true,
      impactLevel: 'review',
      payload: {
        layerReclassifications: audit.layerReclassifications,
      },
    });
  }

  if (
    audit.suggestedKerfMm ||
    audit.suggestedCutSpeedMmMin ||
    audit.suggestedCutPowerPct ||
    audit.suggestedCutPasses
  ) {
    const beforeParts: string[] = [];
    const afterParts: string[] = [];
    if (audit.suggestedKerfMm) {
      beforeParts.push(`Kerf ${opts.material.kerfMm.toFixed(2)} mm`);
      afterParts.push(`Kerf ${audit.suggestedKerfMm.toFixed(2)} mm`);
    }
    if (audit.suggestedCutSpeedMmMin) {
      beforeParts.push(`${opts.material.cutSpeedMmMin} mm/min`);
      afterParts.push(`${Math.round(audit.suggestedCutSpeedMmMin)} mm/min`);
    }
    if (audit.suggestedCutPowerPct) {
      beforeParts.push(`${opts.material.cutPowerPct}%`);
      afterParts.push(`${Math.round(audit.suggestedCutPowerPct)}%`);
    }
    if (audit.suggestedCutPasses) {
      beforeParts.push(`${opts.material.cutPasses} passe(s)`);
      afterParts.push(`${Math.round(audit.suggestedCutPasses)} passe(s)`);
    }

    proposals.push({
      id: 'audit-prop-cam',
      category: 'cam_params',
      title: 'Aplicar calibração de corte sugerida pela IA',
      beforeLabel: beforeParts.join(' · '),
      afterLabel: afterParts.join(' · '),
      reason: audit.cutOrderNotes || 'Ajusta kerf, velocidade, potência e passes para o material e máquina atuais.',
      selected: true,
      impactLevel: 'safe',
      payload: {
        kerfMm: audit.suggestedKerfMm,
        cutSpeedMmMin: audit.suggestedCutSpeedMmMin,
        cutPowerPct: audit.suggestedCutPowerPct,
        cutPasses: audit.suggestedCutPasses,
      },
    });
  }

  return proposals;
}
