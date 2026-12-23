import { CadPanel, Point2D } from '../types/cad';
import { computeSafeSlotWidthMm } from './boxGenerator';
import { normalizePanelOrigin } from './cadToolsEngine';

function r3(n: number): number {
  return Number(n.toFixed(3));
}

function measureRectSlot(pts: Point2D[]): {
  axis: 'x' | 'y';
  thinMm: number;
  longMm: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} | null {
  const open =
    pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.05
      ? pts.slice(0, -1)
      : pts;
  if (open.length !== 4) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let area = 0;
  for (let i = 0; i < open.length; i++) {
    const p = open[i];
    const q = open[(i + 1) % open.length];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    area += p.x * q.y - q.x * p.y;
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 1.2 || h < 1.2) return null;
  if (Math.abs(area) * 0.5 / (w * h) < 0.94) return null;
  const thinMm = Math.min(w, h);
  const longMm = Math.max(w, h);
  if (longMm < thinMm * 1.4) return null;
  return { axis: w < h ? 'x' : 'y', thinMm, longMm, minX, maxX, minY, maxY };
}

/**
 * LightBurn-style 1-Click Slot & Outer Tab/Notch Thickness Resizer.
 * Adjusts BOTH:
 * 1) Internal rectangular mortise slots -> `computeSafeSlotWidthMm(targetThicknessMm, clearanceMm)` (Golden Rule safe!)
 * 2) Protruding outer tabs and indented finger notches (depth == sourceThicknessMm) -> `targetThicknessMm`
 * without distorting the overall body dimensions of the parts!
 */
export function resizeProjectThickness(
  panels: CadPanel[],
  options: {
    sourceThicknessMm: number;
    targetThicknessMm: number;
    clearanceMm?: number;
    resizeInternalSlots?: boolean;
    resizeOuterTabs?: boolean;
  }
): {
  panels: CadPanel[];
  slotsResized: number;
  tabsResized: number;
  targetSlotMm: number;
  summary: string;
} {
  const srcT = Math.max(1.0, Math.min(20, options.sourceThicknessMm));
  const dstT = Math.max(1.0, Math.min(20, options.targetThicknessMm));
  const clearance = Math.max(0.05, Math.min(0.45, options.clearanceMm ?? 0.1));
  const targetSlotMm = computeSafeSlotWidthMm(dstT, clearance);
  const doSlots = options.resizeInternalSlots !== false;
  const doTabs = options.resizeOuterTabs !== false;

  const slotBandTol = Math.max(0.75, srcT * 0.28);
  const tabBandTol = Math.max(0.65, srcT * 0.25);

  let slotsResized = 0;
  let tabsResized = 0;

  const nextPanels = panels.map((panel) => {
    const nextPaths = panel.paths.map((path) => {
      if (path.role !== 'cut' || !path.closed || path.ignored || path.source === 'pattern') {
        return path;
      }

      // 1) Internal rectangular mortise slots
      if (path.isHole && doSlots) {
        const slot = measureRectSlot(path.points);
        if (!slot) return path;
        const nearSrc = Math.abs(slot.thinMm - srcT) <= slotBandTol;
        if (!nearSrc) return path;
        if (Math.abs(targetSlotMm - slot.thinMm) < 0.01) return path;

        const cx = (slot.minX + slot.maxX) / 2;
        const cy = (slot.minY + slot.maxY) / 2;
        const scale = targetSlotMm / Math.max(0.01, slot.thinMm);
        slotsResized++;
        return {
          ...path,
          points: path.points.map((pt) =>
            slot.axis === 'x'
              ? { x: r3(cx + (pt.x - cx) * scale), y: pt.y }
              : { x: pt.x, y: r3(cy + (pt.y - cy) * scale) }
          ),
        };
      }

      // 2) Outer orthogonal tab / finger-notch U-steps (P0 -> P1 -> P2 -> P3)
      if (!path.isHole && doTabs && path.points.length >= 6) {
        const hasCloseDup =
          Math.hypot(
            path.points[0].x - path.points[path.points.length - 1].x,
            path.points[0].y - path.points[path.points.length - 1].y
          ) < 0.05;
        const open = (hasCloseDup ? path.points.slice(0, -1) : path.points).map((p) => ({ ...p }));
        const n = open.length;
        let changed = false;

        for (let i = 0; i < n; i++) {
          const p0 = open[i];
          const p1 = open[(i + 1) % n];
          const p2 = open[(i + 2) % n];
          const p3 = open[(i + 3) % n];

          const d01x = p1.x - p0.x, d01y = p1.y - p0.y;
          const d12x = p2.x - p1.x, d12y = p2.y - p1.y;
          const d23x = p3.x - p2.x, d23y = p3.y - p2.y;
          const l01 = Math.hypot(d01x, d01y);
          const l12 = Math.hypot(d12x, d12y);
          const l23 = Math.hypot(d23x, d23y);

          if (l12 < 4.0 || l01 < 0.8 || l23 < 0.8) continue;
          if (Math.abs(l01 - l23) > 0.35) continue;
          const depth = (l01 + l23) * 0.5;
          if (Math.abs(depth - srcT) > tabBandTol) continue;
          const delta = dstT - depth;
          if (Math.abs(delta) < 0.02) continue;

          // Check orthogonality: d01 perp to d12, and d23 opposite to d01
          const u01x = d01x / l01, u01y = d01y / l01;
          const u12x = d12x / l12, u12y = d12y / l12;
          const u23x = d23x / l23, u23y = d23y / l23;
          const perp = Math.abs(u01x * u12x + u01y * u12y) < 0.08;
          const opp = u01x * u23x + u01y * u23y < -0.95;
          if (!perp || !opp) continue;

          open[(i + 1) % n] = { x: r3(p1.x + u01x * delta), y: r3(p1.y + u01y * delta) };
          open[(i + 2) % n] = { x: r3(p2.x + u01x * delta), y: r3(p2.y + u01y * delta) };
          tabsResized++;
          changed = true;
          i += 2; // Skip shifted walls
        }

        if (changed) {
          return {
            ...path,
            points: [...open, { x: open[0].x, y: open[0].y }],
          };
        }
      }

      return path;
    });

    return normalizePanelOrigin({ ...panel, paths: nextPaths });
  });

  return {
    panels: nextPanels,
    slotsResized,
    tabsResized,
    targetSlotMm,
    summary: `Espessura recalibrada ${srcT.toFixed(1)} → ${dstT.toFixed(1)} mm: ${slotsResized} rasgo(s) (${targetSlotMm.toFixed(2)} mm) e ${tabsResized} aba(s)/recorte(s) ajustados.`,
  };
}
