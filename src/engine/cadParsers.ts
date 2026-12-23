import { CadPanel, LayerRole, Point2D, VectorPath } from '../types/cad';

export type Mat2D = [number, number, number, number, number, number]; // [a, b, c, d, e, f]

const IDENTITY_MAT: Mat2D = [1, 0, 0, 1, 0, 0];

export function multiplyMat2D(m1: Mat2D, m2: Mat2D): Mat2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

export function applyMat2D(pt: Point2D, m: Mat2D): Point2D {
  return {
    x: m[0] * pt.x + m[2] * pt.y + m[4],
    y: m[1] * pt.x + m[3] * pt.y + m[5],
  };
}

export function parseSvgTransform(raw: string | null | undefined): Mat2D {
  if (!raw || !raw.trim()) return IDENTITY_MAT;
  let mat: Mat2D = [...IDENTITY_MAT];
  const regex = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = match[2]
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter(Number.isFinite);

    let next: Mat2D = IDENTITY_MAT;
    if (fn === 'matrix' && nums.length >= 6) {
      next = [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
    } else if (fn === 'translate' && nums.length >= 1) {
      next = [1, 0, 0, 1, nums[0], nums[1] ?? 0];
    } else if (fn === 'scale' && nums.length >= 1) {
      const sx = nums[0];
      const sy = nums[1] ?? sx;
      next = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1];
        const cy = nums[2];
        const t1: Mat2D = [1, 0, 0, 1, cx, cy];
        const r: Mat2D = [c, s, -s, c, 0, 0];
        const t2: Mat2D = [1, 0, 0, 1, -cx, -cy];
        next = multiplyMat2D(multiplyMat2D(t1, r), t2);
      } else {
        next = [c, s, -s, c, 0, 0];
      }
    } else if (fn === 'skewx' && nums.length >= 1) {
      next = [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewy' && nums.length >= 1) {
      next = [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0];
    }
    mat = multiplyMat2D(mat, next);
  }
  return mat;
}

function parseRgbChannels(colorRaw: string): [number, number, number] | null {
  const c = colorRaw.trim().toLowerCase();
  if (!c || c === 'none' || c === 'transparent') return null;

  const hex3 = c.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (hex3) {
    return [
      parseInt(hex3[1] + hex3[1], 16),
      parseInt(hex3[2] + hex3[2], 16),
      parseInt(hex3[3] + hex3[3], 16),
    ];
  }
  const hex6 = c.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
  if (hex6) {
    return [parseInt(hex6[1], 16), parseInt(hex6[2], 16), parseInt(hex6[3], 16)];
  }
  const rgb = c.match(/^rgba?\(\s*([\d.]+)%?\s*,\s*([\d.]+)%?\s*,\s*([\d.]+)%?/i);
  if (rgb) {
    const isPct = c.includes('%');
    const mult = isPct ? 2.55 : 1;
    return [
      Math.round(parseFloat(rgb[1]) * mult),
      Math.round(parseFloat(rgb[2]) * mult),
      Math.round(parseFloat(rgb[3]) * mult),
    ];
  }
  if (c === 'blue' || c === 'navy' || c === 'royalblue' || c === 'cyan' || c === 'aqua') {
    return [0, 0, 255];
  }
  if (c === 'green' || c === 'lime' || c === 'emerald' || c === 'teal' || c === 'forestgreen') {
    return [0, 180, 0];
  }
  if (c === 'red' || c === 'crimson' || c === 'magenta') return [255, 0, 0];
  if (c === 'black') return [0, 0, 0];
  return null;
}

function isDarkOrBlackColor(colorRaw: string | null | undefined): boolean {
  const rgb = parseRgbChannels(colorRaw || '');
  if (!rgb) return false;
  const [r, g, b] = rgb;
  // Matches pure RGB black (#000000) and CorelDRAW/Illustrator CMYK black (#2B2A29, #1F1A17, #231F20, #373435)
  return r <= 70 && g <= 70 && b <= 70;
}

function isVisibleNonWhiteFill(fillRaw: string | null | undefined): boolean {
  const f = (fillRaw || '').trim().toLowerCase();
  if (!f || f === 'none' || f === 'transparent' || f === 'white' || f === '#fff' || f === '#ffffff') {
    return false;
  }
  const rgb = parseRgbChannels(f);
  if (rgb && rgb[0] >= 245 && rgb[1] >= 245 && rgb[2] >= 245) {
    return false;
  }
  return true;
}

function isExplicitCutStroke(strokeRaw: string | null | undefined): boolean {
  const rgb = parseRgbChannels(strokeRaw || '');
  if (!rgb) return false;
  const [r, g, b] = rgb;
  // Explicit red / magenta / orange cut stroke
  return r >= 150 && r > g + 50;
}

export function classifyColorToRole(stroke: string | null, fill: string | null): LayerRole {
  const s = (stroke || '').toLowerCase().trim();
  const f = (fill || '').toLowerCase().trim();

  // Solid black / dark fill ("preto chapado") -> always Engrave unless paired with an explicit red cut stroke
  if (isDarkOrBlackColor(f)) {
    if (isExplicitCutStroke(s)) {
      return 'cut';
    }
    return 'engrave';
  }

  const rgb = parseRgbChannels(s);
  if (rgb) {
    const [r, g, b] = rgb;
    // Blue / Cyan dominant -> Engrave
    if (b >= 120 && b > r + 40 && b >= g) {
      return 'engrave';
    }
    // Green dominant -> Score / Mark
    if (g >= 100 && g > r + 35 && g > b + 20) {
      return 'score';
    }
    // Red / Black hairline / Magenta / Orange -> Cut
    return 'cut';
  }

  if ((s === 'none' || !s) && isVisibleNonWhiteFill(f)) {
    return 'engrave';
  }
  return 'cut';
}

export function roleToLayerId(role: LayerRole): string {
  if (role === 'engrave') return 'layer-engrave';
  if (role === 'score') return 'layer-score';
  return 'layer-cut';
}

/**
 * Generates serpentine horizontal engraving fill scanlines inside one or more closed polygons
 * using the even-odd fill rule (automatically preserving interior holes like in letters O, A, B, 8).
 */
export function generateSolidFillHatchPaths(
  polygonsMm: Point2D[][],
  idPrefix: string,
  label?: string,
  spacingMm = 0.35
): VectorPath[] {
  const closedPolys = polygonsMm.filter((pts) => pts.length >= 3);
  if (closedPolys.length === 0) return [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const poly of closedPolys) {
    for (const pt of poly) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  const height = maxY - minY;
  const width = maxX - minX;
  if (!Number.isFinite(height) || height < 0.25 || width < 0.25) return [];

  // Keep engraving crisp while bounding scanline count for fast canvas/G-Code performance
  const stepY = Math.max(spacingMm, height / 220);
  const hatchPaths: VectorPath[] = [];
  let rowIdx = 0;

  for (let y = minY + stepY * 0.5; y < maxY - stepY * 0.15; y += stepY) {
    const xs: number[] = [];
    for (const poly of closedPolys) {
      const n = poly.length;
      for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        if (Math.abs(a.y - b.y) < 1e-7) continue;
        const yMin = Math.min(a.y, b.y);
        const yMax = Math.max(a.y, b.y);
        if (y >= yMin && y < yMax) {
          const t = (y - a.y) / (b.y - a.y);
          xs.push(a.x + t * (b.x - a.x));
        }
      }
    }

    if (xs.length < 2) {
      rowIdx++;
      continue;
    }

    xs.sort((a, b) => a - b);
    const reverse = rowIdx % 2 === 1;
    const pairs: Array<[number, number]> = [];
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = xs[k];
      const x1 = xs[k + 1];
      if (x1 - x0 >= 0.12) {
        pairs.push([x0, x1]);
      }
    }
    if (reverse) pairs.reverse();

    for (let s = 0; s < pairs.length; s++) {
      const [x0, x1] = pairs[s];
      const pStart = reverse ? { x: Number(x1.toFixed(3)), y: Number(y.toFixed(3)) } : { x: Number(x0.toFixed(3)), y: Number(y.toFixed(3)) };
      const pEnd = reverse ? { x: Number(x0.toFixed(3)), y: Number(y.toFixed(3)) } : { x: Number(x1.toFixed(3)), y: Number(y.toFixed(3)) };
      hatchPaths.push({
        id: `${idPrefix}-h-${rowIdx}-${s}`,
        layerId: 'layer-engrave',
        role: 'engrave',
        closed: false,
        source: 'artwork',
        label: label ? `${label} (Gravação)` : undefined,
        points: [pStart, pEnd],
      });
    }
    rowIdx++;
  }

  return hatchPaths;
}

function parseSvgCssStyleBlocks(doc: Document): Map<string, Record<string, string>> {
  const ruleMap = new Map<string, Record<string, string>>();
  doc.querySelectorAll('style').forEach((styleEl) => {
    const css = (styleEl.textContent || '').replace(/\/\*[\s\S]*?\*\//g, '');
    const ruleRegex = /([^{}]+)\{([^{}]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = ruleRegex.exec(css)) !== null) {
      const selectors = m[1].split(',').map((s) => s.trim()).filter(Boolean);
      const decls = parseStyleMap(m[2]);
      if (Object.keys(decls).length === 0) continue;
      for (const sel of selectors) {
        const key = sel.toLowerCase();
        ruleMap.set(key, { ...(ruleMap.get(key) ?? {}), ...decls });
      }
    }
  });
  return ruleMap;
}

function parseStyleMap(styleRaw: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!styleRaw) return out;
  for (const part of styleRaw.split(';')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (key && val) out[key] = val;
  }
  return out;
}

/**
 * Converts an SVG elliptical arc (endpoint parameterization) into polyline points.
 */
function sampleSvgArc(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  xAxisRotationDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  x2: number,
  y2: number
): Point2D[] {
  if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) return [{ x: x2, y: y2 }];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6) return [{ x: x2, y: y2 }];

  const phi = (xAxisRotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const rxSq = rx * rx;
  const rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;

  const lambda = x1pSq / rxSq + y1pSq / rySq;
  if (lambda > 1) {
    const sqrtL = Math.sqrt(lambda);
    rx *= sqrtL;
    ry *= sqrtL;
  }

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1pSq - ry2 * x1pSq);
  const den = rx2 * y1pSq + ry2 * x1pSq;
  const coef = (largeArcFlag === sweepFlag ? -1 : 1) * Math.sqrt(den > 1e-12 ? num / den : 0);

  const cxp = coef * ((rx * y1p) / ry);
  const cyp = coef * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const cosVal = Math.max(-1, Math.min(1, len > 1e-12 ? dot / len : 1));
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    return sign * Math.acos(cosVal);
  };

  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry
  );
  if (sweepFlag === 0 && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweepFlag === 1 && dTheta < 0) dTheta += Math.PI * 2;

  const steps = Math.max(8, Math.min(64, Math.ceil((Math.abs(dTheta) / (Math.PI * 2)) * 48)));
  const pts: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const angle = theta1 + (dTheta * i) / steps;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    pts.push({
      x: cx + cosPhi * rx * cosA - sinPhi * ry * sinA,
      y: cy + sinPhi * rx * cosA + cosPhi * ry * sinA,
    });
  }
  return pts;
}

export function parseSvgPathData(d: string): Array<{ points: Point2D[]; closed: boolean }> {
  const subpaths: Array<{ points: Point2D[]; closed: boolean }> = [];
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return subpaths;

  let idx = 0;
  let cmd = '';
  let prevCmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrlX = 0;
  let lastCtrlY = 0;
  let current: Point2D[] = [];

  const nextNum = () => {
    const val = parseFloat(tokens[idx++]);
    return Number.isFinite(val) ? val : 0;
  };

  const flush = (closed: boolean) => {
    if (current.length >= 2) {
      subpaths.push({ points: current, closed });
    }
    current = [];
  };

  while (idx < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[idx])) {
      cmd = tokens[idx++];
    } else if (!cmd) {
      idx++;
      continue;
    }

    if (cmd === 'M' || cmd === 'm') {
      flush(false);
      const x = nextNum();
      const y = nextNum();
      cx = cmd === 'm' ? cx + x : x;
      cy = cmd === 'm' ? cy + y : y;
      sx = cx;
      sy = cy;
      lastCtrlX = cx;
      lastCtrlY = cy;
      current = [{ x: cx, y: cy }];
      prevCmd = cmd;
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      const x = nextNum();
      const y = nextNum();
      cx = cmd === 'l' ? cx + x : x;
      cy = cmd === 'l' ? cy + y : y;
      lastCtrlX = cx;
      lastCtrlY = cy;
      current.push({ x: cx, y: cy });
      prevCmd = cmd;
    } else if (cmd === 'H' || cmd === 'h') {
      const x = nextNum();
      cx = cmd === 'h' ? cx + x : x;
      lastCtrlX = cx;
      lastCtrlY = cy;
      current.push({ x: cx, y: cy });
      prevCmd = cmd;
    } else if (cmd === 'V' || cmd === 'v') {
      const y = nextNum();
      cy = cmd === 'v' ? cy + y : y;
      lastCtrlX = cx;
      lastCtrlY = cy;
      current.push({ x: cx, y: cy });
      prevCmd = cmd;
    } else if (cmd === 'C' || cmd === 'c') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x2 = nextNum();
      const y2 = nextNum();
      const x = nextNum();
      const y = nextNum();
      const p0 = { x: cx, y: cy };
      const p1 = { x: cmd === 'c' ? cx + x1 : x1, y: cmd === 'c' ? cy + y1 : y1 };
      const p2 = { x: cmd === 'c' ? cx + x2 : x2, y: cmd === 'c' ? cy + y2 : y2 };
      const p3 = { x: cmd === 'c' ? cx + x : x, y: cmd === 'c' ? cy + y : y };
      const steps = 12;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        current.push({
          x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
          y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
        });
      }
      lastCtrlX = p2.x;
      lastCtrlY = p2.y;
      cx = p3.x;
      cy = p3.y;
      prevCmd = cmd;
    } else if (cmd === 'S' || cmd === 's') {
      const x2 = nextNum();
      const y2 = nextNum();
      const x = nextNum();
      const y = nextNum();
      const p0 = { x: cx, y: cy };
      const reflect = /[CcSs]/.test(prevCmd);
      const p1 = reflect
        ? { x: 2 * cx - lastCtrlX, y: 2 * cy - lastCtrlY }
        : { x: cx, y: cy };
      const p2 = { x: cmd === 's' ? cx + x2 : x2, y: cmd === 's' ? cy + y2 : y2 };
      const p3 = { x: cmd === 's' ? cx + x : x, y: cmd === 's' ? cy + y : y };
      const steps = 12;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        current.push({
          x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
          y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
        });
      }
      lastCtrlX = p2.x;
      lastCtrlY = p2.y;
      cx = p3.x;
      cy = p3.y;
      prevCmd = cmd;
    } else if (cmd === 'Q' || cmd === 'q') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x = nextNum();
      const y = nextNum();
      const p0 = { x: cx, y: cy };
      const p1 = { x: cmd === 'q' ? cx + x1 : x1, y: cmd === 'q' ? cy + y1 : y1 };
      const p2 = { x: cmd === 'q' ? cx + x : x, y: cmd === 'q' ? cy + y : y };
      const steps = 10;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        current.push({
          x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
          y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
        });
      }
      lastCtrlX = p1.x;
      lastCtrlY = p1.y;
      cx = p2.x;
      cy = p2.y;
      prevCmd = cmd;
    } else if (cmd === 'T' || cmd === 't') {
      const x = nextNum();
      const y = nextNum();
      const p0 = { x: cx, y: cy };
      const reflect = /[QqTt]/.test(prevCmd);
      const p1 = reflect
        ? { x: 2 * cx - lastCtrlX, y: 2 * cy - lastCtrlY }
        : { x: cx, y: cy };
      const p2 = { x: cmd === 't' ? cx + x : x, y: cmd === 't' ? cy + y : y };
      const steps = 10;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        current.push({
          x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
          y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
        });
      }
      lastCtrlX = p1.x;
      lastCtrlY = p1.y;
      cx = p2.x;
      cy = p2.y;
      prevCmd = cmd;
    } else if (cmd === 'A' || cmd === 'a') {
      const rx = nextNum();
      const ry = nextNum();
      const xRot = nextNum();
      const largeArc = nextNum();
      const sweep = nextNum();
      const x = nextNum();
      const y = nextNum();
      const tx = cmd === 'a' ? cx + x : x;
      const ty = cmd === 'a' ? cy + y : y;
      const arcPts = sampleSvgArc(cx, cy, rx, ry, xRot, largeArc ? 1 : 0, sweep ? 1 : 0, tx, ty);
      current.push(...arcPts);
      cx = tx;
      cy = ty;
      lastCtrlX = cx;
      lastCtrlY = cy;
      prevCmd = cmd;
    } else if (cmd === 'Z' || cmd === 'z') {
      if (current.length > 0) {
        const last = current[current.length - 1];
        if (Math.hypot(last.x - sx, last.y - sy) > 1e-4) {
          current.push({ x: sx, y: sy });
        }
      }
      cx = sx;
      cy = sy;
      lastCtrlX = cx;
      lastCtrlY = cy;
      flush(true);
      prevCmd = cmd;
      cmd = '';
    } else {
      idx++;
    }
  }
  flush(false);
  return subpaths;
}

function isEffectivelyOpenCut(p: VectorPath): boolean {
  if (p.ignored || p.role !== 'cut' || p.points.length < 2) return false;
  if (p.source === 'pattern' && (p.label === 'open-pattern-slit' || p.id.includes('-pat-living-hinge-'))) {
    return false;
  }
  if (!p.closed) return true;
  const f = p.points[0];
  const l = p.points[p.points.length - 1];
  return Math.hypot(f.x - l.x, f.y - l.y) > 0.06;
}

function pointMatchesSeg(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D,
  tol = 0.15
): boolean {
  const direct =
    Math.hypot(a1.x - b1.x, a1.y - b1.y) <= tol && Math.hypot(a2.x - b2.x, a2.y - b2.y) <= tol;
  if (direct) return true;
  const rev =
    Math.hypot(a1.x - b2.x, a1.y - b2.y) <= tol && Math.hypot(a2.x - b1.x, a2.y - b1.y) <= tol;
  return rev;
}

/**
 * OpenCAMStudio-inspired Contour Chaining:
 * 1) Deduplicates 2-point cut lines overlapping existing segments (prevents A->B->A backtracking folds).
 * 2) Stitches open adjacent cut segments by closest endpoint within toleranceMm.
 * 3) Preserves sharp corners when bridging gaps > 0.35 mm.
 */
export function chainOpenContours(paths: VectorPath[], toleranceMm = 0.2): VectorPath[] {
  const closedOrOther: VectorPath[] = [];
  const openRaw: VectorPath[] = [];

  for (const p of paths) {
    if (p.ignored || p.role !== 'cut' || p.points.length < 2 || !isEffectivelyOpenCut(p)) {
      closedOrOther.push(p);
    } else {
      openRaw.push({ ...p, points: [...p.points] });
    }
  }

  // Collect reference segments from closed cuts and multi-point open paths first
  const seenSegs: Array<[Point2D, Point2D]> = [];
  const registerPathSegs = (pts: Point2D[]) => {
    for (let i = 1; i < pts.length; i++) {
      if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) >= 0.05) {
        seenSegs.push([pts[i - 1], pts[i]]);
      }
    }
  };
  for (const p of closedOrOther) {
    if (!p.ignored && p.role === 'cut' && p.points.length >= 2) {
      registerPathSegs(p.points);
    }
  }
  const openMulti = openRaw.filter((p) => p.points.length >= 3);
  const openLines = openRaw.filter((p) => p.points.length === 2);
  for (const p of openMulti) {
    registerPathSegs(p.points);
  }

  // Filter out 2-point cut lines that exactly duplicate an already-present segment
  const openQueue: VectorPath[] = [...openMulti];
  for (const line of openLines) {
    const a = line.points[0];
    const b = line.points[1];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.05) continue;
    const isDup = seenSegs.some(([s1, s2]) => pointMatchesSeg(a, b, s1, s2, 0.15));
    if (!isDup) {
      seenSegs.push([a, b]);
      openQueue.push(line);
    }
  }

  const snapTol = 0.35;
  const chained: VectorPath[] = [];
  while (openQueue.length > 0) {
    const base = openQueue.shift()!;
    let merged = true;
    while (merged) {
      merged = false;
      const tail = base.points[base.points.length - 1];
      const head = base.points[0];

      let bestIdx = -1;
      let bestMode: 'th' | 'tt' | 'ht' | 'hh' = 'th';
      let bestDist = Infinity;

      for (let i = 0; i < openQueue.length; i++) {
        const cand = openQueue[i];
        const cHead = cand.points[0];
        const cTail = cand.points[cand.points.length - 1];

        const dTH = Math.hypot(tail.x - cHead.x, tail.y - cHead.y);
        if (dTH <= toleranceMm && dTH < bestDist) {
          bestDist = dTH; bestIdx = i; bestMode = 'th';
        }
        const dTT = Math.hypot(tail.x - cTail.x, tail.y - cTail.y);
        if (dTT <= toleranceMm && dTT < bestDist) {
          bestDist = dTT; bestIdx = i; bestMode = 'tt';
        }
        const dHT = Math.hypot(head.x - cTail.x, head.y - cTail.y);
        if (dHT <= toleranceMm && dHT < bestDist) {
          bestDist = dHT; bestIdx = i; bestMode = 'ht';
        }
        const dHH = Math.hypot(head.x - cHead.x, head.y - cHead.y);
        if (dHH <= toleranceMm && dHH < bestDist) {
          bestDist = dHH; bestIdx = i; bestMode = 'hh';
        }
      }

      if (bestIdx >= 0) {
        const cand = openQueue.splice(bestIdx, 1)[0];
        const candFwd = cand.points;
        const candRev = [...cand.points].reverse();
        const isSnap = bestDist <= snapTol;

        if (bestMode === 'th') {
          if (isSnap) {
            const cH = candFwd[0];
            base.points[base.points.length - 1] = {
              x: (tail.x + cH.x) / 2,
              y: (tail.y + cH.y) / 2,
            };
            base.points.push(...candFwd.slice(1));
          } else {
            base.points.push(...candFwd);
          }
        } else if (bestMode === 'tt') {
          if (isSnap) {
            const cT = candRev[0];
            base.points[base.points.length - 1] = {
              x: (tail.x + cT.x) / 2,
              y: (tail.y + cT.y) / 2,
            };
            base.points.push(...candRev.slice(1));
          } else {
            base.points.push(...candRev);
          }
        } else if (bestMode === 'ht') {
          if (isSnap) {
            const cT = candFwd[candFwd.length - 1];
            const mid = { x: (head.x + cT.x) / 2, y: (head.y + cT.y) / 2 };
            base.points = [...candFwd.slice(0, -1), mid, ...base.points.slice(1)];
          } else {
            base.points = [...candFwd, ...base.points];
          }
        } else {
          if (isSnap) {
            const cH = candRev[candRev.length - 1];
            const mid = { x: (head.x + cH.x) / 2, y: (head.y + cH.y) / 2 };
            base.points = [...candRev.slice(0, -1), mid, ...base.points.slice(1)];
          } else {
            base.points = [...candRev, ...base.points];
          }
        }
        merged = true;
      }
    }
    const first = base.points[0];
    const last = base.points[base.points.length - 1];
    const endGap = Math.hypot(first.x - last.x, first.y - last.y);
    if (base.points.length >= 3 && endGap <= toleranceMm) {
      if (endGap <= snapTol) {
        base.points[base.points.length - 1] = { ...first };
      } else {
        base.points.push({ ...first });
      }
      base.closed = true;
    }
    chained.push(base);
  }

  return [...closedOrOther, ...chained];
}

export function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface BBox2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  area: number;
}

function getPathBBox(points: Point2D[]): BBox2D {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, area: 0 };
  }
  const width = maxX - minX;
  const height = maxY - minY;
  return { minX, minY, maxX, maxY, width, height, area: width * height };
}

function polygonAbsArea(points: Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < points.length - 1; i++) {
    sum += points[i].x * points[i + 1].y - points[i + 1].x * points[i].y;
  }
  return Math.abs(sum) * 0.5;
}

function getPathSamplePoint(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / points.length, y: sy / points.length };
}

/**
 * OpenCAMStudio-inspired Hole Nesting:
 * Marks closed paths contained inside another closed path as isHole=true so inner cuts execute first.
 */
export function tagInnerHoles(paths: VectorPath[]): VectorPath[] {
  const closedCuts = paths
    .filter((p) => p.role === 'cut' && p.closed && p.points.length >= 3)
    .map((p) => ({ path: p, bbox: getPathBBox(p.points) }));

  return paths.map((p) => {
    if (p.role !== 'cut' || !p.closed || p.points.length < 3) return p;
    const sample = p.points[0];
    let depth = 0;
    for (const other of closedCuts) {
      if (other.path.id === p.id) continue;
      if (
        sample.x < other.bbox.minX ||
        sample.x > other.bbox.maxX ||
        sample.y < other.bbox.minY ||
        sample.y > other.bbox.maxY
      ) {
        continue;
      }
      if (pointInPolygon(sample, other.path.points)) {
        depth++;
      }
    }
    return { ...p, isHole: depth % 2 === 1 };
  });
}

function buildNormalizedPanel(
  paths: VectorPath[],
  label: string,
  panelId: string,
  globalMinX: number,
  globalMinY: number
): CadPanel {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const path of paths) {
    for (const pt of path.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }

  const normalized = paths.map((path) => ({
    ...path,
    points: path.points.map((pt) => ({
      x: Number((pt.x - minX).toFixed(3)),
      y: Number((pt.y - minY).toFixed(3)),
    })),
  }));

  const widthMm = Number(Math.max(1, maxX - minX).toFixed(2));
  const heightMm = Number(Math.max(1, maxY - minY).toFixed(2));
  const nestedX = Number(Math.max(5, minX - globalMinX + 10).toFixed(2));
  const nestedY = Number(Math.max(5, minY - globalMinY + 10).toFixed(2));

  return {
    id: panelId,
    label,
    widthMm,
    heightMm,
    nestedX,
    nestedY,
    sheetIndex: 0,
    paths: normalized,
    transform3D: {
      position: [0, 1.5, 0],
      rotation: [-Math.PI / 2, 0, 0],
      explodeVector: [0, 0, 0],
    },
  };
}

export interface DecomposeOptions {
  splitParts?: boolean;
  chainToleranceMm?: number;
  maxParts?: number;
}

const GENERIC_LABEL_RE = /^(path|rect|circle|ellipse|polygon|polyline|line|g|group|layer|svg|dxf|obj|defpoints|cut|0|unnamed|svg-p|dxf-p)[-_\s\d]*$/i;

function cleanImportedPartLabel(raw?: string): string | undefined {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length < 2) return undefined;
  if (GENERIC_LABEL_RE.test(trimmed)) return undefined;
  return trimmed;
}

function dedupeOverlappingClosedPaths(paths: VectorPath[]): VectorPath[] {
  const seen: Array<{ role: string; closed: boolean; bbox: ReturnType<typeof getPathBBox>; area: number; len: number }> = [];
  const out: VectorPath[] = [];
  for (const p of paths) {
    if (!p.closed || p.points.length < 3) {
      out.push(p);
      continue;
    }
    const bbox = getPathBBox(p.points);
    const area = polygonAbsArea(p.points);
    const dup = seen.some(
      (s) =>
        s.role === p.role &&
        s.closed &&
        Math.abs(s.bbox.minX - bbox.minX) < 0.15 &&
        Math.abs(s.bbox.minY - bbox.minY) < 0.15 &&
        Math.abs(s.bbox.maxX - bbox.maxX) < 0.15 &&
        Math.abs(s.bbox.maxY - bbox.maxY) < 0.15 &&
        Math.abs(s.area - area) < Math.max(0.5, area * 0.01) &&
        Math.abs(s.len - p.points.length) <= 2
    );
    if (dup) continue;
    seen.push({ role: p.role, closed: p.closed, bbox, area, len: p.points.length });
    out.push(p);
  }
  return out;
}

function autoCloseNearLoops(paths: VectorPath[], maxGapMm: number): VectorPath[] {
  return paths.map((p) => {
    if (p.closed || p.points.length < 3) return p;
    const f = p.points[0];
    const l = p.points[p.points.length - 1];
    if (Math.hypot(f.x - l.x, f.y - l.y) <= maxGapMm) {
      return { ...p, closed: true, points: [...p.points, { x: f.x, y: f.y }] };
    }
    return p;
  });
}

function clusterPathsSpatially(paths: VectorPath[], gapMm: number): VectorPath[][] {
  const n = paths.length;
  if (n === 0) return [];
  const boxes = paths.map((p) => getPathBBox(p.points));
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let i = 0; i < n; i++) {
    const bi = boxes[i];
    for (let j = i + 1; j < n; j++) {
      const bj = boxes[j];
      if (
        bi.minX - gapMm <= bj.maxX &&
        bi.maxX + gapMm >= bj.minX &&
        bi.minY - gapMm <= bj.maxY &&
        bi.maxY + gapMm >= bj.minY
      ) {
        unite(i, j);
      }
    }
  }

  const groups = new Map<number, VectorPath[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(paths[i]);
  }
  return Array.from(groups.values());
}

/**
 * Decomposes raw 2D vector paths from external CAD/vector files into individual editable CadPanel pieces,
 * keeping inner holes and interior engravings/scores attached to their owning piece while preserving
 * original relative 2D layout positions.
 */
export function decomposePathsIntoPanels(
  rawPaths: VectorPath[],
  baseLabel: string,
  options?: DecomposeOptions
): CadPanel[] {
  const valid = dedupeOverlappingClosedPaths(rawPaths.filter((p) => p.points.length >= 2));
  if (valid.length === 0) return [];

  let chained = tagInnerHoles(chainOpenContours(valid, options?.chainToleranceMm ?? 0.2));

  const splitParts = options?.splitParts !== false;
  const maxParts = options?.maxParts ?? 240;
  const stamp = Date.now();

  // Progressive chaining fallback when open DXF/SVG segments fail to close at 0.2mm
  if (splitParts) {
    const countClosedCuts = (ps: VectorPath[]) =>
      ps.filter((p) => {
        if (p.role !== 'cut' || !p.closed || p.points.length < 3) return false;
        const b = getPathBBox(p.points);
        return b.width >= 1.5 && b.height >= 1.5;
      }).length;

    const openCutCount = chained.filter((p) => p.role === 'cut' && !p.closed).length;
    if (countClosedCuts(chained) <= 1 && openCutCount >= 2) {
      for (const tol of [0.8, 1.8]) {
        const retried = tagInnerHoles(autoCloseNearLoops(chainOpenContours(valid, tol), tol));
        if (countClosedCuts(retried) >= 2) {
          chained = retried;
          break;
        }
      }
    }
  }

  let globalMinX = Infinity;
  let globalMinY = Infinity;
  let globalMaxX = -Infinity;
  let globalMaxY = -Infinity;
  for (const path of chained) {
    for (const pt of path.points) {
      if (pt.x < globalMinX) globalMinX = pt.x;
      if (pt.y < globalMinY) globalMinY = pt.y;
      if (pt.x > globalMaxX) globalMaxX = pt.x;
      if (pt.y > globalMaxY) globalMaxY = pt.y;
    }
  }
  if (!Number.isFinite(globalMinX)) {
    globalMinX = 0;
    globalMinY = 0;
    globalMaxX = 100;
    globalMaxY = 100;
  }

  if (!splitParts) {
    return [buildNormalizedPanel(chained, baseLabel, `imported-${stamp}-0`, globalMinX, globalMinY)];
  }

  // Detect & separate enclosing outer sheet/artboard border wrapping >= 2 real inner pieces
  const extractedFramePaths: VectorPath[] = [];
  const getOuterCutCandidates = (ps: VectorPath[]) =>
    ps
      .filter((p) => p.role === 'cut' && p.closed && !p.isHole && p.points.length >= 3)
      .map((p) => ({
        path: p,
        bbox: getPathBBox(p.points),
        polyArea: polygonAbsArea(p.points),
      }))
      .filter((entry) => entry.bbox.width >= 1.5 && entry.bbox.height >= 1.5);

  let outerCandidates = getOuterCutCandidates(chained);
  let workingPaths = chained;

  // Check the single largest closed cut path as a potential sheet/artboard border
  // (works even when inner pieces themselves have holes at nesting depth 2!)
  const allClosedCuts = workingPaths
    .filter((p) => p.role === 'cut' && p.closed && p.points.length >= 3)
    .map((p) => ({
      path: p,
      bbox: getPathBBox(p.points),
      polyArea: polygonAbsArea(p.points),
    }))
    .filter((entry) => entry.bbox.width >= 1.5 && entry.bbox.height >= 1.5)
    .sort((a, b) => b.polyArea - a.polyArea);

  if (allClosedCuts.length >= 3) {
    const frame = allClosedCuts[0];
    const innerPieces = allClosedCuts
      .slice(1)
      .filter((e) => e.bbox.width >= 8 && e.bbox.height >= 8);

    const insideFrame = innerPieces.filter((e) => {
      const mid = getPathSamplePoint(e.path.points);
      return (
        mid.x >= frame.bbox.minX &&
        mid.x <= frame.bbox.maxX &&
        mid.y >= frame.bbox.minY &&
        mid.y <= frame.bbox.maxY &&
        pointInPolygon(mid, frame.path.points)
      );
    });

    if (insideFrame.length >= 2) {
      const isSimpleRect =
        frame.bbox.area > 0 &&
        frame.polyArea / frame.bbox.area >= 0.94 &&
        frame.path.points.length <= 7;
      const totalSpanW = Math.max(1, globalMaxX - globalMinX);
      const totalSpanH = Math.max(1, globalMaxY - globalMinY);
      const wrapsWholeSheet =
        frame.bbox.width >= totalSpanW * 0.92 && frame.bbox.height >= totalSpanH * 0.92;
      const innerAreaSum = insideFrame.reduce((acc, e) => acc + e.polyArea, 0);
      // Require >= 2 disjoint inner contours AND at least one is >= 5% of frame width or wraps a whole sheet
      const hasDisjointPair = (() => {
        for (let i = 0; i < insideFrame.length; i++) {
          for (let j = i + 1; j < insideFrame.length; j++) {
            const a = insideFrame[i].bbox;
            const b = insideFrame[j].bbox;
            const overlaps =
              a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
            if (!overlaps) return true;
          }
        }
        return false;
      })();

      if (
        hasDisjointPair &&
        wrapsWholeSheet &&
        (isSimpleRect || innerAreaSum < frame.polyArea * 0.85)
      ) {
        // Ensure at least one inner contour isn't just a tiny hole inside a legitimate panel:
        // a sheet border has >= 2 disjoint inner contours occupying < 65% of the frame area combined
        const topInnerOnly = insideFrame.filter((e) => {
          const mid = getPathSamplePoint(e.path.points);
          return !insideFrame.some(
            (o) =>
              o.path.id !== e.path.id &&
              o.polyArea > e.polyArea * 1.05 &&
              pointInPolygon(mid, o.path.points)
          );
        });
        const topInnerAreaSum = topInnerOnly.reduce((acc, e) => acc + e.polyArea, 0);
        if (topInnerOnly.length >= 2 && topInnerAreaSum < frame.polyArea * 0.82) {
          extractedFramePaths.push(frame.path);
          workingPaths = tagInnerHoles(workingPaths.filter((p) => p.id !== frame.path.id));
          outerCandidates = getOuterCutCandidates(workingPaths);
        }
      }
    }
  }

  // Fallback: if <= 1 closed cut contour, try closed contours of ANY role (black/blue SVG outlines)
  if (outerCandidates.length <= 1) {
    const anyRoleClosed = workingPaths
      .filter((p) => p.closed && p.points.length >= 3)
      .map((p) => ({
        path: p,
        bbox: getPathBBox(p.points),
        polyArea: polygonAbsArea(p.points),
      }))
      .filter((entry) => entry.bbox.width >= 3 && entry.bbox.height >= 3);

    const topLevelAny = anyRoleClosed.filter((cand) => {
      const sample = getPathSamplePoint(cand.path.points);
      return !anyRoleClosed.some(
        (other) =>
          other.path.id !== cand.path.id &&
          other.polyArea > cand.polyArea * 1.05 &&
          sample.x >= other.bbox.minX &&
          sample.x <= other.bbox.maxX &&
          sample.y >= other.bbox.minY &&
          sample.y <= other.bbox.maxY &&
          pointInPolygon(sample, other.path.points)
      );
    });

    if (topLevelAny.length >= 2 && topLevelAny.length <= maxParts) {
      outerCandidates = topLevelAny;
    }
  }

  // Spatial clustering fallback when contours are open strokes or dense non-cut artwork
  if (outerCandidates.length <= 1 || outerCandidates.length > maxParts) {
    if (workingPaths.length >= 2 && outerCandidates.length <= 1) {
      const clusters = clusterPathsSpatially(workingPaths, 2.0)
        .map((c) => {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const p of c) {
            for (const pt of p.points) {
              if (pt.x < minX) minX = pt.x;
              if (pt.y < minY) minY = pt.y;
              if (pt.x > maxX) maxX = pt.x;
              if (pt.y > maxY) maxY = pt.y;
            }
          }
          return { paths: c, minX, minY, w: maxX - minX, h: maxY - minY };
        })
        .filter((c) => c.w >= 3 || c.h >= 3);

      if (clusters.length >= 2 && clusters.length <= maxParts) {
        clusters.sort((a, b) => {
          const rowDiff = Math.round(a.minY / 25) - Math.round(b.minY / 25);
          return rowDiff !== 0 ? rowDiff : a.minX - b.minX;
        });
        const panels = clusters.map((c, idx) => {
          const explicit = cleanImportedPartLabel(c.paths[0]?.label);
          const lbl = explicit ?? `${baseLabel} · Peça ${idx + 1}`;
          return buildNormalizedPanel(c.paths, lbl, `imported-${stamp}-c${idx}`, globalMinX, globalMinY);
        });
        if (extractedFramePaths.length > 0) {
          panels.push(
            buildNormalizedPanel(
              extractedFramePaths,
              `${baseLabel} · Moldura Externa`,
              `imported-${stamp}-frame`,
              globalMinX,
              globalMinY
            )
          );
        }
        return panels;
      }
    }
    return [buildNormalizedPanel(chained, baseLabel, `imported-${stamp}-0`, globalMinX, globalMinY)];
  }

  // Sort smallest-area first for exact innermost container lookup
  const sortedByArea = [...outerCandidates].sort((a, b) => a.polyArea - b.polyArea);

  // Create piece buckets keyed by outer path id
  const buckets = new Map<string, { outer: typeof outerCandidates[number]; paths: VectorPath[] }>();
  for (const outer of outerCandidates) {
    buckets.set(outer.path.id, { outer, paths: [outer.path] });
  }

  const orphans: VectorPath[] = [];

  for (const path of workingPaths) {
    if (buckets.has(path.id)) continue;

    const pBBox = getPathBBox(path.points);
    const sampleA = path.points[0];
    const sampleMid = getPathSamplePoint(path.points);

    let ownerId: string | null = null;

    // Pass 1: exact polygon containment (smallest enclosing outer contour)
    for (const cand of sortedByArea) {
      const b = cand.bbox;
      if (
        sampleA.x >= b.minX - 0.5 &&
        sampleA.x <= b.maxX + 0.5 &&
        sampleA.y >= b.minY - 0.5 &&
        sampleA.y <= b.maxY + 0.5
      ) {
        if (
          pointInPolygon(sampleA, cand.path.points) ||
          pointInPolygon(sampleMid, cand.path.points)
        ) {
          ownerId = cand.path.id;
          break;
        }
      }
    }

    // Pass 2: bounding-box containment fallback (for text/engrave touches near edge)
    if (!ownerId) {
      for (const cand of sortedByArea) {
        const b = cand.bbox;
        if (
          pBBox.minX >= b.minX - 1 &&
          pBBox.maxX <= b.maxX + 1 &&
          pBBox.minY >= b.minY - 1 &&
          pBBox.maxY <= b.maxY + 1
        ) {
          ownerId = cand.path.id;
          break;
        }
      }
    }

    // Pass 3: attach nearby engrave/score detail within 2.5mm of an outer contour
    if (!ownerId && path.role !== 'cut') {
      for (const cand of sortedByArea) {
        const b = cand.bbox;
        if (
          sampleMid.x >= b.minX - 2.5 &&
          sampleMid.x <= b.maxX + 2.5 &&
          sampleMid.y >= b.minY - 2.5 &&
          sampleMid.y <= b.maxY + 2.5
        ) {
          ownerId = cand.path.id;
          break;
        }
      }
    }

    if (ownerId) {
      buckets.get(ownerId)!.paths.push(path);
    } else {
      orphans.push(path);
    }
  }

  // Sort pieces top-to-bottom, left-to-right for predictable numbering
  const orderedBuckets = Array.from(buckets.values()).sort((a, b) => {
    const rowDiff = Math.round(a.outer.bbox.minY / 25) - Math.round(b.outer.bbox.minY / 25);
    if (rowDiff !== 0) return rowDiff;
    return a.outer.bbox.minX - b.outer.bbox.minX;
  });

  const panels: CadPanel[] = orderedBuckets.map((bucket, idx) => {
    const explicitLabel = cleanImportedPartLabel(bucket.outer.path.label);
    const label = explicitLabel ?? `${baseLabel} · Peça ${idx + 1}`;
    return buildNormalizedPanel(
      bucket.paths,
      label,
      `imported-${stamp}-${idx}`,
      globalMinX,
      globalMinY
    );
  });

  // Cluster remaining orphans spatially instead of dumping everything into one bucket
  if (orphans.length > 0) {
    const orphanClusters = clusterPathsSpatially(orphans, 3.0);
    orphanClusters.forEach((cluster, cIdx) => {
      const label =
        orphanClusters.length === 1
          ? `${baseLabel} · Detalhes`
          : `${baseLabel} · Detalhe ${cIdx + 1}`;
      panels.push(
        buildNormalizedPanel(
          cluster,
          label,
          `imported-${stamp}-orphan-${cIdx}`,
          globalMinX,
          globalMinY
        )
      );
    });
  }

  if (extractedFramePaths.length > 0) {
    panels.push(
      buildNormalizedPanel(
        extractedFramePaths,
        `${baseLabel} · Moldura Externa`,
        `imported-${stamp}-frame`,
        globalMinX,
        globalMinY
      )
    );
  }

  return panels;
}

/** Fast check whether a single CadPanel holds multiple independent pieces or islands that can be split. */
export function canSplitPanelIntoParts(panel: CadPanel): boolean {
  const nonPattern = panel.paths.filter((p) => !p.ignored && p.source !== 'pattern' && p.points.length >= 2);
  if (nonPattern.length < 2) return false;

  const closedCuts = nonPattern.filter((p) => {
    if (p.role !== 'cut' || !p.closed || p.points.length < 3) return false;
    const b = getPathBBox(p.points);
    return b.width >= 5 && b.height >= 5;
  });
  if (closedCuts.length >= 2) {
    // Make sure at least 2 closed cuts are NOT nested as simple holes inside one solid part,
    // OR there are >= 2 disjoint outer cuts after re-tagging
    const retagged = tagInnerHoles(closedCuts);
    const outers = retagged.filter((p) => !p.isHole);
    if (outers.length >= 2) return true;
    // Check for outer sheet frame wrapping >= 2 disjoint inner pieces
    if (outers.length === 1) {
      const inners = retagged.filter((p) => p.isHole);
      for (let i = 0; i < inners.length; i++) {
        const bi = getPathBBox(inners[i].points);
        for (let j = i + 1; j < inners.length; j++) {
          const bj = getPathBBox(inners[j].points);
          if (bi.minX > bj.maxX || bi.maxX < bj.minX || bi.minY > bj.maxY || bi.maxY < bj.minY) {
            return true;
          }
        }
      }
    }
  }

  return clusterPathsSpatially(nonPattern, 2.5).length >= 2;
}

/**
 * Splits a merged/composite CadPanel into individual editable CadPanels while preserving
 * exact sheet positions and sheetIndex. Returns [panel] unchanged if it cannot be split.
 */
export function splitPanelIntoSeparateParts(panel: CadPanel): CadPanel[] {
  const active = panel.paths.filter((p) => !p.ignored && p.source !== 'pattern' && p.points.length >= 2);
  if (active.length < 2) return [panel];

  let origMinX = Infinity;
  let origMinY = Infinity;
  for (const p of active) {
    for (const pt of p.points) {
      if (pt.x < origMinX) origMinX = pt.x;
      if (pt.y < origMinY) origMinY = pt.y;
    }
  }
  if (!Number.isFinite(origMinX)) return [panel];

  const sheetPaths: VectorPath[] = active.map((p) => ({
    ...p,
    points: p.points.map((pt) => ({
      x: Number((pt.x + panel.nestedX).toFixed(3)),
      y: Number((pt.y + panel.nestedY).toFixed(3)),
    })),
  }));

  const parts = decomposePathsIntoPanels(sheetPaths, panel.label, {
    splitParts: true,
    maxParts: 240,
  });
  if (parts.length <= 1) return [panel];

  // Undo buildNormalizedPanel's +10 offset so every separated part sits at its exact original sheet coordinate
  const baseOffsetX = panel.nestedX + origMinX - 10;
  const baseOffsetY = panel.nestedY + origMinY - 10;
  return parts.map((part) => ({
    ...part,
    sheetIndex: panel.sheetIndex ?? 0,
    nestedX: Number((baseOffsetX + part.nestedX).toFixed(2)),
    nestedY: Number((baseOffsetY + part.nestedY).toFixed(2)),
    rotationDeg: 0,
    sheetTransform: undefined,
  }));
}

export function parseSvgToPanels(
  svgText: string,
  label = 'Projeto SVG Importado',
  options?: DecomposeOptions
): CadPanel[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) return [];

  let scaleX = 1;
  let scaleY = 1;
  const vb = svgEl.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const wAttr = svgEl.getAttribute('width') || '';
  const hAttr = svgEl.getAttribute('height') || '';

  const parseLengthMm = (raw: string): number | null => {
    const m = raw.trim().match(/^([\d.]+)\s*(mm|cm|in|pt|pc|px)?$/i);
    if (!m) return null;
    const v = parseFloat(m[1]);
    const unit = (m[2] || 'px').toLowerCase();
    if (unit === 'mm') return v;
    if (unit === 'cm') return v * 10;
    if (unit === 'in') return v * 25.4;
    if (unit === 'pt') return v * (25.4 / 72);
    if (unit === 'pc') return v * (25.4 / 6);
    return v * (25.4 / 96);
  };

  const wMm = parseLengthMm(wAttr);
  const hMm = parseLengthMm(hAttr);
  if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    if (wMm) scaleX = wMm / vb[2];
    if (hMm) scaleY = hMm / vb[3];
    if (!wMm && !hMm) {
      // Heuristic: CorelDRAW/Illustrator exports without mm units often use 72 or 96 DPI or direct mm
      scaleX = 1;
      scaleY = 1;
    }
  } else if (wMm && !vb) {
    // Attributes already use user units matching width unit
    const unitMatch = wAttr.trim().match(/(mm|cm|in|pt|px)$/i);
    const u = (unitMatch?.[1] || 'px').toLowerCase();
    const factor =
      u === 'mm' ? 1 : u === 'cm' ? 10 : u === 'in' ? 25.4 : u === 'pt' ? 25.4 / 72 : 25.4 / 96;
    scaleX = factor;
    scaleY = factor;
  }

  // Parse CorelDRAW / Illustrator <style> CSS classes (.fil0, .str0, etc.)
  const cssRules = parseSvgCssStyleBlocks(doc);

  // Index elements by id for <use href="#id"> support
  const elementsById = new Map<string, Element>();
  doc.querySelectorAll('[id]').forEach((el) => {
    const id = el.getAttribute('id');
    if (id) elementsById.set(id, el);
  });

  const paths: VectorPath[] = [];
  let seq = 0;
  const MAX_TOTAL_HATCH_PATHS = 2200;
  let totalHatchPaths = 0;

  interface InheritedPaint {
    stroke: string | null;
    fill: string | null;
    groupLabel?: string;
  }

  const shouldEmitSolidFillHatch = (paint: InheritedPaint): boolean => {
    if (isDarkOrBlackColor(paint.fill)) return true;
    const s = (paint.stroke || '').trim().toLowerCase();
    return (!s || s === 'none') && isVisibleNonWhiteFill(paint.fill);
  };

  const transformPtsToMm = (pts: Point2D[], mat: Mat2D): Point2D[] =>
    pts.map((p) => {
      const tp = applyMat2D(p, mat);
      return {
        x: Number((tp.x * scaleX).toFixed(3)),
        y: Number((tp.y * scaleY).toFixed(3)),
      };
    });

  const pushShapeSubpaths = (
    subpaths: Array<{ points: Point2D[]; closed: boolean }>,
    mat: Mat2D,
    paint: InheritedPaint,
    elLabel?: string
  ) => {
    const role = classifyColorToRole(paint.stroke, paint.fill);
    const emitHatch = shouldEmitSolidFillHatch(paint);
    const closedPolysForHatch: Point2D[][] = [];

    for (const sp of subpaths) {
      if (sp.points.length < 2) continue;
      const transformed = transformPtsToMm(sp.points, mat);
      const effectiveClosed =
        sp.closed ||
        (emitHatch &&
          transformed.length >= 3 &&
          Math.hypot(
            transformed[0].x - transformed[transformed.length - 1].x,
            transformed[0].y - transformed[transformed.length - 1].y
          ) <= 1.0);

      paths.push({
        id: `svg-p-${seq++}`,
        layerId: roleToLayerId(role),
        role,
        closed: effectiveClosed,
        label: elLabel || paint.groupLabel,
        points: transformed,
      });

      if (emitHatch && (effectiveClosed || transformed.length >= 3)) {
        closedPolysForHatch.push(transformed);
      }
    }

    if (emitHatch && closedPolysForHatch.length > 0 && totalHatchPaths < MAX_TOTAL_HATCH_PATHS) {
      const remainingBudget = MAX_TOTAL_HATCH_PATHS - totalHatchPaths;
      const adaptiveSpacing = remainingBudget < 400 ? 0.9 : remainingBudget < 1000 ? 0.6 : 0.35;
      const hatchPaths = generateSolidFillHatchPaths(
        closedPolysForHatch,
        `svg-fill-${seq++}`,
        elLabel || paint.groupLabel,
        adaptiveSpacing
      );
      if (hatchPaths.length > remainingBudget) {
        paths.push(...hatchPaths.slice(0, remainingBudget));
        totalHatchPaths = MAX_TOTAL_HATCH_PATHS;
      } else {
        paths.push(...hatchPaths);
        totalHatchPaths += hatchPaths.length;
      }
    }
  };

  const pushPath = (
    pts: Point2D[],
    closed: boolean,
    mat: Mat2D,
    paint: InheritedPaint,
    elLabel?: string
  ) => {
    pushShapeSubpaths([{ points: pts, closed }], mat, paint, elLabel);
  };

  const resolvePaint = (el: Element, parent: InheritedPaint): InheritedPaint => {
    const tag = el.tagName.toLowerCase().replace(/^.*:/, '');
    const cssMerged: Record<string, string> = {};
    const tagRule = cssRules.get(tag);
    if (tagRule) Object.assign(cssMerged, tagRule);

    const classAttr = el.getAttribute('class') || '';
    for (const cls of classAttr.trim().split(/\s+/).filter(Boolean)) {
      const clsRule = cssRules.get(`.${cls.toLowerCase()}`);
      if (clsRule) Object.assign(cssMerged, clsRule);
    }

    const idAttr = el.getAttribute('id');
    if (idAttr) {
      const idRule = cssRules.get(`#${idAttr.toLowerCase()}`);
      if (idRule) Object.assign(cssMerged, idRule);
    }

    const style = parseStyleMap(el.getAttribute('style'));
    const stroke = style.stroke ?? el.getAttribute('stroke') ?? cssMerged.stroke ?? parent.stroke;
    const fill = style.fill ?? el.getAttribute('fill') ?? cssMerged.fill ?? parent.fill;
    const rawLabel =
      el.getAttribute('inkscape:label') ||
      el.getAttribute('data-name') ||
      el.getAttribute('id') ||
      undefined;
    const cleanLabel =
      rawLabel && !/^(layer|g|path|rect|svg|group)\d*$/i.test(rawLabel) ? rawLabel : parent.groupLabel;
    return { stroke, fill, groupLabel: cleanLabel };
  };

  const walk = (el: Element, parentMat: Mat2D, parentPaint: InheritedPaint, depth = 0) => {
    if (depth > 32) return;
    const tag = el.tagName.toLowerCase().replace(/^.*:/, '');
    if (tag === 'defs' || tag === 'clippath' || tag === 'mask' || tag === 'style' || tag === 'metadata') {
      return;
    }

    const style = parseStyleMap(el.getAttribute('style'));
    if (
      style.display === 'none' ||
      el.getAttribute('display') === 'none' ||
      style.visibility === 'hidden' ||
      el.getAttribute('visibility') === 'hidden'
    ) {
      return;
    }

    const localMat = parseSvgTransform(el.getAttribute('transform'));
    const mat = multiplyMat2D(parentMat, localMat);
    const paint = resolvePaint(el, parentPaint);
    const elLabel =
      el.getAttribute('inkscape:label') || el.getAttribute('data-name') || undefined;

    if (tag === 'path') {
      const d = el.getAttribute('d');
      if (d) {
        pushShapeSubpaths(parseSvgPathData(d), mat, paint, elLabel);
      }
      return;
    }

    if (tag === 'rect') {
      const x = parseFloat(el.getAttribute('x') || '0');
      const y = parseFloat(el.getAttribute('y') || '0');
      const w = parseFloat(el.getAttribute('width') || '0');
      const h = parseFloat(el.getAttribute('height') || '0');
      const rxRaw = parseFloat(el.getAttribute('rx') || el.getAttribute('ry') || '0');
      const ryRaw = parseFloat(el.getAttribute('ry') || el.getAttribute('rx') || '0');
      const rx = Math.min(Math.max(0, rxRaw), w / 2);
      const ry = Math.min(Math.max(0, ryRaw), h / 2);
      if (w > 0 && h > 0) {
        if (rx > 0.05 && ry > 0.05) {
          const pts: Point2D[] = [];
          const cornerSteps = 6;
          const addArc = (acx: number, acy: number, startA: number, endA: number) => {
            for (let i = 0; i <= cornerSteps; i++) {
              const a = startA + ((endA - startA) * i) / cornerSteps;
              pts.push({ x: acx + Math.cos(a) * rx, y: acy + Math.sin(a) * ry });
            }
          };
          addArc(x + w - rx, y + ry, -Math.PI / 2, 0);
          addArc(x + w - rx, y + h - ry, 0, Math.PI / 2);
          addArc(x + rx, y + h - ry, Math.PI / 2, Math.PI);
          addArc(x + rx, y + ry, Math.PI, Math.PI * 1.5);
          pts.push({ ...pts[0] });
          pushPath(pts, true, mat, paint, elLabel);
        } else {
          pushPath(
            [
              { x, y },
              { x: x + w, y },
              { x: x + w, y: y + h },
              { x, y: y + h },
              { x, y },
            ],
            true,
            mat,
            paint,
            elLabel
          );
        }
      }
      return;
    }

    if (tag === 'circle') {
      const cx = parseFloat(el.getAttribute('cx') || '0');
      const cy = parseFloat(el.getAttribute('cy') || '0');
      const r = parseFloat(el.getAttribute('r') || '0');
      if (r > 0) {
        const pts: Point2D[] = [];
        const steps = 40;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
        }
        pushPath(pts, true, mat, paint, elLabel);
      }
      return;
    }

    if (tag === 'ellipse') {
      const cx = parseFloat(el.getAttribute('cx') || '0');
      const cy = parseFloat(el.getAttribute('cy') || '0');
      const rx = parseFloat(el.getAttribute('rx') || '0');
      const ry = parseFloat(el.getAttribute('ry') || '0');
      if (rx > 0 && ry > 0) {
        const pts: Point2D[] = [];
        const steps = 40;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
        }
        pushPath(pts, true, mat, paint, elLabel);
      }
      return;
    }

    if (tag === 'line') {
      pushPath(
        [
          { x: parseFloat(el.getAttribute('x1') || '0'), y: parseFloat(el.getAttribute('y1') || '0') },
          { x: parseFloat(el.getAttribute('x2') || '0'), y: parseFloat(el.getAttribute('y2') || '0') },
        ],
        false,
        mat,
        paint,
        elLabel
      );
      return;
    }

    if (tag === 'polyline' || tag === 'polygon') {
      const raw = (el.getAttribute('points') || '').trim();
      const nums = raw.split(/[\s,]+/).map(Number).filter(Number.isFinite);
      const pts: Point2D[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        pts.push({ x: nums[i], y: nums[i + 1] });
      }
      const isPoly = tag === 'polygon';
      if (isPoly && pts.length >= 2) {
        pts.push({ ...pts[0] });
      }
      pushPath(pts, isPoly, mat, paint, elLabel);
      return;
    }

    if (tag === 'use') {
      const href = (el.getAttribute('href') || el.getAttribute('xlink:href') || '').replace(/^#/, '');
      const target = elementsById.get(href);
      if (target) {
        const ux = parseFloat(el.getAttribute('x') || '0');
        const uy = parseFloat(el.getAttribute('y') || '0');
        const useMat = multiplyMat2D(mat, [1, 0, 0, 1, ux, uy]);
        walk(target, useMat, paint, depth + 1);
      }
      return;
    }

    for (let i = 0; i < el.children.length; i++) {
      walk(el.children[i], mat, paint, depth + 1);
    }
  };

  walk(svgEl, IDENTITY_MAT, { stroke: null, fill: null });

  if (paths.length === 0) return [];
  return decomposePathsIntoPanels(paths, label, options);
}

// ---------- DXF PARSER (AutoCAD / CorelDRAW / Fusion 360 / SolidWorks / QCAD) ----------

interface DxfRawEntity {
  points: Point2D[];
  closed: boolean;
  layer: string;
  aciColor: number | null;
  trueColor24?: number | null;
  isSolidFill?: boolean;
  hatchLoops?: Point2D[][];
}

function sampleBulgeArc(p1: Point2D, p2: Point2D, bulge: number): Point2D[] {
  if (Math.abs(bulge) < 1e-5) return [p2];
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-6) return [p2];

  const theta = 4 * Math.atan(bulge); // signed included angle in radians
  const radius = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const sagittaDist = radius * Math.cos(Math.abs(theta) / 2);
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  // Normal perpendicular to chord
  const sign = bulge > 0 ? 1 : -1;
  const nx = (-dy / chord) * sign;
  const ny = (dx / chord) * sign;
  const cx = mx + nx * sagittaDist;
  const cy = my + ny * sagittaDist;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const steps = Math.max(4, Math.min(32, Math.ceil((Math.abs(theta) / (Math.PI * 2)) * 32)));
  const pts: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const a = startAngle + (theta * i) / steps;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return pts;
}

function expandBulgeVertices(
  verts: Array<{ x: number; y: number; bulge: number }>,
  closed: boolean
): Point2D[] {
  if (verts.length < 2) return verts.map((v) => ({ x: v.x, y: v.y }));
  const pts: Point2D[] = [{ x: verts[0].x, y: verts[0].y }];
  const count = closed ? verts.length : verts.length - 1;
  for (let i = 0; i < count; i++) {
    const cur = verts[i];
    const next = verts[(i + 1) % verts.length];
    if (Math.abs(cur.bulge) > 1e-5) {
      pts.push(...sampleBulgeArc({ x: cur.x, y: cur.y }, { x: next.x, y: next.y }, cur.bulge));
    } else {
      pts.push({ x: next.x, y: next.y });
    }
  }
  return pts;
}

function evaluateSplineControlPoints(ctrlPts: Point2D[], degree = 3, closed = false): Point2D[] {
  if (ctrlPts.length <= 2) return ctrlPts;
  const n = ctrlPts.length - 1;
  const p = Math.min(degree, n);
  // Uniform clamped knot vector
  const m = n + p + 1;
  const knots: number[] = [];
  for (let i = 0; i <= m; i++) {
    if (i <= p) knots.push(0);
    else if (i >= m - p) knots.push(1);
    else knots.push((i - p) / (m - 2 * p));
  }

  const deBoor = (u: number): Point2D => {
    let k = p;
    for (let i = p; i <= n; i++) {
      if (u >= knots[i] && u < knots[i + 1]) {
        k = i;
        break;
      }
    }
    if (u >= 1) k = n;
    const d: Point2D[] = [];
    for (let j = 0; j <= p; j++) {
      const idx = Math.max(0, Math.min(n, k - p + j));
      d.push({ ...ctrlPts[idx] });
    }
    for (let r = 1; r <= p; r++) {
      for (let j = p; j >= r; j--) {
        const left = knots[j + k - p];
        const right = knots[j + 1 + k - r];
        const denom = right - left;
        const alpha = denom > 1e-9 ? (u - left) / denom : 0;
        d[j] = {
          x: (1 - alpha) * d[j - 1].x + alpha * d[j].x,
          y: (1 - alpha) * d[j - 1].y + alpha * d[j].y,
        };
      }
    }
    return d[p];
  };

  const samples = Math.max(16, Math.min(120, ctrlPts.length * 6));
  const out: Point2D[] = [];
  for (let s = 0; s <= samples; s++) {
    out.push(deBoor(s / samples));
  }
  if (closed && out.length >= 2) {
    out.push({ ...out[0] });
  }
  return out;
}

function mapDxfRole(
  layerName: string,
  aciColor: number | null,
  trueColor24?: number | null,
  isSolidFill?: boolean
): LayerRole {
  // DXF SOLID / HATCH entities (preto chapado / preenchimento) are ALWAYS engraved
  if (isSolidFill) {
    return 'engrave';
  }
  const u = layerName.toUpperCase();
  if (
    u.includes('ENGRAV') ||
    u.includes('GRAV') ||
    u.includes('FILL') ||
    u.includes('ETCH') ||
    u.includes('PRETO') ||
    u.includes('BLACK') ||
    u.includes('SOLID') ||
    u.includes('HATCH') ||
    u.includes('HACHURA')
  ) {
    return 'engrave';
  }
  if (u.includes('SCORE') || u.includes('MARK') || u.includes('MARC') || u.includes('FOLD') || u.includes('CREASE')) {
    return 'score';
  }
  if (typeof trueColor24 === 'number' && Number.isFinite(trueColor24) && trueColor24 >= 0) {
    const r = (trueColor24 >> 16) & 255;
    const g = (trueColor24 >> 8) & 255;
    const b = trueColor24 & 255;
    if (b >= 120 && b > r + 40 && b >= g) return 'engrave';
    if (g >= 100 && g > r + 35 && g > b + 20) return 'score';
  }
  if (aciColor === 5 || aciColor === 4 || aciColor === 150 || aciColor === 170) return 'engrave';
  if (aciColor === 3 || aciColor === 90 || aciColor === 92) return 'score';
  return 'cut';
}

const DXF_INSUNITS_TO_MM: Record<number, number> = {
  0: 1, // Unitless -> assume mm
  1: 25.4, // Inches
  2: 304.8, // Feet
  4: 1, // Millimeters
  5: 10, // Centimeters
  6: 1000, // Meters
};

function parseDxfEntityStream(
  lines: string[],
  startIdx: number,
  endToken: string,
  blocks: Map<string, DxfRawEntity[]>
): { entities: DxfRawEntity[]; nextIdx: number } {
  const entities: DxfRawEntity[] = [];
  let i = startIdx;

  while (i < lines.length - 1) {
    const code = lines[i];
    const value = lines[i + 1];
    i += 2;

    if (code === '0' && (value === endToken || value === 'ENDSEC' || value === 'EOF')) {
      return { entities, nextIdx: i };
    }
    if (code !== '0') continue;

    if (value === 'LINE') {
      let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
      let layer = 'CUT';
      let aciColor: number | null = null;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '62') aciColor = parseInt(v, 10);
        if (c === '10') x1 = parseFloat(v);
        if (c === '20') y1 = parseFloat(v);
        if (c === '11') x2 = parseFloat(v);
        if (c === '21') y2 = parseFloat(v);
      }
      entities.push({
        layer,
        aciColor,
        closed: false,
        points: [
          { x: x1, y: y1 },
          { x: x2, y: y2 },
        ],
      });
    } else if (value === 'LWPOLYLINE') {
      const verts: Array<{ x: number; y: number; bulge: number }> = [];
      let layer = 'CUT';
      let aciColor: number | null = null;
      let closed = false;
      let curX: number | null = null;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '62') aciColor = parseInt(v, 10);
        if (c === '70') closed = (parseInt(v, 10) & 1) === 1;
        if (c === '10') {
          curX = parseFloat(v);
        } else if (c === '20' && curX !== null) {
          verts.push({ x: curX, y: parseFloat(v), bulge: 0 });
          curX = null;
        } else if (c === '42' && verts.length > 0) {
          verts[verts.length - 1].bulge = parseFloat(v) || 0;
        }
      }
      if (verts.length >= 2) {
        entities.push({
          layer,
          aciColor,
          closed,
          points: expandBulgeVertices(verts, closed),
        });
      }
    } else if (value === 'POLYLINE') {
      const verts: Array<{ x: number; y: number; bulge: number }> = [];
      let layer = 'CUT';
      let aciColor: number | null = null;
      let closed = false;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '62') aciColor = parseInt(v, 10);
        if (c === '70') closed = (parseInt(v, 10) & 1) === 1;
      }
      // Consume VERTEX entities until SEQEND
      while (i < lines.length - 1) {
        if (lines[i] === '0' && lines[i + 1] === 'VERTEX') {
          i += 2;
          let vx = 0, vy = 0, bulge = 0;
          while (i < lines.length - 1 && lines[i] !== '0') {
            const c = lines[i];
            const v = lines[i + 1];
            i += 2;
            if (c === '10') vx = parseFloat(v);
            if (c === '20') vy = parseFloat(v);
            if (c === '42') bulge = parseFloat(v) || 0;
          }
          verts.push({ x: vx, y: vy, bulge });
        } else if (lines[i] === '0' && lines[i + 1] === 'SEQEND') {
          i += 2;
          while (i < lines.length - 1 && lines[i] !== '0') i += 2;
          break;
        } else {
          break;
        }
      }
      if (verts.length >= 2) {
        entities.push({
          layer,
          aciColor,
          closed,
          points: expandBulgeVertices(verts, closed),
        });
      }
    } else if (value === 'CIRCLE' || value === 'ARC') {
      let cx = 0, cy = 0, r = 0, startDeg = 0, endDeg = 360;
      let layer = 'CUT';
      let aciColor: number | null = null;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '62') aciColor = parseInt(v, 10);
        if (c === '10') cx = parseFloat(v);
        if (c === '20') cy = parseFloat(v);
        if (c === '40') r = parseFloat(v);
        if (c === '50') startDeg = parseFloat(v);
        if (c === '51') endDeg = parseFloat(v);
      }
      if (r > 0) {
        const isCircle = value === 'CIRCLE';
        let sweep = isCircle ? 360 : endDeg - startDeg;
        if (!isCircle && sweep <= 0) sweep += 360;
        const steps = Math.max(8, Math.round((sweep / 360) * 40));
        const pts: Point2D[] = [];
        for (let s = 0; s <= steps; s++) {
          const rad = ((startDeg + (sweep * s) / steps) * Math.PI) / 180;
          pts.push({ x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r });
        }
        entities.push({ layer, aciColor, closed: isCircle, points: pts });
      }
    } else if (value === 'ELLIPSE') {
      let cx = 0, cy = 0, mx = 1, my = 0, ratio = 1, startParam = 0, endParam = Math.PI * 2;
      let layer = 'CUT';
      let aciColor: number | null = null;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '62') aciColor = parseInt(v, 10);
        if (c === '10') cx = parseFloat(v);
        if (c === '20') cy = parseFloat(v);
        if (c === '11') mx = parseFloat(v);
        if (c === '21') my = parseFloat(v);
        if (c === '40') ratio = parseFloat(v) || 1;
        if (c === '41') startParam = parseFloat(v);
        if (c === '42') endParam = parseFloat(v);
      }
      const rx = Math.hypot(mx, my);
      const ry = rx * Math.abs(ratio);
      const rot = Math.atan2(my, mx);
      if (rx > 0 && ry > 0) {
        let sweep = endParam - startParam;
        if (sweep <= 0) sweep += Math.PI * 2;
        const isClosed = Math.abs(sweep - Math.PI * 2) < 0.02;
        const steps = Math.max(12, Math.round((sweep / (Math.PI * 2)) * 44));
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const pts: Point2D[] = [];
        for (let s = 0; s <= steps; s++) {
          const a = startParam + (sweep * s) / steps;
          const lx = Math.cos(a) * rx;
          const ly = Math.sin(a) * ry;
          pts.push({
            x: cx + lx * cosR - ly * sinR,
            y: cy + lx * sinR + ly * cosR,
          });
        }
        entities.push({ layer, aciColor, closed: isClosed, points: pts });
      }
    } else if (value === 'SPLINE') {
      const ctrlPts: Point2D[] = [];
      const fitPts: Point2D[] = [];
      let layer = 'CUT';
      let aciColor: number | null = null;
      let closed = false;
      let degree = 3;
      let curCtrlX: number | null = null;
      let curFitX: number | null = null;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '62') aciColor = parseInt(v, 10);
        if (c === '70') closed = (parseInt(v, 10) & 1) === 1;
        if (c === '71') degree = Math.max(1, parseInt(v, 10) || 3);
        if (c === '10') curCtrlX = parseFloat(v);
        if (c === '20' && curCtrlX !== null) {
          ctrlPts.push({ x: curCtrlX, y: parseFloat(v) });
          curCtrlX = null;
        }
        if (c === '11') curFitX = parseFloat(v);
        if (c === '21' && curFitX !== null) {
          fitPts.push({ x: curFitX, y: parseFloat(v) });
          curFitX = null;
        }
      }
      const pts =
        ctrlPts.length >= 2
          ? evaluateSplineControlPoints(ctrlPts, degree, closed)
          : fitPts;
      if (pts.length >= 2) {
        entities.push({ layer, aciColor, closed, points: pts });
      }
    } else if (value === 'INSERT') {
      let blockName = '';
      let ix = 0, iy = 0, sx = 1, sy = 1, rotDeg = 0;
      let layer = 'CUT';
      let aciColor: number | null = null;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '2') blockName = v;
        if (c === '8') layer = v;
        if (c === '62') aciColor = parseInt(v, 10);
        if (c === '10') ix = parseFloat(v);
        if (c === '20') iy = parseFloat(v);
        if (c === '41') sx = parseFloat(v) || 1;
        if (c === '42') sy = parseFloat(v) || 1;
        if (c === '50') rotDeg = parseFloat(v) || 0;
      }
      const blk = blocks.get(blockName);
      if (blk && blk.length > 0) {
        const rad = (rotDeg * Math.PI) / 180;
        const cosR = Math.cos(rad);
        const sinR = Math.sin(rad);
        for (const ent of blk) {
          entities.push({
            layer: ent.layer === '0' ? layer : ent.layer,
            aciColor: ent.aciColor ?? aciColor,
            trueColor24: ent.trueColor24,
            isSolidFill: ent.isSolidFill,
            closed: ent.closed,
            points: ent.points.map((pt) => {
              const px = pt.x * sx;
              const py = pt.y * sy;
              return {
                x: ix + px * cosR - py * sinR,
                y: iy + px * sinR + py * cosR,
              };
            }),
            hatchLoops: ent.hatchLoops?.map((loop) =>
              loop.map((pt) => {
                const px = pt.x * sx;
                const py = pt.y * sy;
                return {
                  x: ix + px * cosR - py * sinR,
                  y: iy + px * sinR + py * cosR,
                };
              })
            ),
          });
        }
      }
    } else if (value === 'SOLID' || value === 'TRACE') {
      // DXF SOLID / TRACE filled 3- or 4-corner polygon (bow-tie order: p0, p1, p3, p2)
      let x0 = 0, y0 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0, x3: number | null = null, y3: number | null = null;
      let layer = 'ENGRAVE';
      let aciColor: number | null = null;
      let trueColor24: number | null = null;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '62') aciColor = parseInt(v, 10);
        if (c === '420') trueColor24 = parseInt(v, 10);
        if (c === '10') x0 = parseFloat(v);
        if (c === '20') y0 = parseFloat(v);
        if (c === '11') x1 = parseFloat(v);
        if (c === '21') y1 = parseFloat(v);
        if (c === '12') x2 = parseFloat(v);
        if (c === '22') y2 = parseFloat(v);
        if (c === '13') x3 = parseFloat(v);
        if (c === '23') y3 = parseFloat(v);
      }
      const p0 = { x: x0, y: y0 };
      const p1 = { x: x1, y: y1 };
      const p2 = { x: x2, y: y2 };
      const p3 = x3 !== null && y3 !== null ? { x: x3, y: y3 } : p2;
      const isTri = Math.hypot(p3.x - p2.x, p3.y - p2.y) < 1e-5;
      const loop = isTri ? [p0, p1, p2, p0] : [p0, p1, p3, p2, p0];
      entities.push({
        layer,
        aciColor,
        trueColor24,
        isSolidFill: true,
        closed: true,
        points: loop,
        hatchLoops: [loop],
      });
    } else if (value === 'HATCH') {
      // DXF HATCH solid/pattern fill emitted by CorelDRAW, AutoCAD, Fusion 360, QCAD
      let layer = 'ENGRAVE';
      let aciColor: number | null = null;
      let trueColor24: number | null = null;
      const loops: Point2D[][] = [];
      let loopCountExpected = 0;

      const pairs: Array<[string, string]> = [];
      while (i < lines.length - 1 && lines[i] !== '0') {
        pairs.push([lines[i], lines[i + 1]]);
        i += 2;
      }

      let idxP = 0;
      while (idxP < pairs.length) {
        const [c, v] = pairs[idxP++];
        if (c === '8') layer = v;
        else if (c === '62') aciColor = parseInt(v, 10);
        else if (c === '420') trueColor24 = parseInt(v, 10);
        else if (c === '91') {
          loopCountExpected = parseInt(v, 10) || 0;
          break;
        }
      }

      for (let li = 0; li < loopCountExpected && idxP < pairs.length; li++) {
        // Advance to boundary path type flag (code 92)
        while (idxP < pairs.length && pairs[idxP][0] !== '92') idxP++;
        if (idxP >= pairs.length) break;
        const loopFlags = parseInt(pairs[idxP++][1], 10) || 0;
        const isPolylineLoop = (loopFlags & 2) !== 0;

        if (isPolylineLoop) {
          let polyClosed = true;
          let vertCount = 0;
          while (idxP < pairs.length) {
            const [c, v] = pairs[idxP];
            if (c === '72') {
              idxP++;
            } else if (c === '73') {
              polyClosed = parseInt(v, 10) !== 0;
              idxP++;
            } else if (c === '93') {
              vertCount = parseInt(v, 10) || 0;
              idxP++;
              break;
            } else if (c === '92' || c === '97' || c === '75') {
              break;
            } else {
              idxP++;
            }
          }
          const verts: Array<{ x: number; y: number; bulge: number }> = [];
          let curX: number | null = null;
          while (idxP < pairs.length && verts.length < vertCount) {
            const [c, v] = pairs[idxP];
            if (c === '97' || c === '92' || c === '75') break;
            idxP++;
            if (c === '10') {
              curX = parseFloat(v);
            } else if (c === '20' && curX !== null) {
              verts.push({ x: curX, y: parseFloat(v), bulge: 0 });
              curX = null;
              if (idxP < pairs.length && pairs[idxP][0] === '42') {
                verts[verts.length - 1].bulge = parseFloat(pairs[idxP][1]) || 0;
                idxP++;
              }
            } else if (c === '42' && verts.length > 0) {
              verts[verts.length - 1].bulge = parseFloat(v) || 0;
            }
          }
          if (verts.length >= 3) {
            loops.push(expandBulgeVertices(verts, polyClosed || true));
          }
        } else {
          // Edge boundary loop: read edge count (code 93), then edge type (code 72)
          let edgeCount = 0;
          while (idxP < pairs.length) {
            const [c, v] = pairs[idxP];
            if (c === '93') {
              edgeCount = parseInt(v, 10) || 0;
              idxP++;
              break;
            }
            if (c === '92' || c === '97' || c === '75') break;
            idxP++;
          }
          const loopPts: Point2D[] = [];
          for (let ei = 0; ei < edgeCount && idxP < pairs.length; ei++) {
            while (idxP < pairs.length && pairs[idxP][0] !== '72' && pairs[idxP][0] !== '92' && pairs[idxP][0] !== '97') {
              idxP++;
            }
            if (idxP >= pairs.length || pairs[idxP][0] !== '72') break;
            const edgeType = parseInt(pairs[idxP++][1], 10);

            if (edgeType === 1) {
              // Line edge
              let lx1 = 0, ly1 = 0, lx2 = 0, ly2 = 0;
              while (idxP < pairs.length && !['72', '97', '92', '75'].includes(pairs[idxP][0])) {
                const [ec, ev] = pairs[idxP++];
                if (ec === '10') lx1 = parseFloat(ev);
                if (ec === '20') ly1 = parseFloat(ev);
                if (ec === '11') lx2 = parseFloat(ev);
                if (ec === '21') ly2 = parseFloat(ev);
              }
              if (loopPts.length === 0 || Math.hypot(loopPts[loopPts.length - 1].x - lx1, loopPts[loopPts.length - 1].y - ly1) > 1e-4) {
                loopPts.push({ x: lx1, y: ly1 });
              }
              loopPts.push({ x: lx2, y: ly2 });
            } else if (edgeType === 2) {
              // Circular arc edge
              let cx = 0, cy = 0, r = 0, sa = 0, ea = 360, ccw = 1;
              while (idxP < pairs.length && !['72', '97', '92', '75'].includes(pairs[idxP][0])) {
                const [ec, ev] = pairs[idxP++];
                if (ec === '10') cx = parseFloat(ev);
                if (ec === '20') cy = parseFloat(ev);
                if (ec === '40') r = parseFloat(ev);
                if (ec === '50') sa = parseFloat(ev);
                if (ec === '51') ea = parseFloat(ev);
                if (ec === '73') ccw = parseInt(ev, 10);
              }
              if (r > 0) {
                let sweep = ccw ? ea - sa : sa - ea;
                if (sweep <= 0) sweep += 360;
                const steps = Math.max(8, Math.round((sweep / 360) * 36));
                for (let s = 0; s <= steps; s++) {
                  const deg = ccw ? sa + (sweep * s) / steps : sa - (sweep * s) / steps;
                  const rad = (deg * Math.PI) / 180;
                  loopPts.push({ x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r });
                }
              }
            } else {
              // Skip unsupported spline/ellipse edge body until next edge or boundary end
              while (idxP < pairs.length && !['72', '97', '92', '75'].includes(pairs[idxP][0])) {
                idxP++;
              }
            }
          }
          if (loopPts.length >= 3) {
            const first = loopPts[0];
            const last = loopPts[loopPts.length - 1];
            if (Math.hypot(first.x - last.x, first.y - last.y) > 1e-4) {
              loopPts.push({ ...first });
            }
            loops.push(loopPts);
          }
        }
      }

      if (loops.length > 0) {
        entities.push({
          layer,
          aciColor,
          trueColor24,
          isSolidFill: true,
          closed: true,
          points: loops[0],
          hatchLoops: loops,
        });
      }
    }
  }

  return { entities, nextIdx: i };
}

export function parseDxfToPanels(
  dxfText: string,
  label = 'Projeto DXF Importado',
  options?: DecomposeOptions
): CadPanel[] {
  const lines = dxfText.split(/\r?\n/).map((l) => l.trim());
  let unitScale = 1;
  const blocks = new Map<string, DxfRawEntity[]>();
  let mainEntities: DxfRawEntity[] = [];

  let i = 0;
  while (i < lines.length - 1) {
    if (lines[i] === '2' && lines[i + 1] === 'HEADER') {
      i += 2;
      while (i < lines.length - 1) {
        if (lines[i] === '0' && lines[i + 1] === 'ENDSEC') {
          i += 2;
          break;
        }
        if (lines[i] === '9' && lines[i + 1] === '$INSUNITS') {
          i += 2;
          if (i < lines.length - 1 && lines[i] === '70') {
            const code = parseInt(lines[i + 1], 10);
            unitScale = DXF_INSUNITS_TO_MM[code] ?? 1;
            i += 2;
          }
          continue;
        }
        i += 2;
      }
      continue;
    }

    if (lines[i] === '2' && lines[i + 1] === 'BLOCKS') {
      i += 2;
      while (i < lines.length - 1) {
        if (lines[i] === '0' && lines[i + 1] === 'ENDSEC') {
          i += 2;
          break;
        }
        if (lines[i] === '0' && lines[i + 1] === 'BLOCK') {
          i += 2;
          let blkName = '';
          while (i < lines.length - 1 && lines[i] !== '0') {
            if (lines[i] === '2') blkName = lines[i + 1];
            i += 2;
          }
          const parsed = parseDxfEntityStream(lines, i, 'ENDBLK', blocks);
          if (blkName && !blkName.startsWith('*')) {
            blocks.set(blkName, parsed.entities);
          }
          i = parsed.nextIdx;
          continue;
        }
        i += 2;
      }
      continue;
    }

    if (lines[i] === '2' && lines[i + 1] === 'ENTITIES') {
      i += 2;
      const parsed = parseDxfEntityStream(lines, i, 'ENDSEC', blocks);
      mainEntities = parsed.entities;
      i = parsed.nextIdx;
      break;
    }

    i++;
  }

  if (mainEntities.length === 0) return [];

  let seq = 0;
  const paths: VectorPath[] = [];
  const MAX_DXF_HATCH_PATHS = 2200;
  let totalDxfHatchPaths = 0;
  const scaleDxfPts = (pts: Point2D[]): Point2D[] =>
    pts.map((pt) => ({
      x: Number((pt.x * unitScale).toFixed(3)),
      // Flip Y from Cartesian DXF (Y-up) to screen CAD (Y-down) and apply unitScale
      y: Number((-pt.y * unitScale).toFixed(3)),
    }));

  for (const ent of mainEntities) {
    const role = mapDxfRole(ent.layer, ent.aciColor, ent.trueColor24, ent.isSolidFill);
    if (ent.isSolidFill) {
      const scaledLoops = (ent.hatchLoops && ent.hatchLoops.length > 0 ? ent.hatchLoops : [ent.points]).map(
        scaleDxfPts
      );
      for (const loop of scaledLoops) {
        if (loop.length < 3) continue;
        paths.push({
          id: `dxf-p-${seq++}`,
          layerId: 'layer-engrave',
          role: 'engrave',
          closed: true,
          points: loop,
        });
      }
      if (totalDxfHatchPaths < MAX_DXF_HATCH_PATHS) {
        const remaining = MAX_DXF_HATCH_PATHS - totalDxfHatchPaths;
        const adaptiveSpacing = remaining < 400 ? 0.9 : remaining < 1000 ? 0.6 : 0.35;
        const hatchPaths = generateSolidFillHatchPaths(
          scaledLoops,
          `dxf-fill-${seq++}`,
          undefined,
          adaptiveSpacing
        );
        const clipped = hatchPaths.length > remaining ? hatchPaths.slice(0, remaining) : hatchPaths;
        paths.push(...clipped);
        totalDxfHatchPaths += clipped.length;
      }
    } else {
      paths.push({
        id: `dxf-p-${seq++}`,
        layerId: roleToLayerId(role),
        role,
        closed: ent.closed,
        label: cleanImportedPartLabel(ent.layer),
        points: scaleDxfPts(ent.points),
      });
    }
  }

  return decomposePathsIntoPanels(paths, label, options);
}
