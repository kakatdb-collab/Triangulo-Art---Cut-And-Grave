import { CadTextElement, LayerRole, Point2D, VectorPath } from '../types/cad';

/**
 * Procedural CAD Vector Font Engine for Laser Cutting & Engraving.
 * Supports Portuguese uppercase characters (normalized + accent strokes),
 * single-stroke CNC paths, thick block outlines, and stencil-safe contours.
 */
const GLYPH_STROKES: Record<string, number[][][]> = {
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.2, 0.65], [0.8, 0.65]]],
  B: [
    [[0, 1], [0, 0], [0.68, 0], [0.9, 0.14], [0.9, 0.34], [0.68, 0.48], [0, 0.48]],
    [[0.68, 0.48], [0.95, 0.64], [0.95, 0.85], [0.68, 1], [0, 1]],
  ],
  C: [[[0.95, 0.2], [0.72, 0], [0.25, 0], [0, 0.24], [0, 0.76], [0.25, 1], [0.72, 1], [0.95, 0.8]]],
  D: [[[0, 0], [0, 1], [0.62, 1], [0.98, 0.72], [0.98, 0.28], [0.62, 0], [0, 0]]],
  E: [[[0.95, 0], [0, 0], [0, 1], [0.95, 1]], [[0, 0.5], [0.75, 0.5]]],
  F: [[[0.95, 0], [0, 0], [0, 1]], [[0, 0.5], [0.75, 0.5]]],
  G: [[[0.95, 0.2], [0.72, 0], [0.25, 0], [0, 0.24], [0, 0.76], [0.25, 1], [0.78, 1], [0.98, 0.8], [0.98, 0.55], [0.54, 0.55]]],
  H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
  I: [[[0.2, 0], [0.8, 0]], [[0.5, 0], [0.5, 1]], [[0.2, 1], [0.8, 1]]],
  J: [[[0.2, 0], [0.9, 0]], [[0.65, 0], [0.65, 0.78], [0.45, 1], [0.16, 1], [0, 0.8]]],
  K: [[[0, 0], [0, 1]], [[0.95, 0], [0, 0.54], [0.98, 1]]],
  L: [[[0, 0], [0, 1], [0.95, 1]]],
  M: [[[0, 1], [0, 0], [0.5, 0.56], [1, 0], [1, 1]]],
  N: [[[0, 1], [0, 0], [1, 1], [1, 0]]],
  O: [[[0.25, 0], [0.75, 0], [1, 0.25], [1, 0.75], [0.75, 1], [0.25, 1], [0, 0.75], [0, 0.25], [0.25, 0]]],
  P: [[[0, 1], [0, 0], [0.72, 0], [0.98, 0.18], [0.98, 0.38], [0.72, 0.55], [0, 0.55]]],
  Q: [[[0.25, 0], [0.75, 0], [1, 0.25], [1, 0.75], [0.75, 1], [0.25, 1], [0, 0.75], [0, 0.25], [0.25, 0]], [[0.6, 0.7], [1, 1]]],
  R: [[[0, 1], [0, 0], [0.72, 0], [0.98, 0.18], [0.98, 0.38], [0.72, 0.54], [0, 0.54]], [[0.55, 0.54], [1, 1]]],
  S: [[[0.95, 0.18], [0.75, 0], [0.25, 0], [0.05, 0.18], [0.05, 0.34], [0.25, 0.49], [0.75, 0.51], [0.95, 0.68], [0.95, 0.84], [0.75, 1], [0.25, 1], [0.05, 0.82]]],
  T: [[[0, 0], [1, 0]], [[0.5, 0], [0.5, 1]]],
  U: [[[0, 0], [0, 0.76], [0.24, 1], [0.76, 1], [1, 0.76], [1, 0]]],
  V: [[[0, 0], [0.5, 1], [1, 0]]],
  W: [[[0, 0], [0.22, 1], [0.5, 0.45], [0.78, 1], [1, 0]]],
  X: [[[0, 0], [1, 1]], [[1, 0], [0, 1]]],
  Y: [[[0, 0], [0.5, 0.5], [1, 0]], [[0.5, 0.5], [0.5, 1]]],
  Z: [[[0, 0], [1, 0], [0, 1], [1, 1]]],
  '0': [[[0.22, 0], [0.78, 0], [1, 0.22], [1, 0.78], [0.78, 1], [0.22, 1], [0, 0.78], [0, 0.22], [0.22, 0]], [[0.18, 0.82], [0.82, 0.18]]],
  '1': [[[0.25, 0.2], [0.55, 0], [0.55, 1]], [[0.2, 1], [0.85, 1]]],
  '2': [[[0.05, 0.2], [0.25, 0], [0.75, 0], [0.95, 0.2], [0.95, 0.4], [0.05, 1], [0.95, 1]]],
  '3': [[[0.05, 0.15], [0.25, 0], [0.75, 0], [0.95, 0.18], [0.95, 0.35], [0.58, 0.5], [0.95, 0.65], [0.95, 0.82], [0.75, 1], [0.25, 1], [0.05, 0.85]]],
  '4': [[[0.75, 1], [0.75, 0], [0.05, 0.68], [0.95, 0.68]]],
  '5': [[[0.95, 0], [0.1, 0], [0.1, 0.45], [0.75, 0.45], [0.95, 0.62], [0.95, 0.82], [0.75, 1], [0.2, 1], [0.05, 0.85]]],
  '6': [[[0.85, 0.12], [0.65, 0], [0.25, 0], [0.05, 0.25], [0.05, 0.8], [0.25, 1], [0.75, 1], [0.95, 0.8], [0.95, 0.6], [0.75, 0.45], [0.05, 0.45]]],
  '7': [[[0.05, 0], [0.95, 0], [0.35, 1]]],
  '8': [[[0.25, 0.5], [0.08, 0.35], [0.08, 0.15], [0.25, 0], [0.75, 0], [0.92, 0.15], [0.92, 0.35], [0.75, 0.5], [0.25, 0.5], [0.05, 0.66], [0.05, 0.85], [0.25, 1], [0.75, 1], [0.95, 0.85], [0.95, 0.66], [0.75, 0.5]]],
  '9': [[[0.95, 0.52], [0.25, 0.52], [0.05, 0.38], [0.05, 0.18], [0.25, 0], [0.75, 0], [0.95, 0.2], [0.95, 0.8], [0.75, 1], [0.25, 1]]],
  '.': [[[0.44, 0.9], [0.56, 0.9], [0.56, 1], [0.44, 1], [0.44, 0.9]]],
  ',': [[[0.54, 0.88], [0.42, 1.06]]],
  '-': [[[0.15, 0.5], [0.85, 0.5]]],
  '+': [[[0.15, 0.5], [0.85, 0.5]], [[0.5, 0.18], [0.5, 0.82]]],
  '/': [[[0.15, 1], [0.85, 0]]],
  ':': [[[0.45, 0.28], [0.55, 0.28], [0.55, 0.38], [0.45, 0.38], [0.45, 0.28]], [[0.45, 0.72], [0.55, 0.72], [0.55, 0.82], [0.45, 0.82], [0.45, 0.72]]],
  '!': [[[0.5, 0], [0.5, 0.72]], [[0.45, 0.88], [0.55, 0.88], [0.55, 1], [0.45, 1], [0.45, 0.88]]],
  '?': [[[0.15, 0.22], [0.3, 0], [0.75, 0], [0.9, 0.2], [0.9, 0.38], [0.5, 0.58], [0.5, 0.74]], [[0.45, 0.88], [0.55, 0.88], [0.55, 1], [0.45, 1], [0.45, 0.88]]],
  '&': [[[0.95, 1], [0.18, 0.32], [0.18, 0.14], [0.35, 0], [0.65, 0], [0.78, 0.16], [0.68, 0.35], [0.08, 0.68], [0.08, 0.86], [0.3, 1], [0.68, 1], [0.98, 0.65]]],
  '#': [[[0.3, 0.05], [0.22, 0.95]], [[0.78, 0.05], [0.7, 0.95]], [[0.08, 0.35], [0.92, 0.35]], [[0.05, 0.65], [0.88, 0.65]]],
  '%': [[[0.1, 0.9], [0.9, 0.1]], [[0.1, 0.1], [0.3, 0.1], [0.3, 0.3], [0.1, 0.3], [0.1, 0.1]], [[0.7, 0.7], [0.9, 0.7], [0.9, 0.9], [0.7, 0.9], [0.7, 0.7]]],
};

// Portuguese accent marks overlaid on base character
const ACCENT_MAP: Record<string, { base: string; accent: number[][][] }> = {
  Á: { base: 'A', accent: [[[0.45, -0.06], [0.72, -0.22]]] },
  À: { base: 'A', accent: [[[0.55, -0.06], [0.28, -0.22]]] },
  Â: { base: 'A', accent: [[[0.25, -0.08], [0.5, -0.24], [0.75, -0.08]]] },
  Ã: { base: 'A', accent: [[[0.2, -0.1], [0.4, -0.22], [0.6, -0.08], [0.8, -0.2]]] },
  É: { base: 'E', accent: [[[0.45, -0.06], [0.72, -0.22]]] },
  Ê: { base: 'E', accent: [[[0.25, -0.08], [0.5, -0.24], [0.75, -0.08]]] },
  Í: { base: 'I', accent: [[[0.45, -0.06], [0.72, -0.22]]] },
  Ó: { base: 'O', accent: [[[0.45, -0.06], [0.72, -0.22]]] },
  Ô: { base: 'O', accent: [[[0.25, -0.08], [0.5, -0.24], [0.75, -0.08]]] },
  Õ: { base: 'O', accent: [[[0.2, -0.1], [0.4, -0.22], [0.6, -0.08], [0.8, -0.2]]] },
  Ú: { base: 'U', accent: [[[0.45, -0.06], [0.72, -0.22]]] },
  Ç: { base: 'C', accent: [[[0.5, 1.0], [0.45, 1.14], [0.62, 1.18], [0.54, 1.24]]] },
};

function offsetPolylineCapsule(pts: Point2D[], halfWidth: number, stencilGap = false): Point2D[] {
  if (pts.length < 2) return pts;
  const left: Point2D[] = [];
  const right: Point2D[] = [];

  for (let i = 0; i < pts.length; i++) {
    let nx = 0;
    let ny = 0;
    if (i < pts.length - 1) {
      const dx = pts[i + 1].x - pts[i].x;
      const dy = pts[i + 1].y - pts[i].y;
      const len = Math.hypot(dx, dy) || 1;
      nx += -dy / len;
      ny += dx / len;
    }
    if (i > 0) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      const len = Math.hypot(dx, dy) || 1;
      nx += -dy / len;
      ny += dx / len;
    }
    const nLen = Math.hypot(nx, ny) || 1;
    nx /= nLen;
    ny /= nLen;

    const shrink = stencilGap && (i === 0 || i === pts.length - 1) ? 0.72 : 1;
    left.push({
      x: Number((pts[i].x + nx * halfWidth * shrink).toFixed(3)),
      y: Number((pts[i].y + ny * halfWidth * shrink).toFixed(3)),
    });
    right.push({
      x: Number((pts[i].x - nx * halfWidth * shrink).toFixed(3)),
      y: Number((pts[i].y - ny * halfWidth * shrink).toFixed(3)),
    });
  }

  return [...left, ...right.reverse(), left[0]];
}

function rotatePoint(pt: Point2D, cx: number, cy: number, rad: number): Point2D {
  if (Math.abs(rad) < 0.0001) return pt;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  return {
    x: Number((cx + dx * cos - dy * sin).toFixed(3)),
    y: Number((cy + dx * sin + dy * cos).toFixed(3)),
  };
}

function layerIdForRole(role: LayerRole): string {
  if (role === 'cut') return 'layer-cut';
  if (role === 'engrave') return 'layer-engrave';
  return 'layer-score';
}

function bendPointOnArc(
  lx: number,
  ly: number,
  widthMm: number,
  arcBendDeg?: number,
  arcRadiusMm?: number
): Point2D {
  const rawBend = arcBendDeg ?? 0;
  if (!Number.isFinite(rawBend) || Math.abs(rawBend) < 0.5 || widthMm < 1) {
    return { x: lx, y: ly };
  }
  const bend = Math.max(-360, Math.min(360, rawBend));
  const absSweep = (Math.abs(bend) * Math.PI) / 180;
  const minR = Math.max(4, widthMm / (2 * Math.PI));
  const r =
    arcRadiusMm && Number.isFinite(arcRadiusMm) && arcRadiusMm >= minR
      ? arcRadiusMm
      : Math.max(minR, widthMm / Math.max(0.05, absSweep));
  const theta = (lx / Math.max(1, widthMm)) * absSweep;

  if (bend > 0) {
    // Rainbow arch (ends drop down in screen +Y, center of circle below text)
    const radial = Math.max(2, r - ly);
    return {
      x: radial * Math.sin(theta),
      y: r - radial * Math.cos(theta),
    };
  }
  // Smile curve (ends rise up in screen -Y, center of circle above text)
  const radial = Math.max(2, r + ly);
  return {
    x: radial * Math.sin(theta),
    y: -r + radial * Math.cos(theta),
  };
}

function subdivideStrokeForArc(pts: Point2D[], arcBendDeg?: number): Point2D[] {
  if (!arcBendDeg || Math.abs(arcBendDeg) < 0.5 || pts.length < 2) return pts;
  const out: Point2D[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = d > 1.5 ? Math.min(12, Math.ceil(d / 1.5)) : 1;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/**
 * Renders a CadTextElement into exact millimeter VectorPaths (sheet-space coordinates).
 */
export function buildTextElementPaths(el: CadTextElement): VectorPath[] {
  if (!el.enabled) return [];

  // When using a public laser font, installed PC font, or uploaded TTF/OTF font with vectorized paths
  if (
    el.fontSource &&
    el.fontSource !== 'cnc' &&
    Array.isArray(el.cachedNormalizedPaths) &&
    el.cachedNormalizedPaths.length > 0
  ) {
    const layerId = layerIdForRole(el.role);
    const cx = el.x + el.widthMm / 2;
    const cy = el.y + el.heightMm / 2;
    const rad = (el.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const project = (nx: number, ny: number): Point2D => {
      const rawLx = (nx - 0.5) * el.widthMm;
      const rawLy = (ny - 0.5) * el.heightMm;
      const bent = bendPointOnArc(rawLx, rawLy, el.widthMm, el.arcBendDeg, el.arcRadiusMm);
      const lx = bent.x;
      const ly = bent.y;
      if (Math.abs(el.rotationDeg) < 0.01) {
        return {
          x: Number((cx + lx).toFixed(3)),
          y: Number((cy + ly).toFixed(3)),
        };
      }
      return {
        x: Number((cx + lx * cos - ly * sin).toFixed(3)),
        y: Number((cy + lx * sin + ly * cos).toFixed(3)),
      };
    };

    return el.cachedNormalizedPaths
      .filter((np) => np.points.length >= 2)
      .map((np, idx) => ({
        id: `${el.id}-f${idx}`,
        layerId,
        role: el.role,
        closed: np.closed,
        isHole: el.role === 'cut' ? Boolean(np.isHole) : false,
        source: 'text',
        label: el.text,
        points: np.points.map((pt) => project(pt.x, pt.y)),
      }));
  }

  const raw = el.text.trim().toUpperCase().slice(0, 48);
  if (!raw) return [];

  const chars = Array.from(raw);
  const nonSpaceCount = chars.filter((c) => c !== ' ').length;
  if (nonSpaceCount === 0) return [];

  // Normalize character widths to fit cleanly inside el.widthMm x el.heightMm
  const unitsPerChar = 1;
  const gapUnit = 0.28;
  const spaceUnit = 0.65;
  let totalUnits = 0;
  chars.forEach((ch, idx) => {
    totalUnits += ch === ' ' ? spaceUnit : unitsPerChar;
    if (idx < chars.length - 1) totalUnits += gapUnit;
  });

  const charW = el.widthMm / Math.max(0.5, totalUnits);
  const charH = el.heightMm;
  const cx = el.x + el.widthMm / 2;
  const cy = el.y + el.heightMm / 2;
  const rad = (el.rotationDeg * Math.PI) / 180;
  const layerId = layerIdForRole(el.role);
  const strokeHalfW = Math.max(0.45, Math.min(charW * 0.14, charH * 0.085));

  const out: VectorPath[] = [];
  let cursorUnits = 0;

  chars.forEach((ch, idx) => {
    if (ch === ' ') {
      cursorUnits += spaceUnit + gapUnit;
      return;
    }

    const mapped = ACCENT_MAP[ch];
    const baseKey = mapped ? mapped.base : ch;
    const baseStrokes = GLYPH_STROKES[baseKey];
    const allStrokes = [
      ...(baseStrokes ?? []),
      ...(mapped ? mapped.accent : []),
    ];

    const gx0 = el.x + cursorUnits * charW;
    const gy0 = el.y;

    allStrokes.forEach((stroke, sIdx) => {
      const flatLocal = stroke.map(([ux, uy]) => ({
        x: gx0 + ux * charW,
        y: gy0 + uy * charH,
      }));
      const denseLocal = subdivideStrokeForArc(flatLocal, el.arcBendDeg);
      const worldPts = denseLocal.map((lp) => {
        const bent = bendPointOnArc(
          lp.x - cx,
          lp.y - cy,
          el.widthMm,
          el.arcBendDeg,
          el.arcRadiusMm
        );
        return rotatePoint(
          {
            x: Number((cx + bent.x).toFixed(3)),
            y: Number((cy + bent.y).toFixed(3)),
          },
          cx,
          cy,
          rad
        );
      });

      if (el.fontStyle === 'single-stroke') {
        out.push({
          id: `${el.id}-c${idx}-s${sIdx}`,
          layerId,
          role: el.role,
          closed: false,
          source: 'text',
          label: el.text,
          points: worldPts,
        });
      } else {
        // Closed thick contour (Block Outline or Stencil with safe gap on bridges)
        const isStencil = el.fontStyle === 'stencil';
        // For stencil, split long strokes or shorten ends slightly to leave wooden bridges
        const trimmedPts =
          isStencil && worldPts.length >= 2
            ? worldPts.map((p, pi) => {
                if (pi === 0) {
                  const nxt = worldPts[1];
                  return { x: p.x + (nxt.x - p.x) * 0.07, y: p.y + (nxt.y - p.y) * 0.07 };
                }
                if (pi === worldPts.length - 1) {
                  const prv = worldPts[pi - 1];
                  return { x: p.x + (prv.x - p.x) * 0.07, y: p.y + (prv.y - p.y) * 0.07 };
                }
                return p;
              })
            : worldPts;

        const capsule = offsetPolylineCapsule(trimmedPts, strokeHalfW, isStencil);
        out.push({
          id: `${el.id}-c${idx}-s${sIdx}`,
          layerId,
          role: el.role,
          closed: true,
          isHole: el.role === 'cut',
          source: 'text',
          label: el.text,
          points: capsule,
        });
      }
    });

    cursorUnits += unitsPerChar + gapUnit;
  });

  return out;
}
