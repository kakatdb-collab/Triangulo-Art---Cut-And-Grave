import { CadPanel, PanelTransform3D } from '../types/cad';

export type ReassemblyMode = 'auto' | 'box' | 'slotted' | 'stacked' | 'flat';

export interface ReassemblyReport {
  modeUsed: Exclude<ReassemblyMode, 'auto'>;
  detectedThicknessMm: number | null;
  matchedPairs: number;
  pieceCount: number;
  summary: string;
}

const COMMON_LASER_THICKNESSES = [2, 2.5, 3, 3.2, 4, 5, 6, 8, 9, 10, 12];

/**
 * Inspects orthogonal finger-joint notch steps and internal slot widths across imported panels
 * to estimate the material thickness (e.g., 3mm MDF, 4mm plywood, 6mm acrylic) originally used
 * when designing the external project.
 */
export function detectMaterialThicknessFromPanels(panels: CadPanel[]): number | null {
  const bins = new Map<number, number>(); // key = Math.round(mm * 10)

  const vote = (valMm: number, weight = 1) => {
    if (valMm < 1.5 || valMm > 12.5) return;
    const key = Math.round(valMm * 10);
    bins.set(key, (bins.get(key) ?? 0) + weight);
  };

  for (const panel of panels) {
    for (const path of panel.paths) {
      if (path.role !== 'cut' || path.points.length < 4) continue;

      // Internal rectangular slots are the strongest signal for material thickness!
      if (path.isHole) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const pt of path.points) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        const sw = maxX - minX;
        const sh = maxY - minY;
        const thin = Math.min(sw, sh);
        const long = Math.max(sw, sh);
        if (thin >= 1.5 && thin <= 12.5 && long >= thin * 1.8) {
          vote(thin, 5);
        }
      } else {
        // Outer perimeter finger-joint notch steps (orthogonal short segments adjacent to longer edges)
        const pts = path.points;
        for (let i = 0; i < pts.length - 1; i++) {
          const dx = Math.abs(pts[i + 1].x - pts[i].x);
          const dy = Math.abs(pts[i + 1].y - pts[i].y);
          const isAxisAligned = dx < 0.08 || dy < 0.08;
          if (!isAxisAligned) continue;
          const len = Math.max(dx, dy);
          if (len >= 1.8 && len <= 12.2) {
            vote(len, 1);
          }
        }
      }
    }
  }

  if (bins.size === 0) return null;

  // Favor standard laser sheet thicknesses slightly when votes are close
  let bestKey = -1;
  let bestScore = 0;
  for (const [key, count] of bins.entries()) {
    const mm = key / 10;
    const isStandard = COMMON_LASER_THICKNESSES.some((s) => Math.abs(s - mm) <= 0.15);
    const score = count * (isStandard ? 1.35 : 1);
    if (score > bestScore) {
      bestScore = score;
      bestKey = key;
    }
  }

  if (bestKey < 0 || bestScore < 4) return null;
  return Number((bestKey / 10).toFixed(1));
}

function isGenericLabel(label: string): boolean {
  return /peça\s*\d+|part\s*\d+|importado|projeto|svg|dxf|pdf|lbrn|xcs|obj|stl/i.test(label);
}

function dimsClose(a: number, b: number, tol: number): boolean {
  return Math.abs(a - b) <= tol;
}

function rotatePanel90Local(panel: CadPanel): CadPanel {
  const newW = panel.heightMm;
  const newH = panel.widthMm;
  return {
    ...panel,
    widthMm: newW,
    heightMm: newH,
    rotationDeg: 0,
    sheetTransform: undefined,
    paths: panel.paths.map((path) => ({
      ...path,
      points: path.points.map((pt) => ({
        x: Number((panel.heightMm - pt.y).toFixed(3)),
        y: Number(pt.x.toFixed(3)),
      })),
    })),
  };
}

function countPanelSlotsAndNotches(panel: CadPanel): number {
  let score = 0;
  for (const path of panel.paths) {
    if (path.role !== 'cut') continue;
    if (path.isHole) {
      score += 2;
    } else if (path.points.length >= 12) {
      // Finger joints & slotted contours have many orthogonal segments
      score += Math.min(8, Math.floor(path.points.length / 8));
    }
  }
  return score;
}

interface BoxMatchCandidate {
  baseIdx: number;
  lidIdx: number | null;
  frontBackIndices: Array<{ idx: number; rotate90: boolean }>;
  leftRightIndices: Array<{ idx: number; rotate90: boolean }>;
  W: number;
  D: number;
  H: number;
  score: number;
}

function findBestBoxAssembly(panels: CadPanel[], thicknessMm: number): BoxMatchCandidate | null {
  if (panels.length < 3) return null;
  const tol = Math.max(3.5, thicknessMm * 2.4);

  let best: BoxMatchCandidate | null = null;

  for (let b = 0; b < panels.length; b++) {
    const base = panels[b];
    const W = base.widthMm;
    const D = base.heightMm;
    const used = new Set<number>([b]);

    // Optional matching lid
    let lidIdx: number | null = null;
    for (let i = 0; i < panels.length; i++) {
      if (used.has(i)) continue;
      const p = panels[i];
      if (dimsClose(p.widthMm, W, tol) && dimsClose(p.heightMm, D, tol)) {
        lidIdx = i;
        used.add(i);
        break;
      }
    }

    // Collect candidate wall heights from remaining panels that share an edge with W or D
    const heightCandidates = new Set<number>();
    for (let i = 0; i < panels.length; i++) {
      if (used.has(i)) continue;
      const p = panels[i];
      if (dimsClose(p.widthMm, W, tol) || dimsClose(p.widthMm, D, tol)) {
        heightCandidates.add(Math.round(p.heightMm));
      }
      if (dimsClose(p.heightMm, W, tol) || dimsClose(p.heightMm, D, tol)) {
        heightCandidates.add(Math.round(p.widthMm));
      }
    }

    for (const H of heightCandidates) {
      if (H < 8) continue;
      const localUsed = new Set(used);
      const fb: Array<{ idx: number; rotate90: boolean }> = [];
      const lr: Array<{ idx: number; rotate90: boolean }> = [];

      // Match Front/Back walls (span = W, height = H)
      for (let i = 0; i < panels.length && fb.length < 2; i++) {
        if (localUsed.has(i)) continue;
        const p = panels[i];
        if (dimsClose(p.widthMm, W, tol) && dimsClose(p.heightMm, H, tol)) {
          fb.push({ idx: i, rotate90: false });
          localUsed.add(i);
        } else if (dimsClose(p.heightMm, W, tol) && dimsClose(p.widthMm, H, tol)) {
          fb.push({ idx: i, rotate90: true });
          localUsed.add(i);
        }
      }

      // Match Left/Right walls (span = D, height = H)
      for (let i = 0; i < panels.length && lr.length < 2; i++) {
        if (localUsed.has(i)) continue;
        const p = panels[i];
        if (dimsClose(p.widthMm, D, tol) && dimsClose(p.heightMm, H, tol)) {
          lr.push({ idx: i, rotate90: false });
          localUsed.add(i);
        } else if (dimsClose(p.heightMm, D, tol) && dimsClose(p.widthMm, H, tol)) {
          lr.push({ idx: i, rotate90: true });
          localUsed.add(i);
        }
      }

      const wallCount = fb.length + lr.length;
      if (wallCount < 2) continue;

      const score =
        wallCount * 25 +
        (fb.length === 2 ? 20 : 0) +
        (lr.length === 2 ? 20 : 0) +
        (lidIdx !== null ? 15 : 0) +
        Math.min(15, (W * D) / 4000);

      if (!best || score > best.score) {
        best = {
          baseIdx: b,
          lidIdx,
          frontBackIndices: fb,
          leftRightIndices: lr,
          W,
          D,
          H,
          score,
        };
      }
    }
  }

  return best;
}

function assembleAsBox(
  panels: CadPanel[],
  thicknessMm: number
): { panels: CadPanel[]; matchedPairs: number } {
  const t = Math.max(1, thicknessMm);
  const match = findBestBoxAssembly(panels, t);

  if (!match) {
    // Fallback structured box arrangement using largest piece as base and standing remaining panels around it
    const sorted = panels
      .map((p, i) => ({ p, i, area: p.widthMm * p.heightMm }))
      .sort((a, b) => b.area - a.area);
    const base = sorted[0].p;
    const W = base.widthMm;
    const D = base.heightMm;
    const out = panels.map((p) => ({ ...p }));
    out[sorted[0].i] = {
      ...out[sorted[0].i],
      transform3D: {
        position: [0, t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, -24, 0],
      },
    };
    const rest = sorted.slice(1);
    rest.forEach((item, k) => {
      const p = out[item.i];
      const side = k % 4;
      const y = p.heightMm / 2;
      if (side === 0) {
        out[item.i] = {
          ...p,
          transform3D: {
            position: [0, y, D / 2 - t / 2],
            rotation: [0, 0, 0],
            explodeVector: [0, 0, 28],
          },
        };
      } else if (side === 1) {
        out[item.i] = {
          ...p,
          transform3D: {
            position: [0, y, -(D / 2 - t / 2)],
            rotation: [0, Math.PI, 0],
            explodeVector: [0, 0, -28],
          },
        };
      } else if (side === 2) {
        out[item.i] = {
          ...p,
          transform3D: {
            position: [-(W / 2 - t / 2), y, 0],
            rotation: [0, -Math.PI / 2, 0],
            explodeVector: [-28, 0, 0],
          },
        };
      } else {
        out[item.i] = {
          ...p,
          transform3D: {
            position: [W / 2 - t / 2, y, 0],
            rotation: [0, Math.PI / 2, 0],
            explodeVector: [28, 0, 0],
          },
        };
      }
    });
    return { panels: out, matchedPairs: Math.min(2, Math.floor(rest.length / 2)) };
  }

  const { baseIdx, lidIdx, frontBackIndices, leftRightIndices, W, D, H } = match;
  const out = panels.map((p) => ({ ...p }));
  const assigned = new Set<number>([baseIdx]);

  // Base
  out[baseIdx] = {
    ...out[baseIdx],
    label: isGenericLabel(out[baseIdx].label) ? 'Base (Remontada)' : out[baseIdx].label,
    transform3D: {
      position: [0, t / 2, 0],
      rotation: [-Math.PI / 2, 0, 0],
      explodeVector: [0, -26, 0],
    },
  };

  // Lid
  if (lidIdx !== null) {
    assigned.add(lidIdx);
    out[lidIdx] = {
      ...out[lidIdx],
      label: isGenericLabel(out[lidIdx].label) ? 'Tampa (Remontada)' : out[lidIdx].label,
      transform3D: {
        position: [0, H - t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, 36, 0],
        lidAnimation: {
          kind: 'lift',
          openSlideVec: [0, Math.max(35, H * 0.45), 0],
        },
      },
    };
  }

  // Front & Back
  frontBackIndices.forEach((entry, k) => {
    assigned.add(entry.idx);
    const panel = entry.rotate90 ? rotatePanel90Local(out[entry.idx]) : out[entry.idx];
    const isFront = k === 0;
    out[entry.idx] = {
      ...panel,
      label: isGenericLabel(panel.label)
        ? isFront
          ? 'Frente (Remontada)'
          : 'Traseira (Remontada)'
        : panel.label,
      transform3D: {
        position: [0, panel.heightMm / 2, isFront ? D / 2 - t / 2 : -(D / 2 - t / 2)],
        rotation: [0, isFront ? 0 : Math.PI, 0],
        explodeVector: [0, 0, isFront ? 30 : -30],
      },
    };
  });

  // Left & Right
  leftRightIndices.forEach((entry, k) => {
    assigned.add(entry.idx);
    const panel = entry.rotate90 ? rotatePanel90Local(out[entry.idx]) : out[entry.idx];
    const isLeft = k === 0;
    out[entry.idx] = {
      ...panel,
      label: isGenericLabel(panel.label)
        ? isLeft
          ? 'Lateral Esq. (Remontada)'
          : 'Lateral Dir. (Remontada)'
        : panel.label,
      transform3D: {
        position: [isLeft ? -(W / 2 - t / 2) : W / 2 - t / 2, panel.heightMm / 2, 0],
        rotation: [0, isLeft ? -Math.PI / 2 : Math.PI / 2, 0],
        explodeVector: [isLeft ? -30 : 30, 0, 0],
      },
    };
  });

  // Remaining panels: internal dividers if height ≤ H + tol and width matches W or D, otherwise place beside box
  const tol = Math.max(4, t * 2.5);
  const dividersX: number[] = [];
  const dividersY: number[] = [];
  const extras: number[] = [];

  for (let i = 0; i < out.length; i++) {
    if (assigned.has(i)) continue;
    const p = out[i];
    if (dimsClose(p.widthMm, W - t * 2, tol) && p.heightMm <= H + tol) {
      dividersY.push(i);
    } else if (dimsClose(p.widthMm, D - t * 2, tol) && p.heightMm <= H + tol) {
      dividersX.push(i);
    } else if (dimsClose(p.heightMm, W - t * 2, tol) && p.widthMm <= H + tol) {
      out[i] = rotatePanel90Local(p);
      dividersY.push(i);
    } else if (dimsClose(p.heightMm, D - t * 2, tol) && p.widthMm <= H + tol) {
      out[i] = rotatePanel90Local(p);
      dividersX.push(i);
    } else {
      extras.push(i);
    }
  }

  dividersY.forEach((idx, k) => {
    const p = out[idx];
    const z = -D / 2 + ((k + 1) * D) / (dividersY.length + 1);
    out[idx] = {
      ...p,
      label: isGenericLabel(p.label) ? `Divisória Y #${k + 1}` : p.label,
      transform3D: {
        position: [0, p.heightMm / 2 + t * 0.5, Number(z.toFixed(2))],
        rotation: [0, 0, 0],
        explodeVector: [0, 24 + k * 8, 0],
      },
    };
  });

  dividersX.forEach((idx, k) => {
    const p = out[idx];
    const x = -W / 2 + ((k + 1) * W) / (dividersX.length + 1);
    out[idx] = {
      ...p,
      label: isGenericLabel(p.label) ? `Divisória X #${k + 1}` : p.label,
      transform3D: {
        position: [Number(x.toFixed(2)), p.heightMm / 2 + t * 0.5, 0],
        rotation: [0, Math.PI / 2, 0],
        explodeVector: [0, 28 + k * 8, 0],
      },
    };
  });

  let extraOffsetX = W / 2 + 24;
  extras.forEach((idx) => {
    const p = out[idx];
    out[idx] = {
      ...p,
      transform3D: {
        position: [Number((extraOffsetX + p.widthMm / 2).toFixed(2)), t / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [18, 8, 0],
      },
    };
    extraOffsetX += p.widthMm + 14;
  });

  const matchedPairs =
    (frontBackIndices.length === 2 ? 1 : 0) +
    (leftRightIndices.length === 2 ? 1 : 0) +
    (lidIdx !== null ? 1 : 0);

  return { panels: out, matchedPairs };
}

function assembleAsSlotted(panels: CadPanel[], thicknessMm: number): CadPanel[] {
  const n = panels.length;
  const t = Math.max(1, thicknessMm);
  return panels.map((p, idx) => {
    // If there is a wide flat base plate (much wider & shorter than others or first piece with holes)
    const angle = n <= 2 ? idx * (Math.PI / 2) : (idx / n) * Math.PI;
    const explodeRadius = 24;
    return {
      ...p,
      transform3D: {
        position: [0, Number(Math.max(t / 2, p.heightMm / 2).toFixed(2)), 0],
        rotation: [0, Number(angle.toFixed(4)), 0],
        explodeVector: [
          Number((Math.cos(angle) * explodeRadius).toFixed(2)),
          Number((idx * 6).toFixed(2)),
          Number((Math.sin(angle) * explodeRadius).toFixed(2)),
        ],
      },
    };
  });
}

function assembleAsStacked(panels: CadPanel[], thicknessMm: number): CadPanel[] {
  const t = Math.max(1, thicknessMm);
  const order = panels
    .map((p, idx) => ({ idx, area: p.widthMm * p.heightMm }))
    .sort((a, b) => b.area - a.area);

  const out = panels.map((p) => ({ ...p }));
  order.forEach(({ idx }, stackPos) => {
    const p = out[idx];
    out[idx] = {
      ...p,
      transform3D: {
        position: [0, Number((t / 2 + stackPos * t).toFixed(2)), 0],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [0, Number((stackPos * Math.max(12, t * 4)).toFixed(2)), 0],
      },
    };
  });
  return out;
}

function assembleAsFlat(panels: CadPanel[], thicknessMm: number): CadPanel[] {
  const t = Math.max(1, thicknessMm);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of panels) {
    if (p.nestedX < minX) minX = p.nestedX;
    if (p.nestedY < minY) minY = p.nestedY;
    if (p.nestedX + p.widthMm > maxX) maxX = p.nestedX + p.widthMm;
    if (p.nestedY + p.heightMm > maxY) maxY = p.nestedY + p.heightMm;
  }
  const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
  const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 0;

  return panels.map((p) => {
    const px = p.nestedX + p.widthMm / 2 - cx;
    const pz = p.nestedY + p.heightMm / 2 - cy;
    return {
      ...p,
      transform3D: {
        position: [Number(px.toFixed(2)), Number((t / 2).toFixed(2)), Number(pz.toFixed(2))],
        rotation: [-Math.PI / 2, 0, 0],
        explodeVector: [Number((px * 0.18).toFixed(2)), 8, Number((pz * 0.18).toFixed(2))],
      },
    };
  });
}

/**
 * Automatically analyzes imported external project panels and computes 3D assembly transforms
 * ('box', 'slotted', 'stacked', 'flat', or 'auto' smart detection).
 */
export function autoReassemblePanels3D(
  panels: CadPanel[],
  thicknessMm: number,
  mode: ReassemblyMode = 'auto'
): { panels: CadPanel[]; report: ReassemblyReport } {
  const detectedThicknessMm = detectMaterialThicknessFromPanels(panels);
  const t = Math.max(1, thicknessMm || detectedThicknessMm || 3);

  if (panels.length <= 1) {
    const flat = assembleAsFlat(panels, t);
    return {
      panels: flat,
      report: {
        modeUsed: 'flat',
        detectedThicknessMm,
        matchedPairs: 0,
        pieceCount: panels.length,
        summary: `Peça única posicionada na mesa 3D (${t} mm).`,
      },
    };
  }

  let resolvedMode: Exclude<ReassemblyMode, 'auto'> = mode === 'auto' ? 'flat' : mode;

  if (mode === 'auto') {
    const boxCandidate = findBestBoxAssembly(panels, t);
    const totalNotchScore = panels.reduce((acc, p) => acc + countPanelSlotsAndNotches(p), 0);

    // Check concentric/layered relief profile (all pieces similar aspect ratio, monotonically stepping sizes)
    const areas = panels.map((p) => p.widthMm * p.heightMm).sort((a, b) => b - a);
    const aspectRatios = panels.map((p) => p.widthMm / Math.max(1, p.heightMm));
    const maxAr = Math.max(...aspectRatios);
    const minAr = Math.min(...aspectRatios);
    const looksLayered =
      panels.length >= 3 &&
      maxAr / Math.max(0.1, minAr) < 1.35 &&
      areas[0] > areas[areas.length - 1] * 1.15 &&
      (!boxCandidate || boxCandidate.score < 70);

    if (boxCandidate && boxCandidate.score >= 70) {
      resolvedMode = 'box';
    } else if (looksLayered) {
      resolvedMode = 'stacked';
    } else if (panels.length >= 2 && panels.length <= 8 && totalNotchScore >= panels.length * 2) {
      resolvedMode = 'slotted';
    } else {
      resolvedMode = 'flat';
    }
  }

  if (resolvedMode === 'box') {
    const { panels: assembled, matchedPairs } = assembleAsBox(panels, t);
    return {
      panels: assembled,
      report: {
        modeUsed: 'box',
        detectedThicknessMm,
        matchedPairs,
        pieceCount: assembled.length,
        summary: `Remontagem 3D (Caixa/Estrutura): ${assembled.length} peças alinhadas (${matchedPairs} pares estruturais)${
          detectedThicknessMm ? ` · Encaixes ~${detectedThicknessMm} mm` : ''
        }.`,
      },
    };
  }

  if (resolvedMode === 'slotted') {
    const assembled = assembleAsSlotted(panels, t);
    return {
      panels: assembled,
      report: {
        modeUsed: 'slotted',
        detectedThicknessMm,
        matchedPairs: Math.floor(assembled.length / 2),
        pieceCount: assembled.length,
        summary: `Remontagem 3D (Encaixe Cruzado): ${assembled.length} peças posicionadas na vertical.`,
      },
    };
  }

  if (resolvedMode === 'stacked') {
    const assembled = assembleAsStacked(panels, t);
    return {
      panels: assembled,
      report: {
        modeUsed: 'stacked',
        detectedThicknessMm,
        matchedPairs: 0,
        pieceCount: assembled.length,
        summary: `Remontagem 3D (Camadas Empilhadas): ${assembled.length} camadas em relevo (${t} mm cada).`,
      },
    };
  }

  const flat = assembleAsFlat(panels, t);
  return {
    panels: flat,
    report: {
      modeUsed: 'flat',
      detectedThicknessMm,
      matchedPairs: 0,
      pieceCount: flat.length,
      summary: `Layout 3D Planificado: ${flat.length} peças dispostas na mesa.`,
    },
  };
}

// ============================================================================
// MANUAL 3D REASSEMBLY HELPERS (Used in Viewport3D interactive controls)
// ============================================================================

export function ensurePanelTransform3D(panel: CadPanel, thicknessMm: number): PanelTransform3D {
  return (
    panel.transform3D ?? {
      position: [0, Math.max(1.5, thicknessMm / 2), 0],
      rotation: [-Math.PI / 2, 0, 0],
      explodeVector: [0, 0, 0],
    }
  );
}

export function applyPanel3DNudge(
  panel: CadPanel,
  dx: number,
  dy: number,
  dz: number,
  thicknessMm: number
): PanelTransform3D {
  const cur = ensurePanelTransform3D(panel, thicknessMm);
  return {
    ...cur,
    position: [
      Number((cur.position[0] + dx).toFixed(2)),
      Number((cur.position[1] + dy).toFixed(2)),
      Number((cur.position[2] + dz).toFixed(2)),
    ],
  };
}

export function applyPanel3DRotateStep(
  panel: CadPanel,
  axis: 'x' | 'y' | 'z',
  deltaDeg: number,
  thicknessMm: number
): PanelTransform3D {
  const cur = ensurePanelTransform3D(panel, thicknessMm);
  const deltaRad = (deltaDeg * Math.PI) / 180;
  const rot: [number, number, number] = [...cur.rotation];
  if (axis === 'x') rot[0] = Number((rot[0] + deltaRad).toFixed(4));
  if (axis === 'y') rot[1] = Number((rot[1] + deltaRad).toFixed(4));
  if (axis === 'z') rot[2] = Number((rot[2] + deltaRad).toFixed(4));
  return { ...cur, rotation: rot };
}

export function snapPanelToFloor3D(panel: CadPanel, thicknessMm: number): PanelTransform3D {
  const cur = ensurePanelTransform3D(panel, thicknessMm);
  const [rx, ry, rz] = cur.rotation;
  // Compute vertical projection of panel local extents (width, height, thickness) under Euler XYZ
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  // Row 1 (Y component) of rotation matrix R = Rx * Ry * Rz
  const m10 = cx * sz + sx * sy * cz;
  const m11 = cx * cz - sx * sy * sz;
  const m12 = -sx * cy;

  const halfY =
    0.5 *
    (Math.abs(m10) * panel.widthMm +
      Math.abs(m11) * panel.heightMm +
      Math.abs(m12) * Math.max(1, thicknessMm));

  return {
    ...cur,
    position: [cur.position[0], Number(halfY.toFixed(2)), cur.position[2]],
  };
}

export function standPanelUpright3D(panel: CadPanel, thicknessMm: number): PanelTransform3D {
  const cur = ensurePanelTransform3D(panel, thicknessMm);
  return {
    ...cur,
    rotation: [0, cur.rotation[1], 0],
    position: [cur.position[0], Number((panel.heightMm / 2).toFixed(2)), cur.position[2]],
  };
}

export function layPanelFlat3D(panel: CadPanel, thicknessMm: number): PanelTransform3D {
  const cur = ensurePanelTransform3D(panel, thicknessMm);
  return {
    ...cur,
    rotation: [-Math.PI / 2, 0, cur.rotation[2]],
    position: [cur.position[0], Number((Math.max(1, thicknessMm) / 2).toFixed(2)), cur.position[2]],
  };
}
