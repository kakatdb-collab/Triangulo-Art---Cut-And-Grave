import { CadPanel, LayerRole, Point2D, VectorPath } from '../types/cad';

function classifyColorToRole(stroke: string | null, fill: string | null): LayerRole {
  const s = (stroke || '').toLowerCase().trim();
  const f = (fill || '').toLowerCase().trim();

  if (s.includes('#00f') || s.includes('#0000ff') || s.includes('#3b82f6') || s.includes('blue')) {
    return 'engrave';
  }
  if (s.includes('#0a0') || s.includes('#00aa00') || s.includes('#10b981') || s.includes('green')) {
    return 'score';
  }
  if ((s === 'none' || !s) && f && f !== 'none' && f !== 'transparent') {
    return 'engrave';
  }
  return 'cut';
}

function roleToLayerId(role: LayerRole): string {
  if (role === 'engrave') return 'layer-engrave';
  if (role === 'score') return 'layer-score';
  return 'layer-cut';
}

function parseSvgPathData(d: string): Array<{ points: Point2D[]; closed: boolean }> {
  const subpaths: Array<{ points: Point2D[]; closed: boolean }> = [];
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return subpaths;

  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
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
    }
    if (cmd === 'M' || cmd === 'm') {
      flush(false);
      const x = nextNum();
      const y = nextNum();
      cx = cmd === 'm' ? cx + x : x;
      cy = cmd === 'm' ? cy + y : y;
      sx = cx;
      sy = cy;
      current = [{ x: cx, y: cy }];
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      const x = nextNum();
      const y = nextNum();
      cx = cmd === 'l' ? cx + x : x;
      cy = cmd === 'l' ? cy + y : y;
      current.push({ x: cx, y: cy });
    } else if (cmd === 'H' || cmd === 'h') {
      const x = nextNum();
      cx = cmd === 'h' ? cx + x : x;
      current.push({ x: cx, y: cy });
    } else if (cmd === 'V' || cmd === 'v') {
      const y = nextNum();
      cy = cmd === 'v' ? cy + y : y;
      current.push({ x: cx, y: cy });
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
      const steps = 10;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        current.push({
          x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
          y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
        });
      }
      cx = p3.x;
      cy = p3.y;
    } else if (cmd === 'Q' || cmd === 'q') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x = nextNum();
      const y = nextNum();
      const p0 = { x: cx, y: cy };
      const p1 = { x: cmd === 'q' ? cx + x1 : x1, y: cmd === 'q' ? cy + y1 : y1 };
      const p2 = { x: cmd === 'q' ? cx + x : x, y: cmd === 'q' ? cy + y : y };
      const steps = 8;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        current.push({
          x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
          y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
        });
      }
      cx = p2.x;
      cy = p2.y;
    } else if (cmd === 'Z' || cmd === 'z') {
      if (current.length > 0) {
        current.push({ x: sx, y: sy });
      }
      cx = sx;
      cy = sy;
      flush(true);
      cmd = '';
    } else {
      // Skip unsupported commands gracefully
      idx++;
    }
  }
  flush(false);
  return subpaths;
}

/**
 * OpenCAMStudio-inspired Contour Chaining:
 * Stitches open adjacent cut segments within toleranceMm into continuous loops.
 */
export function chainOpenContours(paths: VectorPath[], toleranceMm = 0.15): VectorPath[] {
  const closedOrOther: VectorPath[] = [];
  const openQueue: VectorPath[] = [];

  for (const p of paths) {
    if (p.closed || p.role !== 'cut' || p.points.length < 2) {
      closedOrOther.push(p);
    } else {
      openQueue.push({ ...p, points: [...p.points] });
    }
  }

  const chained: VectorPath[] = [];
  while (openQueue.length > 0) {
    const base = openQueue.shift()!;
    let merged = true;
    while (merged) {
      merged = false;
      const tail = base.points[base.points.length - 1];
      for (let i = 0; i < openQueue.length; i++) {
        const cand = openQueue[i];
        const cHead = cand.points[0];
        const cTail = cand.points[cand.points.length - 1];
        if (Math.hypot(tail.x - cHead.x, tail.y - cHead.y) <= toleranceMm) {
          base.points.push(...cand.points.slice(1));
          openQueue.splice(i, 1);
          merged = true;
          break;
        }
        if (Math.hypot(tail.x - cTail.x, tail.y - cTail.y) <= toleranceMm) {
          base.points.push(...[...cand.points].reverse().slice(1));
          openQueue.splice(i, 1);
          merged = true;
          break;
        }
      }
    }
    const first = base.points[0];
    const last = base.points[base.points.length - 1];
    if (base.points.length >= 3 && Math.hypot(first.x - last.x, first.y - last.y) <= toleranceMm) {
      base.points[base.points.length - 1] = { ...first };
      base.closed = true;
    }
    chained.push(base);
  }

  return [...closedOrOther, ...chained];
}

function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * OpenCAMStudio-inspired Hole Nesting:
 * Marks closed paths contained inside another closed path as isHole=true so inner cuts execute first.
 */
export function tagInnerHoles(paths: VectorPath[]): VectorPath[] {
  const closedCuts = paths.filter((p) => p.role === 'cut' && p.closed && p.points.length >= 3);
  return paths.map((p) => {
    if (p.role !== 'cut' || !p.closed || p.points.length < 3) return p;
    const sample = p.points[0];
    let depth = 0;
    for (const other of closedCuts) {
      if (other.id === p.id) continue;
      if (pointInPolygon(sample, other.points)) {
        depth++;
      }
    }
    return { ...p, isHole: depth % 2 === 1 };
  });
}

function wrapPathsAsPanel(paths: VectorPath[], label: string): CadPanel {
  const chained = tagInnerHoles(chainOpenContours(paths, 0.12));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const path of chained) {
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

  const normalized = chained.map((path) => ({
    ...path,
    points: path.points.map((pt) => ({
      x: Number((pt.x - minX).toFixed(3)),
      y: Number((pt.y - minY).toFixed(3)),
    })),
  }));

  const widthMm = Number(Math.max(1, maxX - minX).toFixed(2));
  const heightMm = Number(Math.max(1, maxY - minY).toFixed(2));

  return {
    id: `imported-${Date.now()}`,
    label,
    widthMm,
    heightMm,
    nestedX: 15,
    nestedY: 15,
    paths: normalized,
    transform3D: {
      position: [0, 1.5, 0],
      rotation: [-Math.PI / 2, 0, 0],
      explodeVector: [0, 0, 0],
    },
  };
}

export function parseSvgToPanels(svgText: string, label = 'Projeto SVG Importado'): CadPanel[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) return [];

  // Determine mm scale factor from width/viewBox
  let scaleX = 1;
  let scaleY = 1;
  const vb = svgEl.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  const wAttr = svgEl.getAttribute('width') || '';
  const hAttr = svgEl.getAttribute('height') || '';

  const parseLengthMm = (raw: string): number | null => {
    const m = raw.trim().match(/^([\d.]+)\s*(mm|cm|in|px)?$/i);
    if (!m) return null;
    const v = parseFloat(m[1]);
    const unit = (m[2] || 'px').toLowerCase();
    if (unit === 'mm') return v;
    if (unit === 'cm') return v * 10;
    if (unit === 'in') return v * 25.4;
    return v * (25.4 / 96); // standard CSS 96 DPI px -> mm
  };

  const wMm = parseLengthMm(wAttr);
  const hMm = parseLengthMm(hAttr);
  if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    if (wMm) scaleX = wMm / vb[2];
    if (hMm) scaleY = hMm / vb[3];
  } else if (!wAttr.includes('mm') && !hAttr.includes('mm') && (wAttr.includes('px') || !wAttr)) {
    scaleX = 1;
    scaleY = 1;
  }

  const paths: VectorPath[] = [];
  let seq = 0;

  const pushPath = (pts: Point2D[], closed: boolean, el: Element) => {
    if (pts.length < 2) return;
    const role = classifyColorToRole(el.getAttribute('stroke'), el.getAttribute('fill'));
    paths.push({
      id: `svg-p-${seq++}`,
      layerId: roleToLayerId(role),
      role,
      closed,
      points: pts.map((p) => ({
        x: Number((p.x * scaleX).toFixed(3)),
        y: Number((p.y * scaleY).toFixed(3)),
      })),
    });
  };

  doc.querySelectorAll('path').forEach((el) => {
    const d = el.getAttribute('d');
    if (!d) return;
    for (const sp of parseSvgPathData(d)) {
      pushPath(sp.points, sp.closed, el);
    }
  });

  doc.querySelectorAll('rect').forEach((el) => {
    const x = parseFloat(el.getAttribute('x') || '0');
    const y = parseFloat(el.getAttribute('y') || '0');
    const w = parseFloat(el.getAttribute('width') || '0');
    const h = parseFloat(el.getAttribute('height') || '0');
    if (w > 0 && h > 0) {
      pushPath(
        [
          { x, y },
          { x: x + w, y },
          { x: x + w, y: y + h },
          { x, y: y + h },
          { x, y },
        ],
        true,
        el
      );
    }
  });

  doc.querySelectorAll('circle').forEach((el) => {
    const cx = parseFloat(el.getAttribute('cx') || '0');
    const cy = parseFloat(el.getAttribute('cy') || '0');
    const r = parseFloat(el.getAttribute('r') || '0');
    if (r > 0) {
      const pts: Point2D[] = [];
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
      }
      pushPath(pts, true, el);
    }
  });

  doc.querySelectorAll('ellipse').forEach((el) => {
    const cx = parseFloat(el.getAttribute('cx') || '0');
    const cy = parseFloat(el.getAttribute('cy') || '0');
    const rx = parseFloat(el.getAttribute('rx') || '0');
    const ry = parseFloat(el.getAttribute('ry') || '0');
    if (rx > 0 && ry > 0) {
      const pts: Point2D[] = [];
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
      }
      pushPath(pts, true, el);
    }
  });

  doc.querySelectorAll('line').forEach((el) => {
    pushPath(
      [
        { x: parseFloat(el.getAttribute('x1') || '0'), y: parseFloat(el.getAttribute('y1') || '0') },
        { x: parseFloat(el.getAttribute('x2') || '0'), y: parseFloat(el.getAttribute('y2') || '0') },
      ],
      false,
      el
    );
  });

  doc.querySelectorAll('polyline, polygon').forEach((el) => {
    const raw = (el.getAttribute('points') || '').trim();
    const nums = raw.split(/[\s,]+/).map(Number).filter(Number.isFinite);
    const pts: Point2D[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      pts.push({ x: nums[i], y: nums[i + 1] });
    }
    const isPoly = el.tagName.toLowerCase() === 'polygon';
    if (isPoly && pts.length >= 2) {
      pts.push({ ...pts[0] });
    }
    pushPath(pts, isPoly, el);
  });

  if (paths.length === 0) return [];
  return [wrapPathsAsPanel(paths, label)];
}

export function parseDxfToPanels(dxfText: string, label = 'Projeto DXF Importado'): CadPanel[] {
  const lines = dxfText.split(/\r?\n/).map((l) => l.trim());
  const paths: VectorPath[] = [];
  let i = 0;
  let seq = 0;

  // Seek ENTITIES section
  while (i < lines.length - 1) {
    if (lines[i] === '2' && lines[i + 1] === 'ENTITIES') {
      i += 2;
      break;
    }
    i++;
  }

  const mapLayerRole = (layerName: string): LayerRole => {
    const u = layerName.toUpperCase();
    if (u.includes('ENGRAV') || u.includes('GRAV') || u.includes('FILL')) return 'engrave';
    if (u.includes('SCORE') || u.includes('MARK') || u.includes('MARC')) return 'score';
    return 'cut';
  };

  while (i < lines.length - 1) {
    const code = lines[i];
    const value = lines[i + 1];
    i += 2;

    if (code === '0' && value === 'ENDSEC') break;
    if (code !== '0') continue;

    if (value === 'LINE') {
      let x1 = 0, y1 = 0, x2 = 0, y2 = 0, layer = 'CUT';
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '10') x1 = parseFloat(v);
        if (c === '20') y1 = -parseFloat(v); // flip Y to screen CAD coords
        if (c === '11') x2 = parseFloat(v);
        if (c === '21') y2 = -parseFloat(v);
      }
      const role = mapLayerRole(layer);
      paths.push({
        id: `dxf-line-${seq++}`,
        layerId: roleToLayerId(role),
        role,
        closed: false,
        points: [
          { x: x1, y: y1 },
          { x: x2, y: y2 },
        ],
      });
    } else if (value === 'LWPOLYLINE') {
      const pts: Point2D[] = [];
      let layer = 'CUT';
      let closed = false;
      let curX: number | null = null;
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '70') closed = (parseInt(v, 10) & 1) === 1;
        if (c === '10') curX = parseFloat(v);
        if (c === '20' && curX !== null) {
          pts.push({ x: curX, y: -parseFloat(v) });
          curX = null;
        }
      }
      if (closed && pts.length >= 2) pts.push({ ...pts[0] });
      const role = mapLayerRole(layer);
      if (pts.length >= 2) {
        paths.push({
          id: `dxf-poly-${seq++}`,
          layerId: roleToLayerId(role),
          role,
          closed,
          points: pts,
        });
      }
    } else if (value === 'CIRCLE' || value === 'ARC') {
      let cx = 0, cy = 0, r = 0, startDeg = 0, endDeg = 360, layer = 'CUT';
      while (i < lines.length - 1 && lines[i] !== '0') {
        const c = lines[i];
        const v = lines[i + 1];
        i += 2;
        if (c === '8') layer = v;
        if (c === '10') cx = parseFloat(v);
        if (c === '20') cy = -parseFloat(v);
        if (c === '40') r = parseFloat(v);
        if (c === '50') startDeg = parseFloat(v);
        if (c === '51') endDeg = parseFloat(v);
      }
      if (r > 0) {
        const isCircle = value === 'CIRCLE';
        let sweep = isCircle ? 360 : endDeg - startDeg;
        if (!isCircle && sweep <= 0) sweep += 360;
        const steps = Math.max(8, Math.round((sweep / 360) * 36));
        const pts: Point2D[] = [];
        for (let s = 0; s <= steps; s++) {
          const deg = startDeg + (sweep * s) / steps;
          const rad = (deg * Math.PI) / 180;
          pts.push({ x: cx + Math.cos(rad) * r, y: cy - Math.sin(rad) * r });
        }
        const role = mapLayerRole(layer);
        paths.push({
          id: `dxf-arc-${seq++}`,
          layerId: roleToLayerId(role),
          role,
          closed: isCircle,
          points: pts,
        });
      }
    }
  }

  if (paths.length === 0) return [];
  return [wrapPathsAsPanel(paths, label)];
}
