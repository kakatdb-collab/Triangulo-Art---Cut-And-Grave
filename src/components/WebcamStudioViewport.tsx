import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  CheckCircle2,
  Crosshair,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Frame,
  Hand,
  LayoutGrid,
  Lock,
  Maximize2,
  Move,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  RotateCcw,
  RotateCw,
  Scan,
  Square,
  Target,
  Unlock,
  Upload,
  Video,
  VideoOff,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  CutLayerConfig,
  GrblMachineState,
  LaserAlignmentConfig,
  LaserFrameMode,
  MachineProfile,
  Point2D,
  RemoteCameraCommand,
  RemoteCutStation,
  RemoteLiveFeedDoc,
  ScrapFreeZone,
  SheetConfig,
  WebcamSheetCalibration,
  WebcamSheetQuad,
} from '../types/cad';
import {
  analyzeProjectSheetBounds,
  applyHomography,
  buildSheetHomographyPair,
  DEFAULT_WEBCAM_SHEET_QUAD,
  detectSheetCornersFromMedia,
  generateDemoBedWithSheetCanvas,
} from '../engine/webcamHomography';
import { buildTextElementPaths } from '../engine/vectorFont';
import { buildArtworkElementPaths } from '../engine/artworkEngine';
import {
  detectRegistrationMarksFromImageData,
  detectScrapFreeZonesFromImageData,
  generateRegistrationSheetSvg,
} from '../engine/printCutScrapEngine';

interface WebcamStudioViewportProps {
  webcamActive: boolean;
  webcamError: string | null;
  webcamVideoElement: HTMLVideoElement | null;
  cameraUrlImageElement: HTMLImageElement | null;
  cameraStreamUrl: string;
  cameraSourceType: 'webcam' | 'url' | 'snapshot';
  snapshotDataUrl?: string;
  onStartWebcam: () => void;
  onStopWebcam: () => void;
  onCaptureSnapshot: () => void;
  onUploadBedPhoto: (dataUrl: string) => void;
  // Remote PC Webcam Relay (when connected to another PC on the same account)
  activeRemoteStation?: RemoteCutStation | null;
  remoteLiveFeed?: RemoteLiveFeedDoc | null;
  onRequestRemoteCamera?: (cmd: RemoteCameraCommand) => void;
  // Project, sheet & machine bed data
  panels: CadPanel[];
  textElements: CadTextElement[];
  artworkElements: CadArtworkElement[];
  layers: CutLayerConfig[];
  sheetConfig: SheetConfig;
  activeSheetIndex: number;
  machine?: MachineProfile;
  // Calibration state
  calibration: WebcamSheetCalibration;
  onChangeCalibration: (patch: Partial<WebcamSheetCalibration>) => void;
  // Direct manipulation on webcam
  onBeginDragTransform: () => void;
  onNudgeProjectMm: (dxMm: number, dyMm: number) => void;
  onFitProjectToSheet: () => void;
  // Live laser state & alignment controls
  machineState: GrblMachineState;
  alignmentConfig: LaserAlignmentConfig;
  focusActive: boolean;
  focusRemainingSec: number;
  framingActive: boolean;
  onToggleFocus: () => void;
  onRunFrame: (mode?: LaserFrameMode) => void;
  onStopFrame: () => void;
  onBackToCad: () => void;
  onNestIntoScrapZones?: (zones: ScrapFreeZone[]) => void;
}

type CornerKey = keyof WebcamSheetQuad;
type SideKey = 'top' | 'right' | 'bottom' | 'left';
type ActivePinHandle =
  | { kind: 'corner'; target: 'sheet' | 'bed'; key: CornerKey }
  | { kind: 'side'; target: 'sheet' | 'bed'; key: SideKey };

const DEFAULT_BED_QUAD: WebcamSheetQuad = {
  topLeft: { x: 0.08, y: 0.08 },
  topRight: { x: 0.92, y: 0.08 },
  bottomRight: { x: 0.92, y: 0.92 },
  bottomLeft: { x: 0.08, y: 0.92 },
};

const CORNER_META: Array<{ key: CornerKey; label: string; shortSheet: string; shortBed: string }> = [
  { key: 'topLeft', label: 'Superior Esquerdo', shortSheet: 'C1', shortBed: 'M1' },
  { key: 'topRight', label: 'Superior Direito', shortSheet: 'C2', shortBed: 'M2' },
  { key: 'bottomRight', label: 'Inferior Direito', shortSheet: 'C3', shortBed: 'M3' },
  { key: 'bottomLeft', label: 'Inferior Esquerdo (Home)', shortSheet: 'C4', shortBed: 'M4' },
];

const SIDE_META: Array<{
  key: SideKey;
  corners: [CornerKey, CornerKey];
  label: string;
  horizontal: boolean;
}> = [
  { key: 'top', corners: ['topLeft', 'topRight'], label: 'Borda Superior', horizontal: true },
  { key: 'right', corners: ['topRight', 'bottomRight'], label: 'Lateral Direita', horizontal: false },
  { key: 'bottom', corners: ['bottomLeft', 'bottomRight'], label: 'Borda Inferior', horizontal: true },
  { key: 'left', corners: ['topLeft', 'bottomLeft'], label: 'Lateral Esquerda', horizontal: false },
];

function clamp01(v: number): number {
  return Math.max(0.01, Math.min(0.99, v));
}

function getSideMidpoint(quad: WebcamSheetQuad, side: SideKey): Point2D {
  const meta = SIDE_META.find((s) => s.key === side)!;
  const a = quad[meta.corners[0]];
  const b = quad[meta.corners[1]];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function getMediaDimensions(
  media: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
): { w: number; h: number } {
  if (media instanceof HTMLVideoElement) {
    return { w: media.videoWidth, h: media.videoHeight };
  }
  if (media instanceof HTMLImageElement) {
    return { w: media.naturalWidth, h: media.naturalHeight };
  }
  return { w: media.width, h: media.height };
}

function drawTransformedMediaToCanvas(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  target: HTMLCanvasElement,
  opts: {
    flipX: boolean;
    flipY: boolean;
    zoom: number;
    rotationDeg: number;
    panX: number;
    panY: number;
  }
): boolean {
  const { w: rawW, h: rawH } = getMediaDimensions(source);
  if (rawW <= 0 || rawH <= 0) return false;

  // Cap internal working resolution for silky 60fps rendering + loupe clarity
  const maxW = 1280;
  const scaleDown = rawW > maxW ? maxW / rawW : 1;
  const outW = Math.max(2, Math.round(rawW * scaleDown));
  const outH = Math.max(2, Math.round(rawH * scaleDown));

  if (target.width !== outW || target.height !== outH) {
    target.width = outW;
    target.height = outH;
  }

  const ctx = target.getContext('2d');
  if (!ctx) return false;

  ctx.save();
  ctx.fillStyle = '#060a11';
  ctx.fillRect(0, 0, outW, outH);

  ctx.translate(outW / 2 + opts.panX * outW, outH / 2 + opts.panY * outH);
  ctx.rotate((opts.rotationDeg * Math.PI) / 180);
  ctx.scale(
    (opts.flipX ? -1 : 1) * opts.zoom,
    (opts.flipY ? -1 : 1) * opts.zoom
  );
  ctx.drawImage(source, -outW / 2, -outH / 2, outW, outH);
  ctx.restore();
  return true;
}

export const WebcamStudioViewport: React.FC<WebcamStudioViewportProps> = ({
  webcamActive,
  webcamError,
  webcamVideoElement,
  cameraUrlImageElement,
  cameraStreamUrl,
  cameraSourceType,
  snapshotDataUrl,
  onStartWebcam,
  onStopWebcam,
  onCaptureSnapshot,
  onUploadBedPhoto,
  activeRemoteStation,
  remoteLiveFeed,
  onRequestRemoteCamera,
  panels,
  textElements,
  artworkElements,
  layers,
  sheetConfig,
  activeSheetIndex,
  machine,
  calibration,
  onChangeCalibration,
  onBeginDragTransform,
  onNudgeProjectMm,
  onFitProjectToSheet,
  machineState,
  alignmentConfig,
  focusActive,
  focusRemainingSec,
  framingActive,
  onToggleFocus,
  onRunFrame,
  onStopFrame,
  onBackToCad,
  onNestIntoScrapZones,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const transformedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const snapshotImgRef = useRef<HTMLImageElement | null>(null);
  const remoteImgRef = useRef<HTMLImageElement | null>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [useDemoBed, setUseDemoBed] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string | null>(null);
  const [scrapZones, setScrapZones] = useState<ScrapFreeZone[]>([]);
  const [nudgeStepMm, setNudgeStepMm] = useState<1 | 5>(5);
  const [draggingHandle, setDraggingHandle] = useState<ActivePinHandle | null>(null);
  const [draggingProject, setDraggingProject] = useState(false);
  const [draggingPan, setDraggingPan] = useState(false);
  const [panToolActive, setPanToolActive] = useState(false);
  const [showControlsPanel, setShowControlsPanel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1320 : true
  );
  const [remoteImgTick, setRemoteImgTick] = useState(0);

  // ALWAYS show the camera physically connected to the laser machine when bound to a remote laser station
  const isRemoteMode = Boolean(activeRemoteStation);
  const canControlLaser = machineState.connected || Boolean(activeRemoteStation);

  const calibrationTarget: 'sheet' | 'bed' = calibration.calibrationTarget ?? 'sheet';
  const flipX = Boolean(calibration.flipX);
  const flipY = Boolean(calibration.flipY);
  const zoom = Math.max(0.5, Math.min(3.0, calibration.zoom ?? 1));
  const rotationDeg = Math.max(-180, Math.min(180, calibration.rotationDeg ?? 0));
  const panX = Math.max(-0.5, Math.min(0.5, calibration.panX ?? 0));
  const panY = Math.max(-0.5, Math.min(0.5, calibration.panY ?? 0));
  const bedCorners = calibration.bedCorners;

  const bedWidthMm = activeRemoteStation?.bedWidthMm ?? machine?.bedWidthMm ?? sheetConfig.widthMm;
  const bedHeightMm = activeRemoteStation?.bedHeightMm ?? machine?.bedHeightMm ?? sheetConfig.heightMm;

  // Ensure offscreen transformed canvas exists
  useEffect(() => {
    if (!transformedCanvasRef.current) {
      transformedCanvasRef.current = document.createElement('canvas');
    }
  }, []);

  // Refs for smooth 60fps pointer dragging without stale closures
  const videoRectRef = useRef<{ x: number; y: number; w: number; h: number }>({
    x: 0,
    y: 0,
    w: 1,
    h: 1,
  });
  const dragPointerStartRef = useRef<{
    lastNormX: number;
    lastNormY: number;
    cursorCanvasX: number;
    cursorCanvasY: number;
    initialQuad?: WebcamSheetQuad;
    startNormX?: number;
    startNormY?: number;
    initialPanX?: number;
    initialPanY?: number;
  } | null>(null);

  // Load remote live webcam frame into HTMLImageElement whenever Relay or Firestore pushes a fresh frame
  useEffect(() => {
    const frameUrl = remoteLiveFeed?.frameDataUrl;
    if (!frameUrl) {
      remoteImgRef.current = null;
      setRemoteImgTick((t) => t + 1);
      return;
    }
    const img = new Image();
    img.onload = () => {
      remoteImgRef.current = img;
      setRemoteImgTick((t) => t + 1);
    };
    img.src = frameUrl;
  }, [remoteLiveFeed?.frameDataUrl]);

  const lastRemoteCamDemandRef = useRef<{ stationId: string; at: number }>({ stationId: '', at: 0 });
  useEffect(() => {
    if (!isRemoteMode || !activeRemoteStation?.id || !onRequestRemoteCamera) return;
    if (remoteLiveFeed?.frameDataUrl) return;
    if (!remoteLiveFeed?.cameraActive) return;
    const now = Date.now();
    if (
      lastRemoteCamDemandRef.current.stationId === activeRemoteStation.id &&
      now - lastRemoteCamDemandRef.current.at < 15_000
    ) {
      return;
    }
    lastRemoteCamDemandRef.current = { stationId: activeRemoteStation.id, at: now };
    onRequestRemoteCamera('start');
  }, [isRemoteMode, activeRemoteStation?.id, remoteLiveFeed?.cameraActive, remoteLiveFeed?.frameDataUrl, onRequestRemoteCamera]);

  // Load snapshot image element when snapshotDataUrl changes
  useEffect(() => {
    if (!snapshotDataUrl) {
      snapshotImgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      snapshotImgRef.current = img;
    };
    img.src = snapshotDataUrl;
  }, [snapshotDataUrl]);

  // Generate synthetic demo bed canvas when user activates demo mode
  useEffect(() => {
    if (!useDemoBed) {
      demoCanvasRef.current = null;
      return;
    }
    demoCanvasRef.current = generateDemoBedWithSheetCanvas(sheetConfig);
  }, [useDemoBed, sheetConfig]);

  // Active sheet geometry (panels, text, artwork)
  const activePanels = useMemo(
    () => panels.filter((p) => !p.hidden && (p.sheetIndex ?? 0) === activeSheetIndex),
    [panels, activeSheetIndex]
  );

  const activeTexts = useMemo(
    () => textElements.filter((t) => t.enabled && t.sheetIndex === activeSheetIndex),
    [textElements, activeSheetIndex]
  );

  const activeArtworks = useMemo(
    () => artworkElements.filter((a) => a.enabled && a.sheetIndex === activeSheetIndex),
    [artworkElements, activeSheetIndex]
  );

  const layerColorByRole = useMemo(() => {
    const map: Record<string, string> = {
      cut: '#f43f5e',
      engrave: '#38bdf8',
      score: '#fbbf24',
    };
    for (const l of layers) {
      if (l.color) map[l.role] = l.color;
    }
    return map;
  }, [layers]);

  // Precompute Sheet-mm paths for fast 60fps overlay rendering
  const sheetPaths = useMemo(() => {
    const result: Array<{ role: 'cut' | 'engrave' | 'score'; closed: boolean; points: Point2D[] }> = [];

    for (const panel of activePanels) {
      for (const path of panel.paths) {
        if (path.ignored || path.points.length < 2) continue;
        result.push({
          role: path.role,
          closed: path.closed,
          points: path.points.map((pt) => ({
            x: panel.nestedX + pt.x,
            y: panel.nestedY + pt.y,
          })),
        });
      }
    }

    for (const t of activeTexts) {
      const built = buildTextElementPaths(t);
      for (const vp of built) {
        if (vp.points.length < 2) continue;
        result.push({
          role: vp.role,
          closed: vp.closed,
          points: vp.points,
        });
      }
    }

    for (const art of activeArtworks) {
      const built = buildArtworkElementPaths(art);
      for (const vp of built) {
        if (vp.points.length < 2) continue;
        result.push({
          role: vp.role,
          closed: vp.closed,
          points: vp.points,
        });
      }
    }

    return result;
  }, [activePanels, activeTexts, activeArtworks]);

  // Analyze whether project fits completely inside sheet limits
  const boundsAnalysis = useMemo(
    () => analyzeProjectSheetBounds(panels, textElements, artworkElements, sheetConfig, activeSheetIndex),
    [panels, textElements, artworkElements, sheetConfig, activeSheetIndex]
  );

  // Compute Sheet Homography pair (Sheet mm <-> Normalized Image 0..1)
  const homographyPair = useMemo(
    () => buildSheetHomographyPair(sheetConfig.widthMm, sheetConfig.heightMm, calibration.corners),
    [sheetConfig.widthMm, sheetConfig.heightMm, calibration.corners]
  );

  // Optional Machine Bed Homography (Bed mm <-> Normalized Image 0..1) for accurate laser head crosshair
  const bedHomographyPair = useMemo(
    () =>
      bedCorners
        ? buildSheetHomographyPair(bedWidthMm, bedHeightMm, bedCorners)
        : null,
    [bedCorners, bedWidthMm, bedHeightMm]
  );

  const hasRemoteFrame = Boolean(
    isRemoteMode && remoteImgRef.current && remoteImgRef.current.naturalWidth > 0
  );

  const hasLiveFeed = useMemo(() => {
    if (useDemoBed) return true;
    if (isRemoteMode) return hasRemoteFrame;
    if (cameraSourceType === 'webcam' && webcamActive && webcamVideoElement) return true;
    if (cameraSourceType === 'url' && cameraStreamUrl.trim().length > 0) return true;
    if (snapshotDataUrl) return true;
    return false;
  }, [
    useDemoBed,
    isRemoteMode,
    hasRemoteFrame,
    remoteImgTick,
    cameraSourceType,
    webcamActive,
    webcamVideoElement,
    cameraStreamUrl,
    snapshotDataUrl,
  ]);

  // Effective laser head coordinates (uses remote live telemetry when connected remotely!)
  const effectiveWpos = useMemo(() => {
    if (isRemoteMode && remoteLiveFeed) {
      return { x: remoteLiveFeed.wposX, y: remoteLiveFeed.wposY };
    }
    return { x: machineState.wpos.x, y: machineState.wpos.y };
  }, [isRemoteMode, remoteLiveFeed, machineState.wpos.x, machineState.wpos.y]);

  const effectiveLaserRunning = isRemoteMode
    ? Boolean(remoteLiveFeed?.jobRunning || remoteLiveFeed?.machineStatus === 'Run')
    : Boolean(machineState.jobRunning || machineState.status === 'Run');

  // Auto-detect sheet corners from current transformed media frame
  const handleAutoDetectSheet = () => {
    const transformed = transformedCanvasRef.current;
    if (!transformed || transformed.width < 10 || transformed.height < 10) {
      setDetectMessage('Ative a webcam, conecte à webcam remota ou envie uma foto da mesa primeiro.');
      return;
    }

    const res = detectSheetCornersFromMedia(transformed);
    if (!res) {
      setDetectMessage('Não foi possível analisar o quadro de vídeo. Aguarde a imagem carregar.');
      return;
    }

    onChangeCalibration({
      corners: res.corners,
      calibrationTarget: 'sheet',
      detected: res.confidence >= 38,
      detectionConfidence: res.confidence,
      lockCorners: false,
    });
    setDetectMessage(res.message);
  };

  const handleResetCorners = () => {
    if (calibrationTarget === 'bed') {
      onChangeCalibration({
        bedCorners: { ...DEFAULT_BED_QUAD },
        lockCorners: false,
      });
      setDetectMessage('Limites da mesa redefinidos para a área padrão.');
    } else {
      onChangeCalibration({
        corners: { ...DEFAULT_WEBCAM_SHEET_QUAD },
        detected: false,
        detectionConfidence: 0,
        lockCorners: false,
      });
      setDetectMessage('Cantos da chapa redefinidos. Arraste os pinos das pontas ou laterais.');
    }
  };

  const handleEnableBedCalibration = () => {
    onChangeCalibration({
      calibrationTarget: 'bed',
      bedCorners: bedCorners ?? { ...DEFAULT_BED_QUAD },
      lockCorners: false,
    });
    setDetectMessage('Modo Calibração da Mesa ativo — ajuste os pinos âmbar nas bordas reais da mesa.');
  };

  const handleFitSheetInsideBed = () => {
    if (!bedCorners) {
      setDetectMessage('Calibre primeiro os Limites da Mesa antes de encaixar a chapa.');
      return;
    }
    // Inset sheet quad proportionally inside calibrated machine bed according to sheet/bed ratio
    const rx = Math.min(1, Math.max(0.2, sheetConfig.widthMm / Math.max(1, bedWidthMm)));
    const ry = Math.min(1, Math.max(0.2, sheetConfig.heightMm / Math.max(1, bedHeightMm)));
    const bedPair = buildSheetHomographyPair(bedWidthMm, bedHeightMm, bedCorners);
    if (!bedPair) return;
    const marginX = ((1 - rx) * bedWidthMm) / 2;
    const marginY = ((1 - ry) * bedHeightMm) / 2;
    const nextQuad: WebcamSheetQuad = {
      topLeft: applyHomography(bedPair.mmToNorm, marginX, marginY),
      topRight: applyHomography(bedPair.mmToNorm, marginX + sheetConfig.widthMm, marginY),
      bottomRight: applyHomography(
        bedPair.mmToNorm,
        marginX + sheetConfig.widthMm,
        marginY + sheetConfig.heightMm
      ),
      bottomLeft: applyHomography(bedPair.mmToNorm, marginX, marginY + sheetConfig.heightMm),
    };
    onChangeCalibration({
      corners: {
        topLeft: { x: clamp01(nextQuad.topLeft.x), y: clamp01(nextQuad.topLeft.y) },
        topRight: { x: clamp01(nextQuad.topRight.x), y: clamp01(nextQuad.topRight.y) },
        bottomRight: { x: clamp01(nextQuad.bottomRight.x), y: clamp01(nextQuad.bottomRight.y) },
        bottomLeft: { x: clamp01(nextQuad.bottomLeft.x), y: clamp01(nextQuad.bottomLeft.y) },
      },
      calibrationTarget: 'sheet',
      detected: true,
      detectionConfidence: 95,
    });
    setDetectMessage(
      `Chapa (${sheetConfig.widthMm}×${sheetConfig.heightMm}mm) posicionada proporcionalmente dentro da mesa (${bedWidthMm}×${bedHeightMm}mm).`
    );
  };

  const handleResetOptics = () => {
    onChangeCalibration({
      flipX: false,
      flipY: false,
      zoom: 1,
      rotationDeg: 0,
      panX: 0,
      panY: 0,
    });
  };

  const handleUploadFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUseDemoBed(false);
        onUploadBedPhoto(reader.result);
        setDetectMessage('Foto da mesa carregada! Clique em "Auto-Detectar Chapa" ou arraste os pinos.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Main real-time 60fps canvas rendering loop
  useEffect(() => {
    let rafId = 0;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      const transformedCanvas = transformedCanvasRef.current;
      if (!canvas || !container || !transformedCanvas) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw <= 0 || ch <= 0) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(cw * dpr);
      const targetH = Math.round(ch * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Dark studio background
      ctx.fillStyle = '#070b12';
      ctx.fillRect(0, 0, cw, ch);

      // Subtle engineering dot/grid background
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < cw; gx += 32) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, ch);
        ctx.stroke();
      }
      for (let gy = 0; gy < ch; gy += 32) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(cw, gy);
        ctx.stroke();
      }

      // Resolve raw active media source
      let rawMedia: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null = null;
      if (useDemoBed && demoCanvasRef.current) {
        rawMedia = demoCanvasRef.current;
      } else if (isRemoteMode) {
        if (remoteImgRef.current && remoteImgRef.current.naturalWidth > 0) {
          rawMedia = remoteImgRef.current;
        }
      } else if (
        cameraSourceType === 'webcam' &&
        webcamActive &&
        webcamVideoElement &&
        webcamVideoElement.readyState >= 2 &&
        webcamVideoElement.videoWidth > 0
      ) {
        rawMedia = webcamVideoElement;
      } else if (
        cameraSourceType === 'url' &&
        cameraUrlImageElement &&
        cameraUrlImageElement.complete &&
        cameraUrlImageElement.naturalWidth > 0
      ) {
        rawMedia = cameraUrlImageElement;
      } else if (snapshotImgRef.current && snapshotImgRef.current.naturalWidth > 0) {
        rawMedia = snapshotImgRef.current;
      }

      const mediaReady = rawMedia
        ? drawTransformedMediaToCanvas(rawMedia, transformedCanvas, {
            flipX,
            flipY,
            zoom,
            rotationDeg,
            panX,
            panY,
          })
        : false;

      // Compute aspect-fit video rect inside canvas (tight 8px margin so the entire camera frame fits cleanly)
      const pad = 8;
      const availW = Math.max(60, cw - pad * 2);
      const availH = Math.max(60, ch - pad * 2);
      const aspect =
        mediaReady && transformedCanvas.width > 0 && transformedCanvas.height > 0
          ? transformedCanvas.width / transformedCanvas.height
          : 16 / 9;

      let drawW = availW;
      let drawH = drawW / aspect;
      if (drawH > availH) {
        drawH = availH;
        drawW = drawH * aspect;
      }
      const drawX = (cw - drawW) / 2;
      const drawY = (ch - drawH) / 2;
      videoRectRef.current = { x: drawX, y: drawY, w: drawW, h: drawH };

      // 1) Draw transformed camera frame or crisp frame border
      if (mediaReady) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(drawX, drawY, drawW, drawH);
        ctx.clip();
        ctx.drawImage(transformedCanvas, drawX, drawY, drawW, drawH);
        ctx.restore();

        ctx.strokeStyle = isRemoteMode
          ? 'rgba(34, 211, 238, 0.45)'
          : 'rgba(148, 163, 184, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(drawX, drawY, drawW, drawH);
      } else {
        ctx.fillStyle = '#0d1320';
        ctx.fillRect(drawX, drawY, drawW, drawH);
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
        ctx.setLineDash([6, 6]);
        ctx.strokeRect(drawX, drawY, drawW, drawH);
        ctx.setLineDash([]);
      }

      const normToCanvas = (p: Point2D): Point2D => ({
        x: drawX + p.x * drawW,
        y: drawY + p.y * drawH,
      });

      const sheetToCanvas = (mx: number, my: number): Point2D | null => {
        if (!homographyPair) return null;
        const norm = applyHomography(homographyPair.mmToNorm, mx, my);
        return normToCanvas(norm);
      };

      const bedToCanvas = (mx: number, my: number): Point2D | null => {
        if (!bedHomographyPair) return null;
        const norm = applyHomography(bedHomographyPair.mmToNorm, mx, my);
        return normToCanvas(norm);
      };

      // 2) Draw Machine Bed Limits Quad (Amber dashed outline) if calibrated
      if (bedCorners) {
        const bTL = normToCanvas(bedCorners.topLeft);
        const bTR = normToCanvas(bedCorners.topRight);
        const bBR = normToCanvas(bedCorners.bottomRight);
        const bBL = normToCanvas(bedCorners.bottomLeft);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(bTL.x, bTL.y);
        ctx.lineTo(bTR.x, bTR.y);
        ctx.lineTo(bBR.x, bBR.y);
        ctx.lineTo(bBL.x, bBL.y);
        ctx.closePath();
        ctx.fillStyle =
          calibrationTarget === 'bed'
            ? 'rgba(245, 158, 11, 0.08)'
            : 'rgba(245, 158, 11, 0.03)';
        ctx.fill();
        ctx.strokeStyle =
          calibrationTarget === 'bed'
            ? 'rgba(251, 191, 36, 0.95)'
            : 'rgba(245, 158, 11, 0.6)';
        ctx.lineWidth = calibrationTarget === 'bed' ? 2.4 : 1.5;
        ctx.setLineDash([8, 6]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Bed dimension label at top-left edge
        ctx.font = 'bold 10px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = 'rgba(251, 191, 36, 0.95)';
        ctx.textAlign = 'left';
        ctx.fillText(`MESA ${bedWidthMm}×${bedHeightMm} mm`, bTL.x + 12, bTL.y - 8);
        ctx.restore();
      }

      // 3) Draw Calibrated Sheet Quad (Cyan/Emerald boundary + optional dark outside vignette)
      const cTL = normToCanvas(calibration.corners.topLeft);
      const cTR = normToCanvas(calibration.corners.topRight);
      const cBR = normToCanvas(calibration.corners.bottomRight);
      const cBL = normToCanvas(calibration.corners.bottomLeft);

      if (mediaReady) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(drawX, drawY, drawW, drawH);
        ctx.moveTo(cTL.x, cTL.y);
        ctx.lineTo(cBL.x, cBL.y);
        ctx.lineTo(cBR.x, cBR.y);
        ctx.lineTo(cTR.x, cTR.y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(2, 6, 23, 0.34)';
        ctx.fill('evenodd');
        ctx.restore();
      }

      // Sheet perspective grid (every 50mm)
      if (homographyPair && calibration.simulateProjectOverlay) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.lineWidth = 1;
        const stepMm = 50;
        for (let gx = stepMm; gx < sheetConfig.widthMm; gx += stepMm) {
          const p0 = sheetToCanvas(gx, 0);
          const p1 = sheetToCanvas(gx, sheetConfig.heightMm);
          if (p0 && p1) {
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
          }
        }
        for (let gy = stepMm; gy < sheetConfig.heightMm; gy += stepMm) {
          const p0 = sheetToCanvas(0, gy);
          const p1 = sheetToCanvas(sheetConfig.widthMm, gy);
          if (p0 && p1) {
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Sheet outer perimeter border
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cTL.x, cTL.y);
      ctx.lineTo(cTR.x, cTR.y);
      ctx.lineTo(cBR.x, cBR.y);
      ctx.lineTo(cBL.x, cBL.y);
      ctx.closePath();
      ctx.strokeStyle = !boundsAnalysis.inBounds
        ? 'rgba(244, 63, 94, 0.92)'
        : calibrationTarget === 'sheet'
          ? 'rgba(34, 211, 238, 0.95)'
          : 'rgba(34, 211, 238, 0.55)';
      ctx.lineWidth = calibrationTarget === 'sheet' ? 2.4 : 1.6;
      ctx.stroke();

      // Sheet dimension labels along top & left edges
      const topMid = { x: (cTL.x + cTR.x) / 2, y: (cTL.y + cTR.y) / 2 };
      const leftMid = { x: (cTL.x + cBL.x) / 2, y: (cTL.y + cBL.y) / 2 };
      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = 'rgba(224, 242, 254, 0.95)';
      ctx.textAlign = 'center';
      ctx.fillText(`CHAPA ${sheetConfig.widthMm} mm`, topMid.x, topMid.y - 14);
      ctx.save();
      ctx.translate(leftMid.x - 16, leftMid.y);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(`${sheetConfig.heightMm} mm`, 0, 0);
      ctx.restore();
      ctx.restore();

      // 4) Draw 1:1 Perspective-Projected CAD Project Simulation Overlay
      if (calibration.simulateProjectOverlay && homographyPair) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.2, Math.min(1, calibration.overlayOpacity));

        if (boundsAnalysis.totalItems > 0 && boundsAnalysis.projectBoundsMm) {
          const b = boundsAnalysis.projectBoundsMm;
          const b0 = sheetToCanvas(b.minX, b.minY);
          const b1 = sheetToCanvas(b.maxX, b.minY);
          const b2 = sheetToCanvas(b.maxX, b.maxY);
          const b3 = sheetToCanvas(b.minX, b.maxY);
          if (b0 && b1 && b2 && b3) {
            ctx.beginPath();
            ctx.moveTo(b0.x, b0.y);
            ctx.lineTo(b1.x, b1.y);
            ctx.lineTo(b2.x, b2.y);
            ctx.lineTo(b3.x, b3.y);
            ctx.closePath();
            ctx.fillStyle = !boundsAnalysis.inBounds
              ? 'rgba(244, 63, 94, 0.16)'
              : 'rgba(16, 185, 129, 0.11)';
            ctx.fill();
            ctx.strokeStyle = !boundsAnalysis.inBounds
              ? 'rgba(251, 113, 133, 0.92)'
              : 'rgba(52, 211, 153, 0.78)';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([6, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const path of sheetPaths) {
          ctx.beginPath();
          let started = false;
          for (let i = 0; i < path.points.length; i++) {
            const p = sheetToCanvas(path.points[i].x, path.points[i].y);
            if (!p) continue;
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          }
          if (path.closed && started) ctx.closePath();

          ctx.strokeStyle = '#020617';
          ctx.lineWidth = path.role === 'cut' ? 4.0 : 2.6;
          ctx.stroke();

          ctx.strokeStyle =
            path.role === 'cut'
              ? layerColorByRole.cut || '#f43f5e'
              : path.role === 'engrave'
                ? layerColorByRole.engrave || '#38bdf8'
                : layerColorByRole.score || '#fbbf24';
          ctx.lineWidth = path.role === 'cut' ? 2.1 : 1.3;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5) Draw Live Laser Head Crosshair (uses Bed Homography when calibrated, else Sheet Homography)
      if (calibration.showLaserCrosshair && (bedHomographyPair || homographyPair)) {
        const useBedMap = Boolean(bedHomographyPair);
        const refH = useBedMap ? bedHeightMm : sheetConfig.heightMm;
        const headX = effectiveWpos.x;
        const headY = refH - effectiveWpos.y;
        const headCanvas = useBedMap ? bedToCanvas(headX, headY) : sheetToCanvas(headX, headY);
        if (headCanvas) {
          const isLaserHot = focusActive || framingActive || effectiveLaserRunning;
          ctx.save();
          if (isLaserHot) {
            const grad = ctx.createRadialGradient(
              headCanvas.x,
              headCanvas.y,
              1,
              headCanvas.x,
              headCanvas.y,
              22
            );
            grad.addColorStop(0, focusActive ? 'rgba(56, 189, 248, 0.95)' : 'rgba(249, 115, 22, 0.95)');
            grad.addColorStop(0.5, focusActive ? 'rgba(56, 189, 248, 0.35)' : 'rgba(249, 115, 22, 0.35)');
            grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(headCanvas.x, headCanvas.y, 22, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.strokeStyle = focusActive
            ? '#38bdf8'
            : framingActive || effectiveLaserRunning
              ? '#fb923c'
              : '#34d399';
          ctx.lineWidth = 1.9;
          ctx.beginPath();
          ctx.arc(headCanvas.x, headCanvas.y, 10, 0, Math.PI * 2);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(headCanvas.x - 16, headCanvas.y);
          ctx.lineTo(headCanvas.x - 5, headCanvas.y);
          ctx.moveTo(headCanvas.x + 5, headCanvas.y);
          ctx.lineTo(headCanvas.x + 16, headCanvas.y);
          ctx.moveTo(headCanvas.x, headCanvas.y - 16);
          ctx.lineTo(headCanvas.x, headCanvas.y - 5);
          ctx.moveTo(headCanvas.x, headCanvas.y + 5);
          ctx.lineTo(headCanvas.x, headCanvas.y + 16);
          ctx.stroke();

          ctx.fillStyle = focusActive ? '#e0f2fe' : '#f97316';
          ctx.beginPath();
          ctx.arc(headCanvas.x, headCanvas.y, 3, 0, Math.PI * 2);
          ctx.fill();

          const label = `LASER X:${effectiveWpos.x.toFixed(1)} Y:${effectiveWpos.y.toFixed(1)}`;
          ctx.font = 'bold 10px ui-monospace, SFMono-Regular, monospace';
          const tw = ctx.measureText(label).width + 10;
          ctx.fillStyle = 'rgba(2, 6, 23, 0.86)';
          ctx.fillRect(headCanvas.x + 14, headCanvas.y - 18, tw, 18);
          ctx.strokeStyle = focusActive ? 'rgba(56, 189, 248, 0.75)' : 'rgba(52, 211, 153, 0.65)';
          ctx.lineWidth = 1;
          ctx.strokeRect(headCanvas.x + 14, headCanvas.y - 18, tw, 18);
          ctx.fillStyle = focusActive ? '#7dd3fc' : '#6ee7b7';
          ctx.textAlign = 'left';
          ctx.fillText(label, headCanvas.x + 19, headCanvas.y - 6);
          ctx.restore();
        }
      }

      // 5b) Draw detected Scrap-Free Zones (Modo Retalho)
      if (scrapZones.length > 0 && homographyPair) {
        scrapZones.forEach((z, idx) => {
          const p0 = sheetToCanvas(z.x, z.y);
          const p1 = sheetToCanvas(z.x + z.widthMm, z.y);
          const p2 = sheetToCanvas(z.x + z.widthMm, z.y + z.heightMm);
          const p3 = sheetToCanvas(z.x, z.y + z.heightMm);
          if (!p0 || !p1 || !p2 || !p3) return;
          ctx.save();
          ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.lineTo(p3.x, p3.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
          const lbl = `Retalho #${idx + 1} (${Math.round(z.widthMm)}×${Math.round(z.heightMm)}mm)`;
          ctx.font = 'bold 10px ui-monospace, SFMono-Regular, monospace';
          const cx = (p0.x + p2.x) * 0.5;
          const cy = (p0.y + p2.y) * 0.5;
          ctx.textAlign = 'center';
          ctx.fillStyle = '#022c22';
          ctx.fillRect(cx - ctx.measureText(lbl).width * 0.5 - 5, cy - 8, ctx.measureText(lbl).width + 10, 16);
          ctx.fillStyle = '#6ee7b7';
          ctx.fillText(lbl, cx, cy + 3);
          ctx.restore();
        });
      }

      // 6) Draw Interactive 8-Point Pinning Frame (4 Corner Pins + 4 Side Midpoint Pins) for Active Quad
      if (!calibration.lockCorners) {
        const activeQuad =
          calibrationTarget === 'bed' ? bedCorners ?? DEFAULT_BED_QUAD : calibration.corners;
        const primaryStroke = calibrationTarget === 'bed' ? '#fbbf24' : '#22d3ee';
        const activeAccent = '#f97316';

        // 6A) 4 Side / Edge Midpoint Pins (pinos nas laterais do quadro)
        for (const side of SIDE_META) {
          const mid = getSideMidpoint(activeQuad, side.key);
          const pos = normToCanvas(mid);
          const isDraggingThis =
            draggingHandle?.kind === 'side' &&
            draggingHandle.target === calibrationTarget &&
            draggingHandle.key === side.key;

          const pw = side.horizontal ? 28 : 11;
          const ph = side.horizontal ? 11 : 28;

          ctx.save();
          ctx.fillStyle = isDraggingThis ? activeAccent : 'rgba(15, 23, 42, 0.92)';
          ctx.strokeStyle = isDraggingThis ? '#fff7ed' : primaryStroke;
          ctx.lineWidth = isDraggingThis ? 2.4 : 2;
          ctx.beginPath();
          ctx.roundRect(pos.x - pw / 2, pos.y - ph / 2, pw, ph, 5);
          ctx.fill();
          ctx.stroke();

          // Small grip notch lines inside the side pin
          ctx.strokeStyle = isDraggingThis ? '#020617' : primaryStroke;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          if (side.horizontal) {
            ctx.moveTo(pos.x - 5, pos.y);
            ctx.lineTo(pos.x + 5, pos.y);
          } else {
            ctx.moveTo(pos.x, pos.y - 5);
            ctx.lineTo(pos.x, pos.y + 5);
          }
          ctx.stroke();
          ctx.restore();
        }

        // 6B) 4 Corner Target Pins (pontas da chapa ou mesa)
        for (const meta of CORNER_META) {
          const pos = normToCanvas(activeQuad[meta.key]);
          const isDraggingThis =
            draggingHandle?.kind === 'corner' &&
            draggingHandle.target === calibrationTarget &&
            draggingHandle.key === meta.key;

          ctx.save();
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, isDraggingThis ? 13 : 10.5, 0, Math.PI * 2);
          ctx.fillStyle = isDraggingThis ? 'rgba(249, 115, 22, 0.95)' : 'rgba(15, 23, 42, 0.92)';
          ctx.fill();
          ctx.strokeStyle = isDraggingThis ? '#fff7ed' : primaryStroke;
          ctx.lineWidth = 2.4;
          ctx.stroke();

          // Precision center dot
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, 2.3, 0, Math.PI * 2);
          ctx.fillStyle = isDraggingThis ? '#ffffff' : primaryStroke;
          ctx.fill();

          // Label badge
          ctx.font = 'bold 9px ui-monospace, SFMono-Regular, monospace';
          ctx.fillStyle = '#e0f2fe';
          ctx.textAlign = 'center';
          ctx.fillText(
            calibrationTarget === 'bed' ? meta.shortBed : meta.shortSheet,
            pos.x,
            pos.y - 14
          );
          ctx.restore();
        }
      }

      // 7) 2.5x Circular Precision Loupe while dragging any Corner or Side Pin
      if (draggingHandle && mediaReady && transformedCanvas.width > 0 && transformedCanvas.height > 0) {
        const activeQuad =
          draggingHandle.target === 'bed'
            ? bedCorners ?? DEFAULT_BED_QUAD
            : calibration.corners;
        const normPt =
          draggingHandle.kind === 'corner'
            ? activeQuad[draggingHandle.key]
            : getSideMidpoint(activeQuad, draggingHandle.key);
        const ptCanvas = normToCanvas(normPt);
        const loupeR = 54;
        const lx = ptCanvas.x + 86 > cw - 12 ? ptCanvas.x - 86 : ptCanvas.x + 86;
        const ly = ptCanvas.y - 86 < 12 ? ptCanvas.y + 86 : ptCanvas.y - 86;

        const srcX = normPt.x * transformedCanvas.width;
        const srcY = normPt.y * transformedCanvas.height;
        const sampleHalf = Math.min(transformedCanvas.width, transformedCanvas.height) * 0.055;

        ctx.save();
        ctx.beginPath();
        ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(
          transformedCanvas,
          srcX - sampleHalf,
          srcY - sampleHalf,
          sampleHalf * 2,
          sampleHalf * 2,
          lx - loupeR,
          ly - loupeR,
          loupeR * 2,
          loupeR * 2
        );
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.9)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(lx - loupeR, ly);
        ctx.lineTo(lx + loupeR, ly);
        ctx.moveTo(lx, ly - loupeR);
        ctx.lineTo(lx, ly + loupeR);
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
        ctx.strokeStyle = draggingHandle.target === 'bed' ? '#fbbf24' : '#38bdf8';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [
    useDemoBed,
    isRemoteMode,
    remoteImgTick,
    cameraSourceType,
    webcamActive,
    webcamVideoElement,
    cameraUrlImageElement,
    calibration,
    calibrationTarget,
    bedCorners,
    flipX,
    flipY,
    zoom,
    rotationDeg,
    panX,
    panY,
    sheetConfig,
    bedWidthMm,
    bedHeightMm,
    sheetPaths,
    homographyPair,
    bedHomographyPair,
    boundsAnalysis,
    scrapZones,
    layerColorByRole,
    effectiveWpos,
    effectiveLaserRunning,
    focusActive,
    framingActive,
    draggingHandle,
  ]);

  // Pointer interaction: drag 4 corner pins, 4 side midpoint pins, OR drag CAD project directly on sheet!
  const getPointerCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const vr = videoRectRef.current;
    const normX = (cx - vr.x) / Math.max(1, vr.w);
    const normY = (cy - vr.y) / Math.max(1, vr.h);
    return { cx, cy, normX, normY };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getPointerCoords(e);
    if (!pt) return;
    const vr = videoRectRef.current;

    // 0) Pan camera image directly when Pan tool is active, middle button pressed, or Shift held
    if (panToolActive || e.button === 1 || e.shiftKey) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraggingPan(true);
      dragPointerStartRef.current = {
        lastNormX: pt.normX,
        lastNormY: pt.normY,
        cursorCanvasX: pt.cx,
        cursorCanvasY: pt.cy,
        startNormX: pt.normX,
        startNormY: pt.normY,
        initialPanX: panX,
        initialPanY: panY,
      };
      return;
    }

    // 1) Hit-test active quad's 4 Corner Pins first, then 4 Side Midpoint Pins (if unlocked)
    if (!calibration.lockCorners) {
      const activeQuad =
        calibrationTarget === 'bed' ? bedCorners ?? DEFAULT_BED_QUAD : calibration.corners;

      // Corner pins hit test
      for (const meta of CORNER_META) {
        const cp = activeQuad[meta.key];
        const px = vr.x + cp.x * vr.w;
        const py = vr.y + cp.y * vr.h;
        if (Math.hypot(pt.cx - px, pt.cy - py) <= 20) {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraggingHandle({ kind: 'corner', target: calibrationTarget, key: meta.key });
          dragPointerStartRef.current = {
            lastNormX: pt.normX,
            lastNormY: pt.normY,
            cursorCanvasX: pt.cx,
            cursorCanvasY: pt.cy,
            initialQuad: {
              topLeft: { ...activeQuad.topLeft },
              topRight: { ...activeQuad.topRight },
              bottomRight: { ...activeQuad.bottomRight },
              bottomLeft: { ...activeQuad.bottomLeft },
            },
            startNormX: pt.normX,
            startNormY: pt.normY,
          };
          return;
        }
      }

      // Side midpoint pins hit test (pinos nas laterais do quadro)
      for (const side of SIDE_META) {
        const mid = getSideMidpoint(activeQuad, side.key);
        const px = vr.x + mid.x * vr.w;
        const py = vr.y + mid.y * vr.h;
        if (Math.hypot(pt.cx - px, pt.cy - py) <= 22) {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraggingHandle({ kind: 'side', target: calibrationTarget, key: side.key });
          dragPointerStartRef.current = {
            lastNormX: pt.normX,
            lastNormY: pt.normY,
            cursorCanvasX: pt.cx,
            cursorCanvasY: pt.cy,
            initialQuad: {
              topLeft: { ...activeQuad.topLeft },
              topRight: { ...activeQuad.topRight },
              bottomRight: { ...activeQuad.bottomRight },
              bottomLeft: { ...activeQuad.bottomLeft },
            },
            startNormX: pt.normX,
            startNormY: pt.normY,
          };
          return;
        }
      }
    }

    // 2) Otherwise if inside the sheet & simulation overlay is active, drag project directly on the physical sheet!
    if (calibration.simulateProjectOverlay && homographyPair && boundsAnalysis.totalItems > 0) {
      const sheetPt = applyHomography(homographyPair.normToMm, pt.normX, pt.normY);
      if (
        sheetPt.x >= -25 &&
        sheetPt.x <= sheetConfig.widthMm + 25 &&
        sheetPt.y >= -25 &&
        sheetPt.y <= sheetConfig.heightMm + 25
      ) {
        e.currentTarget.setPointerCapture(e.pointerId);
        onBeginDragTransform();
        setDraggingProject(true);
        dragPointerStartRef.current = {
          lastNormX: pt.normX,
          lastNormY: pt.normY,
          cursorCanvasX: pt.cx,
          cursorCanvasY: pt.cy,
        };
        return;
      }
    }

    // 3) If zoomed in and dragging empty area outside sheet, smoothly pan camera view
    if (zoom > 1.02) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraggingPan(true);
      dragPointerStartRef.current = {
        lastNormX: pt.normX,
        lastNormY: pt.normY,
        cursorCanvasX: pt.cx,
        cursorCanvasY: pt.cy,
        startNormX: pt.normX,
        startNormY: pt.normY,
        initialPanX: panX,
        initialPanY: panY,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getPointerCoords(e);
    if (!pt) return;

    if (draggingPan && dragPointerStartRef.current) {
      const dx = pt.normX - (dragPointerStartRef.current.startNormX ?? pt.normX);
      const dy = pt.normY - (dragPointerStartRef.current.startNormY ?? pt.normY);
      const nextPanX = Math.max(-0.5, Math.min(0.5, (dragPointerStartRef.current.initialPanX ?? 0) + dx));
      const nextPanY = Math.max(-0.5, Math.min(0.5, (dragPointerStartRef.current.initialPanY ?? 0) + dy));
      onChangeCalibration({
        panX: Number(nextPanX.toFixed(3)),
        panY: Number(nextPanY.toFixed(3)),
      });
      return;
    }

    if (draggingHandle) {
      const start = dragPointerStartRef.current;
      const clampedX = clamp01(pt.normX);
      const clampedY = clamp01(pt.normY);

      if (draggingHandle.kind === 'corner') {
        const baseQuad =
          draggingHandle.target === 'bed'
            ? bedCorners ?? DEFAULT_BED_QUAD
            : calibration.corners;
        const updatedQuad: WebcamSheetQuad = {
          ...baseQuad,
          [draggingHandle.key]: { x: clampedX, y: clampedY },
        };
        if (draggingHandle.target === 'bed') {
          onChangeCalibration({ bedCorners: updatedQuad });
        } else {
          onChangeCalibration({ corners: updatedQuad });
        }
      } else if (draggingHandle.kind === 'side' && start?.initialQuad) {
        const dx = pt.normX - (start.startNormX ?? pt.normX);
        const dy = pt.normY - (start.startNormY ?? pt.normY);
        const sideMeta = SIDE_META.find((s) => s.key === draggingHandle.key)!;
        const [k1, k2] = sideMeta.corners;
        const updatedQuad: WebcamSheetQuad = {
          ...start.initialQuad,
          [k1]: {
            x: clamp01(start.initialQuad[k1].x + dx),
            y: clamp01(start.initialQuad[k1].y + dy),
          },
          [k2]: {
            x: clamp01(start.initialQuad[k2].x + dx),
            y: clamp01(start.initialQuad[k2].y + dy),
          },
        };
        if (draggingHandle.target === 'bed') {
          onChangeCalibration({ bedCorners: updatedQuad });
        } else {
          onChangeCalibration({ corners: updatedQuad });
        }
      }
      return;
    }

    if (draggingProject && dragPointerStartRef.current && homographyPair) {
      const prevMm = applyHomography(
        homographyPair.normToMm,
        dragPointerStartRef.current.lastNormX,
        dragPointerStartRef.current.lastNormY
      );
      const nextMm = applyHomography(homographyPair.normToMm, pt.normX, pt.normY);
      const dxMm = nextMm.x - prevMm.x;
      const dyMm = nextMm.y - prevMm.y;
      if (Number.isFinite(dxMm) && Number.isFinite(dyMm) && (Math.abs(dxMm) > 0.1 || Math.abs(dyMm) > 0.1)) {
        onNudgeProjectMm(dxMm, dyMm);
        dragPointerStartRef.current = {
          lastNormX: pt.normX,
          lastNormY: pt.normY,
          cursorCanvasX: pt.cx,
          cursorCanvasY: pt.cy,
        };
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingHandle || draggingProject || draggingPan) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    setDraggingHandle(null);
    setDraggingProject(false);
    setDraggingPan(false);
    dragPointerStartRef.current = null;
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    const nextZoom = Math.max(0.5, Math.min(3.0, Number((zoom + delta).toFixed(2))));
    onChangeCalibration({ zoom: nextZoom });
  };

  const handlePrimaryCameraToggle = () => {
    setUseDemoBed(false);
    if (isRemoteMode && onRequestRemoteCamera) {
      onRequestRemoteCamera(remoteLiveFeed?.cameraActive ? 'stop' : 'start');
      return;
    }
    if (webcamActive) {
      onStopWebcam();
    } else {
      onStartWebcam();
    }
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 h-full bg-[#070b12] text-[var(--text-primary)] overflow-y-auto lg:overflow-hidden">
      {/* LEFT / CENTER: Dedicated Full-Screen Webcam & Sheet Calibration Stage */}
      <div className="flex-1 flex flex-col min-w-0 min-h-[380px] lg:min-h-0 relative">
        {/* Top Stage Bar */}
        <div className="min-h-11 py-1.5 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {isRemoteMode ? (
              <Radio className="w-4 h-4 text-cyan-400 shrink-0 animate-pulse" />
            ) : (
              <Camera className="w-4 h-4 text-cyan-400 shrink-0" />
            )}
            <span className="text-xs font-semibold truncate">
              {isRemoteMode
                ? `Câmera da Máquina Laser · ${activeRemoteStation?.stationName}`
                : 'Câmera da Máquina Laser · Simulação na Chapa'}
            </span>
            {isRemoteMode ? (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                  remoteLiveFeed?.cameraActive
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                }`}
              >
                {remoteLiveFeed?.cameraActive ? 'AO VIVO · LASER' : 'EM ESPERA'}
              </span>
            ) : (
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                Chapa {sheetConfig.widthMm}×{sheetConfig.heightMm} mm
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            {/* Quick Zoom, Pan & Fit-to-Screen controls directly on stage */}
            <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
              <button
                type="button"
                onClick={() =>
                  onChangeCalibration({ zoom: Math.max(0.5, Number((zoom - 0.15).toFixed(2))) })
                }
                className="p-1 rounded text-[var(--text-secondary)] hover:text-white"
                title="Diminuir zoom (ou use a roda do mouse)"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetOptics}
                className="px-1.5 text-[10px] font-mono text-cyan-300 hover:text-white"
                title="Ajustar imagem inteira à tela (100%)"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() =>
                  onChangeCalibration({ zoom: Math.min(3.0, Number((zoom + 0.15).toFixed(2))) })
                }
                className="p-1 rounded text-[var(--text-secondary)] hover:text-white"
                title="Aumentar zoom (ou use a roda do mouse)"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPanToolActive((v) => !v)}
                className={`ml-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 transition-colors ${
                  panToolActive
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-[var(--text-secondary)] hover:text-white'
                }`}
                title="Arrastar / Enquadrar imagem da câmera (ou segure Shift)"
              >
                <Hand className="w-3 h-3" />
                <span className="hidden xl:inline">Mover</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrimaryCameraToggle}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 border transition-colors ${
                (isRemoteMode ? remoteLiveFeed?.cameraActive : webcamActive)
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
                  : 'bg-emerald-500 text-slate-950 border-emerald-400 hover:bg-emerald-400'
              }`}
            >
              {(isRemoteMode ? remoteLiveFeed?.cameraActive : webcamActive) ? (
                <>
                  <VideoOff className="w-3.5 h-3.5" />
                  {isRemoteMode ? 'Parar Remota' : 'Parar'}
                </>
              ) : (
                <>
                  <Video className="w-3.5 h-3.5" />
                  {isRemoteMode ? 'Ligar Remota' : 'Ligar Webcam'}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowControlsPanel((v) => !v)}
              className={`px-2 py-1 rounded-md text-[11px] font-medium border flex items-center gap-1 transition-colors ${
                showControlsPanel
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-white'
              }`}
              title={showControlsPanel ? 'Ocultar painel de ajustes para ver a webcam em tela cheia' : 'Abrir painel de calibração e ajustes ópticos'}
            >
              {showControlsPanel ? (
                <PanelRightClose className="w-3.5 h-3.5" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{showControlsPanel ? 'Tela Cheia' : 'Ajustes'}</span>
            </button>

            <button
              type="button"
              onClick={onBackToCad}
              className="px-2.5 py-1 rounded-md text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              CAD
            </button>
          </div>
        </div>

        {/* Canvas Container */}
        <div ref={containerRef} className="flex-1 relative min-h-[260px] lg:min-h-0 select-none overflow-hidden">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleCanvasWheel}
            className={`w-full h-full block touch-none ${
              draggingPan
                ? 'cursor-grabbing'
                : panToolActive
                  ? 'cursor-grab'
                  : draggingHandle
                    ? 'cursor-grabbing'
                    : draggingProject
                      ? 'cursor-move'
                      : 'cursor-crosshair'
            }`}
          />

          {/* Top-Left Live Status & Bounds Warning Banner */}
          <div className="absolute top-3 left-3 flex flex-col gap-1.5 pointer-events-none max-w-[75%]">
            {boundsAnalysis.totalItems > 0 && (
              <div
                className={`px-2.5 py-1.5 rounded-lg border backdrop-blur-md text-[11px] font-medium flex items-center gap-2 shadow-lg pointer-events-auto ${
                  !boundsAnalysis.inBounds
                    ? 'bg-rose-950/90 border-rose-500/70 text-rose-100'
                    : 'bg-emerald-950/85 border-emerald-500/50 text-emerald-100'
                }`}
              >
                {!boundsAnalysis.inBounds ? (
                  <>
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>
                      <strong>Peça fora da chapa!</strong> Excesso máx:{' '}
                      {Math.abs(Math.min(0, boundsAnalysis.minMarginMm)).toFixed(1)} mm
                    </span>
                    <button
                      type="button"
                      onClick={onFitProjectToSheet}
                      className="ml-1 px-2 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold hover:bg-rose-400 shrink-0"
                    >
                      Encaixar na Chapa
                    </button>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>
                      Projeto 100% dentro da chapa (
                      {(boundsAnalysis.projectBoundsMm.maxX - boundsAnalysis.projectBoundsMm.minX).toFixed(0)}×
                      {(boundsAnalysis.projectBoundsMm.maxY - boundsAnalysis.projectBoundsMm.minY).toFixed(0)} mm)
                    </span>
                  </>
                )}
              </div>
            )}

            {focusActive && (
              <div className="px-2.5 py-1 rounded-lg bg-sky-950/90 border border-sky-400/70 text-sky-100 text-[11px] font-semibold flex items-center gap-2 w-fit backdrop-blur-md">
                <Target className="w-3.5 h-3.5 text-sky-300 animate-pulse" />
                Foco Baixo ({alignmentConfig.focusPowerPct}%) · Desliga em {focusRemainingSec}s
              </div>
            )}
          </div>

          {/* Center Empty Prompt when no webcam/remote feed/photo is loaded yet */}
          {!hasLiveFeed && (
            <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
              <div className="pointer-events-auto max-w-md w-full rounded-2xl bg-slate-950/92 border border-slate-700/80 p-5 text-center space-y-3.5 shadow-2xl backdrop-blur-md">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center mx-auto">
                  {isRemoteMode ? (
                    <Radio className="w-6 h-6 text-cyan-300" />
                  ) : (
                    <Camera className="w-6 h-6 text-cyan-300" />
                  )}
                </div>

                {isRemoteMode ? (
                  <>
                    <div>
                      <h3 className="text-sm font-bold text-slate-100">
                        Câmera da Máquina Laser · {activeRemoteStation?.stationName}
                      </h3>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                        {remoteLiveFeed?.cameraCommand === 'start'
                          ? 'Solicitação enviada! Aguardando o computador conectado à máquina laser ativar a câmera e enviar o primeiro quadro...'
                          : 'Este painel exibe exclusivamente a câmera fisicamente conectada à máquina laser. Clique abaixo para ligar a webcam do computador ligado à laser.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onRequestRemoteCamera?.('start')}
                        className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 flex items-center gap-1.5"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Ligar Webcam Remota
                      </button>
                      <button
                        type="button"
                        onClick={() => setUseDemoBed(true)}
                        className="px-3 py-2 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-xs font-semibold hover:bg-cyan-500/25 flex items-center gap-1.5"
                      >
                        <Scan className="w-3.5 h-3.5" />
                        Mesa Simulada
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <h3 className="text-sm font-bold text-slate-100">
                        Simulação Visual Real na Chapa
                      </h3>
                      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                        Ligue a webcam apontada para a mesa da laser ou envie uma foto da chapa.
                        Calibre a mesa e a chapa com os pinos nas pontas e laterais, espelhe, gire ou dê zoom.
                      </p>
                    </div>

                    {webcamError && (
                      <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                        {webcamError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={onStartWebcam}
                        className="px-3.5 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 flex items-center gap-1.5"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Ligar Webcam
                      </button>
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold hover:bg-slate-700 flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Enviar Foto da Mesa
                      </button>
                      <button
                        type="button"
                        onClick={() => setUseDemoBed(true)}
                        className="px-3 py-2 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-xs font-semibold hover:bg-cyan-500/25 flex items-center gap-1.5"
                      >
                        <Scan className="w-3.5 h-3.5" />
                        Testar com Mesa Simulada
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Bottom-Left Compact Instruction Hint */}
          <div className="absolute bottom-3 left-3 px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800 backdrop-blur-sm text-[10px] text-slate-300 pointer-events-none flex items-center gap-2">
            <Move className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>
              {calibration.lockCorners
                ? 'Pinos travados · Arraste o projeto diretamente sobre a chapa'
                : calibrationTarget === 'bed'
                  ? 'Calibrando MESA · Arraste os pinos M1–M4 ou as 4 alças laterais'
                  : 'Calibrando CHAPA · Arraste os pinos C1–C4 (pontas) ou as 4 alças laterais'}
            </span>
          </div>
        </div>
      </div>

      {/* RIGHT SIDEBAR: Calibration, Optical Controls, Project Positioning & Laser Alignment (Collapsible!) */}
      {showControlsPanel && (
      <aside className="w-full lg:w-72 xl:w-80 border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-col min-h-0 overflow-y-auto shrink-0">
        <div className="p-3.5 space-y-3.5">
          {/* Section 1: Optical Camera Adjustments (Mirror, Zoom, Rotation) */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-cyan-400" />
                <h3 className="text-[11px] font-bold uppercase tracking-wider">
                  Ajuste Óptico da Câmera
                </h3>
              </div>
              <button
                type="button"
                onClick={handleResetOptics}
                className="text-[10px] text-slate-400 hover:text-cyan-300 underline"
              >
                Resetar
              </button>
            </div>

            {/* Mirror H / V + Quick 90° Rotate */}
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => onChangeCalibration({ flipX: !flipX })}
                className={`py-1.5 px-1 rounded-lg text-[10px] font-semibold border flex flex-col items-center gap-0.5 transition-colors ${
                  flipX
                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
                }`}
                title="Espelhar câmera horizontalmente"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                Espelhar H
              </button>

              <button
                type="button"
                onClick={() => onChangeCalibration({ flipY: !flipY })}
                className={`py-1.5 px-1 rounded-lg text-[10px] font-semibold border flex flex-col items-center gap-0.5 transition-colors ${
                  flipY
                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
                }`}
                title="Espelhar câmera verticalmente"
              >
                <FlipVertical2 className="w-3.5 h-3.5" />
                Espelhar V
              </button>

              <button
                type="button"
                onClick={() => {
                  let next = rotationDeg - 90;
                  if (next < -180) next += 360;
                  onChangeCalibration({ rotationDeg: next });
                }}
                className="py-1.5 px-1 rounded-lg text-[10px] font-semibold border bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white flex flex-col items-center gap-0.5"
                title="Girar -90°"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                -90°
              </button>

              <button
                type="button"
                onClick={() => {
                  let next = rotationDeg + 90;
                  if (next > 180) next -= 360;
                  onChangeCalibration({ rotationDeg: next });
                }}
                className="py-1.5 px-1 rounded-lg text-[10px] font-semibold border bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white flex flex-col items-center gap-0.5"
                title="Girar +90°"
              >
                <RotateCw className="w-3.5 h-3.5" />
                +90°
              </button>
            </div>

            {/* Fine Rotation Angle Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-[var(--text-secondary)]">Ângulo / Girar Câmera</span>
                <span className="font-mono text-cyan-300 font-semibold">{rotationDeg.toFixed(1)}°</span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={0.5}
                value={rotationDeg}
                onChange={(e) => onChangeCalibration({ rotationDeg: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>

            {/* Zoom Slider + Quick Buttons */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-[var(--text-secondary)]">Zoom Digital</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onChangeCalibration({ zoom: Math.max(0.5, Number((zoom - 0.15).toFixed(2))) })}
                    className="p-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-slate-300 hover:text-white"
                    title="Reduzir zoom"
                  >
                    <ZoomOut className="w-3 h-3" />
                  </button>
                  <span className="font-mono text-cyan-300 font-semibold w-10 text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeCalibration({ zoom: Math.min(3, Number((zoom + 0.15).toFixed(2))) })}
                    className="p-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-slate-300 hover:text-white"
                    title="Aumentar zoom"
                  >
                    <ZoomIn className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0.5}
                max={3.0}
                step={0.05}
                value={zoom}
                onChange={(e) => onChangeCalibration({ zoom: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>

            {/* Pan X / Y sliders when zoomed in */}
            {zoom > 1.02 && (
              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[var(--border-subtle)]">
                <div>
                  <div className="flex justify-between text-[9px] text-[var(--text-muted)]">
                    <span>Pan X</span>
                    <span className="font-mono">{Math.round(panX * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={-0.45}
                    max={0.45}
                    step={0.01}
                    value={panX}
                    onChange={(e) => onChangeCalibration({ panX: Number(e.target.value) })}
                    className="w-full accent-cyan-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[9px] text-[var(--text-muted)]">
                    <span>Pan Y</span>
                    <span className="font-mono">{Math.round(panY * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={-0.45}
                    max={0.45}
                    step={0.01}
                    value={panY}
                    onChange={(e) => onChangeCalibration({ panY: Number(e.target.value) })}
                    className="w-full accent-cyan-400"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Section 2: Bed & Sheet Limits Calibration (Pinos nas Pontas e Laterais) */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Scan className="w-3.5 h-3.5 text-cyan-400" />
                <h3 className="text-[11px] font-bold uppercase tracking-wider">
                  Limites da Mesa & Chapa
                </h3>
              </div>
              {calibration.detectionConfidence > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                  {calibration.detectionConfidence}%
                </span>
              )}
            </div>

            {/* Target Selector: Chapa vs Mesa */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onChangeCalibration({ calibrationTarget: 'sheet', lockCorners: false })}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                  calibrationTarget === 'sheet'
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                Chapa ({sheetConfig.widthMm}×{sheetConfig.heightMm})
              </button>
              <button
                type="button"
                onClick={handleEnableBedCalibration}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                  calibrationTarget === 'bed'
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
                }`}
              >
                Mesa ({bedWidthMm}×{bedHeightMm})
              </button>
            </div>

            <button
              type="button"
              onClick={handleAutoDetectSheet}
              className="w-full py-2 px-3 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Scan className="w-4 h-4" />
              Auto-Detectar Cantos da Chapa
            </button>

            {bedCorners && (
              <button
                type="button"
                onClick={handleFitSheetInsideBed}
                className="w-full py-1.5 px-2.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 hover:bg-amber-500/25 text-[11px] font-semibold"
              >
                Posicionar Chapa dentro da Mesa Calibrada
              </button>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onChangeCalibration({ lockCorners: !calibration.lockCorners })}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1.5 ${
                  calibration.lockCorners
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {calibration.lockCorners ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                {calibration.lockCorners ? 'Pinos Travados' : 'Travar Pinos'}
              </button>

              <button
                type="button"
                onClick={handleResetCorners}
                className="py-1.5 px-2 rounded-lg text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Redefinir {calibrationTarget === 'bed' ? 'Mesa' : 'Chapa'}
              </button>
            </div>

            {/* Print & Cut (4 Marcas) + Modo Retalho */}
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Print & Cut (4 Miras) & Modo Retalho
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const svg = generateRegistrationSheetSvg(panels, sheetConfig);
                    const blob = new Blob([svg], { type: 'image/svg+xml' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'folha_print_cut_4_miras.svg';
                    a.click();
                    URL.revokeObjectURL(url);
                    setDetectMessage('Folha SVG com 4 miras de registro baixada.');
                  }}
                  className="py-1.5 px-2 rounded-lg text-[10.5px] font-medium border border-sky-500/40 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20"
                >
                  Baixar Folha 4 Miras
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const src = transformedCanvasRef.current;
                    if (!src || src.width < 40 || src.height < 40) {
                      setDetectMessage('Ative a câmera ou carregue uma foto primeiro.');
                      return;
                    }
                    const ctx = src.getContext('2d');
                    if (!ctx) return;
                    const img = ctx.getImageData(0, 0, src.width, src.height);
                    const res = detectRegistrationMarksFromImageData(img.data, src.width, src.height);
                    setDetectMessage(res.message);
                    if (res.found && res.cornersPx.length === 4) {
                      onChangeCalibration({
                        corners: {
                          topLeft: { x: res.cornersPx[0].x / src.width, y: res.cornersPx[0].y / src.height },
                          topRight: { x: res.cornersPx[1].x / src.width, y: res.cornersPx[1].y / src.height },
                          bottomRight: { x: res.cornersPx[2].x / src.width, y: res.cornersPx[2].y / src.height },
                          bottomLeft: { x: res.cornersPx[3].x / src.width, y: res.cornersPx[3].y / src.height },
                        },
                        detected: true,
                        detectionConfidence: res.confidencePct,
                      });
                    }
                  }}
                  className="py-1.5 px-2 rounded-lg text-[10.5px] font-medium border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
                >
                  Detectar 4 Miras
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  const src = transformedCanvasRef.current;
                  if (!src || src.width < 40 || src.height < 40) {
                    setDetectMessage('Ative a câmera ou carregue uma foto para detectar retalhos.');
                    return;
                  }
                  const ctx = src.getContext('2d');
                  if (!ctx) return;
                  const img = ctx.getImageData(0, 0, src.width, src.height);
                  const zones = detectScrapFreeZonesFromImageData(
                    img.data,
                    src.width,
                    src.height,
                    sheetConfig.widthMm,
                    sheetConfig.heightMm
                  );
                  setScrapZones(zones);
                  setDetectMessage(
                    zones.length > 0
                      ? `${zones.length} zona(s) de retalho livre detectada(s) em verde.`
                      : 'Nenhum retalho contínuo encontrado nesta iluminação.'
                  );
                }}
                className="w-full py-1.5 px-2 rounded-lg text-[10.5px] font-semibold border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
              >
                Detectar Retalhos Livres
              </button>
              {scrapZones.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-mono text-emerald-300">
                    {scrapZones.length} zona(s): {scrapZones.slice(0, 2).map((z) => `${Math.round(z.widthMm)}×${Math.round(z.heightMm)}mm`).join(', ')}
                  </div>
                  {onNestIntoScrapZones && (
                    <button
                      type="button"
                      onClick={() => {
                        onNestIntoScrapZones(scrapZones);
                        setDetectMessage('Peças reorganizadas nos retalhos livres!');
                      }}
                      className="w-full py-1.5 px-2 rounded-lg bg-emerald-600 text-white text-[10.5px] font-semibold hover:bg-emerald-500"
                    >
                      Encaixar Projeto nos Retalhos
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="py-1.5 px-2 rounded-lg text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1"
              >
                <Upload className="w-3.5 h-3.5" />
                Foto da Mesa
              </button>

              {isRemoteMode ? (
                <button
                  type="button"
                  onClick={() => onRequestRemoteCamera?.('snapshot')}
                  className="py-1.5 px-2 rounded-lg text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Capturar Remoto
                </button>
              ) : webcamActive ? (
                <button
                  type="button"
                  onClick={onCaptureSnapshot}
                  className="py-1.5 px-2 rounded-lg text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Congelar Foto
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setUseDemoBed((v) => !v)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-medium border flex items-center justify-center gap-1 ${
                    useDemoBed
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Scan className="w-3.5 h-3.5" />
                  {useDemoBed ? 'Demo Ativa' : 'Mesa Demo'}
                </button>
              )}
            </div>

            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={handleUploadFileChange}
              className="hidden"
            />

            {detectMessage && (
              <p className="text-[11px] leading-relaxed text-cyan-200/90 bg-cyan-500/10 border border-cyan-500/25 rounded-lg px-2.5 py-1.5">
                {detectMessage}
              </p>
            )}
          </section>

          {/* Section 3: Project Simulation Overlay & On-Sheet Positioning */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wider">
                Simular Projeto na Chapa
              </h3>
              <button
                type="button"
                onClick={() =>
                  onChangeCalibration({
                    simulateProjectOverlay: !calibration.simulateProjectOverlay,
                  })
                }
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 ${
                  calibration.simulateProjectOverlay
                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {calibration.simulateProjectOverlay ? (
                  <>
                    <Eye className="w-3 h-3" /> ATIVO
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3 h-3" /> OCULTO
                  </>
                )}
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                <span>Opacidade do Projeto</span>
                <span className="font-mono">{Math.round(calibration.overlayOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={1}
                step={0.05}
                value={calibration.overlayOpacity}
                onChange={(e) => onChangeCalibration({ overlayOpacity: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>

            <label className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] cursor-pointer">
              <span className="flex items-center gap-1.5">
                <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
                Mira da cabeça laser em tempo real
              </span>
              <input
                type="checkbox"
                checked={calibration.showLaserCrosshair}
                onChange={(e) => onChangeCalibration({ showLaserCrosshair: e.target.checked })}
                className="accent-emerald-400"
              />
            </label>

            {/* Quick Nudge Pad + Fit to Sheet */}
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-[var(--text-secondary)]">
                  Mover Projeto na Chapa
                </span>
                <div className="flex items-center gap-1">
                  {([1, 5] as const).map((step) => (
                    <button
                      key={step}
                      type="button"
                      onClick={() => setNudgeStepMm(step)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                        nudgeStepMm === step
                          ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {step}mm
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 max-w-[168px] mx-auto">
                <div />
                <button
                  type="button"
                  onClick={() => {
                    onBeginDragTransform();
                    onNudgeProjectMm(0, -nudgeStepMm);
                  }}
                  className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-cyan-500/50 flex items-center justify-center"
                  title="Mover projeto para cima"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <div />
                <button
                  type="button"
                  onClick={() => {
                    onBeginDragTransform();
                    onNudgeProjectMm(-nudgeStepMm, 0);
                  }}
                  className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-cyan-500/50 flex items-center justify-center"
                  title="Mover projeto para esquerda"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onFitProjectToSheet}
                  className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 flex items-center justify-center"
                  title="Encaixar projeto dentro da chapa"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onBeginDragTransform();
                    onNudgeProjectMm(nudgeStepMm, 0);
                  }}
                  className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-cyan-500/50 flex items-center justify-center"
                  title="Mover projeto para direita"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <div />
                <button
                  type="button"
                  onClick={() => {
                    onBeginDragTransform();
                    onNudgeProjectMm(0, nudgeStepMm);
                  }}
                  className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-cyan-500/50 flex items-center justify-center"
                  title="Mover projeto para baixo"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <div />
              </div>
            </div>
          </section>

          {/* Section 4: Low-Power Visual Focus & Laser Framing right inside Webcam screen */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-sky-400" />
                <h3 className="text-[11px] font-bold uppercase tracking-wider">
                  Foco & Framing Laser
                </h3>
              </div>
              <span
                className={`text-[10px] font-mono ${
                  canControlLaser ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                }`}
              >
                {activeRemoteStation
                  ? `Remoto · ${activeRemoteStation.machineStatus}`
                  : machineState.connected
                    ? machineState.status
                    : 'Offline'}
              </span>
            </div>

            <button
              type="button"
              onClick={onToggleFocus}
              disabled={!canControlLaser}
              className={`w-full py-2 px-3 rounded-lg text-xs font-bold border flex items-center justify-center gap-2 transition-colors disabled:opacity-45 ${
                focusActive
                  ? 'bg-sky-500 text-slate-950 border-sky-300 shadow-[0_0_16px_rgba(56,189,248,0.4)]'
                  : 'bg-sky-500/15 border-sky-500/40 text-sky-200 hover:bg-sky-500/25'
              }`}
            >
              <Target className="w-4 h-4" />
              {focusActive
                ? `Desligar Foco (${focusRemainingSec}s)`
                : `Ponto de Foco (${alignmentConfig.focusPowerPct}%)`}
            </button>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'rect', label: 'Retangular' },
                  { id: 'contour', label: 'Contorno' },
                  { id: 'corners', label: '4 Cantos' },
                ] as Array<{ id: LaserFrameMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={!canControlLaser || framingActive}
                  onClick={() => onRunFrame(m.id)}
                  className={`py-1.5 px-1.5 rounded-lg text-[10px] font-semibold border flex items-center justify-center gap-1 disabled:opacity-45 ${
                    alignmentConfig.frameMode === m.id
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Frame className="w-3 h-3 shrink-0" />
                  {m.label}
                </button>
              ))}
            </div>

            {framingActive && (
              <button
                type="button"
                onClick={onStopFrame}
                className="w-full py-1.5 px-3 rounded-lg bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-rose-400"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Parar Framing Agora (M5)
              </button>
            )}
          </section>
        </div>
      </aside>
      )}
    </div>
  );
};
