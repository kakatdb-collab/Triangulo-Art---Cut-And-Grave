import { CadPanel, LampPatternStyle, Point2D, VectorPath } from '../types/cad';
import { createTextVectorPaths } from './boxGenerator';

export function r3(n: number): number {
  return Number(n.toFixed(3));
}

export interface TabInterval {
  start: number;
  end: number;
}

export function ensureClosedRing(raw: Point2D[], minSegMm = 0.2): Point2D[] {
  const cleaned: Point2D[] = [];
  for (const pt of raw) {
    const rounded = { x: r3(pt.x), y: r3(pt.y) };
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(rounded.x - prev.x, rounded.y - prev.y) >= minSegMm) {
      cleaned.push(rounded);
    }
  }
  if (cleaned.length < 3) return cleaned;
  const first = cleaned[0];
  const last = cleaned[cleaned.length - 1];
  const gap = Math.hypot(first.x - last.x, first.y - last.y);
  if (gap < minSegMm) {
    cleaned[cleaned.length - 1] = { x: first.x, y: first.y };
  } else {
    cleaned.push({ x: first.x, y: first.y });
  }
  return cleaned;
}

export function makeRectPath(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  isHole: boolean,
  source?: VectorPath['source']
): VectorPath {
  return {
    id,
    layerId: 'layer-cut',
    role: 'cut',
    closed: true,
    isHole,
    source,
    points: ensureClosedRing(
      [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ],
      0.05
    ),
  };
}

export function makeRoundedRectPoints(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  cornerSegs = 5
): Point2D[] {
  const r = Math.max(0, Math.min(radius, w / 2 - 0.5, h / 2 - 0.5));
  if (r < 0.8) {
    return ensureClosedRing(
      [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ],
      0.05
    );
  }
  const pts: Point2D[] = [];
  const corners = [
    { cx: x + w - r, cy: y + r, a0: -Math.PI / 2, a1: 0 },
    { cx: x + w - r, cy: y + h - r, a0: 0, a1: Math.PI / 2 },
    { cx: x + r, cy: y + h - r, a0: Math.PI / 2, a1: Math.PI },
    { cx: x + r, cy: y + r, a0: Math.PI, a1: Math.PI * 1.5 },
  ];
  for (const c of corners) {
    for (let i = 0; i <= cornerSegs; i++) {
      const a = c.a0 + ((c.a1 - c.a0) * i) / cornerSegs;
      pts.push({ x: c.cx + Math.cos(a) * r, y: c.cy + Math.sin(a) * r });
    }
  }
  return ensureClosedRing(pts, 0.22);
}

export function makeCircleHole(
  id: string,
  cx: number,
  cy: number,
  radius: number,
  segs = 28,
  source?: VectorPath['source']
): VectorPath {
  const safeR = Math.max(1.8, radius);
  const pts: Point2D[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * safeR, y: cy + Math.sin(a) * safeR });
  }
  return {
    id,
    layerId: 'layer-cut',
    role: 'cut',
    closed: true,
    isHole: true,
    source,
    points: ensureClosedRing(pts, 0.22),
  };
}

export function makeRegularPolygonPoints(
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  startAngleRad = -Math.PI / 2
): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < sides; i++) {
    const a = startAngleRad + (i / sides) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return ensureClosedRing(pts, 0.2);
}

export function computeEvenTabs(
  spanStart: number,
  spanEnd: number,
  count: number,
  tabWidth: number
): TabInterval[] {
  const avail = spanEnd - spanStart;
  const safeCount = Math.max(1, count);
  const maxW = Math.max(7.5, (avail * 0.56) / safeCount);
  const w = Math.max(7.5, Math.min(tabWidth, maxW));
  const totalTabs = w * safeCount;
  const gap = (avail - totalTabs) / (safeCount + 1);
  const out: TabInterval[] = [];
  for (let i = 0; i < safeCount; i++) {
    const s = spanStart + gap * (i + 1) + w * i;
    out.push({ start: r3(s), end: r3(s + w) });
  }
  return out;
}

export function buildTabbedRectOutline(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number,
  kerfAdj: number,
  tabs: {
    top?: TabInterval[];
    right?: TabInterval[];
    bottom?: TabInterval[];
    left?: TabInterval[];
  }
): Point2D[] {
  const halfK = kerfAdj / 2;
  const pts: Point2D[] = [{ x: x0, y: y0 }];

  if (tabs.top && tabs.top.length > 0) {
    for (const iv of [...tabs.top].sort((a, b) => a.start - b.start)) {
      const s = Math.max(x0 + 1, iv.start - halfK);
      const e = Math.min(x1 - 1, iv.end + halfK);
      pts.push({ x: s, y: y0 }, { x: s, y: y0 - t }, { x: e, y: y0 - t }, { x: e, y: y0 });
    }
  }
  pts.push({ x: x1, y: y0 });

  if (tabs.right && tabs.right.length > 0) {
    for (const iv of [...tabs.right].sort((a, b) => a.start - b.start)) {
      const s = Math.max(y0 + 1, iv.start - halfK);
      const e = Math.min(y1 - 1, iv.end + halfK);
      pts.push({ x: x1, y: s }, { x: x1 + t, y: s }, { x: x1 + t, y: e }, { x: x1, y: e });
    }
  }
  pts.push({ x: x1, y: y1 });

  if (tabs.bottom && tabs.bottom.length > 0) {
    for (const iv of [...tabs.bottom].sort((a, b) => b.start - a.start)) {
      const s = Math.max(x0 + 1, iv.start - halfK);
      const e = Math.min(x1 - 1, iv.end + halfK);
      pts.push({ x: e, y: y1 }, { x: e, y: y1 + t }, { x: s, y: y1 + t }, { x: s, y: y1 });
    }
  }
  pts.push({ x: x0, y: y1 });

  if (tabs.left && tabs.left.length > 0) {
    for (const iv of [...tabs.left].sort((a, b) => b.start - a.start)) {
      const s = Math.max(y0 + 1, iv.start - halfK);
      const e = Math.min(y1 - 1, iv.end + halfK);
      pts.push({ x: x0, y: e }, { x: x0 - t, y: e }, { x: x0 - t, y: s }, { x: x0, y: s });
    }
  }

  return ensureClosedRing(pts, 0.12);
}

export function normalizePanelGeometry(panel: CadPanel): CadPanel {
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
  const widthMm = r3(Math.max(1, maxX - minX));
  const heightMm = r3(Math.max(1, maxY - minY));
  return {
    ...panel,
    widthMm,
    heightMm,
    paths: panel.paths.map((path) => ({
      ...path,
      points: path.points.map((pt) => ({
        x: r3(pt.x - minX),
        y: r3(pt.y - minY),
      })),
    })),
  };
}

/**
 * Adds safe, validator-compliant decorative openwork cutouts strictly tagged `source: 'pattern'`
 * inside the rectangle [x0, y0, x1, y1], enforcing generous minimum bridges so MDF 3–6mm never cracks.
 */
export function addSafeDecorativeOpenwork(
  paths: VectorPath[],
  prefix: string,
  style: LampPatternStyle,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number
): void {
  const w = x1 - x0;
  const h = y1 - y0;
  const bridge = Math.max(4.5, t * 1.15);
  if (w < 16 || h < 16) return;

  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;

  if (style === 'slats') {
    const slatW = Math.max(4.2, Math.min(7.5, (w - bridge * 2) / 5));
    const step = slatW + bridge;
    const count = Math.max(1, Math.floor((w + bridge) / step));
    const totalW = count * slatW + (count - 1) * bridge;
    const sx = cx - totalW / 2;
    for (let i = 0; i < count; i++) {
      paths.push({
        id: `${prefix}-slat-${i}`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: makeRoundedRectPoints(sx + i * step, y0, slatW, h, Math.min(slatW / 2 - 0.3, 3.2), 4),
      });
    }
    return;
  }

  if (style === 'arches') {
    const archCount = w >= 72 ? 3 : w >= 42 ? 2 : 1;
    const aw = (w - bridge * (archCount - 1)) / archCount;
    if (aw < 10) return;
    const r = Math.min(aw / 2 - 0.2, h * 0.42);
    for (let i = 0; i < archCount; i++) {
      const ax = x0 + i * (aw + bridge);
      const acx = ax + aw / 2;
      const pts: Point2D[] = [{ x: ax, y: y1 }, { x: ax, y: y0 + r }];
      for (let s = 0; s <= 10; s++) {
        const a = Math.PI + (Math.PI * s) / 10;
        pts.push({ x: acx + Math.cos(a) * (aw / 2), y: y0 + r + Math.sin(a) * r });
      }
      pts.push({ x: ax + aw, y: y1 });
      paths.push({
        id: `${prefix}-arch-${i}`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: ensureClosedRing(pts, 0.25),
      });
    }
    return;
  }

  if (style === 'stars') {
    const cols = Math.max(1, Math.min(3, Math.floor((w + bridge) / 28)));
    const rows = Math.max(1, Math.min(3, Math.floor((h + bridge) / 28)));
    const cellW = (w - bridge * (cols - 1)) / cols;
    const cellH = (h - bridge * (rows - 1)) / rows;
    const outerR = Math.max(5.5, Math.min(cellW, cellH) * 0.46);
    const innerR = outerR * 0.44;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const sx = x0 + c * (cellW + bridge) + cellW / 2;
        const sy = y0 + r * (cellH + bridge) + cellH / 2;
        const pts: Point2D[] = [];
        for (let k = 0; k < 10; k++) {
          const rad = k % 2 === 0 ? outerR : innerR;
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          pts.push({ x: sx + Math.cos(a) * rad, y: sy + Math.sin(a) * rad });
        }
        paths.push({
          id: `${prefix}-star-${r}-${c}`,
          layerId: 'layer-cut',
          role: 'cut',
          closed: true,
          isHole: true,
          source: 'pattern',
          points: ensureClosedRing(pts, 0.2),
        });
      }
    }
    return;
  }

  if (style === 'snowflakes') {
    const cols = Math.max(1, Math.min(2, Math.floor((w + bridge) / 36)));
    const rows = Math.max(1, Math.min(3, Math.floor((h + bridge) / 36)));
    const cellW = (w - bridge * (cols - 1)) / cols;
    const cellH = (h - bridge * (rows - 1)) / rows;
    const rad = Math.max(4.5, Math.min(cellW, cellH) * 0.42);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const sx = x0 + c * (cellW + bridge) + cellW / 2;
        const sy = y0 + r * (cellH + bridge) + cellH / 2;
        paths.push(makeCircleHole(`${prefix}-snow-${r}-${c}`, sx, sy, rad, 18, 'pattern'));
      }
    }
    return;
  }

  // Default: 'diamonds' (clean geometric grid, always strong)
  const cols = Math.max(1, Math.min(3, Math.floor((w + bridge) / 26)));
  const rows = Math.max(1, Math.min(4, Math.floor((h + bridge) / 26)));
  const cellW = (w - bridge * (cols - 1)) / cols;
  const cellH = (h - bridge * (rows - 1)) / rows;
  const dx = Math.max(4.5, cellW * 0.46);
  const dy = Math.max(4.5, cellH * 0.46);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const mx = x0 + c * (cellW + bridge) + cellW / 2;
      const my = y0 + r * (cellH + bridge) + cellH / 2;
      paths.push({
        id: `${prefix}-dia-${r}-${c}`,
        layerId: 'layer-cut',
        role: 'cut',
        closed: true,
        isHole: true,
        source: 'pattern',
        points: ensureClosedRing(
          [
            { x: mx, y: my - dy },
            { x: mx + dx, y: my },
            { x: mx, y: my + dy },
            { x: mx - dx, y: my },
          ],
          0.1
        ),
      });
    }
  }
}

export function addSafeEngraveText(
  paths: VectorPath[],
  text: string,
  centerX: number,
  centerY: number,
  maxWidthMm: number,
  targetHeightMm: number,
  idPrefix: string
): void {
  const clean = text.trim();
  if (!clean || maxWidthMm < 12 || targetHeightMm < 4) return;
  const estCharW = targetHeightMm * 0.78;
  const fittedH = Math.max(
    4.5,
    Math.min(targetHeightMm, (maxWidthMm / Math.max(1, clean.length * 0.85)) * (estCharW / targetHeightMm > 0 ? 1 : 1))
  );
  const h = Math.min(targetHeightMm, fittedH);
  const estW = clean.length * h * 0.68;
  const textPaths = createTextVectorPaths(clean, centerX - estW / 2, centerY, h, 'engrave');
  textPaths.forEach((tp, idx) => {
    paths.push({
      ...tp,
      id: `${idPrefix}-txt-${idx}`,
      source: 'text',
    });
  });
}
