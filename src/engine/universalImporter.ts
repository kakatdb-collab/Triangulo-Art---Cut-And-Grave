import JSZip from 'jszip';
import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  CutLayerConfig,
  LayerRole,
  MachineProfile,
  MaterialPreset,
  ParametricBoxSpec,
  PatternOverlayConfig,
  Point2D,
  SheetConfig,
  VectorPath,
} from '../types/cad';
import {
  applyMat2D,
  classifyColorToRole,
  decomposePathsIntoPanels,
  Mat2D,
  multiplyMat2D,
  parseDxfToPanels,
  parseSvgPathData,
  parseSvgToPanels,
  roleToLayerId,
} from './cadParsers';
import { parseLacToProject } from './lacParser';
import { detectMaterialThicknessFromPanels } from './projectReassembler';
import { Mesh3DData, meshDataToCadPanel, parse3mfToPanels, Vec3 } from './threeMfParser';

export const SUPPORTED_IMPORT_ACCEPT =
  '.svg,.dxf,.lbrn,.lbrn2,.xcs,.pdf,.ai,.eps,.3mf,.stl,.obj,.lac,.gcode,.nc,.gc,.tap,.zip,.json';

export interface MarketFormatInfo {
  ext: string;
  label: string;
  apps: string;
  category: 'vector' | 'laser-project' | 'cad-3d' | 'cam' | 'bundle';
}

export const MARKET_FORMATS_INFO: MarketFormatInfo[] = [
  { ext: '.svg', label: 'SVG Vetorial', apps: 'CorelDRAW, Illustrator, Inkscape, Boxes.py', category: 'vector' },
  { ext: '.dxf', label: 'DXF CAD', apps: 'AutoCAD, Fusion 360, SolidWorks, CorelDRAW', category: 'vector' },
  { ext: '.lbrn / .lbrn2', label: 'LightBurn', apps: 'LightBurn (camadas + vetores)', category: 'laser-project' },
  { ext: '.xcs', label: 'xTool XCS', apps: 'xTool Creative Space', category: 'laser-project' },
  { ext: '.lac', label: 'LAC Laser', apps: 'Bambu Suite, MakerWorld, Cut And Grave', category: 'laser-project' },
  { ext: '.pdf / .ai / .eps', label: 'PDF / AI / EPS', apps: 'Adobe Illustrator, CorelDRAW, Etsy', category: 'vector' },
  { ext: '.3mf / .stl / .obj', label: 'Malha 3D', apps: 'Fusion 360, Blender, Bambu Studio, Prusa', category: 'cad-3d' },
  { ext: '.gcode / .nc', label: 'G-Code CAM', apps: 'LaserGRBL, GRBL, LightBurn G-Code', category: 'cam' },
  { ext: '.zip', label: 'Pacote ZIP', apps: 'Etsy, MakerWorld, Creative Fabrica', category: 'bundle' },
];

export interface UniversalImportResult {
  name: string;
  panels: CadPanel[];
  layers?: CutLayerConfig[];
  sheetConfig?: SheetConfig;
  material?: MaterialPreset;
  machine?: MachineProfile;
  boxSpec?: ParametricBoxSpec;
  patternConfig?: PatternOverlayConfig;
  textElements?: CadTextElement[];
  artworkElements?: CadArtworkElement[];
  rawSvg?: string;
  formatId:
    | 'svg'
    | 'dxf'
    | 'lbrn'
    | 'xcs'
    | 'pdf'
    | 'ai-eps'
    | '3mf'
    | 'stl'
    | 'obj'
    | 'lac'
    | 'gcode'
    | 'zip'
    | 'json';
  formatLabel: string;
  detectedThicknessMm: number | null;
  preserveExisting3D?: boolean;
  warnings: string[];
  summary: string;
}

const IDENTITY_2D: Mat2D = [1, 0, 0, 1, 0, 0];

function cleanBaseName(fileName: string): string {
  return (
    fileName
      .split(/[/\\]/)
      .pop()
      ?.replace(/\.(svg|dxf|lbrn2?|xcs|pdf|ai|eps|3mf|stl|obj|lac|gcode|nc|gc|tap|zip|json)$/i, '')
      .trim() || 'Projeto Importado'
  );
}

// ============================================================================
// 1. LIGHTBURN (.lbrn / .lbrn2) PARSER
// ============================================================================

const LIGHTBURN_PALETTE = [
  '#ef4444', // C00
  '#3b82f6', // C01
  '#10b981', // C02
  '#f59e0b', // C03
  '#ec4899', // C04
  '#8b5cf6', // C05
  '#06b6d4', // C06
  '#f97316', // C07
];

function parseLightBurnXForm(el: Element): Mat2D {
  const xfEl = Array.from(el.children).find((c) => c.tagName === 'XForm');
  if (!xfEl || !xfEl.textContent) return IDENTITY_2D;
  const nums = xfEl.textContent
    .trim()
    .split(/\s+/)
    .map(Number)
    .filter(Number.isFinite);
  if (nums.length >= 6) {
    return [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
  }
  return IDENTITY_2D;
}

interface LbVert {
  x: number;
  y: number;
  c0x?: number;
  c0y?: number;
  c1x?: number;
  c1y?: number;
}

function parseLbrn2VertList(raw: string): LbVert[] {
  const verts: LbVert[] = [];
  const entries = raw.split('V').filter((s) => s.trim().length > 0);
  for (const entry of entries) {
    // Format: "10.5 20.3c0x11.0c0y21.0c1x9.5c1y19.5" or "10.5 20.3"
    const coordMatch = entry.trim().match(/^([-+]?[\d.eE+-]+)\s+([-+]?[\d.eE+-]+)/);
    if (!coordMatch) continue;
    const v: LbVert = {
      x: parseFloat(coordMatch[1]),
      y: parseFloat(coordMatch[2]),
    };
    const c0x = entry.match(/c0x([-+]?[\d.eE+-]+)/);
    const c0y = entry.match(/c0y([-+]?[\d.eE+-]+)/);
    const c1x = entry.match(/c1x([-+]?[\d.eE+-]+)/);
    const c1y = entry.match(/c1y([-+]?[\d.eE+-]+)/);
    if (c0x && c0y) {
      v.c0x = parseFloat(c0x[1]);
      v.c0y = parseFloat(c0y[1]);
    }
    if (c1x && c1y) {
      v.c1x = parseFloat(c1x[1]);
      v.c1y = parseFloat(c1y[1]);
    }
    verts.push(v);
  }
  return verts;
}

function sampleCubic(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, steps = 10): Point2D[] {
  const out: Point2D[] = [];
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
      y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}

function parseLightBurnProject(
  xmlText: string,
  baseName: string
): { panels: CadPanel[]; layers: CutLayerConfig[]; warnings: string[] } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const warnings: string[] = [];

  // 1. Parse <CutSetting> entries
  const cutSettingsMap = new Map<number, { role: LayerRole; layer: CutLayerConfig }>();
  const cutEls = Array.from(doc.querySelectorAll('CutSetting'));
  cutEls.forEach((cs, idx) => {
    const getVal = (tag: string) => cs.querySelector(tag)?.getAttribute('Value') ?? '';
    const cutIdx = parseInt(getVal('index') || String(idx), 10);
    const name = getVal('name') || `C${String(cutIdx).padStart(2, '0')}`;
    const typeAttr = (cs.getAttribute('type') || 'Cut').toLowerCase();
    const speedMmSec = parseFloat(getVal('speed') || '15');
    const maxPower = parseFloat(getVal('maxPower') || '80');
    const minPower = parseFloat(getVal('minPower') || String(Math.round(maxPower * 0.5)));
    const passes = Math.max(1, parseInt(getVal('numPasses') || '1', 10));
    const zStep = parseFloat(getVal('zPerPass') || '0');
    const doOutput = getVal('doOutput') !== '0';

    let role: LayerRole = 'cut';
    if (typeAttr.includes('scan') || typeAttr.includes('img') || /grav|fill|engrav/i.test(name)) {
      role = 'engrave';
    } else if (/score|mark|risc|dobr|fold/i.test(name) || (maxPower <= 35 && speedMmSec >= 30)) {
      role = 'score';
    }

    const layerId = roleToLayerId(role);
    const cfg: CutLayerConfig = {
      id: layerId,
      name: `${name} (LightBurn)`,
      role,
      color: LIGHTBURN_PALETTE[cutIdx % LIGHTBURN_PALETTE.length],
      enabled: doOutput,
      visible: true,
      speedMmMin: Math.max(60, Math.min(18000, Math.round(speedMmSec * 60))),
      powerPct: Math.max(1, Math.min(100, Math.round(maxPower))),
      minPowerPct: Math.max(0, Math.min(100, Math.round(minPower))),
      passes,
      zStepMm: Number.isFinite(zStep) ? zStep : 0,
      airAssist: getVal('runBlower') !== '0',
      kerfOffsetMm: parseFloat(getVal('kerf') || '0') || 0,
      order: cutIdx,
    };
    cutSettingsMap.set(cutIdx, { role, layer: cfg });
  });

  // 2. Recursively walk <Shape> elements
  const paths: VectorPath[] = [];
  let seq = 0;

  const pushPts = (pts: Point2D[], closed: boolean, mat: Mat2D, cutIdx: number) => {
    if (pts.length < 2) return;
    const role: LayerRole = cutSettingsMap.get(cutIdx)?.role ?? (cutIdx === 1 ? 'engrave' : cutIdx === 2 ? 'score' : 'cut');
    paths.push({
      id: `lbrn-p-${seq++}`,
      layerId: roleToLayerId(role),
      role,
      closed,
      points: pts.map((pt) => {
        const tp = applyMat2D(pt, mat);
        return { x: Number(tp.x.toFixed(3)), y: Number(tp.y.toFixed(3)) };
      }),
    });
  };

  const walkShape = (el: Element, parentMat: Mat2D) => {
    const type = el.getAttribute('Type') || '';
    const cutIdx = parseInt(el.getAttribute('CutIndex') || '0', 10);
    const localMat = parseLightBurnXForm(el);
    const mat = multiplyMat2D(parentMat, localMat);

    if (type === 'Group') {
      const childrenEl = Array.from(el.children).find((c) => c.tagName === 'Children');
      if (childrenEl) {
        for (const child of Array.from(childrenEl.children)) {
          if (child.tagName === 'Shape') walkShape(child, mat);
        }
      }
      return;
    }

    if (type === 'Rect') {
      const w = parseFloat(el.getAttribute('W') || '0');
      const h = parseFloat(el.getAttribute('H') || '0');
      const cr = Math.min(parseFloat(el.getAttribute('Cr') || '0'), Math.min(w, h) / 2);
      if (w > 0 && h > 0) {
        const hw = w / 2;
        const hh = h / 2;
        if (cr > 0.1) {
          const pts: Point2D[] = [];
          const corner = (cx: number, cy: number, a0: number, a1: number) => {
            for (let i = 0; i <= 6; i++) {
              const a = a0 + ((a1 - a0) * i) / 6;
              pts.push({ x: cx + Math.cos(a) * cr, y: cy + Math.sin(a) * cr });
            }
          };
          corner(hw - cr, -hh + cr, -Math.PI / 2, 0);
          corner(hw - cr, hh - cr, 0, Math.PI / 2);
          corner(-hw + cr, hh - cr, Math.PI / 2, Math.PI);
          corner(-hw + cr, -hh + cr, Math.PI, Math.PI * 1.5);
          pts.push({ ...pts[0] });
          pushPts(pts, true, mat, cutIdx);
        } else {
          pushPts(
            [
              { x: -hw, y: -hh },
              { x: hw, y: -hh },
              { x: hw, y: hh },
              { x: -hw, y: hh },
              { x: -hw, y: -hh },
            ],
            true,
            mat,
            cutIdx
          );
        }
      }
      return;
    }

    if (type === 'Ellipse') {
      const rx = parseFloat(el.getAttribute('Rx') || '0');
      const ry = parseFloat(el.getAttribute('Ry') || '0');
      if (rx > 0 && ry > 0) {
        const pts: Point2D[] = [];
        for (let i = 0; i <= 40; i++) {
          const a = (i / 40) * Math.PI * 2;
          pts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
        }
        pushPts(pts, true, mat, cutIdx);
      }
      return;
    }

    if (type === 'Polygon') {
      const w = parseFloat(el.getAttribute('W') || '0');
      const h = parseFloat(el.getAttribute('H') || '0');
      const n = Math.max(3, parseInt(el.getAttribute('N') || '6', 10));
      if (w > 0 && h > 0) {
        const pts: Point2D[] = [];
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * Math.PI * 2 - Math.PI / 2;
          pts.push({ x: Math.cos(a) * (w / 2), y: Math.sin(a) * (h / 2) });
        }
        pushPts(pts, true, mat, cutIdx);
      }
      return;
    }

    if (type === 'Path') {
      // Support both .lbrn2 (VertList / PrimList text) and .lbrn (<VertList><V .../> / <PrimList><P .../>)
      const vertListEl = Array.from(el.children).find((c) => c.tagName === 'VertList');
      const primListEl = Array.from(el.children).find((c) => c.tagName === 'PrimList');
      let verts: LbVert[] = [];

      if (vertListEl) {
        const vChildren = Array.from(vertListEl.children).filter((c) => c.tagName === 'V');
        if (vChildren.length > 0) {
          verts = vChildren.map((vc) => {
            const v: LbVert = {
              x: parseFloat(vc.getAttribute('vx') || '0'),
              y: parseFloat(vc.getAttribute('vy') || '0'),
            };
            const c0x = vc.getAttribute('c0x');
            const c0y = vc.getAttribute('c0y');
            const c1x = vc.getAttribute('c1x');
            const c1y = vc.getAttribute('c1y');
            if (c0x !== null && c0y !== null) {
              v.c0x = parseFloat(c0x);
              v.c0y = parseFloat(c0y);
            }
            if (c1x !== null && c1y !== null) {
              v.c1x = parseFloat(c1x);
              v.c1y = parseFloat(c1y);
            }
            return v;
          });
        } else if (vertListEl.textContent) {
          verts = parseLbrn2VertList(vertListEl.textContent);
        }
      }

      if (verts.length < 2) return;

      const pts: Point2D[] = [];
      let closed = false;

      if (primListEl) {
        const pChildren = Array.from(primListEl.children).filter((c) => c.tagName === 'P');
        const primTokens: Array<{ kind: 'L' | 'B'; p0: number; p1: number }> = [];

        if (pChildren.length > 0) {
          for (const pc of pChildren) {
            const t = (pc.getAttribute('T') || 'L').toUpperCase();
            primTokens.push({
              kind: t === 'B' ? 'B' : 'L',
              p0: parseInt(pc.getAttribute('p0') || '0', 10),
              p1: parseInt(pc.getAttribute('p1') || '0', 10),
            });
          }
        } else {
          const text = (primListEl.textContent || '').trim();
          if (text === 'LineClosed') {
            closed = true;
            for (let i = 0; i < verts.length; i++) {
              primTokens.push({ kind: 'L', p0: i, p1: (i + 1) % verts.length });
            }
          } else if (text === 'Line' || text === 'LineOpen') {
            for (let i = 0; i < verts.length - 1; i++) {
              primTokens.push({ kind: 'L', p0: i, p1: i + 1 });
            }
          } else {
            const matches = text.matchAll(/([LB])\s*(\d+)\s+(\d+)/g);
            for (const m of matches) {
              primTokens.push({
                kind: m[1] === 'B' ? 'B' : 'L',
                p0: parseInt(m[2], 10),
                p1: parseInt(m[3], 10),
              });
            }
          }
        }

        if (primTokens.length > 0) {
          let lastIdx = -1;
          for (const tok of primTokens) {
            const v0 = verts[tok.p0];
            const v1 = verts[tok.p1];
            if (!v0 || !v1) continue;
            if (lastIdx !== tok.p0) {
              pts.push({ x: v0.x, y: v0.y });
            }
            if (tok.kind === 'B') {
              const cp1 = { x: v0.c0x ?? v0.x, y: v0.c0y ?? v0.y };
              const cp2 = { x: v1.c1x ?? v1.x, y: v1.c1y ?? v1.y };
              pts.push(...sampleCubic(v0, cp1, cp2, v1, 10));
            } else {
              pts.push({ x: v1.x, y: v1.y });
            }
            lastIdx = tok.p1;
          }
          if (
            primTokens[0].p0 === primTokens[primTokens.length - 1].p1 &&
            pts.length >= 3
          ) {
            closed = true;
          }
        } else {
          for (const v of verts) pts.push({ x: v.x, y: v.y });
        }
      } else {
        for (const v of verts) pts.push({ x: v.x, y: v.y });
      }

      pushPts(pts, closed, mat, cutIdx);
    }
  };

  const root = doc.documentElement;
  if (root) {
    for (const child of Array.from(root.children)) {
      if (child.tagName === 'Shape') {
        walkShape(child, IDENTITY_2D);
      }
    }
  }

  // Build deduplicated CutLayerConfig[] preserving cut/engrave/score roles
  const layersByRole = new Map<LayerRole, CutLayerConfig>();
  for (const { role, layer } of cutSettingsMap.values()) {
    if (!layersByRole.has(role)) {
      layersByRole.set(role, layer);
    }
  }

  if (paths.length === 0) {
    warnings.push('Nenhuma geometria vetorial encontrada neste arquivo LightBurn.');
  }

  return {
    panels: decomposePathsIntoPanels(paths, baseName),
    layers: Array.from(layersByRole.values()),
    warnings,
  };
}

// ============================================================================
// 2. XTOOL CREATIVE SPACE (.xcs) PARSER
// ============================================================================

function parseXcsRole(display: Record<string, unknown>): LayerRole {
  const raw = String(
    display.processingType || display.typeMode || display.mode || display.operation || ''
  ).toUpperCase();
  if (raw.includes('ENGRAV') || raw.includes('FILL') || raw.includes('BITMAP')) return 'engrave';
  if (raw.includes('SCORE') || raw.includes('MARK')) return 'score';
  if (raw.includes('CUT')) return 'cut';
  const color = typeof display.layerColor === 'string' ? display.layerColor : null;
  if (color) return classifyColorToRole(color, null);
  return 'cut';
}

function parseXcsProject(jsonText: string, baseName: string): { panels: CadPanel[]; warnings: string[] } {
  const data = JSON.parse(jsonText) as Record<string, unknown>;
  const warnings: string[] = [];
  const paths: VectorPath[] = [];
  let seq = 0;

  const canvases = Array.isArray(data.canvas)
    ? data.canvas
    : Array.isArray(data.canvases)
    ? data.canvases
    : [data];

  const pushDisplayPts = (
    rawPts: Point2D[],
    closed: boolean,
    display: Record<string, unknown>,
    role: LayerRole
  ) => {
    if (rawPts.length < 2) return;
    const x = Number(display.x ?? 0);
    const y = Number(display.y ?? 0);
    const offsetX = Number(display.offsetX ?? 0);
    const offsetY = Number(display.offsetY ?? 0);
    const angleDeg = Number(display.angle ?? display.rotation ?? 0);
    const scaleObj = display.scale as { x?: number; y?: number } | number | undefined;
    const sx = typeof scaleObj === 'number' ? scaleObj : Number(scaleObj?.x ?? 1);
    const sy = typeof scaleObj === 'number' ? scaleObj : Number(scaleObj?.y ?? 1);
    const rad = (angleDeg * Math.PI) / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);

    // Compute local center if rotating around center
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of rawPts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const transformed = rawPts.map((pt) => {
      const lx = (pt.x - cx) * sx;
      const ly = (pt.y - cy) * sy;
      const rx = lx * cosR - ly * sinR;
      const ry = lx * sinR + ly * cosR;
      return {
        x: Number((rx + x + offsetX + (maxX - minX) * sx * 0.5).toFixed(3)),
        y: Number((ry + y + offsetY + (maxY - minY) * sy * 0.5).toFixed(3)),
      };
    });

    paths.push({
      id: `xcs-p-${seq++}`,
      layerId: roleToLayerId(role),
      role,
      closed,
      points: transformed,
    });
  };

  for (const canvas of canvases) {
    if (!canvas || typeof canvas !== 'object') continue;
    const cObj = canvas as Record<string, unknown>;
    const displays = Array.isArray(cObj.displays)
      ? cObj.displays
      : Array.isArray(cObj.objects)
      ? cObj.objects
      : [];

    for (const dispRaw of displays) {
      if (!dispRaw || typeof dispRaw !== 'object') continue;
      const d = dispRaw as Record<string, unknown>;
      const type = String(d.type || '').toUpperCase();
      const role = parseXcsRole(d);

      const dPath =
        typeof d.dPath === 'string'
          ? d.dPath
          : typeof d.d === 'string'
          ? d.d
          : typeof d.path === 'string'
          ? d.path
          : null;

      if (dPath && /[Mm]\s*[-+\d]/.test(dPath)) {
        for (const sp of parseSvgPathData(dPath)) {
          pushDisplayPts(sp.points, sp.closed, d, role);
        }
        continue;
      }

      if (type === 'RECT' || type === 'RECTANGLE') {
        const w = Number(d.width ?? 0);
        const h = Number(d.height ?? 0);
        if (w > 0 && h > 0) {
          pushDisplayPts(
            [
              { x: 0, y: 0 },
              { x: w, y: 0 },
              { x: w, y: h },
              { x: 0, y: h },
              { x: 0, y: 0 },
            ],
            true,
            d,
            role
          );
        }
      } else if (type === 'CIRCLE' || type === 'OVAL' || type === 'ELLIPSE') {
        const w = Number(d.width ?? (Number(d.radius ?? 0) * 2));
        const h = Number(d.height ?? w);
        if (w > 0 && h > 0) {
          const pts: Point2D[] = [];
          for (let i = 0; i <= 40; i++) {
            const a = (i / 40) * Math.PI * 2;
            pts.push({ x: (w / 2) * (1 + Math.cos(a)), y: (h / 2) * (1 + Math.sin(a)) });
          }
          pushDisplayPts(pts, true, d, role);
        }
      } else if (type === 'LINE') {
        const endPt = d.endPoint as { x?: number; y?: number } | undefined;
        const w = Number(endPt?.x ?? d.width ?? 50);
        const h = Number(endPt?.y ?? d.height ?? 0);
        pushDisplayPts(
          [
            { x: 0, y: 0 },
            { x: w, y: h },
          ],
          false,
          d,
          role
        );
      } else if (type === 'POLYGON' && Array.isArray(d.points)) {
        const pts: Point2D[] = [];
        for (const pt of d.points) {
          if (pt && typeof pt === 'object') {
            const po = pt as { x?: number; y?: number };
            if (Number.isFinite(Number(po.x)) && Number.isFinite(Number(po.y))) {
              pts.push({ x: Number(po.x), y: Number(po.y) });
            }
          }
        }
        if (pts.length >= 3) {
          pts.push({ ...pts[0] });
          pushDisplayPts(pts, true, d, role);
        }
      }
    }
  }

  if (paths.length === 0) {
    warnings.push('Nenhum vetor encontrado no arquivo .XCS (verifique se o projeto contém formas vetoriais).');
  }
  return { panels: decomposePathsIntoPanels(paths, baseName), warnings };
}

// ============================================================================
// 3. VECTOR PDF / ADOBE ILLUSTRATOR (.ai) / EPS (.eps) PARSER
// ============================================================================

async function tryInflateBytes(rawBytes: Uint8Array): Promise<string | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  for (const format of ['deflate', 'deflate-raw'] as const) {
    try {
      const ds = new DecompressionStream(format);
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(rawBytes.byteLength);
      copy.set(rawBytes);
      writer.write(copy).catch(() => {});
      writer.close().catch(() => {});
      const resp = new Response(ds.readable);
      const ab = await resp.arrayBuffer();
      if (ab.byteLength > 0) {
        return new TextDecoder('latin1').decode(ab);
      }
    } catch {
      // try next compression format
    }
  }
  return null;
}

function indexOfAscii(haystack: Uint8Array, needle: string, fromIndex: number): number {
  const len = needle.length;
  outer: for (let i = fromIndex; i <= haystack.length - len; i++) {
    for (let j = 0; j < len; j++) {
      if (haystack[i + j] !== needle.charCodeAt(j)) continue outer;
    }
    return i;
  }
  return -1;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function parsePdfPostScriptVectorStream(
  content: string,
  outPaths: VectorPath[],
  seqRef: { count: number }
): void {
  const PT_TO_MM = 25.4 / 72;
  const tokens = content.match(
    /\/[A-Za-z0-9_.-]+|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?|[A-Za-z*]+|\[|\]/g
  );
  if (!tokens) return;

  interface GState {
    ctm: Mat2D;
    strokeColor: string | null;
    fillColor: string | null;
  }

  const stack: GState[] = [];
  let state: GState = { ctm: [...IDENTITY_2D], strokeColor: '#000000', fillColor: null };

  const numStack: number[] = [];
  let subpaths: Array<{ points: Point2D[]; closed: boolean }> = [];
  let current: Point2D[] = [];
  let sx = 0;
  let sy = 0;

  const flushSub = (closed: boolean) => {
    if (current.length >= 2) {
      subpaths.push({ points: current, closed });
    }
    current = [];
  };

  const emitPainted = (isStroke: boolean, isFill: boolean, closeFirst = false) => {
    if (closeFirst && current.length > 0) {
      current.push({ x: sx, y: sy });
      flushSub(true);
    } else {
      flushSub(false);
    }
    const role = classifyColorToRole(
      isStroke ? state.strokeColor : null,
      isFill ? state.fillColor : null
    );
    for (const sp of subpaths) {
      if (sp.points.length < 2) continue;
      outPaths.push({
        id: `pdf-p-${seqRef.count++}`,
        layerId: roleToLayerId(role),
        role,
        closed: sp.closed,
        points: sp.points.map((pt) => {
          const tp = applyMat2D(pt, state.ctm);
          return {
            x: Number((tp.x * PT_TO_MM).toFixed(3)),
            y: Number((-tp.y * PT_TO_MM).toFixed(3)), // PDF/PS is Y-up
          };
        }),
      });
    }
    subpaths = [];
  };

  for (const tok of tokens) {
    if (/^[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?$/.test(tok)) {
      numStack.push(parseFloat(tok));
      continue;
    }

    switch (tok) {
      case 'q':
      case 'gsave':
        stack.push({
          ctm: [...state.ctm],
          strokeColor: state.strokeColor,
          fillColor: state.fillColor,
        });
        numStack.length = 0;
        break;
      case 'Q':
      case 'grestore':
        if (stack.length > 0) state = stack.pop()!;
        numStack.length = 0;
        break;
      case 'cm':
      case 'concat':
        if (numStack.length >= 6) {
          const f = numStack.pop()!;
          const e = numStack.pop()!;
          const d = numStack.pop()!;
          const c = numStack.pop()!;
          const b = numStack.pop()!;
          const a = numStack.pop()!;
          state.ctm = multiplyMat2D(state.ctm, [a, b, c, d, e, f]);
        }
        numStack.length = 0;
        break;
      case 'translate':
        if (numStack.length >= 2) {
          const ty = numStack.pop()!;
          const tx = numStack.pop()!;
          state.ctm = multiplyMat2D(state.ctm, [1, 0, 0, 1, tx, ty]);
        }
        numStack.length = 0;
        break;
      case 'scale':
        if (numStack.length >= 2) {
          const syv = numStack.pop()!;
          const sxv = numStack.pop()!;
          state.ctm = multiplyMat2D(state.ctm, [sxv, 0, 0, syv, 0, 0]);
        }
        numStack.length = 0;
        break;
      case 'rotate':
        if (numStack.length >= 1) {
          const rad = (numStack.pop()! * Math.PI) / 180;
          state.ctm = multiplyMat2D(state.ctm, [
            Math.cos(rad),
            Math.sin(rad),
            -Math.sin(rad),
            Math.cos(rad),
            0,
            0,
          ]);
        }
        numStack.length = 0;
        break;
      case 'RG':
      case 'setrgbcolor':
        if (numStack.length >= 3) {
          const b = numStack.pop()!;
          const g = numStack.pop()!;
          const r = numStack.pop()!;
          state.strokeColor = rgbToHex(r, g, b);
        }
        numStack.length = 0;
        break;
      case 'rg':
        if (numStack.length >= 3) {
          const b = numStack.pop()!;
          const g = numStack.pop()!;
          const r = numStack.pop()!;
          state.fillColor = rgbToHex(r, g, b);
        }
        numStack.length = 0;
        break;
      case 'K':
      case 'setcmykcolor':
        if (numStack.length >= 4) {
          const k = numStack.pop()!;
          const y = numStack.pop()!;
          const m = numStack.pop()!;
          const c = numStack.pop()!;
          state.strokeColor = rgbToHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
        }
        numStack.length = 0;
        break;
      case 'k':
        if (numStack.length >= 4) {
          const k = numStack.pop()!;
          const y = numStack.pop()!;
          const m = numStack.pop()!;
          const c = numStack.pop()!;
          state.fillColor = rgbToHex((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k));
        }
        numStack.length = 0;
        break;
      case 'm':
      case 'moveto':
        if (numStack.length >= 2) {
          const y = numStack.pop()!;
          const x = numStack.pop()!;
          flushSub(false);
          sx = x;
          sy = y;
          current = [{ x, y }];
        }
        numStack.length = 0;
        break;
      case 'l':
      case 'lineto':
        if (numStack.length >= 2) {
          const y = numStack.pop()!;
          const x = numStack.pop()!;
          current.push({ x, y });
        }
        numStack.length = 0;
        break;
      case 'c':
      case 'curveto':
        if (numStack.length >= 6 && current.length > 0) {
          const y3 = numStack.pop()!;
          const x3 = numStack.pop()!;
          const y2 = numStack.pop()!;
          const x2 = numStack.pop()!;
          const y1 = numStack.pop()!;
          const x1 = numStack.pop()!;
          const p0 = current[current.length - 1];
          current.push(...sampleCubic(p0, { x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 }, 10));
        }
        numStack.length = 0;
        break;
      case 'v':
        if (numStack.length >= 4 && current.length > 0) {
          const y3 = numStack.pop()!;
          const x3 = numStack.pop()!;
          const y2 = numStack.pop()!;
          const x2 = numStack.pop()!;
          const p0 = current[current.length - 1];
          current.push(...sampleCubic(p0, p0, { x: x2, y: y2 }, { x: x3, y: y3 }, 10));
        }
        numStack.length = 0;
        break;
      case 'y':
        if (numStack.length >= 4 && current.length > 0) {
          const y3 = numStack.pop()!;
          const x3 = numStack.pop()!;
          const y1 = numStack.pop()!;
          const x1 = numStack.pop()!;
          const p0 = current[current.length - 1];
          current.push(...sampleCubic(p0, { x: x1, y: y1 }, { x: x3, y: y3 }, { x: x3, y: y3 }, 10));
        }
        numStack.length = 0;
        break;
      case 're':
        if (numStack.length >= 4) {
          const h = numStack.pop()!;
          const w = numStack.pop()!;
          const y = numStack.pop()!;
          const x = numStack.pop()!;
          flushSub(false);
          subpaths.push({
            closed: true,
            points: [
              { x, y },
              { x: x + w, y },
              { x: x + w, y: y + h },
              { x, y: y + h },
              { x, y },
            ],
          });
        }
        numStack.length = 0;
        break;
      case 'h':
      case 'closepath':
        if (current.length > 0) {
          current.push({ x: sx, y: sy });
          flushSub(true);
        }
        numStack.length = 0;
        break;
      case 'S':
      case 'stroke':
        emitPainted(true, false, false);
        numStack.length = 0;
        break;
      case 's':
        emitPainted(true, false, true);
        numStack.length = 0;
        break;
      case 'f':
      case 'F':
      case 'f*':
      case 'fill':
        emitPainted(false, true, true);
        numStack.length = 0;
        break;
      case 'B':
      case 'B*':
        emitPainted(true, true, false);
        numStack.length = 0;
        break;
      case 'b':
      case 'b*':
        emitPainted(true, true, true);
        numStack.length = 0;
        break;
      case 'n':
      case 'W':
      case 'W*':
        subpaths = [];
        current = [];
        numStack.length = 0;
        break;
      default:
        numStack.length = 0;
        break;
    }
  }

  // Fallback for EPS/AI snippets without explicit trailing stroke
  if (subpaths.length > 0 || current.length >= 2) {
    emitPainted(true, false, false);
  }
}

async function parsePdfOrAiOrEpsToPanels(
  buffer: ArrayBuffer,
  baseName: string
): Promise<{ panels: CadPanel[]; warnings: string[] }> {
  const bytes = new Uint8Array(buffer);
  const latinText = new TextDecoder('latin1').decode(bytes);
  const warnings: string[] = [];
  const paths: VectorPath[] = [];
  const seqRef = { count: 0 };

  const isPdf = latinText.slice(0, 1024).includes('%PDF-');

  if (isPdf) {
    let pos = 0;
    let streamCount = 0;
    while (pos < bytes.length && streamCount < 400) {
      const sIdx = indexOfAscii(bytes, 'stream', pos);
      if (sIdx === -1) break;
      let dataStart = sIdx + 6;
      if (bytes[dataStart] === 0x0d && bytes[dataStart + 1] === 0x0a) dataStart += 2;
      else if (bytes[dataStart] === 0x0a || bytes[dataStart] === 0x0d) dataStart += 1;

      const eIdx = indexOfAscii(bytes, 'endstream', dataStart);
      if (eIdx === -1) break;

      const dictBefore = latinText.slice(Math.max(0, sIdx - 320), sIdx);
      const isFlate = /\/FlateDecode/i.test(dictBefore);
      const isImage = /\/Subtype\s*\/Image/i.test(dictBefore);

      if (!isImage) {
        const rawSlice = bytes.subarray(dataStart, eIdx);
        let decoded: string | null = null;
        if (isFlate) {
          decoded = await tryInflateBytes(rawSlice);
        } else {
          decoded = new TextDecoder('latin1').decode(rawSlice);
        }
        if (decoded && /\b(m|l|c|re|S|f|B)\b/.test(decoded)) {
          parsePdfPostScriptVectorStream(decoded, paths, seqRef);
        }
      }

      streamCount++;
      pos = eIdx + 9;
    }
  } else {
    // Plain PostScript / EPS / Legacy Adobe Illustrator
    parsePdfPostScriptVectorStream(latinText, paths, seqRef);
  }

  if (paths.length === 0) {
    warnings.push(
      'Nenhum traço vetorial legível foi extraído deste PDF/AI/EPS (ele pode conter apenas imagem rasterizada ou estar criptografado).'
    );
  }

  return { panels: decomposePathsIntoPanels(paths, baseName), warnings };
}

// ============================================================================
// 4. STL (BINARY & ASCII) & OBJ 3D MESH PARSERS
// ============================================================================

function parseStlToPanels(buffer: ArrayBuffer, baseName: string): CadPanel[] {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Detect Binary vs ASCII STL reliably
  let isBinary = false;
  if (bytes.length >= 84) {
    const triCount = view.getUint32(80, true);
    if (84 + triCount * 50 === bytes.length) {
      isBinary = true;
    }
  }

  const vertices: Vec3[] = [];
  const triangles: Array<[number, number, number]> = [];
  const vertIndex = new Map<string, number>();

  const addVert = (x: number, y: number, z: number): number => {
    const k = `${Math.round(x * 500)},${Math.round(y * 500)},${Math.round(z * 500)}`;
    const existing = vertIndex.get(k);
    if (existing !== undefined) return existing;
    const idx = vertices.length;
    vertices.push({ x, y, z });
    vertIndex.set(k, idx);
    return idx;
  };

  if (isBinary) {
    const triCount = view.getUint32(80, true);
    let offset = 84;
    for (let t = 0; t < triCount; t++) {
      offset += 12; // skip normal
      const v1 = addVert(
        view.getFloat32(offset, true),
        view.getFloat32(offset + 4, true),
        view.getFloat32(offset + 8, true)
      );
      offset += 12;
      const v2 = addVert(
        view.getFloat32(offset, true),
        view.getFloat32(offset + 4, true),
        view.getFloat32(offset + 8, true)
      );
      offset += 12;
      const v3 = addVert(
        view.getFloat32(offset, true),
        view.getFloat32(offset + 4, true),
        view.getFloat32(offset + 8, true)
      );
      offset += 12;
      offset += 2; // attribute byte count
      triangles.push([v1, v2, v3]);
    }
  } else {
    const text = new TextDecoder('utf-8').decode(bytes);
    const matches = Array.from(
      text.matchAll(
        /vertex\s+([-+]?[\d.eE+-]+)\s+([-+]?[\d.eE+-]+)\s+([-+]?[\d.eE+-]+)/gi
      )
    );
    for (let i = 0; i + 2 < matches.length; i += 3) {
      const v1 = addVert(
        parseFloat(matches[i][1]),
        parseFloat(matches[i][2]),
        parseFloat(matches[i][3])
      );
      const v2 = addVert(
        parseFloat(matches[i + 1][1]),
        parseFloat(matches[i + 1][2]),
        parseFloat(matches[i + 1][3])
      );
      const v3 = addVert(
        parseFloat(matches[i + 2][1]),
        parseFloat(matches[i + 2][2]),
        parseFloat(matches[i + 2][3])
      );
      triangles.push([v1, v2, v3]);
    }
  }

  if (triangles.length === 0) return [];

  const mesh: Mesh3DData = {
    id: 'stl-0',
    name: baseName,
    vertices,
    triangles,
  };
  const panel = meshDataToCadPanel(mesh, undefined, 1, 0, 'stl');
  return panel ? [panel] : [];
}

function parseObjToPanels(objText: string, baseName: string): CadPanel[] {
  const globalVerts: Vec3[] = [];
  const groups = new Map<string, Array<[number, number, number]>>();
  let currentGroup = baseName;

  for (const rawLine of objText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const cmd = parts[0];

    if (cmd === 'v' && parts.length >= 4) {
      globalVerts.push({
        x: parseFloat(parts[1]) || 0,
        y: parseFloat(parts[2]) || 0,
        z: parseFloat(parts[3]) || 0,
      });
    } else if ((cmd === 'o' || cmd === 'g') && parts.length >= 2) {
      currentGroup = parts.slice(1).join(' ').trim() || baseName;
    } else if (cmd === 'f' && parts.length >= 4) {
      const indices: number[] = [];
      for (let i = 1; i < parts.length; i++) {
        const rawIdx = parseInt(parts[i].split('/')[0], 10);
        if (!Number.isFinite(rawIdx)) continue;
        const resolved = rawIdx < 0 ? globalVerts.length + rawIdx : rawIdx - 1;
        if (resolved >= 0 && resolved < globalVerts.length) {
          indices.push(resolved);
        }
      }
      if (indices.length >= 3) {
        let tris = groups.get(currentGroup);
        if (!tris) {
          tris = [];
          groups.set(currentGroup, tris);
        }
        for (let i = 1; i + 1 < indices.length; i++) {
          tris.push([indices[0], indices[i], indices[i + 1]]);
        }
      }
    }
  }

  const panels: CadPanel[] = [];
  let idx = 0;
  for (const [groupName, triangles] of groups.entries()) {
    if (triangles.length === 0) continue;
    const mesh: Mesh3DData = {
      id: `obj-${idx}`,
      name: groupName,
      vertices: globalVerts,
      triangles,
    };
    const panel = meshDataToCadPanel(mesh, undefined, 1, idx++, 'obj');
    if (panel) panels.push(panel);
  }
  return panels;
}

// ============================================================================
// 5. G-CODE (.gcode / .nc / .gc / .tap) REVERSE IMPORTER
// ============================================================================

function parseGcodeToPanels(gcodeText: string, baseName: string): CadPanel[] {
  const lines = gcodeText.split(/\r?\n/);
  let unitScale = 1; // G21 mm default
  let relative = false; // G90 absolute default
  let laserOn = false;
  let currentS = 0;
  let maxS = 0;
  let x = 0;
  let y = 0;
  let motionMode = 0; // 0=G0, 1=G1, 2=G2, 3=G3

  interface RawStroke {
    points: Point2D[];
    power: number;
  }

  const strokes: RawStroke[] = [];
  let activeStroke: RawStroke | null = null;

  const flushStroke = () => {
    if (activeStroke && activeStroke.points.length >= 2) {
      strokes.push(activeStroke);
    }
    activeStroke = null;
  };

  for (const raw of lines) {
    const clean = raw.replace(/;.*$/, '').replace(/\([^)]*\)/g, '').trim().toUpperCase();
    if (!clean) continue;

    if (/\bG20\b/.test(clean)) unitScale = 25.4;
    if (/\bG21\b/.test(clean)) unitScale = 1;
    if (/\bG90\b/.test(clean)) relative = false;
    if (/\bG91\b/.test(clean)) relative = true;

    if (/\bM0?3\b/.test(clean) || /\bM0?4\b/.test(clean)) laserOn = true;
    if (/\bM0?5\b/.test(clean)) {
      laserOn = false;
      flushStroke();
    }

    const sMatch = clean.match(/S([\d.]+)/);
    if (sMatch) {
      currentS = parseFloat(sMatch[1]);
      if (currentS > maxS) maxS = currentS;
      if (currentS <= 0) flushStroke();
    }

    if (/\bG0?0\b/.test(clean)) motionMode = 0;
    else if (/\bG0?1\b/.test(clean)) motionMode = 1;
    else if (/\bG0?2\b/.test(clean)) motionMode = 2;
    else if (/\bG0?3\b/.test(clean)) motionMode = 3;

    const xMatch = clean.match(/X([-+]?[\d.]+)/);
    const yMatch = clean.match(/Y([-+]?[\d.]+)/);
    const iMatch = clean.match(/I([-+]?[\d.]+)/);
    const jMatch = clean.match(/J([-+]?[\d.]+)/);

    if (!xMatch && !yMatch) continue;

    const nx = xMatch
      ? (relative ? x + parseFloat(xMatch[1]) * unitScale : parseFloat(xMatch[1]) * unitScale)
      : x;
    const ny = yMatch
      ? (relative ? y + parseFloat(yMatch[1]) * unitScale : parseFloat(yMatch[1]) * unitScale)
      : y;

    const firing = motionMode !== 0 && laserOn && currentS > 0;
    if (!firing) {
      flushStroke();
      x = nx;
      y = ny;
      continue;
    }

    if (!activeStroke || Math.abs(activeStroke.power - currentS) > Math.max(25, maxS * 0.15)) {
      flushStroke();
      activeStroke = { points: [{ x, y: -y }], power: currentS };
    }

    if ((motionMode === 2 || motionMode === 3) && (iMatch || jMatch)) {
      const cx = x + (iMatch ? parseFloat(iMatch[1]) * unitScale : 0);
      const cy = y + (jMatch ? parseFloat(jMatch[1]) * unitScale : 0);
      const r = Math.hypot(x - cx, y - cy);
      if (r > 0.01) {
        const a0 = Math.atan2(y - cy, x - cx);
        let a1 = Math.atan2(ny - cy, nx - cx);
        const cw = motionMode === 2;
        if (cw && a1 >= a0) a1 -= Math.PI * 2;
        if (!cw && a1 <= a0) a1 += Math.PI * 2;
        const steps = Math.max(6, Math.min(32, Math.ceil((Math.abs(a1 - a0) / (Math.PI * 2)) * 32)));
        for (let s = 1; s <= steps; s++) {
          const a = a0 + ((a1 - a0) * s) / steps;
          activeStroke.points.push({ x: cx + Math.cos(a) * r, y: -(cy + Math.sin(a) * r) });
        }
      } else {
        activeStroke.points.push({ x: nx, y: -ny });
      }
    } else {
      activeStroke.points.push({ x: nx, y: -ny });
    }

    x = nx;
    y = ny;
  }
  flushStroke();

  const refMax = maxS > 0 ? maxS : 1000;
  const paths: VectorPath[] = strokes.map((st, idx) => {
    const ratio = st.power / refMax;
    const role: LayerRole = ratio >= 0.55 ? 'cut' : ratio >= 0.22 ? 'score' : 'engrave';
    const first = st.points[0];
    const last = st.points[st.points.length - 1];
    const closed =
      st.points.length >= 3 && Math.hypot(first.x - last.x, first.y - last.y) <= 0.25;
    return {
      id: `gc-p-${idx}`,
      layerId: roleToLayerId(role),
      role,
      closed,
      points: st.points,
    };
  });

  return decomposePathsIntoPanels(paths, baseName);
}

// ============================================================================
// 6. SCALE UTILITY & UNIFIED ENTRY POINT
// ============================================================================

export function scalePanelsUniformly(panels: CadPanel[], factor: number): CadPanel[] {
  if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 1e-4) return panels;
  return panels.map((p) => ({
    ...p,
    widthMm: Number(Math.max(1, p.widthMm * factor).toFixed(2)),
    heightMm: Number(Math.max(1, p.heightMm * factor).toFixed(2)),
    nestedX: Number((p.nestedX * factor).toFixed(2)),
    nestedY: Number((p.nestedY * factor).toFixed(2)),
    paths: p.paths.map((path) => ({
      ...path,
      points: path.points.map((pt) => ({
        x: Number((pt.x * factor).toFixed(3)),
        y: Number((pt.y * factor).toFixed(3)),
      })),
    })),
    transform3D: p.transform3D
      ? {
          ...p.transform3D,
          position: [
            Number((p.transform3D.position[0] * factor).toFixed(2)),
            Number((p.transform3D.position[1] * factor).toFixed(2)),
            Number((p.transform3D.position[2] * factor).toFixed(2)),
          ],
        }
      : undefined,
  }));
}

async function importBufferByName(
  buffer: ArrayBuffer,
  fileName: string
): Promise<UniversalImportResult> {
  const lower = fileName.toLowerCase();
  const baseName = cleanBaseName(fileName);

  // 1. .LAC (Cut And Grave / Bambu Suite / MakerWorld)
  if (lower.endsWith('.lac')) {
    const res = await parseLacToProject(buffer, baseName);
    const detectedThicknessMm = res.material?.thicknessMm ?? detectMaterialThicknessFromPanels(res.panels);
    return {
      name: res.name,
      panels: res.panels,
      layers: res.layers,
      sheetConfig: res.sheetConfig,
      material: res.material,
      machine: res.machine,
      boxSpec: res.boxSpec,
      patternConfig: res.patternConfig,
      textElements: res.textElements,
      artworkElements: res.artworkElements,
      rawSvg: res.rawSvg,
      formatId: 'lac',
      formatLabel: 'LAC (Bambu / Cut And Grave)',
      detectedThicknessMm,
      preserveExisting3D: res.sourceFormat === 'cutandgrave-lac',
      warnings: [],
      summary: res.summary,
    };
  }

  // 2. .LBRN / .LBRN2 (LightBurn)
  if (lower.endsWith('.lbrn') || lower.endsWith('.lbrn2')) {
    const xmlText = new TextDecoder('utf-8').decode(buffer);
    const { panels, layers, warnings } = parseLightBurnProject(xmlText, baseName);
    if (panels.length === 0) {
      throw new Error('Nenhum contorno vetorial encontrado neste arquivo LightBurn (.lbrn/.lbrn2).');
    }
    const detectedThicknessMm = detectMaterialThicknessFromPanels(panels);
    return {
      name: baseName,
      panels,
      layers: layers.length > 0 ? layers : undefined,
      formatId: 'lbrn',
      formatLabel: 'LightBurn (.lbrn2)',
      detectedThicknessMm,
      warnings,
      summary: `Projeto LightBurn importado: ${panels.length} peça(s) separada(s)${
        layers.length > 0 ? ` e ${layers.length} camada(s) de potência/velocidade` : ''
      }.`,
    };
  }

  // 3. .XCS (xTool Creative Space)
  if (lower.endsWith('.xcs')) {
    const jsonText = new TextDecoder('utf-8').decode(buffer);
    const { panels, warnings } = parseXcsProject(jsonText, baseName);
    if (panels.length === 0) {
      throw new Error('Nenhuma geometria vetorial encontrada neste projeto xTool (.xcs).');
    }
    const detectedThicknessMm = detectMaterialThicknessFromPanels(panels);
    return {
      name: baseName,
      panels,
      formatId: 'xcs',
      formatLabel: 'xTool Creative Space (.xcs)',
      detectedThicknessMm,
      warnings,
      summary: `Projeto xTool (.xcs) importado com ${panels.length} peça(s) separada(s).`,
    };
  }

  // 4. .SVG (CorelDRAW / Illustrator / Inkscape / Boxes.py)
  if (lower.endsWith('.svg')) {
    const svgText = new TextDecoder('utf-8').decode(buffer);
    const panels = parseSvgToPanels(svgText, baseName);
    if (panels.length === 0) {
      throw new Error('Nenhum vetor válido encontrado neste arquivo SVG.');
    }
    const detectedThicknessMm = detectMaterialThicknessFromPanels(panels);
    return {
      name: baseName,
      panels,
      rawSvg: svgText,
      formatId: 'svg',
      formatLabel: 'SVG Vetorial',
      detectedThicknessMm,
      warnings: [],
      summary: `Arquivo SVG importado e decomposto em ${panels.length} peça(s) editável(is).`,
    };
  }

  // 5. .DXF (AutoCAD / CorelDRAW / Fusion 360 / SolidWorks)
  if (lower.endsWith('.dxf')) {
    const dxfText = new TextDecoder('utf-8').decode(buffer);
    const panels = parseDxfToPanels(dxfText, baseName);
    if (panels.length === 0) {
      throw new Error('Nenhuma entidade vetorial (LINE/LWPOLYLINE/ARC/SPLINE) encontrada neste DXF.');
    }
    const detectedThicknessMm = detectMaterialThicknessFromPanels(panels);
    return {
      name: baseName,
      panels,
      formatId: 'dxf',
      formatLabel: 'DXF CAD (AutoCAD / Fusion)',
      detectedThicknessMm,
      warnings: [],
      summary: `Arquivo DXF importado e separado em ${panels.length} peça(s) editável(is).`,
    };
  }

  // 6. .PDF / .AI / .EPS (Illustrator / CorelDRAW / Etsy)
  if (lower.endsWith('.pdf') || lower.endsWith('.ai') || lower.endsWith('.eps')) {
    const { panels, warnings } = await parsePdfOrAiOrEpsToPanels(buffer, baseName);
    if (panels.length === 0) {
      throw new Error(
        warnings[0] ||
          'Nenhum caminho vetorial encontrado neste PDF/AI/EPS. Exporte como SVG ou DXF se o arquivo contiver apenas imagem.'
      );
    }
    const detectedThicknessMm = detectMaterialThicknessFromPanels(panels);
    const isPdf = lower.endsWith('.pdf');
    return {
      name: baseName,
      panels,
      formatId: isPdf ? 'pdf' : 'ai-eps',
      formatLabel: isPdf ? 'PDF Vetorial' : 'Adobe Illustrator / EPS',
      detectedThicknessMm,
      warnings,
      summary: `Vetor ${isPdf ? 'PDF' : 'AI/EPS'} extraído com ${panels.length} peça(s) editável(is).`,
    };
  }

  // 7. .3MF (PrusaSlicer / Bambu Studio / Fusion 360)
  if (lower.endsWith('.3mf')) {
    const res = await parse3mfToPanels(buffer, baseName);
    const detectedThicknessMm = detectMaterialThicknessFromPanels(res.panels);
    return {
      name: baseName,
      panels: res.panels,
      formatId: '3mf',
      formatLabel: `Malha 3MF (${res.unitDetected})`,
      detectedThicknessMm,
      preserveExisting3D: res.panels.length > 1,
      warnings: [],
      summary: `Modelo 3MF planificado em ${res.panels.length} peça(s) pronta(s) para corte e remontagem 3D.`,
    };
  }

  // 8. .STL (Binary & ASCII 3D Mesh)
  if (lower.endsWith('.stl')) {
    const panels = parseStlToPanels(buffer, baseName);
    if (panels.length === 0) {
      throw new Error('Não foi possível planificar esta malha .STL em perfis 2D.');
    }
    const detectedThicknessMm = detectMaterialThicknessFromPanels(panels);
    return {
      name: baseName,
      panels,
      formatId: 'stl',
      formatLabel: 'Malha 3D (.stl)',
      detectedThicknessMm,
      warnings: [],
      summary: `Malha 3D .STL planificada em ${panels.length} peça(s) editável(is).`,
    };
  }

  // 9. .OBJ (Wavefront 3D Assembly)
  if (lower.endsWith('.obj')) {
    const objText = new TextDecoder('utf-8').decode(buffer);
    const panels = parseObjToPanels(objText, baseName);
    if (panels.length === 0) {
      throw new Error('Nenhuma malha 3D válida encontrada neste arquivo .OBJ.');
    }
    const detectedThicknessMm = detectMaterialThicknessFromPanels(panels);
    return {
      name: baseName,
      panels,
      formatId: 'obj',
      formatLabel: 'Montagem 3D (.obj)',
      detectedThicknessMm,
      preserveExisting3D: panels.length > 1,
      warnings: [],
      summary: `Montagem 3D .OBJ planificada em ${panels.length} peça(s) mantendo orientação.`,
    };
  }

  // 10. .GCODE / .NC / .GC / .TAP
  if (
    lower.endsWith('.gcode') ||
    lower.endsWith('.nc') ||
    lower.endsWith('.gc') ||
    lower.endsWith('.tap')
  ) {
    const text = new TextDecoder('utf-8').decode(buffer);
    const panels = parseGcodeToPanels(text, baseName);
    if (panels.length === 0) {
      throw new Error('Nenhum movimento de corte/gravação encontrado neste G-Code.');
    }
    const detectedThicknessMm = detectMaterialThicknessFromPanels(panels);
    return {
      name: baseName,
      panels,
      formatId: 'gcode',
      formatLabel: 'G-Code CAM (Reconstruído)',
      detectedThicknessMm,
      warnings: [],
      summary: `G-Code decodificado em ${panels.length} peça(s) vetorial(is) editável(is).`,
    };
  }

  // 11. .ZIP (Etsy / MakerWorld / Creative Fabrica multi-format bundles)
  if (lower.endsWith('.zip')) {
    const zip = await JSZip.loadAsync(buffer);
    const entries = Object.keys(zip.files).filter(
      (n) =>
        !zip.files[n].dir &&
        !n.includes('__MACOSX/') &&
        !n.split('/').pop()?.startsWith('._')
    );

    const priorityGroups: Array<{ label: string; test: (n: string) => boolean }> = [
      { label: 'LAC', test: (n) => /\.lac$/i.test(n) },
      { label: 'LightBurn', test: (n) => /\.lbrn2?$/i.test(n) },
      { label: 'xTool XCS', test: (n) => /\.xcs$/i.test(n) },
      { label: 'SVG', test: (n) => /\.svg$/i.test(n) },
      { label: 'DXF', test: (n) => /\.dxf$/i.test(n) },
      { label: '3MF', test: (n) => /\.3mf$/i.test(n) },
      { label: 'OBJ/STL', test: (n) => /\.(obj|stl)$/i.test(n) },
      { label: 'PDF/AI/EPS', test: (n) => /\.(pdf|ai|eps)$/i.test(n) },
      { label: 'G-Code', test: (n) => /\.(gcode|nc|gc|tap)$/i.test(n) },
    ];

    let chosenFiles: string[] = [];
    let chosenLabel = '';
    for (const grp of priorityGroups) {
      const matched = entries.filter(grp.test);
      if (matched.length > 0) {
        chosenFiles = matched.slice(0, 24);
        chosenLabel = grp.label;
        break;
      }
    }

    if (chosenFiles.length === 0) {
      throw new Error(
        'Nenhum arquivo CAD/laser suportado (SVG, DXF, LBRN, XCS, PDF, AI, EPS, 3MF, STL, OBJ, LAC) encontrado neste ZIP.'
      );
    }

    const mergedPanels: CadPanel[] = [];
    let firstLayers: CutLayerConfig[] | undefined;
    let firstRawSvg: string | undefined;
    const warnings: string[] = [];

    for (let i = 0; i < chosenFiles.length; i++) {
      const entryName = chosenFiles[i];
      try {
        const subBuf = await zip.files[entryName].async('arraybuffer');
        const subRes = await importBufferByName(subBuf, entryName);
        if (!firstLayers && subRes.layers) firstLayers = subRes.layers;
        if (!firstRawSvg && subRes.rawSvg) firstRawSvg = subRes.rawSvg;
        for (const p of subRes.panels) {
          mergedPanels.push({
            ...p,
            id: `zip-${Date.now()}-${mergedPanels.length}`,
          });
        }
      } catch (err) {
        warnings.push(
          `Ignorado ${entryName.split('/').pop()}: ${err instanceof Error ? err.message : 'erro'}`
        );
      }
    }

    if (mergedPanels.length === 0) {
      throw new Error('Os arquivos dentro do pacote .ZIP não continham vetores válidos.');
    }

    const detectedThicknessMm = detectMaterialThicknessFromPanels(mergedPanels);
    return {
      name: baseName,
      panels: mergedPanels,
      layers: firstLayers,
      rawSvg: firstRawSvg,
      formatId: 'zip',
      formatLabel: `Pacote ZIP (${chosenLabel})`,
      detectedThicknessMm,
      warnings,
      summary: `Pacote ZIP extraído (${chosenFiles.length} arquivo(s) ${chosenLabel}) → ${mergedPanels.length} peça(s) pronta(s) para remontagem.`,
    };
  }

  // 12. .JSON (Cut And Grave native or generic laser JSON)
  if (lower.endsWith('.json')) {
    const res = await parseLacToProject(buffer, baseName);
    const detectedThicknessMm = res.material?.thicknessMm ?? detectMaterialThicknessFromPanels(res.panels);
    return {
      name: res.name,
      panels: res.panels,
      layers: res.layers,
      sheetConfig: res.sheetConfig,
      material: res.material,
      machine: res.machine,
      boxSpec: res.boxSpec,
      patternConfig: res.patternConfig,
      textElements: res.textElements,
      artworkElements: res.artworkElements,
      rawSvg: res.rawSvg,
      formatId: 'json',
      formatLabel: 'Projeto JSON',
      detectedThicknessMm,
      preserveExisting3D: true,
      warnings: [],
      summary: res.summary,
    };
  }

  throw new Error(
    `Formato não suportado (${fileName}). Use SVG, DXF, LBRN/LBRN2, XCS, PDF, AI, EPS, 3MF, STL, OBJ, LAC, G-Code ou ZIP.`
  );
}

export async function importExternalProjectFile(file: File): Promise<UniversalImportResult> {
  const buffer = await file.arrayBuffer();
  return importBufferByName(buffer, file.name);
}

export async function importExternalProjectBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<UniversalImportResult> {
  return importBufferByName(buffer, fileName);
}
