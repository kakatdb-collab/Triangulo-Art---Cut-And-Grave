import polygonClipping, { MultiPolygon, Polygon, Ring } from 'polygon-clipping';
import {
  CadPanel,
  LayerRole,
  PanelSheetTransform2D,
  Point2D,
  SheetConfig,
  VectorPath,
} from '../types/cad';

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function orthonormalize2x2(m: [number, number, number, number]): [number, number, number, number] {
  const [a, b, c, d] = m;
  const detSign = a * d - b * c < 0 ? -1 : 1;
  const len0 = Math.hypot(a, c);
  if (len0 < 1e-8) return [1, 0, 0, detSign];
  const na = a / len0;
  const nc = c / len0;
  const nb = -nc * detSign;
  const nd = na * detSign;
  return [na, nb, nc, nd];
}

export function getPanelSheetTransform(panel: CadPanel): PanelSheetTransform2D {
  if (panel.sheetTransform) {
    return panel.sheetTransform;
  }
  const cx = panel.widthMm / 2;
  const cy = panel.heightMm / 2;
  const rotDeg = panel.rotationDeg ?? 0;
  if (Math.abs(rotDeg % 360) > 0.05) {
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const m: [number, number, number, number] = orthonormalize2x2([cos, -sin, sin, cos]);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of panel.paths) {
      for (const pt of p.points) {
        const dx = pt.x - cx;
        const dy = pt.y - cy;
        const u = m[0] * dx + m[2] * dy;
        const v = m[1] * dx + m[3] * dy;
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    const origW = Number.isFinite(minU) ? Math.max(0.5, round3(maxU - minU)) : panel.widthMm;
    const origH = Number.isFinite(minV) ? Math.max(0.5, round3(maxV - minV)) : panel.heightMm;
    return { m, centerX: cx, centerY: cy, origW, origH };
  }
  return {
    m: [1, 0, 0, 1],
    centerX: cx,
    centerY: cy,
    origW: panel.widthMm,
    origH: panel.heightMm,
  };
}

export function toCanonicalPoint(pt: Point2D, st: PanelSheetTransform2D): Point2D {
  const [a, b, c, d] = st.m;
  const dx = pt.x - st.centerX;
  const dy = pt.y - st.centerY;
  return {
    x: a * dx + c * dy,
    y: b * dx + d * dy,
  };
}

export function fromCanonicalPoint(pt: Point2D, st: PanelSheetTransform2D): Point2D {
  const [a, b, c, d] = st.m;
  return {
    x: round3(a * pt.x + b * pt.y + st.centerX),
    y: round3(c * pt.x + d * pt.y + st.centerY),
  };
}

function layerIdForRole(role: LayerRole): string {
  if (role === 'cut') return 'layer-cut';
  if (role === 'engrave') return 'layer-engrave';
  return 'layer-score';
}

function clonePanelPaths(paths: VectorPath[]): VectorPath[] {
  return paths.map((p) => ({
    ...p,
    points: p.points.map((pt) => ({ x: pt.x, y: pt.y })),
  }));
}

export function normalizePanelOrigin(panel: CadPanel): CadPanel {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of panel.paths) {
    for (const pt of p.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  if (!Number.isFinite(minX)) return panel;
  const w = Math.max(0.5, round3(maxX - minX));
  const h = Math.max(0.5, round3(maxY - minY));
  const nextSheetTransform = panel.sheetTransform
    ? {
        ...panel.sheetTransform,
        centerX: round3(panel.sheetTransform.centerX - minX),
        centerY: round3(panel.sheetTransform.centerY - minY),
      }
    : undefined;
  return {
    ...panel,
    nestedX: round3(panel.nestedX + minX),
    nestedY: round3(panel.nestedY + minY),
    widthMm: w,
    heightMm: h,
    sheetTransform: nextSheetTransform,
    paths: panel.paths.map((p) => ({
      ...p,
      points: p.points.map((pt) => ({
        x: round3(pt.x - minX),
        y: round3(pt.y - minY),
      })),
    })),
  };
}

/** Mirror horizontally (left <-> right) in local panel space */
export function mirrorPanelHorizontal(panel: CadPanel): CadPanel {
  const w = panel.widthMm;
  const st = getPanelSheetTransform(panel);
  const [a, b, c, d] = st.m;
  return {
    ...panel,
    sheetTransform: {
      ...st,
      m: orthonormalize2x2([-a, -b, c, d]),
      centerX: round3(w - st.centerX),
      centerY: st.centerY,
    },
    paths: panel.paths.map((p) => ({
      ...p,
      points: p.points.map((pt) => ({ x: round3(w - pt.x), y: pt.y })),
    })),
  };
}

/** Mirror vertically (top <-> bottom) in local panel space */
export function mirrorPanelVertical(panel: CadPanel): CadPanel {
  const h = panel.heightMm;
  const st = getPanelSheetTransform(panel);
  const [a, b, c, d] = st.m;
  return {
    ...panel,
    sheetTransform: {
      ...st,
      m: orthonormalize2x2([a, b, -c, -d]),
      centerX: st.centerX,
      centerY: round3(h - st.centerY),
    },
    paths: panel.paths.map((p) => ({
      ...p,
      points: p.points.map((pt) => ({ x: pt.x, y: round3(h - pt.y) })),
    })),
  };
}

/** Rotate panel by deltaDeg around its visual center, preserving center position */
export function rotatePanelByDegrees(panel: CadPanel, deltaDeg: number): CadPanel {
  if (!Number.isFinite(deltaDeg) || Math.abs(deltaDeg) < 0.001) return panel;
  const st = getPanelSheetTransform(panel);
  const [a, b, c, d] = st.m;
  const rad = (deltaDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = panel.widthMm / 2;
  const cy = panel.heightMm / 2;
  const worldCx = panel.nestedX + cx;
  const worldCy = panel.nestedY + cy;

  const rotatedPaths = panel.paths.map((p) => ({
    ...p,
    points: p.points.map((pt) => {
      const dx = pt.x - cx;
      const dy = pt.y - cy;
      return {
        x: dx * cos - dy * sin,
        y: dx * sin + dy * cos,
      };
    }),
  }));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of rotatedPaths) {
    for (const pt of p.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  if (!Number.isFinite(minX)) return panel;

  const nextW = Math.max(0.5, round3(maxX - minX));
  const nextH = Math.max(0.5, round3(maxY - minY));
  const prevRot = panel.rotationDeg ?? 0;

  const nextM = orthonormalize2x2([
    cos * a - sin * c,
    cos * b - sin * d,
    sin * a + cos * c,
    sin * b + cos * d,
  ]);
  const cdx = st.centerX - cx;
  const cdy = st.centerY - cy;
  const nextCenterX = round3(cdx * cos - cdy * sin - minX);
  const nextCenterY = round3(cdx * sin + cdy * cos - minY);

  return {
    ...panel,
    widthMm: nextW,
    heightMm: nextH,
    nestedX: round3(worldCx - nextW / 2),
    nestedY: round3(worldCy - nextH / 2),
    rotationDeg: round3(((prevRot + deltaDeg) % 360 + 360) % 360),
    sheetTransform: {
      m: nextM,
      centerX: nextCenterX,
      centerY: nextCenterY,
      origW: st.origW,
      origH: st.origH,
    },
    paths: rotatedPaths.map((p) => ({
      ...p,
      points: p.points.map((pt) => ({
        x: round3(pt.x - minX),
        y: round3(pt.y - minY),
      })),
    })),
  };
}

/** Round sharp corners of closed polygonal paths by a given corner radius (mm) */
export function applyCornerRadiusToPanel(panel: CadPanel, radiusMm: number): CadPanel {
  const r = Math.max(0, radiusMm);
  if (r <= 0.05) {
    return { ...panel, cornerRadiusMm: 0 };
  }

  const nextPaths = panel.paths.map((path) => {
    if (!path.closed || path.points.length < 3) return path;
    // Strip closing duplicate point if present
    const raw = path.points.slice();
    if (
      raw.length > 2 &&
      Math.hypot(raw[0].x - raw[raw.length - 1].x, raw[0].y - raw[raw.length - 1].y) < 0.02
    ) {
      raw.pop();
    }
    const n = raw.length;
    if (n < 3) return path;

    const out: Point2D[] = [];
    for (let i = 0; i < n; i++) {
      const prev = raw[(i - 1 + n) % n];
      const curr = raw[i];
      const next = raw[(i + 1) % n];
      const v1x = prev.x - curr.x;
      const v1y = prev.y - curr.y;
      const v2x = next.x - curr.x;
      const v2y = next.y - curr.y;
      const len1 = Math.hypot(v1x, v1y);
      const len2 = Math.hypot(v2x, v2y);

      if (len1 < 0.2 || len2 < 0.2) {
        out.push(curr);
        continue;
      }

      const u1x = v1x / len1;
      const u1y = v1y / len1;
      const u2x = v2x / len2;
      const u2y = v2y / len2;
      const dot = Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y));
      const angle = Math.acos(dot);

      // Skip nearly straight segments (> 165 deg)
      if (angle > (165 * Math.PI) / 180 || angle < (10 * Math.PI) / 180) {
        out.push(curr);
        continue;
      }

      const halfTan = Math.tan(angle / 2);
      const maxTrim = Math.min(len1 * 0.45, len2 * 0.45);
      const trim = Math.min(r / Math.max(0.05, halfTan), maxTrim);
      const actualR = trim * halfTan;

      const pStart = { x: curr.x + u1x * trim, y: curr.y + u1y * trim };
      const pEnd = { x: curr.x + u2x * trim, y: curr.y + u2y * trim };

      // Quadratic Bezier fillet approximation (smooth and reliable at any corner orientation)
      const steps = Math.max(4, Math.min(10, Math.ceil(actualR * 1.6)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const inv = 1 - t;
        out.push({
          x: round3(inv * inv * pStart.x + 2 * inv * t * curr.x + t * t * pEnd.x),
          y: round3(inv * inv * pStart.y + 2 * inv * t * curr.y + t * t * pEnd.y),
        });
      }
    }

    if (out.length >= 3) {
      out.push({ ...out[0] });
    }
    return { ...path, points: out };
  });

  return {
    ...panel,
    cornerRadiusMm: round3(r),
    paths: nextPaths,
  };
}

export type AlignMode =
  | 'left'
  | 'center-h'
  | 'right'
  | 'top'
  | 'middle-v'
  | 'bottom'
  | 'center-sheet';

export function alignPanels(
  allPanels: CadPanel[],
  selectedIds: string[],
  mode: AlignMode,
  sheetConfig: SheetConfig
): CadPanel[] {
  const idSet = new Set(selectedIds);
  const targets = allPanels.filter((p) => idSet.has(p.id) && !p.locked);
  if (targets.length === 0) return allPanels;

  // Reference bounding box: if 1 object selected (or center-sheet), align against sheet; else align against selection bounds
  let minX = 0;
  let minY = 0;
  let maxX = sheetConfig.widthMm;
  let maxY = sheetConfig.heightMm;

  if (targets.length >= 2 && mode !== 'center-sheet') {
    minX = Math.min(...targets.map((p) => p.nestedX));
    minY = Math.min(...targets.map((p) => p.nestedY));
    maxX = Math.max(...targets.map((p) => p.nestedX + p.widthMm));
    maxY = Math.max(...targets.map((p) => p.nestedY + p.heightMm));
  }

  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  return allPanels.map((p) => {
    if (!idSet.has(p.id) || p.locked) return p;
    let nx = p.nestedX;
    let ny = p.nestedY;
    if (mode === 'left') nx = minX;
    else if (mode === 'center-h') nx = midX - p.widthMm / 2;
    else if (mode === 'right') nx = maxX - p.widthMm;
    else if (mode === 'top') ny = minY;
    else if (mode === 'middle-v') ny = midY - p.heightMm / 2;
    else if (mode === 'bottom') ny = maxY - p.heightMm;
    else if (mode === 'center-sheet') {
      nx = (sheetConfig.widthMm - p.widthMm) / 2;
      ny = (sheetConfig.heightMm - p.heightMm) / 2;
    }
    return { ...p, nestedX: round3(nx), nestedY: round3(ny) };
  });
}

export function distributePanels(
  allPanels: CadPanel[],
  selectedIds: string[],
  axis: 'horizontal' | 'vertical'
): CadPanel[] {
  const idSet = new Set(selectedIds);
  const targets = allPanels.filter((p) => idSet.has(p.id) && !p.locked);
  if (targets.length < 3) return allPanels;

  const sorted = [...targets].sort((a, b) =>
    axis === 'horizontal' ? a.nestedX - b.nestedX : a.nestedY - b.nestedY
  );

  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const totalSpan =
    axis === 'horizontal'
      ? last.nestedX + last.widthMm - first.nestedX
      : last.nestedY + last.heightMm - first.nestedY;
  const totalObjSize = sorted.reduce(
    (sum, p) => sum + (axis === 'horizontal' ? p.widthMm : p.heightMm),
    0
  );
  const gap = (totalSpan - totalObjSize) / (sorted.length - 1);

  const newPos = new Map<string, number>();
  let cursor = axis === 'horizontal' ? first.nestedX : first.nestedY;
  for (const p of sorted) {
    newPos.set(p.id, round3(cursor));
    cursor += (axis === 'horizontal' ? p.widthMm : p.heightMm) + gap;
  }

  return allPanels.map((p) => {
    const val = newPos.get(p.id);
    if (val === undefined) return p;
    return axis === 'horizontal' ? { ...p, nestedX: val } : { ...p, nestedY: val };
  });
}

/** Z-Order reordering within the panels array */
export type ZOrderAction = 'front' | 'forward' | 'backward' | 'back';

export function reorderPanelsZ(
  allPanels: CadPanel[],
  selectedIds: string[],
  action: ZOrderAction
): CadPanel[] {
  if (selectedIds.length === 0) return allPanels;
  const idSet = new Set(selectedIds);
  const list = [...allPanels];

  if (action === 'front') {
    const rest = list.filter((p) => !idSet.has(p.id));
    const sel = list.filter((p) => idSet.has(p.id));
    return [...rest, ...sel];
  }
  if (action === 'back') {
    const rest = list.filter((p) => !idSet.has(p.id));
    const sel = list.filter((p) => idSet.has(p.id));
    return [...sel, ...rest];
  }
  if (action === 'forward') {
    for (let i = list.length - 2; i >= 0; i--) {
      if (idSet.has(list[i].id) && !idSet.has(list[i + 1].id)) {
        const tmp = list[i];
        list[i] = list[i + 1];
        list[i + 1] = tmp;
      }
    }
    return list;
  }
  // backward
  for (let i = 1; i < list.length; i++) {
    if (idSet.has(list[i].id) && !idSet.has(list[i - 1].id)) {
      const tmp = list[i];
      list[i] = list[i - 1];
      list[i - 1] = tmp;
    }
  }
  return list;
}

/** Grid Array (Matriz de Grade) */
export function createGridArray(
  sourcePanels: CadPanel[],
  rows: number,
  cols: number,
  gapXMm: number,
  gapYMm: number
): CadPanel[] {
  const safeRows = Math.max(1, Math.min(20, Math.round(rows)));
  const safeCols = Math.max(1, Math.min(20, Math.round(cols)));
  if (sourcePanels.length === 0 || (safeRows === 1 && safeCols === 1)) return [];

  const minX = Math.min(...sourcePanels.map((p) => p.nestedX));
  const minY = Math.min(...sourcePanels.map((p) => p.nestedY));
  const maxX = Math.max(...sourcePanels.map((p) => p.nestedX + p.widthMm));
  const maxY = Math.max(...sourcePanels.map((p) => p.nestedY + p.heightMm));
  const stepX = maxX - minX + gapXMm;
  const stepY = maxY - minY + gapYMm;

  const created: CadPanel[] = [];
  const ts = Date.now();
  let idx = 1;

  for (let r = 0; r < safeRows; r++) {
    for (let c = 0; c < safeCols; c++) {
      if (r === 0 && c === 0) continue; // Keep original at (0,0)
      for (const src of sourcePanels) {
        const id = `arr-g-${ts}-${idx++}`;
        created.push({
          ...src,
          id,
          label: `${src.label} [${r + 1},${c + 1}]`,
          nestedX: round3(src.nestedX + c * stepX),
          nestedY: round3(src.nestedY + r * stepY),
          transform3D: undefined,
          paths: clonePanelPaths(src.paths).map((pt, pi) => ({
            ...pt,
            id: `${id}-p-${pi}`,
          })),
        });
      }
    }
  }
  return created;
}

/** Circular Array (Matriz Circular) */
export function createCircularArray(
  sourcePanels: CadPanel[],
  count: number,
  radiusMm: number,
  totalAngleDeg = 360,
  rotateCopies = true
): CadPanel[] {
  const safeCount = Math.max(2, Math.min(48, Math.round(count)));
  if (sourcePanels.length === 0) return [];

  const minX = Math.min(...sourcePanels.map((p) => p.nestedX));
  const minY = Math.min(...sourcePanels.map((p) => p.nestedY));
  const maxX = Math.max(...sourcePanels.map((p) => p.nestedX + p.widthMm));
  const maxY = Math.max(...sourcePanels.map((p) => p.nestedY + p.heightMm));
  const groupCx = (minX + maxX) / 2;
  const groupCy = (minY + maxY) / 2;
  const orbitCx = groupCx;
  const orbitCy = groupCy + radiusMm;

  const stepDeg = totalAngleDeg >= 359.9 ? 360 / safeCount : totalAngleDeg / (safeCount - 1);
  const created: CadPanel[] = [];
  const ts = Date.now();
  let idx = 1;

  for (let i = 1; i < safeCount; i++) {
    const angleDeg = i * stepDeg;
    const rad = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    for (const src of sourcePanels) {
      const id = `arr-c-${ts}-${idx++}`;
      const srcCx = src.nestedX + src.widthMm / 2;
      const srcCy = src.nestedY + src.heightMm / 2;
      const dx = srcCx - orbitCx;
      const dy = srcCy - orbitCy;
      const newCx = orbitCx + dx * cos - dy * sin;
      const newCy = orbitCy + dx * sin + dy * cos;

      let copy: CadPanel = {
        ...src,
        id,
        label: `${src.label} (${Math.round(angleDeg)}°)`,
        nestedX: round3(newCx - src.widthMm / 2),
        nestedY: round3(newCy - src.heightMm / 2),
        transform3D: undefined,
        paths: clonePanelPaths(src.paths).map((pt, pi) => ({
          ...pt,
          id: `${id}-p-${pi}`,
        })),
      };

      if (rotateCopies) {
        copy = rotatePanelByDegrees(copy, angleDeg);
      }
      created.push(copy);
    }
  }
  return created;
}

/** Polygon signed area in screen coordinates (y-down) */
function signedArea(pts: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/** Outward (+deltaMm) or inward (-deltaMm) offset of a closed polygon */
function offsetPolygon(rawPoints: Point2D[], deltaMm: number): Point2D[] {
  const pts = rawPoints.slice();
  if (
    pts.length > 2 &&
    Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.01
  ) {
    pts.pop();
  }
  if (pts.length < 3) return rawPoints;

  // Ensure consistent CCW winding (area < 0 in y-down means CCW; area > 0 means CW)
  const area = signedArea(pts);
  const ordered = area >= 0 ? pts : [...pts].reverse();
  const n = ordered.length;
  const result: Point2D[] = [];

  for (let i = 0; i < n; i++) {
    const prev = ordered[(i - 1 + n) % n];
    const curr = ordered[i];
    const next = ordered[(i + 1) % n];

    const e1x = curr.x - prev.x;
    const e1y = curr.y - prev.y;
    const e2x = next.x - curr.x;
    const e2y = next.y - curr.y;
    const l1 = Math.hypot(e1x, e1y) || 1;
    const l2 = Math.hypot(e2x, e2y) || 1;

    // Outward normal for CW (positive signed area in y-down): (dy, -dx)
    const n1x = e1y / l1;
    const n1y = -e1x / l1;
    const n2x = e2y / l2;
    const n2y = -e2x / l2;

    let bx = n1x + n2x;
    let by = n1y + n2y;
    const bl = Math.hypot(bx, by);
    if (bl < 1e-4) {
      result.push({ x: round3(curr.x + n1x * deltaMm), y: round3(curr.y + n1y * deltaMm) });
    } else {
      bx /= bl;
      by /= bl;
      const cosHalf = Math.max(0.28, bx * n1x + by * n1y); // miter clamp ~3.5x
      const dist = deltaMm / cosHalf;
      result.push({ x: round3(curr.x + bx * dist), y: round3(curr.y + by * dist) });
    }
  }
  if (result.length >= 3) {
    result.push({ ...result[0] });
  }
  return result;
}

/** Creates an offset/outline CadPanel around a panel (great for stickers, frames, borders) */
export function createOffsetOutlinePanel(
  panel: CadPanel,
  offsetMm: number,
  role: LayerRole = 'cut'
): CadPanel | null {
  const closedPaths = panel.paths.filter((p) => p.closed && !p.isHole && p.points.length >= 3);
  const basePaths = closedPaths.length > 0 ? closedPaths : panel.paths.filter((p) => p.points.length >= 3);
  if (basePaths.length === 0) return null;

  const id = `offset-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const newPaths: VectorPath[] = [];

  for (let i = 0; i < basePaths.length; i++) {
    const offsetPts = offsetPolygon(basePaths[i].points, offsetMm);
    if (offsetPts.length >= 4) {
      newPaths.push({
        id: `${id}-p-${i}`,
        layerId: layerIdForRole(role),
        role,
        closed: true,
        points: offsetPts,
        source: 'shape',
      });
    }
  }

  if (newPaths.length === 0) return null;

  const rawPanel: CadPanel = {
    id,
    label: `Contorno (${offsetMm >= 0 ? '+' : ''}${offsetMm}mm) ${panel.label}`,
    widthMm: panel.widthMm,
    heightMm: panel.heightMm,
    nestedX: panel.nestedX,
    nestedY: panel.nestedY,
    sheetIndex: panel.sheetIndex ?? 0,
    paths: newPaths,
  };
  return normalizePanelOrigin(rawPanel);
}

/** Ramer-Douglas-Peucker polyline simplification */
function perpDist(pt: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(pt.x - a.x, pt.y - a.y);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

function rdp(points: Point2D[], epsilon: number): Point2D[] {
  if (points.length <= 2) return points;
  let maxD = 0;
  let maxI = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDist(points[i], first, last);
    if (d > maxD) {
      maxD = d;
      maxI = i;
    }
  }
  if (maxD > epsilon) {
    const left = rdp(points.slice(0, maxI + 1), epsilon);
    const right = rdp(points.slice(maxI), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

export function simplifyPanelPaths(
  panel: CadPanel,
  toleranceMm: number
): { panel: CadPanel; beforeNodes: number; afterNodes: number } {
  let beforeNodes = 0;
  let afterNodes = 0;
  const tol = Math.max(0.05, toleranceMm);

  const nextPaths = panel.paths.map((p) => {
    beforeNodes += p.points.length;
    if (p.points.length <= 4) {
      afterNodes += p.points.length;
      return p;
    }
    if (p.closed) {
      const open = p.points.slice(0, -1);
      const mid = Math.floor(open.length / 2);
      const firstHalf = rdp(open.slice(0, mid + 1), tol);
      const secondHalf = rdp([...open.slice(mid), open[0]], tol);
      const merged = [...firstHalf.slice(0, -1), ...secondHalf];
      const safe = merged.length >= 4 ? merged : p.points;
      afterNodes += safe.length;
      return { ...p, points: safe };
    }
    const simplified = rdp(p.points, tol);
    afterNodes += simplified.length;
    return { ...p, points: simplified };
  });

  return {
    panel: { ...panel, paths: nextPaths },
    beforeNodes,
    afterNodes,
  };
}

/** 2D Boolean Operations using exact polygon-clipping */
export type BooleanOpType = 'union' | 'subtract' | 'intersect' | 'xor' | 'merge';

function panelToWorldMultiPolygon(panel: CadPanel): MultiPolygon {
  const outers: Ring[] = [];
  const holes: Ring[] = [];

  for (const path of panel.paths) {
    if (!path.closed || path.points.length < 3) continue;
    const ring: Ring = path.points.map((pt) => [
      round3(panel.nestedX + pt.x),
      round3(panel.nestedY + pt.y),
    ]);
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 0.005) {
      ring.push([first[0], first[1]]);
    }
    if (ring.length < 4) continue;
    if (path.isHole) holes.push(ring);
    else outers.push(ring);
  }

  if (outers.length === 0) return [];
  const polys: Polygon[] = outers.map((outer, idx) =>
    idx === 0 && holes.length > 0 ? [outer, ...holes] : [outer]
  );
  return polys;
}

export function applyBooleanOperation(
  selectedPanels: CadPanel[],
  op: BooleanOpType
): CadPanel | null {
  if (selectedPanels.length < 2) return null;

  const base = selectedPanels[0];
  const primaryRole: LayerRole = base.paths[0]?.role ?? 'cut';
  const id = `bool-${op}-${Date.now()}`;

  // Compound merge: combines all paths into one single panel without clipping
  if (op === 'merge') {
    const worldPaths: VectorPath[] = [];
    let pIdx = 0;
    for (const panel of selectedPanels) {
      for (const path of panel.paths) {
        worldPaths.push({
          ...path,
          id: `${id}-p-${pIdx++}`,
          points: path.points.map((pt) => ({
            x: round3(panel.nestedX + pt.x),
            y: round3(panel.nestedY + pt.y),
          })),
        });
      }
    }
    return normalizePanelOrigin({
      id,
      label: `Mesclado (${selectedPanels.length} peças)`,
      widthMm: 10,
      heightMm: 10,
      nestedX: 0,
      nestedY: 0,
      sheetIndex: base.sheetIndex ?? 0,
      paths: worldPaths,
    });
  }

  const polys = selectedPanels.map(panelToWorldMultiPolygon).filter((mp) => mp.length > 0);
  if (polys.length < 2) return null;

  let result: MultiPolygon;
  try {
    if (op === 'union') {
      result = polygonClipping.union(polys[0], ...polys.slice(1));
    } else if (op === 'subtract') {
      result = polygonClipping.difference(polys[0], ...polys.slice(1));
    } else if (op === 'intersect') {
      result = polygonClipping.intersection(polys[0], ...polys.slice(1));
    } else {
      result = polygonClipping.xor(polys[0], ...polys.slice(1));
    }
  } catch {
    return null;
  }

  if (!result || result.length === 0) return null;

  const worldPaths: VectorPath[] = [];
  let pIdx = 0;
  for (const poly of result) {
    poly.forEach((ring, ringIdx) => {
      if (ring.length < 4) return;
      worldPaths.push({
        id: `${id}-p-${pIdx++}`,
        layerId: layerIdForRole(primaryRole),
        role: primaryRole,
        closed: true,
        isHole: ringIdx > 0,
        source: 'shape',
        points: ring.map(([x, y]) => ({ x: round3(x), y: round3(y) })),
      });
    });
  }

  if (worldPaths.length === 0) return null;

  const opLabel: Record<Exclude<BooleanOpType, 'merge'>, string> = {
    union: 'União',
    subtract: 'Subtração',
    intersect: 'Interseção',
    xor: 'Exclusão',
  };

  return normalizePanelOrigin({
    id,
    label: `${opLabel[op]} (${selectedPanels.length} peças)`,
    widthMm: 10,
    heightMm: 10,
    nestedX: 0,
    nestedY: 0,
    sheetIndex: base.sheetIndex ?? 0,
    paths: worldPaths,
  });
}

/** Vector Primitives Constructors (Rect, Ellipse, 3-Point Arc, Center Arc, Pen, Pencil) */
export function createRectanglePanel(
  x: number,
  y: number,
  widthMm: number,
  heightMm: number,
  sheetIndex: number,
  role: LayerRole = 'cut',
  cornerRadiusMm = 0
): CadPanel {
  const w = Math.max(2, round3(widthMm));
  const h = Math.max(2, round3(heightMm));
  const id = `rect-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const panel: CadPanel = {
    id,
    label: `Retângulo (${Math.round(w)}×${Math.round(h)})`,
    widthMm: w,
    heightMm: h,
    nestedX: round3(x),
    nestedY: round3(y),
    sheetIndex,
    paths: [
      {
        id: `${id}-p-0`,
        layerId: layerIdForRole(role),
        role,
        closed: true,
        source: 'draw',
        points: [
          { x: 0, y: 0 },
          { x: w, y: 0 },
          { x: w, y: h },
          { x: 0, y: h },
          { x: 0, y: 0 },
        ],
      },
    ],
  };
  return cornerRadiusMm > 0 ? applyCornerRadiusToPanel(panel, cornerRadiusMm) : panel;
}

export function createEllipsePanel(
  x: number,
  y: number,
  widthMm: number,
  heightMm: number,
  sheetIndex: number,
  role: LayerRole = 'cut'
): CadPanel {
  const w = Math.max(2, round3(widthMm));
  const h = Math.max(2, round3(heightMm));
  const rx = w / 2;
  const ry = h / 2;
  const segments = 64;
  const points: Point2D[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    points.push({
      x: round3(rx + Math.cos(a) * rx),
      y: round3(ry + Math.sin(a) * ry),
    });
  }
  const id = `ellipse-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  return {
    id,
    label: Math.abs(w - h) < 0.5 ? `Círculo (Ø${Math.round(w)})` : `Elipse (${Math.round(w)}×${Math.round(h)})`,
    widthMm: w,
    heightMm: h,
    nestedX: round3(x),
    nestedY: round3(y),
    sheetIndex,
    paths: [
      {
        id: `${id}-p-0`,
        layerId: layerIdForRole(role),
        role,
        closed: true,
        source: 'draw',
        points,
      },
    ],
  };
}

/** Build a circular arc passing through 3 points (p1 -> p2 -> p3) */
export function buildThreePointArcPoints(p1: Point2D, p2: Point2D, p3: Point2D, segments = 40): Point2D[] {
  const ax = p1.x;
  const ay = p1.y;
  const bx = p2.x;
  const by = p2.y;
  const cx = p3.x;
  const cy = p3.y;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-4) {
    // Collinear fallback: straight segment
    return [p1, p2, p3];
  }

  const a2 = ax * ax + ay * ay;
  const b2 = bx * bx + by * by;
  const c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);

  const a1 = Math.atan2(ay - uy, ax - ux);
  const aMid = Math.atan2(by - uy, bx - ux);
  const a3 = Math.atan2(cy - uy, cx - ux);

  const norm = (ang: number) => ((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const n1 = norm(a1);
  const n2 = norm(aMid);
  const n3 = norm(a3);

  const ccwDelta = (from: number, to: number) => ((to - from) + Math.PI * 2) % (Math.PI * 2);
  const isMidOnCcw = ccwDelta(n1, n2) < ccwDelta(n1, n3);
  const sweep = isMidOnCcw ? ccwDelta(n1, n3) : -(ccwDelta(n3, n1));

  const pts: Point2D[] = [];
  for (let i = 0; i <= segments; i++) {
    const ang = n1 + (sweep * i) / segments;
    pts.push({
      x: round3(ux + Math.cos(ang) * r),
      y: round3(uy + Math.sin(ang) * r),
    });
  }
  return pts;
}

/** Build a circular arc from center, start point, and end-angle point */
export function buildCenterArcPoints(
  center: Point2D,
  startPt: Point2D,
  endDirPt: Point2D,
  segments = 40
): Point2D[] {
  const r = Math.hypot(startPt.x - center.x, startPt.y - center.y);
  if (r < 0.2) return [center, startPt];
  const a1 = Math.atan2(startPt.y - center.y, startPt.x - center.x);
  const a2 = Math.atan2(endDirPt.y - center.y, endDirPt.x - center.x);
  let sweep = a2 - a1;
  while (sweep <= 0) sweep += Math.PI * 2;
  const pts: Point2D[] = [];
  for (let i = 0; i <= segments; i++) {
    const ang = a1 + (sweep * i) / segments;
    pts.push({
      x: round3(center.x + Math.cos(ang) * r),
      y: round3(center.y + Math.sin(ang) * r),
    });
  }
  return pts;
}

export function createDrawnPathPanel(
  worldPoints: Point2D[],
  closed: boolean,
  label: string,
  sheetIndex: number,
  role: LayerRole = 'score',
  smoothToleranceMm = 0
): CadPanel | null {
  if (worldPoints.length < 2) return null;
  let pts = worldPoints.map((p) => ({ x: round3(p.x), y: round3(p.y) }));
  if (smoothToleranceMm > 0 && pts.length > 4) {
    pts = rdp(pts, smoothToleranceMm);
  }
  if (closed && pts.length >= 3) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) > 0.05) {
      pts.push({ ...first });
    }
  }
  const id = `draw-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  return normalizePanelOrigin({
    id,
    label,
    widthMm: 10,
    heightMm: 10,
    nestedX: 0,
    nestedY: 0,
    sheetIndex,
    paths: [
      {
        id: `${id}-p-0`,
        layerId: layerIdForRole(role),
        role,
        closed,
        source: 'draw',
        points: pts,
      },
    ],
  });
}
