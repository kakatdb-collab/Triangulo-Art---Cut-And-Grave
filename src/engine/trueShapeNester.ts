import { CadPanel, Point2D, ScrapFreeZone, SheetConfig } from '../types/cad';
import { rotatePanelByDegrees } from './cadToolsEngine';
import { packPanelsWithRotation } from './sheetEngine';

export interface TrueShapeNestOptions {
  allowAnglesDeg?: number[];
  allowHoleInteriorNesting?: boolean;
  scrapZones?: ScrapFreeZone[];
  spacingMm?: number;
  marginMm?: number;
}

export interface TrueShapeNestResult {
  panels: CadPanel[];
  sheetCount: number;
  utilizationPct: number;
  aabbUtilizationPct: number;
  savedAreaPct: number;
  nestedInHolesCount: number;
  rotatedCount: number;
}

interface PlacedPoly {
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  outerWorld: Point2D[];
  largeHolesWorld: Array<{
    pts: Point2D[];
    bbox: { minX: number; minY: number; maxX: number; maxY: number };
  }>;
}

function polyAbsArea(pts: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    sum += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
  }
  return Math.abs(sum) * 0.5;
}

function getBBox(pts: Point2D[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function getOuterContour(panel: CadPanel): Point2D[] {
  const cuts = panel.paths.filter((p) => !p.ignored && p.role === 'cut' && p.closed && p.points.length >= 3);
  const outers = cuts.filter((p) => !p.isHole);
  const pool = outers.length > 0 ? outers : cuts;
  let best: Point2D[] | null = null;
  let bestArea = -1;
  for (const p of pool) {
    const a = polyAbsArea(p.points);
    if (a > bestArea) {
      bestArea = a;
      best = p.points;
    }
  }
  if (best && best.length >= 3) return best;
  return [
    { x: 0, y: 0 },
    { x: panel.widthMm, y: 0 },
    { x: panel.widthMm, y: panel.heightMm },
    { x: 0, y: panel.heightMm },
    { x: 0, y: 0 },
  ];
}

function getLargeHoles(panel: CadPanel, minSizeMm = 18): Point2D[][] {
  return panel.paths
    .filter((p) => !p.ignored && p.role === 'cut' && p.closed && p.isHole && p.points.length >= 3)
    .filter((p) => {
      const b = getBBox(p.points);
      return b.maxX - b.minX >= minSizeMm && b.maxY - b.minY >= minSizeMm;
    })
    .map((p) => p.points);
}

function simplifyForCollision(pts: Point2D[], maxPts = 36): Point2D[] {
  if (pts.length <= maxPts) return pts;
  const step = Math.ceil(pts.length / maxPts);
  const out: Point2D[] = [];
  for (let i = 0; i < pts.length; i += step) {
    out.push(pts[i]);
  }
  if (out.length >= 3) {
    out.push({ x: out[0].x, y: out[0].y });
  }
  return out;
}

function pointInPoly(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function segsIntersect(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const ccw = (p1: Point2D, p2: Point2D, p3: Point2D) =>
    (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

function pointToSegDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-8) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function polysStrictlyClear(polyA: Point2D[], polyB: Point2D[], clearanceMm: number): boolean {
  // Fast check: any edge intersection or vertex inside
  for (let i = 0; i < polyA.length - 1; i++) {
    const a1 = polyA[i];
    const a2 = polyA[i + 1];
    for (let j = 0; j < polyB.length - 1; j++) {
      if (segsIntersect(a1, a2, polyB[j], polyB[j + 1])) return false;
      if (clearanceMm > 0.05 && pointToSegDist(a1, polyB[j], polyB[j + 1]) < clearanceMm) {
        return false;
      }
    }
  }
  if (clearanceMm > 0.05) {
    for (let j = 0; j < polyB.length - 1; j++) {
      const bj = polyB[j];
      for (let i = 0; i < polyA.length - 1; i++) {
        if (pointToSegDist(bj, polyA[i], polyA[i + 1]) < clearanceMm) return false;
      }
    }
  }
  if (pointInPoly(polyA[0], polyB) || pointInPoly(polyB[0], polyA)) return false;
  return true;
}

function polyStrictlyInsideHole(candWorld: Point2D[], holeWorld: Point2D[], clearanceMm: number): boolean {
  for (const pt of candWorld) {
    if (!pointInPoly(pt, holeWorld)) return false;
    for (let j = 0; j < holeWorld.length - 1; j++) {
      if (pointToSegDist(pt, holeWorld[j], holeWorld[j + 1]) < clearanceMm) return false;
    }
  }
  // Ensure no hole edge cuts into candidate
  for (let i = 0; i < candWorld.length - 1; i++) {
    for (let j = 0; j < holeWorld.length - 1; j++) {
      if (segsIntersect(candWorld[i], candWorld[i + 1], holeWorld[j], holeWorld[j + 1])) {
        return false;
      }
    }
  }
  return true;
}

function shiftPoly(pts: Point2D[], dx: number, dy: number): Point2D[] {
  return pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/**
 * True-Shape Polygon Auto-Nester:
 * - Supports multi-angle rotation (preserving sheetTransform for exact 3D & Patterns!)
 * - Supports Hole-Interior Nesting (places smaller parts inside large cutouts of bigger parts)
 * - Supports Scrap-Zone Nesting (places project strictly inside detected camera remnant zones)
 */
export function packPanelsTrueShape(
  panels: CadPanel[],
  sheet: SheetConfig,
  options?: TrueShapeNestOptions
): TrueShapeNestResult {
  if (panels.length === 0) {
    return {
      panels: [],
      sheetCount: 1,
      utilizationPct: 0,
      aabbUtilizationPct: 0,
      savedAreaPct: 0,
      nestedInHolesCount: 0,
      rotatedCount: 0,
    };
  }

  const aabbBaseline = packPanelsWithRotation(panels, sheet, { allowRotation: true });
  const maxW = Math.max(40, sheet.widthMm);
  const maxH = Math.max(40, sheet.heightMm);
  const margin = Math.max(2, options?.marginMm ?? sheet.marginMm);
  const spacing = Math.max(1.5, options?.spacingMm ?? sheet.spacingMm);
  const allowHoleNest = options?.allowHoleInteriorNesting !== false;
  const angles = options?.allowAnglesDeg?.length ? options.allowAnglesDeg : [0, 90, 45, 135];
  const scrapZones = options?.scrapZones && options.scrapZones.length > 0 ? options.scrapZones : null;

  // Sort by true outer polygon area descending
  const indexed = panels.map((panel, origIdx) => {
    const outer = getOuterContour(panel);
    return {
      panel,
      origIdx,
      area: polyAbsArea(outer),
    };
  });
  indexed.sort((a, b) => b.area - a.area);

  const sheets: PlacedPoly[][] = [[]];
  const placedResults = new Array<CadPanel>(panels.length);
  let nestedInHolesCount = 0;
  let rotatedCount = 0;
  let usedAreaMm2 = 0;

  const tryPlaceInHole = (
    rotated: CadPanel,
    outerSimp: Point2D[],
    sheetIdx: number
  ): { x: number; y: number } | null => {
    if (!allowHoleNest) return null;
    for (const placed of sheets[sheetIdx]) {
      for (const hole of placed.largeHolesWorld) {
        const hw = hole.bbox.maxX - hole.bbox.minX;
        const hh = hole.bbox.maxY - hole.bbox.minY;
        if (rotated.widthMm + spacing * 2 > hw || rotated.heightMm + spacing * 2 > hh) continue;
        // Try centered and corners inside the hole bbox
        const cx = hole.bbox.minX + (hw - rotated.widthMm) / 2;
        const cy = hole.bbox.minY + (hh - rotated.heightMm) / 2;
        const probes = [
          { x: cx, y: cy },
          { x: hole.bbox.minX + spacing, y: hole.bbox.minY + spacing },
          { x: hole.bbox.maxX - spacing - rotated.widthMm, y: hole.bbox.minY + spacing },
          { x: hole.bbox.minX + spacing, y: hole.bbox.maxY - spacing - rotated.heightMm },
        ];
        for (const pr of probes) {
          const candWorld = shiftPoly(outerSimp, pr.x, pr.y);
          if (polyStrictlyInsideHole(candWorld, hole.pts, spacing)) {
            // Also verify no collision with already-placed smaller parts inside the same hole!
            const cb = {
              minX: pr.x,
              minY: pr.y,
              maxX: pr.x + rotated.widthMm,
              maxY: pr.y + rotated.heightMm,
            };
            const hitsExisting = sheets[sheetIdx].some((other) => {
              if (other === placed) return false;
              const ob = other.bbox;
              if (
                cb.maxX + spacing <= ob.minX ||
                cb.minX - spacing >= ob.maxX ||
                cb.maxY + spacing <= ob.minY ||
                cb.minY - spacing >= ob.maxY
              ) {
                return false;
              }
              return !polysStrictlyClear(candWorld, other.outerWorld, spacing);
            });
            if (!hitsExisting) {
              return pr;
            }
          }
        }
      }
    }
    return null;
  };

  const canFitOnSheetAt = (
    sheetIdx: number,
    outerSimp: Point2D[],
    px: number,
    py: number,
    w: number,
    h: number
  ): boolean => {
    const cb = { minX: px, minY: py, maxX: px + w, maxY: py + h };
    if (cb.minX < margin - 0.05 || cb.minY < margin - 0.05 || cb.maxX > maxW - margin + 0.05 || cb.maxY > maxH - margin + 0.05) {
      return false;
    }
    let candWorld: Point2D[] | null = null;
    for (const placed of sheets[sheetIdx]) {
      const pb = placed.bbox;
      if (
        cb.maxX + spacing <= pb.minX ||
        cb.minX - spacing >= pb.maxX ||
        cb.maxY + spacing <= pb.minY ||
        cb.minY - spacing >= pb.maxY
      ) {
        continue;
      }
      if (!candWorld) candWorld = shiftPoly(outerSimp, px, py);
      // Fast check: maybe candidate lies strictly inside a large hole of placed
      const insideAnyHole = placed.largeHolesWorld.some((hole) =>
        polyStrictlyInsideHole(candWorld!, hole.pts, spacing)
      );
      if (insideAnyHole) continue;
      if (!polysStrictlyClear(candWorld, placed.outerWorld, spacing)) return false;
    }
    return true;
  };

  for (const item of indexed) {
    const base = item.panel;
    // Skip extra oblique angles on pure rectangles to keep fast & clean
    const baseOuter = getOuterContour(base);
    const baseArea = base.widthMm * base.heightMm;
    const isNearlyRect = baseArea > 0 && item.area / baseArea >= 0.94;
    const candAngles = isNearlyRect ? [0, 90] : angles;
    const variants = candAngles.map((ang) => {
      const rotated = ang === 0 ? base : rotatePanelByDegrees(base, ang);
      const outer = simplifyForCollision(getOuterContour(rotated), 36);
      const holes = getLargeHoles(rotated, 18).map((h) => simplifyForCollision(h, 24));
      return { ang, panel: rotated, outer, holes };
    });

    let placed = false;

    for (let sIdx = 0; sIdx < sheets.length && !placed; sIdx++) {
      // 1) Try nesting strictly inside a large cutout hole on this sheet!
      for (const v of variants) {
        const holePos = tryPlaceInHole(v.panel, v.outer, sIdx);
        if (holePos) {
          const finalPanel: CadPanel = {
            ...v.panel,
            sheetIndex: sIdx,
            nestedX: Number(holePos.x.toFixed(2)),
            nestedY: Number(holePos.y.toFixed(2)),
          };
          sheets[sIdx].push({
            bbox: {
              minX: finalPanel.nestedX,
              minY: finalPanel.nestedY,
              maxX: finalPanel.nestedX + finalPanel.widthMm,
              maxY: finalPanel.nestedY + finalPanel.heightMm,
            },
            outerWorld: shiftPoly(v.outer, finalPanel.nestedX, finalPanel.nestedY),
            largeHolesWorld: v.holes.map((h) => {
              const pts = shiftPoly(h, finalPanel.nestedX, finalPanel.nestedY);
              return { pts, bbox: getBBox(pts) };
            }),
          });
          placedResults[item.origIdx] = finalPanel;
          nestedInHolesCount++;
          if (v.ang !== 0) rotatedCount++;
          usedAreaMm2 += item.area;
          placed = true;
          break;
        }
      }
      if (placed) break;

      // 2) Try bottom-left candidate positions constrained by scrapZones (if provided) or full usable sheet
      const boundsList = scrapZones
        ? scrapZones.map((z) => ({
            minX: z.x + Math.min(2, spacing * 0.5),
            minY: z.y + Math.min(2, spacing * 0.5),
            maxX: z.x + z.widthMm - Math.min(2, spacing * 0.5),
            maxY: z.y + z.heightMm - Math.min(2, spacing * 0.5),
          }))
        : [{ minX: margin, minY: margin, maxX: maxW - margin, maxY: maxH - margin }];

      let bestChoice: { v: (typeof variants)[number]; x: number; y: number; score: number } | null = null;

      for (const bnd of boundsList) {
        for (const v of variants) {
          if (v.panel.widthMm > bnd.maxX - bnd.minX + 0.05 || v.panel.heightMm > bnd.maxY - bnd.minY + 0.05) {
            continue;
          }
          // Anchor candidates: zone origin + right/bottom edges of existing placed panels
          const xs = new Set<number>([bnd.minX]);
          const ys = new Set<number>([bnd.minY]);
          for (const p of sheets[sIdx]) {
            const rx = p.bbox.maxX + spacing;
            const by = p.bbox.maxY + spacing;
            if (rx >= bnd.minX && rx + v.panel.widthMm <= bnd.maxX + 0.05) xs.add(Number(rx.toFixed(1)));
            if (by >= bnd.minY && by + v.panel.heightMm <= bnd.maxY + 0.05) ys.add(Number(by.toFixed(1)));
            if (p.bbox.minX >= bnd.minX && p.bbox.minX + v.panel.widthMm <= bnd.maxX + 0.05) {
              xs.add(Number(p.bbox.minX.toFixed(1)));
            }
            if (p.bbox.minY >= bnd.minY && p.bbox.minY + v.panel.heightMm <= bnd.maxY + 0.05) {
              ys.add(Number(p.bbox.minY.toFixed(1)));
            }
          }
          // Coarse scan step for interlocking irregular polygons
          const step = Math.max(12, Math.min(30, Math.round(Math.min(maxW, maxH) / 18)));
          const sortedYs = Array.from(ys).sort((a, b) => a - b);
          const sortedXs = Array.from(xs).sort((a, b) => a - b);

          let foundForVariant = false;
          for (const cy of sortedYs) {
            if (foundForVariant) break;
            for (const cx of sortedXs) {
              if (canFitOnSheetAt(sIdx, v.outer, cx, cy, v.panel.widthMm, v.panel.heightMm)) {
                const score = cy * 1.4 + cx + (v.ang !== 0 && v.ang !== 90 ? 4 : 0);
                if (!bestChoice || score < bestChoice.score) {
                  bestChoice = { v, x: cx, y: cy, score };
                }
                foundForVariant = true;
                break;
              }
            }
          }
          // Quick grid fallback when anchor scan didn't place an irregular rotated polygon
          if (!foundForVariant && sheets[sIdx].length > 0 && sheets[sIdx].length <= 24) {
            for (let gy = bnd.minY; gy <= bnd.maxY - v.panel.heightMm; gy += step) {
              if (foundForVariant) break;
              for (let gx = bnd.minX; gx <= bnd.maxX - v.panel.widthMm; gx += step) {
                if (canFitOnSheetAt(sIdx, v.outer, gx, gy, v.panel.widthMm, v.panel.heightMm)) {
                  const score = gy * 1.4 + gx + 8;
                  if (!bestChoice || score < bestChoice.score) {
                    bestChoice = { v, x: gx, y: gy, score };
                  }
                  foundForVariant = true;
                  break;
                }
              }
            }
          }
        }
      }

      if (bestChoice) {
        const finalPanel: CadPanel = {
          ...bestChoice.v.panel,
          sheetIndex: sIdx,
          nestedX: Number(bestChoice.x.toFixed(2)),
          nestedY: Number(bestChoice.y.toFixed(2)),
        };
        sheets[sIdx].push({
          bbox: {
            minX: finalPanel.nestedX,
            minY: finalPanel.nestedY,
            maxX: finalPanel.nestedX + finalPanel.widthMm,
            maxY: finalPanel.nestedY + finalPanel.heightMm,
          },
          outerWorld: shiftPoly(bestChoice.v.outer, finalPanel.nestedX, finalPanel.nestedY),
          largeHolesWorld: bestChoice.v.holes.map((h) => {
            const pts = shiftPoly(h, finalPanel.nestedX, finalPanel.nestedY);
            return { pts, bbox: getBBox(pts) };
          }),
        });
        placedResults[item.origIdx] = finalPanel;
        if (bestChoice.v.ang !== 0) rotatedCount++;
        usedAreaMm2 += item.area;
        placed = true;
      }
    }

    if (!placed) {
      // Open a new sheet (or place at margin if oversized piece)
      const nextSheetIdx = sheets.length;
      const v0 = variants[0];
      const fitSheet0 =
        sheets[0].length === 0 && (scrapZones !== null || v0.panel.widthMm > maxW - margin * 2);
      const targetSheet = fitSheet0 ? 0 : nextSheetIdx;
      if (!fitSheet0) sheets.push([]);
      const finalPanel: CadPanel = {
        ...v0.panel,
        sheetIndex: targetSheet,
        nestedX: Number(margin.toFixed(2)),
        nestedY: Number(margin.toFixed(2)),
      };
      sheets[targetSheet].push({
        bbox: {
          minX: finalPanel.nestedX,
          minY: finalPanel.nestedY,
          maxX: finalPanel.nestedX + finalPanel.widthMm,
          maxY: finalPanel.nestedY + finalPanel.heightMm,
        },
        outerWorld: shiftPoly(v0.outer, finalPanel.nestedX, finalPanel.nestedY),
        largeHolesWorld: v0.holes.map((h) => {
          const pts = shiftPoly(h, finalPanel.nestedX, finalPanel.nestedY);
          return { pts, bbox: getBBox(pts) };
        }),
      });
      placedResults[item.origIdx] = finalPanel;
      usedAreaMm2 += item.area;
    }
  }

  const sheetCount = Math.max(1, sheets.length);
  const totalAreaMm2 = sheetCount * maxW * maxH;
  const utilizationPct = Math.min(99.9, Number(((usedAreaMm2 / Math.max(1, totalAreaMm2)) * 100).toFixed(1)));
  const savedAreaPct = Number(
    Math.max(0, ((aabbBaseline.totalSheetAreaM2 - (totalAreaMm2 / 1_000_000)) / Math.max(0.001, aabbBaseline.totalSheetAreaM2)) * 100).toFixed(1)
  );

  return {
    panels: placedResults,
    sheetCount,
    utilizationPct,
    aabbUtilizationPct: aabbBaseline.utilizationPct,
    savedAreaPct,
    nestedInHolesCount,
    rotatedCount,
  };
}
