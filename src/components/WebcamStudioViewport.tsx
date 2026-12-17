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
  Frame,
  LayoutGrid,
  Lock,
  Maximize2,
  Move,
  Scan,
  Square,
  Target,
  Unlock,
  Upload,
  Video,
  VideoOff,
} from 'lucide-react';
import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  CutLayerConfig,
  GrblMachineState,
  LaserAlignmentConfig,
  LaserFrameMode,
  Point2D,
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
  // Project & sheet data
  panels: CadPanel[];
  textElements: CadTextElement[];
  artworkElements: CadArtworkElement[];
  layers: CutLayerConfig[];
  sheetConfig: SheetConfig;
  activeSheetIndex: number;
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
}

type CornerKey = keyof WebcamSheetQuad;

const CORNER_META: Array<{ key: CornerKey; label: string; short: string }> = [
  { key: 'topLeft', label: 'Superior Esquerdo (0, 0)', short: 'C1' },
  { key: 'topRight', label: 'Superior Direito', short: 'C2' },
  { key: 'bottomRight', label: 'Inferior Direito', short: 'C3' },
  { key: 'bottomLeft', label: 'Inferior Esquerdo (Home)', short: 'C4' },
];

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
  panels,
  textElements,
  artworkElements,
  layers,
  sheetConfig,
  activeSheetIndex,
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
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const snapshotImgRef = useRef<HTMLImageElement | null>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [useDemoBed, setUseDemoBed] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string | null>(null);
  const [nudgeStepMm, setNudgeStepMm] = useState<1 | 5>(2 as 1 | 5);
  const [draggingCorner, setDraggingCorner] = useState<CornerKey | null>(null);
  const [draggingProject, setDraggingProject] = useState(false);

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
  } | null>(null);
  const activeMediaRef = useRef<HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null>(null);

  // Normalize nudge step initial value cleanly to 1 or 5
  useEffect(() => {
    setNudgeStepMm(5);
  }, []);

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

  // Regenerate demo bed canvas whenever sheet aspect changes and demo mode is active
  useEffect(() => {
    if (useDemoBed) {
      demoCanvasRef.current = generateDemoBedWithSheetCanvas(sheetConfig);
    }
  }, [useDemoBed, sheetConfig.widthMm, sheetConfig.heightMm]);

  // Real-time sheet bounds verification
  const boundsAnalysis = useMemo(
    () =>
      analyzeProjectSheetBounds(
        panels,
        textElements,
        artworkElements,
        sheetConfig,
        activeSheetIndex
      ),
    [panels, textElements, artworkElements, sheetConfig, activeSheetIndex]
  );

  // Layer color map
  const layerColorByRole = useMemo(() => {
    const cut = layers.find((l) => l.role === 'cut')?.color ?? '#ef4444';
    const engrave = layers.find((l) => l.role === 'engrave')?.color ?? '#38bdf8';
    const score = layers.find((l) => l.role === 'score')?.color ?? '#f59e0b';
    return { cut, engrave, score };
  }, [layers]);

  // Pre-build active sheet vector paths for 60fps homography rendering
  const projectedVectorItems = useMemo(() => {
    const outPanelSet = new Set(boundsAnalysis.outOfBoundsPanelIds);
    const outTextSet = new Set(boundsAnalysis.outOfBoundsTextIds);
    const outArtSet = new Set(boundsAnalysis.outOfBoundsArtworkIds);

    const items: Array<{
      role: 'cut' | 'engrave' | 'score';
      outOfBounds: boolean;
      closed: boolean;
      points: Point2D[];
    }> = [];

    for (const p of panels) {
      if (p.hidden || (p.sheetIndex ?? 0) !== activeSheetIndex) continue;
      const isOut = outPanelSet.has(p.id);
      for (const path of p.paths) {
        if (path.ignored || path.points.length < 2) continue;
        items.push({
          role: path.role,
          outOfBounds: isOut,
          closed: path.closed,
          points: path.points.map((pt) => ({
            x: p.nestedX + pt.x,
            y: p.nestedY + pt.y,
          })),
        });
      }
    }

    for (const t of textElements) {
      if (!t.enabled || t.sheetIndex !== activeSheetIndex) continue;
      const isOut = outTextSet.has(t.id);
      const tPaths = buildTextElementPaths(t);
      for (const tp of tPaths) {
        if (tp.points.length < 2) continue;
        items.push({
          role: tp.role,
          outOfBounds: isOut,
          closed: tp.closed,
          points: tp.points,
        });
      }
    }

    for (const a of artworkElements) {
      if (!a.enabled || a.sheetIndex !== activeSheetIndex) continue;
      const isOut = outArtSet.has(a.id);
      const aPaths = buildArtworkElementPaths(a);
      for (const ap of aPaths) {
        if (ap.points.length < 2) continue;
        items.push({
          role: ap.role,
          outOfBounds: isOut,
          closed: ap.closed,
          points: ap.points,
        });
      }
    }

    return items;
  }, [panels, textElements, artworkElements, activeSheetIndex, boundsAnalysis]);

  const homographyPair = useMemo(
    () => buildSheetHomographyPair(sheetConfig.widthMm, sheetConfig.heightMm, calibration.corners),
    [sheetConfig.widthMm, sheetConfig.heightMm, calibration.corners]
  );

  // Resolve currently active visual media source (live webcam, IP URL, uploaded/captured snapshot, or Demo Bed)
  const resolveMediaSource = (): HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null => {
    if (useDemoBed && demoCanvasRef.current) {
      return demoCanvasRef.current;
    }
    if (
      cameraSourceType === 'webcam' &&
      webcamActive &&
      webcamVideoElement &&
      webcamVideoElement.videoWidth > 0
    ) {
      return webcamVideoElement;
    }
    if (
      cameraSourceType === 'url' &&
      cameraStreamUrl &&
      cameraUrlImageElement &&
      cameraUrlImageElement.complete &&
      cameraUrlImageElement.naturalWidth > 0
    ) {
      return cameraUrlImageElement;
    }
    if (snapshotImgRef.current && snapshotImgRef.current.complete && snapshotImgRef.current.naturalWidth > 0) {
      return snapshotImgRef.current;
    }
    if (webcamActive && webcamVideoElement && webcamVideoElement.videoWidth > 0) {
      return webcamVideoElement;
    }
    return null;
  };

  const handleAutoDetectSheet = () => {
    const src = resolveMediaSource();
    if (!src) {
      setDetectMessage(
        'Conecte a Webcam USB, carregue uma foto da mesa ou clique em "Testar Mesa Demo" primeiro.'
      );
      return;
    }
    const res = detectSheetCornersFromMedia(src);
    onChangeCalibration({
      corners: res.corners,
      detected: res.confidence >= 35,
      detectionConfidence: res.confidence,
      simulateProjectOverlay: true,
    });
    setDetectMessage(res.message);
  };

  const handleActivateDemoBed = () => {
    const demo = generateDemoBedWithSheetCanvas(sheetConfig);
    demoCanvasRef.current = demo;
    setUseDemoBed(true);
    const res = detectSheetCornersFromMedia(demo);
    onChangeCalibration({
      corners: res.corners,
      detected: true,
      detectionConfidence: res.confidence,
      simulateProjectOverlay: true,
    });
    setDetectMessage(
      `Mesa Demo carregada e chapa detectada (${res.confidence}%). Arraste os cantos ou o projeto diretamente sobre a chapa!`
    );
  };

  const handleFilePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setUseDemoBed(false);
      onUploadBedPhoto(dataUrl);
      const img = new Image();
      img.onload = () => {
        snapshotImgRef.current = img;
        const res = detectSheetCornersFromMedia(img);
        onChangeCalibration({
          corners: res.corners,
          detected: res.confidence >= 35,
          detectionConfidence: res.confidence,
          simulateProjectOverlay: true,
        });
        setDetectMessage(res.message);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(f);
  };

  // Convert canvas coordinates to normalized 0..1 image coordinates inside the fitted video rect
  const canvasToNorm = (cx: number, cy: number): Point2D => {
    const vr = videoRectRef.current;
    return {
      x: (cx - vr.x) / Math.max(1, vr.w),
      y: (cy - vr.y) / Math.max(1, vr.h),
    };
  };

  const normToCanvas = (nx: number, ny: number): Point2D => {
    const vr = videoRectRef.current;
    return {
      x: vr.x + nx * vr.w,
      y: vr.y + ny * vr.h,
    };
  };

  // Point-in-polygon check for clicking inside the calibrated sheet quad to drag the project
  const isPointInSheetQuad = (nx: number, ny: number): boolean => {
    const poly = [
      calibration.corners.topLeft,
      calibration.corners.topRight,
      calibration.corners.bottomRight,
      calibration.corners.bottomLeft,
    ];
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x;
      const yi = poly[i].y;
      const xj = poly[j].x;
      const yj = poly[j].y;
      const intersect =
        yi > ny !== yj > ny && nx < ((xj - xi) * (ny - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const normPt = canvasToNorm(cx, cy);

    // 1. Check if clicking near any of the 4 corner handles (when unlocked)
    if (!calibration.lockCorners) {
      let bestKey: CornerKey | null = null;
      let bestDist = 24;
      for (const meta of CORNER_META) {
        const pt = calibration.corners[meta.key];
        const cp = normToCanvas(pt.x, pt.y);
        const d = Math.hypot(cx - cp.x, cy - cp.y);
        if (d < bestDist) {
          bestDist = d;
          bestKey = meta.key;
        }
      }
      if (bestKey) {
        setDraggingCorner(bestKey);
        dragPointerStartRef.current = {
          lastNormX: normPt.x,
          lastNormY: normPt.y,
          cursorCanvasX: cx,
          cursorCanvasY: cy,
        };
        canvas.setPointerCapture(e.pointerId);
        return;
      }
    }

    // 2. Otherwise, if project simulation is ON and click is inside the sheet, start direct project drag!
    if (calibration.simulateProjectOverlay && isPointInSheetQuad(normPt.x, normPt.y)) {
      onBeginDragTransform();
      setDraggingProject(true);
      dragPointerStartRef.current = {
        lastNormX: normPt.x,
        lastNormY: normPt.y,
        cursorCanvasX: cx,
        cursorCanvasY: cy,
      };
      canvas.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !dragPointerStartRef.current) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const normPt = canvasToNorm(cx, cy);

    if (draggingCorner) {
      const clampedX = Number(Math.max(0.01, Math.min(0.99, normPt.x)).toFixed(4));
      const clampedY = Number(Math.max(0.01, Math.min(0.99, normPt.y)).toFixed(4));
      dragPointerStartRef.current.cursorCanvasX = cx;
      dragPointerStartRef.current.cursorCanvasY = cy;
      onChangeCalibration({
        corners: {
          ...calibration.corners,
          [draggingCorner]: { x: clampedX, y: clampedY },
        },
        detected: true,
      });
      return;
    }

    if (draggingProject && homographyPair) {
      const prevMm = applyHomography(
        homographyPair.normToMm,
        dragPointerStartRef.current.lastNormX,
        dragPointerStartRef.current.lastNormY
      );
      const nextMm = applyHomography(homographyPair.normToMm, normPt.x, normPt.y);
      const dxMm = nextMm.x - prevMm.x;
      const dyMm = nextMm.y - prevMm.y;
      if (Math.abs(dxMm) >= 0.15 || Math.abs(dyMm) >= 0.15) {
        onNudgeProjectMm(dxMm, dyMm);
        dragPointerStartRef.current.lastNormX = normPt.x;
        dragPointerStartRef.current.lastNormY = normPt.y;
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    setDraggingCorner(null);
    setDraggingProject(false);
    dragPointerStartRef.current = null;
  };

  // Main 60fps render loop for the dedicated Webcam Alignment & Simulation Canvas
  useEffect(() => {
    let rafId = 0;

    const render = () => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (container && canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = Math.max(1, container.clientWidth);
        const cssH = Math.max(1, container.clientHeight);
        if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
          canvas.width = Math.round(cssW * dpr);
          canvas.height = Math.round(cssH * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = '#090c11';
          ctx.fillRect(0, 0, cssW, cssH);

          const media = resolveMediaSource();
          activeMediaRef.current = media;

          if (media) {
            const mediaW =
              media instanceof HTMLVideoElement
                ? media.videoWidth
                : media instanceof HTMLImageElement
                  ? media.naturalWidth
                  : media.width;
            const mediaH =
              media instanceof HTMLVideoElement
                ? media.videoHeight
                : media instanceof HTMLImageElement
                  ? media.naturalHeight
                  : media.height;

            // Letterbox-fit media cleanly preserving exact aspect ratio
            const pad = 18;
            const availW = Math.max(1, cssW - pad * 2);
            const availH = Math.max(1, cssH - pad * 2);
            const scale = Math.min(availW / Math.max(1, mediaW), availH / Math.max(1, mediaH));
            const drawW = mediaW * scale;
            const drawH = mediaH * scale;
            const drawX = (cssW - drawW) / 2;
            const drawY = (cssH - drawH) / 2;

            videoRectRef.current = { x: drawX, y: drawY, w: drawW, h: drawH };

            ctx.drawImage(media, drawX, drawY, drawW, drawH);

            // Subtle dark vignette outside the detected sheet quadrilateral so the physical sheet pops
            const q = calibration.corners;
            const cTL = { x: drawX + q.topLeft.x * drawW, y: drawY + q.topLeft.y * drawH };
            const cTR = { x: drawX + q.topRight.x * drawW, y: drawY + q.topRight.y * drawH };
            const cBR = { x: drawX + q.bottomRight.x * drawW, y: drawY + q.bottomRight.y * drawH };
            const cBL = { x: drawX + q.bottomLeft.x * drawW, y: drawY + q.bottomLeft.y * drawH };

            ctx.save();
            ctx.beginPath();
            ctx.rect(drawX, drawY, drawW, drawH);
            ctx.moveTo(cTL.x, cTL.y);
            ctx.lineTo(cBL.x, cBL.y);
            ctx.lineTo(cBR.x, cBR.y);
            ctx.lineTo(cTR.x, cTR.y);
            ctx.closePath();
            ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
            ctx.fill('evenodd');
            ctx.restore();

            // Draw perspective millimeter calibration grid inside the sheet (every 50mm)
            if (homographyPair) {
              const projectMm = (mx: number, my: number): Point2D => {
                const np = applyHomography(homographyPair.mmToNorm, mx, my);
                return { x: drawX + np.x * drawW, y: drawY + np.y * drawH };
              };

              ctx.save();
              ctx.strokeStyle = 'rgba(6, 182, 212, 0.22)';
              ctx.lineWidth = 1;
              const stepMm = sheetConfig.widthMm > 300 ? 50 : 25;
              for (let xMm = stepMm; xMm < sheetConfig.widthMm; xMm += stepMm) {
                const a = projectMm(xMm, 0);
                const b = projectMm(xMm, sheetConfig.heightMm);
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
              }
              for (let yMm = stepMm; yMm < sheetConfig.heightMm; yMm += stepMm) {
                const a = projectMm(0, yMm);
                const b = projectMm(sheetConfig.widthMm, yMm);
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
              }
              ctx.restore();

              // Draw calibrated sheet outer boundary (Cyan if in-bounds, Crimson pulse if overflowing!)
              ctx.save();
              ctx.strokeStyle = boundsAnalysis.inBounds ? '#06b6d4' : '#ef4444';
              ctx.lineWidth = 2.2;
              ctx.setLineDash([8, 5]);
              ctx.beginPath();
              ctx.moveTo(cTL.x, cTL.y);
              ctx.lineTo(cTR.x, cTR.y);
              ctx.lineTo(cBR.x, cBR.y);
              ctx.lineTo(cBL.x, cBL.y);
              ctx.closePath();
              ctx.stroke();
              ctx.setLineDash([]);

              // Edge dimension labels (Width mm along top edge, Height mm along left edge)
              const topMid = { x: (cTL.x + cTR.x) / 2, y: (cTL.y + cTR.y) / 2 };
              const leftMid = { x: (cTL.x + cBL.x) / 2, y: (cTL.y + cBL.y) / 2 };
              ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
              const drawDimTag = (tx: number, ty: number, label: string) => {
                const tw = ctx.measureText(label).width + 12;
                ctx.fillStyle = 'rgba(9, 12, 17, 0.85)';
                ctx.fillRect(tx - tw / 2, ty - 10, tw, 18);
                ctx.strokeStyle = 'rgba(6, 182, 212, 0.5)';
                ctx.lineWidth = 1;
                ctx.strokeRect(tx - tw / 2, ty - 10, tw, 18);
                ctx.fillStyle = '#67e8f9';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(label, tx, ty - 1);
              };
              drawDimTag(topMid.x, topMid.y - 14, `Chapa ${sheetConfig.widthMm} mm`);
              drawDimTag(leftMid.x - 42, leftMid.y, `${sheetConfig.heightMm} mm`);
              ctx.restore();

              // PROJECT SIMULATION OVERLAY: Perspective-accurate 1:1 CAD projection onto the physical sheet!
              if (calibration.simulateProjectOverlay) {
                ctx.save();
                ctx.globalAlpha = Math.max(0.25, Math.min(1, calibration.overlayOpacity));

                // Draw projected safe margin rectangle
                if (sheetConfig.marginMm > 0) {
                  const m = sheetConfig.marginMm;
                  const mTL = projectMm(m, m);
                  const mTR = projectMm(sheetConfig.widthMm - m, m);
                  const mBR = projectMm(sheetConfig.widthMm - m, sheetConfig.heightMm - m);
                  const mBL = projectMm(m, sheetConfig.heightMm - m);
                  ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
                  ctx.lineWidth = 1;
                  ctx.setLineDash([4, 4]);
                  ctx.beginPath();
                  ctx.moveTo(mTL.x, mTL.y);
                  ctx.lineTo(mTR.x, mTR.y);
                  ctx.lineTo(mBR.x, mBR.y);
                  ctx.lineTo(mBL.x, mBL.y);
                  ctx.closePath();
                  ctx.stroke();
                  ctx.setLineDash([]);
                }

                // Draw every vector path projected via exact 3x3 homography
                for (const item of projectedVectorItems) {
                  if (item.points.length < 2) continue;
                  ctx.beginPath();
                  for (let i = 0; i < item.points.length; i++) {
                    const sp = projectMm(item.points[i].x, item.points[i].y);
                    if (i === 0) ctx.moveTo(sp.x, sp.y);
                    else ctx.lineTo(sp.x, sp.y);
                  }
                  if (item.closed) ctx.closePath();

                  if (item.outOfBounds) {
                    ctx.strokeStyle = '#ef4444';
                    ctx.lineWidth = 2.4;
                    ctx.shadowColor = 'rgba(239, 68, 68, 0.75)';
                    ctx.shadowBlur = 6;
                  } else {
                    ctx.strokeStyle =
                      item.role === 'cut'
                        ? layerColorByRole.cut
                        : item.role === 'engrave'
                          ? layerColorByRole.engrave
                          : layerColorByRole.score;
                    ctx.lineWidth = item.role === 'cut' ? 2.0 : 1.4;
                    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
                    ctx.shadowBlur = 3;
                  }
                  ctx.stroke();
                }

                // Projected project bounding box outline (shows exact framing area!)
                if (boundsAnalysis.totalItems > 0) {
                  const b = boundsAnalysis.projectBoundsMm;
                  const bTL = projectMm(b.minX, b.minY);
                  const bTR = projectMm(b.maxX, b.minY);
                  const bBR = projectMm(b.maxX, b.maxY);
                  const bBL = projectMm(b.minX, b.maxY);
                  ctx.shadowBlur = 0;
                  ctx.strokeStyle = boundsAnalysis.inBounds
                    ? 'rgba(251, 191, 36, 0.85)'
                    : 'rgba(239, 68, 68, 0.95)';
                  ctx.lineWidth = 1.5;
                  ctx.setLineDash([6, 4]);
                  ctx.beginPath();
                  ctx.moveTo(bTL.x, bTL.y);
                  ctx.lineTo(bTR.x, bTR.y);
                  ctx.lineTo(bBR.x, bBR.y);
                  ctx.lineTo(bBL.x, bBL.y);
                  ctx.closePath();
                  ctx.stroke();
                  ctx.setLineDash([]);
                }

                ctx.restore();
              }

              // LIVE LASER HEAD CROSSHAIR projected onto the physical sheet on the webcam!
              if (calibration.showLaserCrosshair && machineState.connected) {
                const laserSheetX = machineState.wpos.x;
                const laserSheetY = sheetConfig.heightMm - machineState.wpos.y;
                const lp = projectMm(laserSheetX, laserSheetY);
                const pulse = 0.65 + 0.35 * Math.sin(performance.now() * 0.008);
                const isFiring = focusActive || framingActive || machineState.liveSpindleS > 0;
                const crossColor = isFiring ? '#f59e0b' : '#22d3ee';

                ctx.save();
                ctx.strokeStyle = crossColor;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(lp.x, lp.y, 12 + pulse * 4, 0, Math.PI * 2);
                ctx.stroke();

                ctx.beginPath();
                ctx.moveTo(lp.x - 20, lp.y);
                ctx.lineTo(lp.x - 6, lp.y);
                ctx.moveTo(lp.x + 6, lp.y);
                ctx.lineTo(lp.x + 20, lp.y);
                ctx.moveTo(lp.x, lp.y - 20);
                ctx.lineTo(lp.x, lp.y - 6);
                ctx.moveTo(lp.x, lp.y + 6);
                ctx.lineTo(lp.x, lp.y + 20);
                ctx.stroke();

                ctx.fillStyle = isFiring ? '#fbbf24' : '#67e8f9';
                ctx.beginPath();
                ctx.arc(lp.x, lp.y, isFiring ? 4.5 : 3, 0, Math.PI * 2);
                ctx.fill();

                const coordText = `LASER X${machineState.wpos.x.toFixed(1)} Y${machineState.wpos.y.toFixed(1)}`;
                ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
                const cw = ctx.measureText(coordText).width + 10;
                ctx.fillStyle = 'rgba(9, 12, 17, 0.88)';
                ctx.fillRect(lp.x + 16, lp.y - 18, cw, 17);
                ctx.strokeStyle = crossColor;
                ctx.lineWidth = 1;
                ctx.strokeRect(lp.x + 16, lp.y - 18, cw, 17);
                ctx.fillStyle = crossColor;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(coordText, lp.x + 21, lp.y - 9.5);
                ctx.restore();
              }
            }

            // Draw 4 draggable corner handles (when unlocked)
            if (!calibration.lockCorners) {
              for (const meta of CORNER_META) {
                const pt = calibration.corners[meta.key];
                const cp = { x: drawX + pt.x * drawW, y: drawY + pt.y * drawH };
                const isActive = draggingCorner === meta.key;

                ctx.save();
                ctx.fillStyle = isActive ? '#f59e0b' : '#06b6d4';
                ctx.strokeStyle = '#090c11';
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(cp.x, cp.y, isActive ? 10 : 8, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();

                ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
                ctx.fillStyle = '#ffffff';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(meta.short, cp.x, cp.y - 16);
                ctx.restore();
              }
            }

            // 2.5x Circular Precision Loupe while dragging any corner handle!
            if (draggingCorner && dragPointerStartRef.current) {
              const pt = calibration.corners[draggingCorner];
              const loupeR = 54;
              const cx = drawX + pt.x * drawW;
              const cy = drawY + pt.y * drawH;
              const lx = cx > cssW * 0.72 ? cx - 92 : cx + 92;
              const ly = cy < cssH * 0.28 ? cy + 92 : cy - 92;

              const srcX = pt.x * mediaW;
              const srcY = pt.y * mediaH;
              const sampleHalf = Math.max(18, Math.min(mediaW, mediaH) * 0.045);

              ctx.save();
              ctx.beginPath();
              ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
              ctx.clip();
              ctx.drawImage(
                media,
                srcX - sampleHalf,
                srcY - sampleHalf,
                sampleHalf * 2,
                sampleHalf * 2,
                lx - loupeR,
                ly - loupeR,
                loupeR * 2,
                loupeR * 2
              );
              // Precision reticle inside loupe
              ctx.strokeStyle = '#f59e0b';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(lx - loupeR, ly);
              ctx.lineTo(lx + loupeR, ly);
              ctx.moveTo(lx, ly - loupeR);
              ctx.lineTo(lx, ly + loupeR);
              ctx.stroke();
              ctx.restore();

              ctx.save();
              ctx.strokeStyle = '#f59e0b';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.arc(lx, ly, loupeR, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    webcamActive,
    webcamVideoElement,
    cameraUrlImageElement,
    cameraStreamUrl,
    cameraSourceType,
    useDemoBed,
    calibration,
    homographyPair,
    projectedVectorItems,
    boundsAnalysis,
    sheetConfig,
    layerColorByRole,
    machineState,
    focusActive,
    framingActive,
    draggingCorner,
  ]);

  const hasMedia = Boolean(
    useDemoBed ||
      (webcamActive && webcamVideoElement) ||
      (cameraSourceType === 'url' && cameraStreamUrl) ||
      snapshotDataUrl
  );

  const overflowSideNames: string[] = [];
  if (boundsAnalysis.overflowSides.left) overflowSideNames.push('Esquerda');
  if (boundsAnalysis.overflowSides.right) overflowSideNames.push('Direita');
  if (boundsAnalysis.overflowSides.top) overflowSideNames.push('Topo');
  if (boundsAnalysis.overflowSides.bottom) overflowSideNames.push('Base');

  const formatCountdown = (sec: number) =>
    `00:${String(Math.max(0, Math.floor(sec))).padStart(2, '0')}`;

  return (
    <div className="flex-1 h-full flex flex-col min-w-0 bg-[#090c11] overflow-hidden">
      {/* Dedicated Webcam Screen Top Action Strip */}
      <div className="px-3.5 py-2 border-b border-hairline surface-panel flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-xs flex items-center gap-1.5 text-cyan-300 whitespace-nowrap">
            <Camera className="w-4 h-4" />
            Tela Exclusiva da Webcam · Simulação na Chapa
          </span>

          <button
            type="button"
            onClick={() => {
              setUseDemoBed(false);
              if (webcamActive) onStopWebcam();
              else onStartWebcam();
            }}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap ${
              webcamActive && !useDemoBed
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                : 'border-hairline surface-elevated text-[var(--text-primary)] hover:border-[var(--accent)]'
            }`}
          >
            {webcamActive && !useDemoBed ? (
              <>
                <VideoOff className="w-3.5 h-3.5" /> Parar Webcam
              </>
            ) : (
              <>
                <Video className="w-3.5 h-3.5 text-emerald-400" /> Ligar Webcam USB
              </>
            )}
          </button>

          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFilePhotoUpload}
          />
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            className="px-2.5 py-1 rounded-md border border-hairline surface-elevated hover:border-[var(--accent)] text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap"
            title="Carregar foto tirada da mesa com a chapa"
          >
            <Upload className="w-3.5 h-3.5" /> Foto da Mesa
          </button>

          <button
            type="button"
            onClick={handleActivateDemoBed}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
              useDemoBed
                ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
            }`}
            title="Testar detecção dos 4 cantos e projeção em perspectiva sem câmera conectada"
          >
            Mesa Demo
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleAutoDetectSheet}
            className="px-2.5 py-1 rounded-md border border-cyan-500/50 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Scan className="w-3.5 h-3.5" />
            Detectar Cantos da Chapa
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeCalibration({
                simulateProjectOverlay: !calibration.simulateProjectOverlay,
              })
            }
            className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap ${
              calibration.simulateProjectOverlay
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                : 'border-hairline surface-elevated text-muted'
            }`}
          >
            {calibration.simulateProjectOverlay ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            Simular Projeto
          </button>

          <button
            type="button"
            onClick={() => onChangeCalibration({ lockCorners: !calibration.lockCorners })}
            className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 whitespace-nowrap ${
              calibration.lockCorners
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                : 'border-hairline surface-elevated text-muted hover:text-[var(--text-primary)]'
            }`}
            title="Travar os 4 cantos calibrados da chapa para evitar mover sem querer"
          >
            {calibration.lockCorners ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <Unlock className="w-3.5 h-3.5" />
            )}
            {calibration.lockCorners ? 'Cantos Travados' : 'Ajustar Cantos'}
          </button>

          <button
            type="button"
            onClick={onBackToCad}
            className="px-2.5 py-1 rounded-md border border-hairline surface-elevated hover:border-[var(--accent)] text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Voltar ao CAD 2D
          </button>
        </div>
      </div>

      {/* Live Limit Status Banner + Out-of-Bounds 1-Click Auto-Fit */}
      <div className="px-3.5 py-1.5 border-b border-hairline surface-elevated flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          {boundsAnalysis.inBounds ? (
            <span className="flex items-center gap-1.5 text-emerald-300 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              Projeto dentro dos limites da chapa ({sheetConfig.widthMm}×{sheetConfig.heightMm} mm · margem mín.{' '}
              <span className="font-mono tabular-nums">{boundsAnalysis.minMarginMm.toFixed(1)} mm</span>)
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-red-300 font-semibold">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-400" />
              Atenção: peça fora da chapa ({overflowSideNames.join(', ')}) — risco de cortar fora do material!
            </span>
          )}

          {detectMessage && (
            <span className="text-subtle hidden xl:inline">· {detectMessage}</span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!boundsAnalysis.inBounds && (
            <button
              type="button"
              onClick={onFitProjectToSheet}
              className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white font-semibold text-[11px] flex items-center gap-1 whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Encaixar na Chapa
            </button>
          )}
          {boundsAnalysis.inBounds && boundsAnalysis.totalItems > 0 && (
            <button
              type="button"
              onClick={onFitProjectToSheet}
              className="px-2 py-1 rounded border border-hairline surface-panel hover:border-[var(--accent)] text-[11px] text-muted hover:text-[var(--text-primary)] whitespace-nowrap"
              title="Centralizar e encaixar todas as peças com margem segura dentro da chapa"
            >
              Encaixar / Centralizar
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onChangeCalibration({
                corners: DEFAULT_WEBCAM_SHEET_QUAD,
                detected: false,
                detectionConfidence: 0,
              })
            }
            className="px-2 py-1 rounded border border-hairline surface-panel text-[11px] text-muted hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            Resetar Cantos
          </button>
        </div>
      </div>

      {/* Main Dedicated Full-Size Webcam Canvas */}
      <div ref={containerRef} className="flex-1 min-h-0 relative overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`w-full h-full block ${
            draggingCorner
              ? 'cursor-crosshair'
              : draggingProject
                ? 'cursor-grabbing'
                : calibration.simulateProjectOverlay
                  ? 'cursor-grab'
                  : 'cursor-default'
          }`}
        />

        {/* Clean Empty State when no camera/photo/demo is active */}
        {!hasMedia && (
          <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
            <div className="max-w-md w-full p-6 rounded-xl border border-hairline surface-panel text-center space-y-4 pointer-events-auto shadow-2xl">
              <div className="w-12 h-12 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center mx-auto">
                <Camera className="w-6 h-6 text-cyan-400" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display font-bold text-base">
                  Tela Dedicada da Webcam · Alinhamento na Chapa
                </h3>
                <p className="text-xs text-muted leading-relaxed">
                  Ligue a webcam apontada para a mesa da laser para detectar automaticamente os 4 cantos da chapa e simular seu projeto em escala real de{' '}
                  <strong className="font-mono text-[var(--text-primary)]">
                    {sheetConfig.widthMm}×{sheetConfig.heightMm} mm
                  </strong>
                  .
                </p>
              </div>
              {webcamError && (
                <div className="p-2.5 rounded-lg border border-red-500/40 bg-red-500/10 text-[11px] text-red-200">
                  {webcamError}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUseDemoBed(false);
                    onStartWebcam();
                  }}
                  className="px-4 py-2 rounded-lg btn-accent text-xs font-semibold flex items-center gap-1.5"
                >
                  <Video className="w-4 h-4" />
                  Conectar Webcam USB
                </button>
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-xs font-medium flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4" />
                  Foto da Mesa
                </button>
                <button
                  type="button"
                  onClick={handleActivateDemoBed}
                  className="px-3.5 py-2 rounded-lg border border-cyan-500/45 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 text-xs font-medium"
                >
                  Testar Mesa Demo
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Precision Bar: Direct Nudge, Overlay Opacity, Crosshair Toggle & Instant Focus/Framing */}
      <div className="px-3.5 py-2 border-t border-hairline surface-panel flex flex-wrap items-center justify-between gap-3 text-[11px] shrink-0">
        {/* Direct Project Nudge & Drag hint */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-muted flex items-center gap-1 whitespace-nowrap">
            <Move className="w-3.5 h-3.5 text-cyan-400" />
            Arraste o projeto na chapa ou mova:
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                onBeginDragTransform();
                onNudgeProjectMm(-nudgeStepMm, 0);
              }}
              className="p-1 rounded border border-hairline surface-elevated hover:border-[var(--accent)]"
              title={`Mover -${nudgeStepMm} mm em X`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                onBeginDragTransform();
                onNudgeProjectMm(0, -nudgeStepMm);
              }}
              className="p-1 rounded border border-hairline surface-elevated hover:border-[var(--accent)]"
              title={`Mover -${nudgeStepMm} mm em Y`}
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                onBeginDragTransform();
                onNudgeProjectMm(0, nudgeStepMm);
              }}
              className="p-1 rounded border border-hairline surface-elevated hover:border-[var(--accent)]"
              title={`Mover +${nudgeStepMm} mm em Y`}
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                onBeginDragTransform();
                onNudgeProjectMm(nudgeStepMm, 0);
              }}
              className="p-1 rounded border border-hairline surface-elevated hover:border-[var(--accent)]"
              title={`Mover +${nudgeStepMm} mm em X`}
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setNudgeStepMm((s) => (s === 1 ? 5 : 1))}
              className="px-2 py-0.5 rounded border border-hairline surface-elevated font-mono tabular-nums text-[10px] hover:border-[var(--accent)]"
            >
              Passo {nudgeStepMm} mm
            </button>
          </div>

          <div className="flex items-center gap-1.5 ml-1">
            <span className="text-subtle">Opacidade</span>
            <input
              type="range"
              min={0.3}
              max={1}
              step={0.05}
              value={calibration.overlayOpacity}
              onChange={(e) => onChangeCalibration({ overlayOpacity: Number(e.target.value) })}
              className="w-16 accent-[var(--accent)]"
            />
          </div>

          <button
            type="button"
            onClick={() =>
              onChangeCalibration({ showLaserCrosshair: !calibration.showLaserCrosshair })
            }
            className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 whitespace-nowrap ${
              calibration.showLaserCrosshair
                ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                : 'border-hairline surface-elevated text-muted'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            Mira Laser
          </button>

          {webcamActive && !useDemoBed && (
            <button
              type="button"
              onClick={onCaptureSnapshot}
              className="px-2 py-1 rounded border border-hairline surface-elevated hover:border-[var(--accent)] text-[11px] whitespace-nowrap"
            >
              Congelar Foto
            </button>
          )}
        </div>

        {/* Instant Optical Focus & Framing Controls right inside the Webcam Screen */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!machineState.connected || machineState.jobRunning}
            onClick={onToggleFocus}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 ${
              focusActive
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-hairline surface-elevated text-[var(--text-primary)] hover:border-amber-400'
            }`}
            title="Ligar ponto de foco visual de baixíssima potência para enxergar exatamente onde o laser está"
          >
            <Target className="w-3.5 h-3.5 text-amber-400" />
            {focusActive
              ? `Foco ON · ${formatCountdown(focusRemainingSec)}`
              : `Foco ${alignmentConfig.focusPowerPct.toFixed(1)}%`}
          </button>

          {framingActive ? (
            <button
              type="button"
              onClick={onStopFrame}
              className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
            >
              <Square className="w-3 h-3" /> Parar Framing
            </button>
          ) : (
            <button
              type="button"
              disabled={!machineState.connected || machineState.jobRunning}
              onClick={() => onRunFrame()}
              className="px-2.5 py-1 rounded-md border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] hover:brightness-110 text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
              title="Contornar a área do projeto em baixa potência para confirmar posicionamento na chapa real"
            >
              <Frame className="w-3.5 h-3.5" />
              Framing (
              {alignmentConfig.frameMode === 'contour'
                ? 'Contorno'
                : alignmentConfig.frameMode === 'corners'
                  ? '4 Cantos'
                  : 'Retângulo'}
              )
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
