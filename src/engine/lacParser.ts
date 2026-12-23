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
  chainOpenContours,
  decomposePathsIntoPanels,
  parseDxfToPanels,
  parseSvgToPanels,
  tagInnerHoles,
} from './cadParsers';
import { exportToSvg } from './exporters';
import { filterPanelsBySheet, getTotalSheetCount } from './sheetEngine';

export interface LacImportResult {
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
  sourceFormat: 'cutandgrave-lac' | 'bambu-zip-lac' | 'json-lac' | 'xml-svg-lac';
  summary: string;
  rawSvg?: string;
}

function isZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function roleFromKeyword(raw?: string): LayerRole {
  const s = (raw || '').toLowerCase();
  if (
    s.includes('engrave') ||
    s.includes('grav') ||
    s.includes('fill') ||
    s.includes('raster') ||
    s.includes('etch')
  ) {
    return 'engrave';
  }
  if (s.includes('score') || s.includes('mark') || s.includes('risc') || s.includes('line')) {
    return 'score';
  }
  return 'cut';
}

function layerIdForRole(role: LayerRole): string {
  if (role === 'engrave') return 'layer-engrave';
  if (role === 'score') return 'layer-score';
  return 'layer-cut';
}

function extractPointsFromUnknownArray(raw: unknown): Point2D[] {
  if (!Array.isArray(raw)) return [];
  const pts: Point2D[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2) {
      const x = Number(item[0]);
      const y = Number(item[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        pts.push({ x, y });
      }
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const x = Number(obj.x ?? obj.X ?? obj[0]);
      const y = Number(obj.y ?? obj.Y ?? obj[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        pts.push({ x, y });
      }
    }
  }
  return pts;
}

/**
 * Recursively harvests embedded SVG strings, polyline point arrays, rectangles,
 * circles, and layer parameter hints from arbitrary JSON trees inside .lac packages
 * (such as Bambu Suite / MakerWorld .lac files or third-party laser JSON archives).
 */
function harvestGeometryFromJsonTree(
  node: unknown,
  outSvgStrings: string[],
  outPaths: VectorPath[],
  layerHints: Partial<Record<LayerRole, { speed?: number; power?: number; passes?: number }>>,
  inheritedRole: LayerRole = 'cut',
  seqRef: { count: number } = { count: 0 }
): void {
  if (!node) return;
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (trimmed.includes('<svg') && trimmed.includes('</svg>')) {
      outSvgStrings.push(trimmed);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      harvestGeometryFromJsonTree(item, outSvgStrings, outPaths, layerHints, inheritedRole, seqRef);
    }
    return;
  }
  if (typeof node !== 'object') return;

  const obj = node as Record<string, unknown>;

  // Determine role hint on this node
  const roleCandidate =
    typeof obj.processType === 'string'
      ? obj.processType
      : typeof obj.operation === 'string'
      ? obj.operation
      : typeof obj.mode === 'string'
      ? obj.mode
      : typeof obj.role === 'string'
      ? obj.role
      : typeof obj.type === 'string' && /cut|engrave|score|fill|mark/i.test(obj.type)
      ? obj.type
      : undefined;
  const activeRole: LayerRole = roleCandidate ? roleFromKeyword(roleCandidate) : inheritedRole;

  // Capture laser speed / power / passes hints if present
  const speedVal = Number(obj.speed ?? obj.speedMmMin ?? obj.cutSpeed ?? obj.velocity);
  const powerVal = Number(obj.power ?? obj.powerPct ?? obj.laserPower);
  const passesVal = Number(obj.passes ?? obj.repeat ?? obj.passCount);
  if (Number.isFinite(speedVal) && speedVal > 0 && speedVal <= 30000) {
    layerHints[activeRole] = {
      ...layerHints[activeRole],
      speed: speedVal < 60 ? Math.round(speedVal * 60) : Math.round(speedVal),
    };
  }
  if (Number.isFinite(powerVal) && powerVal > 0 && powerVal <= 100) {
    layerHints[activeRole] = {
      ...layerHints[activeRole],
      power: Math.round(powerVal),
    };
  }
  if (Number.isFinite(passesVal) && passesVal >= 1 && passesVal <= 20) {
    layerHints[activeRole] = {
      ...layerHints[activeRole],
      passes: Math.round(passesVal),
    };
  }

  // Embedded SVG path string in `d` or `pathData`
  const pathD =
    typeof obj.d === 'string'
      ? obj.d
      : typeof obj.pathData === 'string'
      ? obj.pathData
      : typeof obj.svgPath === 'string'
      ? obj.svgPath
      : null;
  if (pathD && /[Mm]\s*[-+\d]/.test(pathD)) {
    const stroke = activeRole === 'engrave' ? '#0000FF' : activeRole === 'score' ? '#00AA00' : '#FF0000';
    outSvgStrings.push(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400mm" height="400mm" viewBox="0 0 400 400"><path d="${pathD.replace(
        /"/g,
        ''
      )}" fill="none" stroke="${stroke}" /></svg>`
    );
  }

  // Direct polyline points array
  const rawPts = obj.points ?? obj.vertices ?? obj.polyline ?? obj.coords;
  const pts = extractPointsFromUnknownArray(rawPts);
  if (pts.length >= 2) {
    const closed =
      Boolean(obj.closed ?? obj.isClosed) ||
      (pts.length >= 3 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= 0.1);
    outPaths.push({
      id: `lac-json-p-${seqRef.count++}`,
      layerId: layerIdForRole(activeRole),
      role: activeRole,
      points: pts,
      closed,
    });
  }

  // Parametric rect/circle object inside JSON
  const shapeType = typeof obj.type === 'string' ? obj.type.toLowerCase() : '';
  if ((shapeType === 'rect' || shapeType === 'rectangle') && Number(obj.width) > 0 && Number(obj.height) > 0) {
    const x = Number(obj.x ?? obj.left ?? 0);
    const y = Number(obj.y ?? obj.top ?? 0);
    const w = Number(obj.width);
    const h = Number(obj.height);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h)) {
      outPaths.push({
        id: `lac-rect-${seqRef.count++}`,
        layerId: layerIdForRole(activeRole),
        role: activeRole,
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
  } else if ((shapeType === 'circle' || shapeType === 'ellipse') && (Number(obj.r) > 0 || Number(obj.radius) > 0 || Number(obj.rx) > 0)) {
    const cx = Number(obj.cx ?? obj.x ?? 0);
    const cy = Number(obj.cy ?? obj.y ?? 0);
    const rx = Number(obj.rx ?? obj.r ?? obj.radius ?? 0);
    const ry = Number(obj.ry ?? obj.r ?? obj.radius ?? rx);
    if (rx > 0 && ry > 0) {
      const steps = 36;
      const circlePts: Point2D[] = [];
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        circlePts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
      }
      outPaths.push({
        id: `lac-circ-${seqRef.count++}`,
        layerId: layerIdForRole(activeRole),
        role: activeRole,
        closed: true,
        points: circlePts,
      });
    }
  }

  for (const [k, val] of Object.entries(obj)) {
    if (k === 'points' || k === 'vertices' || k === 'polyline' || k === 'coords') continue;
    harvestGeometryFromJsonTree(val, outSvgStrings, outPaths, layerHints, activeRole, seqRef);
  }
}

function buildPanelFromRawPaths(paths: VectorPath[], label: string, idx: number): CadPanel {
  const cleaned = tagInnerHoles(chainOpenContours(paths, 0.12));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of cleaned) {
    for (const pt of p.points) {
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
  const normalized = cleaned.map((p) => ({
    ...p,
    points: p.points.map((pt) => ({
      x: Number((pt.x - minX).toFixed(3)),
      y: Number((pt.y - minY).toFixed(3)),
    })),
  }));
  return {
    id: `lac-panel-${Date.now()}-${idx}`,
    label,
    widthMm: Number(Math.max(1, maxX - minX).toFixed(2)),
    heightMm: Number(Math.max(1, maxY - minY).toFixed(2)),
    nestedX: 15,
    nestedY: 15,
    sheetIndex: 0,
    paths: normalized,
    transform3D: {
      position: [0, 1.5, 0],
      rotation: [-Math.PI / 2, 0, 0],
      explodeVector: [0, 0, 0],
    },
  };
}

function parseCutAndGraveProjectPayload(
  parsed: Record<string, unknown>,
  fallbackName: string,
  sourceFormat: LacImportResult['sourceFormat']
): LacImportResult | null {
  if (!Array.isArray(parsed.panels) || parsed.panels.length === 0) return null;
  const rawPanels = parsed.panels as CadPanel[];
  const validPanels = rawPanels.filter(
    (p) => p && typeof p.widthMm === 'number' && Array.isArray(p.paths) && p.paths.length > 0
  );
  if (validPanels.length === 0) return null;

  return {
    name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : fallbackName,
    panels: validPanels,
    layers: Array.isArray(parsed.layers) ? (parsed.layers as CutLayerConfig[]) : undefined,
    sheetConfig:
      parsed.sheetConfig && typeof parsed.sheetConfig === 'object'
        ? (parsed.sheetConfig as SheetConfig)
        : undefined,
    material:
      parsed.material && typeof parsed.material === 'object'
        ? (parsed.material as MaterialPreset)
        : undefined,
    machine:
      parsed.machine && typeof parsed.machine === 'object'
        ? (parsed.machine as MachineProfile)
        : undefined,
    boxSpec:
      parsed.boxSpec && typeof parsed.boxSpec === 'object'
        ? (parsed.boxSpec as ParametricBoxSpec)
        : undefined,
    patternConfig:
      parsed.patternConfig && typeof parsed.patternConfig === 'object'
        ? (parsed.patternConfig as PatternOverlayConfig)
        : undefined,
    textElements: Array.isArray(parsed.textElements)
      ? (parsed.textElements as CadTextElement[])
      : undefined,
    artworkElements: Array.isArray(parsed.artworkElements)
      ? (parsed.artworkElements as CadArtworkElement[])
      : undefined,
    sourceFormat,
    summary: `Projeto .LAC editável carregado com ${validPanels.length} peça(s), camadas e parâmetros preservados.`,
  };
}

/**
 * Parses a .LAC laser project file into editable Cut And Grave panels & metadata.
 * Supports:
 * 1) Cut And Grave .lac packages (ZIP with project.json + sheet SVGs)
 * 2) Bambu Suite / MakerWorld .lac packages (ZIP with embedded SVGs / DXFs / JSON config)
 * 3) Plain JSON .lac files
 * 4) Plain XML/SVG .lac files
 */
export async function parseLacToProject(
  buffer: ArrayBuffer,
  fallbackName = 'Projeto LAC'
): Promise<LacImportResult> {
  const bytes = new Uint8Array(buffer);
  const cleanName = fallbackName.replace(/\.lac$/i, '').trim() || 'Projeto LAC';

  // Case 1: ZIP-based .lac container (Bambu Suite, MakerWorld, Cut And Grave .lac)
  if (isZipSignature(bytes)) {
    const zip = await JSZip.loadAsync(buffer);
    const fileNames = Object.keys(zip.files).filter((n) => !zip.files[n].dir);

    // 1A. Check if this is a full editable Cut And Grave .lac project
    const projectJsonName = fileNames.find(
      (n) => n.toLowerCase() === 'project.json' || n.toLowerCase().endsWith('/project.json')
    );
    if (projectJsonName) {
      try {
        const raw = await zip.files[projectJsonName].async('string');
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const nativeRes = parseCutAndGraveProjectPayload(parsed, cleanName, 'cutandgrave-lac');
        if (nativeRes) return nativeRes;
      } catch {
        // Fall through to generic ZIP .lac extraction
      }
    }

    const extractedPanels: CadPanel[] = [];
    const jsonSvgStrings: string[] = [];
    const jsonRawPaths: VectorPath[] = [];
    const layerHints: Partial<Record<LayerRole, { speed?: number; power?: number; passes?: number }>> = {};
    let detectedTitle = cleanName;
    let firstRawSvg: string | undefined;

    // 1B. Parse all embedded SVG and DXF vector files inside the .lac archive
    const svgFiles = fileNames.filter((n) => n.toLowerCase().endsWith('.svg'));
    for (let i = 0; i < svgFiles.length; i++) {
      const fName = svgFiles[i];
      const svgText = await zip.files[fName].async('string');
      if (!firstRawSvg) firstRawSvg = svgText;
      const base = fName.split('/').pop()?.replace(/\.svg$/i, '') || `${cleanName} #${i + 1}`;
      const parsed = parseSvgToPanels(svgText, base);
      for (const p of parsed) {
        extractedPanels.push({ ...p, id: `lac-svg-${Date.now()}-${extractedPanels.length}` });
      }
    }

    const dxfFiles = fileNames.filter((n) => n.toLowerCase().endsWith('.dxf'));
    for (let i = 0; i < dxfFiles.length; i++) {
      const fName = dxfFiles[i];
      const dxfText = await zip.files[fName].async('string');
      const base = fName.split('/').pop()?.replace(/\.dxf$/i, '') || `${cleanName} DXF #${i + 1}`;
      const parsed = parseDxfToPanels(dxfText, base);
      for (const p of parsed) {
        extractedPanels.push({ ...p, id: `lac-dxf-${Date.now()}-${extractedPanels.length}` });
      }
    }

    // 1C. Inspect JSON/XML metadata inside the .lac archive (Bambu Suite canvas.json, config.json, etc.)
    const jsonFiles = fileNames.filter(
      (n) => n.toLowerCase().endsWith('.json') || n.toLowerCase().endsWith('.config')
    );
    for (const jf of jsonFiles) {
      try {
        const raw = await zip.files[jf].async('string');
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (typeof parsed.projectName === 'string' && parsed.projectName.trim()) {
          detectedTitle = parsed.projectName.trim();
        } else if (typeof parsed.name === 'string' && parsed.name.trim() && jf.toLowerCase().includes('meta')) {
          detectedTitle = parsed.name.trim();
        }
        // Only harvest inline vector data from JSON if no external SVG/DXF was already extracted,
        // or if JSON explicitly embeds additional geometry.
        harvestGeometryFromJsonTree(parsed, jsonSvgStrings, jsonRawPaths, layerHints);
      } catch {
        // Ignore non-JSON config files
      }
    }

    if (extractedPanels.length === 0 && jsonSvgStrings.length > 0) {
      for (let i = 0; i < jsonSvgStrings.length; i++) {
        const parsed = parseSvgToPanels(jsonSvgStrings[i], `${detectedTitle} #${i + 1}`);
        if (!firstRawSvg) firstRawSvg = jsonSvgStrings[i];
        for (const p of parsed) {
          extractedPanels.push({ ...p, id: `lac-jsvg-${Date.now()}-${extractedPanels.length}` });
        }
      }
    }

    if (extractedPanels.length === 0 && jsonRawPaths.length > 0) {
      extractedPanels.push(...decomposePathsIntoPanels(jsonRawPaths, detectedTitle));
    }

    // 1D. Check any XML files for embedded SVG / vector tags
    if (extractedPanels.length === 0) {
      const xmlFiles = fileNames.filter((n) => n.toLowerCase().endsWith('.xml'));
      for (const xf of xmlFiles) {
        const xmlText = await zip.files[xf].async('string');
        if (xmlText.includes('<svg')) {
          const parsed = parseSvgToPanels(xmlText, detectedTitle);
          extractedPanels.push(...parsed);
        }
      }
    }

    if (extractedPanels.length === 0) {
      throw new Error(
        `O arquivo .LAC (${fileNames.length} itens internos) não contém vetores SVG/DXF/JSON legíveis para corte.`
      );
    }

    const hintSummary = Object.entries(layerHints)
      .map(([role, cfg]) =>
        cfg ? `${role}: ${cfg.power ?? '?'}% / ${cfg.speed ?? '?'}mm/min` : ''
      )
      .filter(Boolean)
      .join(' · ');

    return {
      name: detectedTitle,
      panels: extractedPanels,
      sourceFormat: 'bambu-zip-lac',
      rawSvg: firstRawSvg,
      summary: `Pacote .LAC descompactado (${extractedPanels.length} peça(s) editável(is))${
        hintSummary ? ` · Parâmetros detectados: ${hintSummary}` : ''
      }.`,
    };
  }

  // Case 2: Text-based .lac (JSON or XML/SVG)
  const text = new TextDecoder('utf-8').decode(bytes).trim();
  if (!text) {
    throw new Error('O arquivo .LAC está vazio.');
  }

  if (text.startsWith('{') || text.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('Arquivo .LAC em formato JSON inválido ou corrompido.');
    }

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const nativeRes = parseCutAndGraveProjectPayload(
        parsed as Record<string, unknown>,
        cleanName,
        'json-lac'
      );
      if (nativeRes) return nativeRes;
    }

    const svgStrings: string[] = [];
    const rawPaths: VectorPath[] = [];
    const layerHints: Partial<Record<LayerRole, { speed?: number; power?: number; passes?: number }>> = {};
    harvestGeometryFromJsonTree(parsed, svgStrings, rawPaths, layerHints);

    const panels: CadPanel[] = [];
    for (let i = 0; i < svgStrings.length; i++) {
      panels.push(...parseSvgToPanels(svgStrings[i], `${cleanName} #${i + 1}`));
    }
    if (panels.length === 0 && rawPaths.length > 0) {
      panels.push(...decomposePathsIntoPanels(rawPaths, cleanName));
    }
    if (panels.length === 0) {
      throw new Error('Nenhum vetor ou caminho de corte encontrado dentro deste .LAC JSON.');
    }
    return {
      name: cleanName,
      panels,
      sourceFormat: 'json-lac',
      rawSvg: svgStrings[0],
      summary: `Arquivo .LAC (JSON) importado com ${panels.length} peça(s) editável(is).`,
    };
  }

  if (text.startsWith('<')) {
    const svgParsed = parseSvgToPanels(text, cleanName);
    if (svgParsed.length > 0) {
      return {
        name: cleanName,
        panels: svgParsed,
        sourceFormat: 'xml-svg-lac',
        rawSvg: text,
        summary: `Arquivo .LAC vetorial (XML/SVG) importado com ${svgParsed.length} peça(s).`,
      };
    }
  }

  throw new Error(
    'Formato .LAC binário proprietário não reconhecido. Se o arquivo veio de outro software criptografado, salve/exporte como .LAC padrão (ZIP/SVG) ou SVG/DXF.'
  );
}

/**
 * Exports the active editable Cut And Grave project into a standard ZIP-based .LAC archive
 * containing full editable metadata (project.json), manifest.json, and 1:1 mm sheet SVGs.
 */
export async function exportToLacBlob(params: {
  name: string;
  panels: CadPanel[];
  layers: CutLayerConfig[];
  material: MaterialPreset;
  machine: MachineProfile;
  sheetConfig: SheetConfig;
  boxSpec?: ParametricBoxSpec;
  patternConfig?: PatternOverlayConfig;
  textElements?: CadTextElement[];
  artworkElements?: CadArtworkElement[];
}): Promise<Blob> {
  const zip = new JSZip();
  const totalSheets = Math.max(1, getTotalSheetCount(params.panels, params.textElements, params.artworkElements));

  const sheetFiles: string[] = [];
  for (let i = 0; i < totalSheets; i++) {
    const sPanels = filterPanelsBySheet(params.panels, i);
    const svg = exportToSvg(sPanels, params.layers);
    const path = `design/sheet-${i + 1}.svg`;
    zip.file(path, svg);
    sheetFiles.push(path);
  }

  const projectPayload = {
    format: 'cut-and-grave-lac',
    version: '1.0.0',
    exportedAt: new Date().toISOString(),
    name: params.name,
    material: params.material,
    machine: params.machine,
    sheetConfig: params.sheetConfig,
    layers: params.layers,
    boxSpec: params.boxSpec,
    patternConfig: params.patternConfig,
    textElements: params.textElements ?? [],
    artworkElements: params.artworkElements ?? [],
    panels: params.panels,
  };

  const manifest = {
    application: 'Cut And Grave',
    format: 'LAC',
    version: '1.0',
    projectName: params.name,
    materialName: params.material.name,
    thicknessMm: params.material.thicknessMm,
    sheetWidthMm: params.sheetConfig.widthMm,
    sheetHeightMm: params.sheetConfig.heightMm,
    sheetCount: totalSheets,
    designFiles: sheetFiles,
    layers: params.layers.map((l) => ({
      id: l.id,
      name: l.name,
      role: l.role,
      speedMmMin: l.speedMmMin,
      powerPct: l.powerPct,
      passes: l.passes,
    })),
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('project.json', JSON.stringify(projectPayload, null, 2));

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/octet-stream',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
