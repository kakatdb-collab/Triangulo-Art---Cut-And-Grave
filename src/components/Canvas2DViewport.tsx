import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Crosshair,
  Eye,
  EyeOff,
  Hand,
  Lasso,
  LayoutGrid,
  Lock,
  Magnet,
  Maximize2,
  MousePointer2,
  Move,
  Plus,
  Redo2,
  Ruler,
  Trash2,
  Undo2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  CameraOverlayConfig,
  CutLayerConfig,
  CutStopMarker,
  DrawToolMode,
  GCodeProgram,
  GrblMachineState,
  LayerRole,
  MachineProfile,
  Point2D,
  SheetConfig,
  ThemeId,
  ValidationIssue,
  VectorPath,
} from '../types/cad';
import { buildTextElementPaths } from '../engine/vectorFont';
import { buildArtworkElementPaths } from '../engine/artworkEngine';
import { listOpenCutEndpoints, pointInPolygon } from '../engine/vectorRepair';
import {
  buildCenterArcPoints,
  buildThreePointArcPoints,
  createDrawnPathPanel,
  createEllipsePanel,
  createRectanglePanel,
} from '../engine/cadToolsEngine';
import {
  applyOrthogonalAngleLock,
  buildSnapTargets,
  CadMeasurement,
  computeMeasurementMetrics,
  findBestSnapTarget,
  SNAP_KIND_LABELS,
  SnapTarget,
} from '../engine/measureEngine';
import {
  deletePanelNode,
  findNearestEdgeProjection,
  findNearestNode,
  insertPanelNode,
  movePanelNode,
  samplePointAtPathFraction,
  smoothCornerNode,
  toggleManualHoldingTab,
} from '../engine/nodeEditorEngine';

export interface Canvas2DHandle {
  fitToContent: () => void;
  focusPoint: (pt: Point2D) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setToolMode: (mode: DrawToolMode) => void;
  activateLassoMode: (focusPt?: Point2D) => void;
  capturePngBase64: () => string | null;
  captureDataUrl: () => string | null;
}

type HandleCorner = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface Canvas2DViewportProps {
  panels: CadPanel[];
  allPanelsCountBySheet: number[];
  textElements: CadTextElement[];
  artworkElements?: CadArtworkElement[];
  layers: CutLayerConfig[];
  machine: MachineProfile;
  sheetConfig: SheetConfig;
  activeSheetIndex: number;
  sheetCount: number;
  onSelectSheet: (idx: number) => void;
  onAddSheet: () => void;
  onRepackSheets: () => void;
  issues: ValidationIssue[];
  focusedIssueId: string | null;
  focusedErrorPanelId?: string | null;
  cutStopMarker?: CutStopMarker | null;
  lightweightMode: boolean;
  theme: ThemeId;
  machineState: GrblMachineState;
  showPanelLabels?: boolean;
  selectedPanelId?: string | null;
  selectedPanelIds?: string[];
  selectedTextId?: string | null;
  selectedArtworkId?: string | null;
  onSelectPanel?: (panelId: string | null, additive?: boolean) => void;
  onSelectText?: (textId: string | null) => void;
  onSelectArtwork?: (artworkId: string | null) => void;
  onMovePanel?: (panelId: string, nextX: number, nextY: number) => void;
  onMovePanelsMulti?: (moves: Array<{ id: string; nextX: number; nextY: number }>) => void;
  onResizePanel?: (panelId: string, nextX: number, nextY: number, nextW: number, nextH: number) => void;
  onUpdateText?: (textId: string, patch: Partial<CadTextElement>) => void;
  onUpdateArtwork?: (artworkId: string, patch: Partial<CadArtworkElement>) => void;
  cameraOverlay?: CameraOverlayConfig;
  cameraVideoElement?: HTMLVideoElement | null;
  cameraUrlImageElement?: HTMLImageElement | null;
  onLassoWeld?: (lassoPolygonMm: Point2D[]) => void;
  canUndo?: boolean;
  onUndo?: () => void;
  canRedo?: boolean;
  onRedo?: () => void;
  onBeginTransform?: () => void;
  drawRole?: LayerRole;
  onToolModeChange?: (mode: DrawToolMode) => void;
  onAddDrawnPanel?: (panel: CadPanel) => void;
  gcodeProgram?: GCodeProgram;
  clipboardCount?: number;
  clipboardMode?: 'copy' | 'cut' | null;
  onPasteClipboard?: () => void;
  onUpdatePanelPaths?: (panelId: string, nextPaths: VectorPath[]) => void;
}

type DragAction =
  | { kind: 'none' }
  | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { kind: 'move-text'; id: string; startMm: Point2D; origX: number; origY: number }
  | {
      kind: 'resize-text';
      id: string;
      corner: HandleCorner;
      startMm: Point2D;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    }
  | { kind: 'move-artwork'; id: string; startMm: Point2D; origX: number; origY: number }
  | {
      kind: 'resize-artwork';
      id: string;
      corner: HandleCorner;
      startMm: Point2D;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      aspectRatio: number;
    }
  | { kind: 'move-panel'; id: string; startMm: Point2D; origX: number; origY: number }
  | {
      kind: 'move-panels-multi';
      startMm: Point2D;
      origins: Array<{ id: string; origX: number; origY: number }>;
    }
  | {
      kind: 'resize-panel';
      id: string;
      corner: HandleCorner;
      startMm: Point2D;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    }
  | { kind: 'drag-node'; panelId: string; pathId: string; pointIdx: number }
  | { kind: 'lasso'; points: Point2D[] }
  | { kind: 'draw-box'; shape: 'rect' | 'ellipse'; startMm: Point2D; endMm: Point2D }
  | { kind: 'draw-pencil'; points: Point2D[] }
  | { kind: 'measure-drag'; startMm: Point2D; moved: boolean };

export const Canvas2DViewport = forwardRef<Canvas2DHandle, Canvas2DViewportProps>(
  function Canvas2DViewport(
    {
      panels,
      allPanelsCountBySheet,
      textElements,
      artworkElements = [],
      layers,
      machine,
      sheetConfig,
      activeSheetIndex,
      sheetCount,
      onSelectSheet,
      onAddSheet,
      onRepackSheets,
      issues,
      focusedIssueId,
      focusedErrorPanelId = null,
      cutStopMarker = null,
      lightweightMode,
      theme,
      machineState,
      showPanelLabels = true,
      selectedPanelId,
      selectedPanelIds,
      selectedTextId,
      selectedArtworkId,
      onSelectPanel,
      onSelectText,
      onSelectArtwork,
      onMovePanel,
      onMovePanelsMulti,
      onResizePanel,
      onUpdateText,
      onUpdateArtwork,
      cameraOverlay,
      cameraVideoElement,
      cameraUrlImageElement,
      onLassoWeld,
      canUndo,
      onUndo,
      canRedo,
      onRedo,
      onBeginTransform,
      drawRole = 'cut',
      onToolModeChange,
      onAddDrawnPanel,
      gcodeProgram,
      clipboardCount = 0,
      clipboardMode = null,
      onPasteClipboard,
      onUpdatePanelPaths,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const snapshotImgRef = useRef<HTMLImageElement | null>(null);
    const [snapshotTick, setSnapshotTick] = useState(0);

    const [toolMode, setToolModeState] = useState<DrawToolMode>('edit');
    const [selectedNode, setSelectedNode] = useState<{
      panelId: string;
      pathId: string;
      pointIdx: number;
    } | null>(null);
    const setToolMode = (next: DrawToolMode) => {
      setToolModeState(next);
      onToolModeChange?.(next);
      if (next !== 'lasso') setLassoPreviewPts([]);
      if (next !== 'pen' && next !== 'arc-3pt' && next !== 'arc-center') {
        setDraftPoints([]);
      }
      if (next !== 'measure') {
        setMeasureDraft(null);
        setHoverSnap(null);
      } else {
        setShowMeasurements(true);
      }
      setDraftBox(null);
      setPencilPreviewPts([]);
    };

    const [spacePanActive, setSpacePanActive] = useState(false);
    const [lassoPreviewPts, setLassoPreviewPts] = useState<Point2D[]>([]);
    const [draftBox, setDraftBox] = useState<{ shape: 'rect' | 'ellipse'; start: Point2D; end: Point2D } | null>(null);
    const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
    const [pencilPreviewPts, setPencilPreviewPts] = useState<Point2D[]>([]);
    const [measureSnapEnabled, setMeasureSnapEnabled] = useState(true);
    const [showMeasurements, setShowMeasurements] = useState(true);
    const [hoverSnap, setHoverSnap] = useState<SnapTarget | null>(null);
    const [measureDraft, setMeasureDraft] = useState<{ start: Point2D; end: Point2D } | null>(null);
    const [pinnedMeasurements, setPinnedMeasurements] = useState<CadMeasurement[]>([]);
    const [view, setView] = useState({ scale: 1.25, offsetX: 50, offsetY: 42 });
    const [cursorMm, setCursorMm] = useState<Point2D | null>(null);
    const [manualResizeTarget, setManualResizeTarget] = useState<{
      kind: 'artwork' | 'text' | 'panel';
      id: string;
    } | null>(null);
    const [resizeLockAspect, setResizeLockAspect] = useState(true);
    const [hoverCursor, setHoverCursor] = useState<string>('default');
    const dragRef = useRef<DragAction>({ kind: 'none' });

    const effectiveSelectedIds = useMemo(() => {
      if (selectedPanelIds && selectedPanelIds.length > 0) return selectedPanelIds;
      return selectedPanelId ? [selectedPanelId] : [];
    }, [selectedPanelIds, selectedPanelId]);
    const selectedIdSet = useMemo(() => new Set(effectiveSelectedIds), [effectiveSelectedIds]);

    const openEndpoints = useMemo(() => listOpenCutEndpoints(panels), [panels]);
    const snapTargets = useMemo(() => buildSnapTargets(panels), [panels]);

    const liveMeasureMetrics = useMemo(() => {
      if (measureDraft) {
        return computeMeasurementMetrics(measureDraft.start, measureDraft.end);
      }
      if (pinnedMeasurements.length > 0) {
        return pinnedMeasurements[pinnedMeasurements.length - 1].metrics;
      }
      return null;
    }, [measureDraft, pinnedMeasurements]);

    const finishPenPath = (closed = false) => {
      if (draftPoints.length >= 2) {
        const panel = createDrawnPathPanel(
          draftPoints,
          closed,
          closed ? 'Polígono Caneta' : 'Caminho Caneta',
          activeSheetIndex,
          drawRole
        );
        if (panel) onAddDrawnPanel?.(panel);
      }
      setDraftPoints([]);
      setToolMode('edit');
    };

    useEffect(() => {
      const isEditable = (el: EventTarget | null) => {
        if (!(el instanceof HTMLElement)) return false;
        const tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
      };
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          if (manualResizeTarget) {
            setManualResizeTarget(null);
            dragRef.current = { kind: 'none' };
            return;
          }
          if (toolMode === 'measure' && measureDraft) {
            setMeasureDraft(null);
            dragRef.current = { kind: 'none' };
            return;
          }
          if (toolMode !== 'edit') {
            setToolMode('edit');
            dragRef.current = { kind: 'none' };
          }
        } else if (
          (ev.key === 'Delete' || ev.key === 'Backspace') &&
          !isEditable(ev.target) &&
          toolMode === 'node-edit' &&
          selectedNode &&
          onUpdatePanelPaths
        ) {
          const panel = panels.find((p) => p.id === selectedNode.panelId);
          if (panel) {
            ev.preventDefault();
            onBeginTransform?.();
            const nextPanel = deletePanelNode(panel, selectedNode.pathId, selectedNode.pointIdx);
            onUpdatePanelPaths(panel.id, nextPanel.paths);
            setSelectedNode(null);
          }
        } else if (ev.key === 'Enter' && toolMode === 'pen' && draftPoints.length >= 2) {
          ev.preventDefault();
          finishPenPath(false);
        } else if (ev.code === 'Space' && !ev.repeat && !isEditable(ev.target)) {
          setSpacePanActive(true);
        }
      };
      const onKeyUp = (ev: KeyboardEvent) => {
        if (ev.code === 'Space') {
          setSpacePanActive(false);
        }
      };
      const onBlur = () => setSpacePanActive(false);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [toolMode, draftPoints, drawRole, activeSheetIndex, measureDraft, manualResizeTarget, selectedNode, panels, onUpdatePanelPaths]);

    useEffect(() => {
      const dataUrl = cameraOverlay?.snapshotDataUrl;
      if (!dataUrl) {
        snapshotImgRef.current = null;
        return;
      }
      const img = new Image();
      img.onload = () => {
        snapshotImgRef.current = img;
        setSnapshotTick((t) => t + 1);
      };
      img.src = dataUrl;
    }, [cameraOverlay?.snapshotDataUrl]);

    const activeTexts = textElements.filter((t) => t.sheetIndex === activeSheetIndex && t.enabled);
    const activeArtworks = artworkElements.filter((a) => a.sheetIndex === activeSheetIndex && a.enabled);

    const fitToContent = () => {
      const container = containerRef.current;
      if (!container) return;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw < 40 || ch < 40) return;

      const minYmm = Math.min(0, sheetConfig.heightMm - machine.bedHeightMm);
      const targetW = Math.max(sheetConfig.widthMm, machine.bedWidthMm, 120);
      const targetH = Math.max(sheetConfig.heightMm - minYmm, 120);

      const usableW = cw - 82;
      const usableH = ch - 88;
      const scale = Math.max(0.25, Math.min(6, Math.min(usableW / targetW, usableH / targetH)));
      const offsetX = 46 + Math.max(0, (usableW - targetW * scale) * 0.3);
      const offsetY = 40 - minYmm * scale + Math.max(0, (usableH - targetH * scale) * 0.3);
      setView({ scale, offsetX, offsetY });
    };

    const focusPoint = (pt: Point2D) => {
      const container = containerRef.current;
      if (!container) return;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const targetScale = Math.max(view.scale, 3.0);
      setView({
        scale: targetScale,
        offsetX: cw / 2 - pt.x * targetScale,
        offsetY: ch / 2 - pt.y * targetScale,
      });
    };

    const zoomByFactor = (factor: number, anchorX?: number, anchorY?: number) => {
      const container = containerRef.current;
      const cx = anchorX ?? (container ? container.clientWidth / 2 : 300);
      const cy = anchorY ?? (container ? container.clientHeight / 2 : 220);
      setView((prev) => {
        const nextScale = Math.max(0.2, Math.min(16, prev.scale * factor));
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          offsetX: cx - (cx - prev.offsetX) * ratio,
          offsetY: cy - (cy - prev.offsetY) * ratio,
        };
      });
    };

    // Native non-passive wheel listener on canvas so scroll-zoom never gets blocked or scrolls the page
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const onNativeWheel = (e: WheelEvent) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
        zoomByFactor(factor, mx, my);
      };
      canvas.addEventListener('wheel', onNativeWheel, { passive: false });
      return () => canvas.removeEventListener('wheel', onNativeWheel);
    }, []);

    useImperativeHandle(ref, () => ({
      fitToContent,
      focusPoint,
      zoomIn: () => zoomByFactor(1.22),
      zoomOut: () => zoomByFactor(1 / 1.22),
      setToolMode: (mode) => {
        setToolMode(mode);
      },
      activateLassoMode: (pt?: Point2D) => {
        setToolMode('lasso');
        if (pt) focusPoint(pt);
      },
      capturePngBase64: () => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        try {
          const url = canvas.toDataURL('image/png');
          return url.split(',')[1] ?? null;
        } catch {
          return null;
        }
      },
      captureDataUrl: () => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        try {
          return canvas.toDataURL('image/png');
        } catch {
          return null;
        }
      },
    }));

    useEffect(() => {
      fitToContent();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sheetConfig.widthMm, sheetConfig.heightMm, activeSheetIndex]);

    useEffect(() => {
      if (!focusedIssueId) return;
      const found = issues.find((i) => i.id === focusedIssueId);
      if (found?.locationMm) {
        focusPoint(found.locationMm);
      } else if (found?.panelId) {
        const pnl = panels.find((p) => p.id === found.panelId);
        if (pnl) {
          focusPoint({ x: pnl.nestedX + pnl.widthMm / 2, y: pnl.nestedY + pnl.heightMm / 2 });
        }
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusedIssueId]);

    useEffect(() => {
      if (!focusedErrorPanelId || focusedIssueId) return;
      const pnl = panels.find((p) => p.id === focusedErrorPanelId);
      if (pnl) {
        focusPoint({ x: pnl.nestedX + pnl.widthMm / 2, y: pnl.nestedY + pnl.heightMm / 2 });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusedErrorPanelId]);

    useEffect(() => {
      if (!cutStopMarker || cutStopMarker.sheetIndex !== activeSheetIndex) return;
      focusPoint({ x: cutStopMarker.x, y: cutStopMarker.y });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cutStopMarker, activeSheetIndex]);

    useEffect(() => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const draw = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w <= 0 || h <= 0) return;

        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const styles = getComputedStyle(document.documentElement);
        const bgCanvas = styles.getPropertyValue('--bg-canvas').trim() || '#080c13';
        const bedFill = styles.getPropertyValue('--bed-fill').trim() || '#0f1520';
        const bedBorder = styles.getPropertyValue('--bed-border').trim() || '#334155';
        const gridMinor = styles.getPropertyValue('--grid-minor').trim() || 'rgba(148,163,184,0.08)';
        const gridMajor = styles.getPropertyValue('--grid-major').trim() || 'rgba(148,163,184,0.2)';
        const textMuted = styles.getPropertyValue('--text-muted').trim() || '#64748b';
        const accent = styles.getPropertyValue('--accent').trim() || '#f97316';

        ctx.fillStyle = bgCanvas;
        ctx.fillRect(0, 0, w, h);

        const toScreenX = (mm: number) => view.offsetX + mm * view.scale;
        const toScreenY = (mm: number) => view.offsetY + mm * view.scale;

        const bx = toScreenX(0);
        const by = toScreenY(0);

        // Home-Anchored Coordinate System:
        // Both Machine Bed AND Virtual Cutting Sheet share the EXACT SAME bottom-left origin = Machine Home (X=0, Y=0)!
        // In screen-down mm: Home (0, 0) sits at (x = 0, y = sheetConfig.heightMm).
        const homeScreenX = toScreenX(0);
        const homeScreenY = toScreenY(sheetConfig.heightMm);
        const bedTopMm = sheetConfig.heightMm - machine.bedHeightMm;
        const bedTopScreenY = toScreenY(bedTopMm);

        // 1. Physical Machine Bed area anchored at Home (0, 0) bottom-left
        const bedW = machine.bedWidthMm * view.scale;
        const bedH = machine.bedHeightMm * view.scale;
        ctx.fillStyle = bedFill;
        ctx.fillRect(homeScreenX, bedTopScreenY, bedW, bedH);

        // 2. Active Cutting Sheet boundary anchored at the EXACT same Home (0, 0) bottom-left
        const sw = sheetConfig.widthMm * view.scale;
        const sh = sheetConfig.heightMm * view.scale;
        ctx.fillStyle = theme === 'drafting-light' ? 'rgba(249, 115, 22, 0.04)' : 'rgba(249, 115, 22, 0.045)';
        ctx.fillRect(bx, by, sw, sh);

        // 2b. Calibrated Live Webcam / Snapshot Bed Overlay underneath grid & vector paths
        if (cameraOverlay?.enabled) {
          let sourceEl: HTMLVideoElement | HTMLImageElement | null = null;
          let natW = 0;
          let natH = 0;

          if (
            cameraOverlay.sourceType === 'snapshot' &&
            snapshotImgRef.current &&
            snapshotImgRef.current.complete &&
            snapshotImgRef.current.naturalWidth > 0
          ) {
            sourceEl = snapshotImgRef.current;
            natW = snapshotImgRef.current.naturalWidth;
            natH = snapshotImgRef.current.naturalHeight;
          } else if (
            cameraOverlay.sourceType === 'webcam' &&
            cameraVideoElement &&
            cameraVideoElement.readyState >= 2 &&
            cameraVideoElement.videoWidth > 0
          ) {
            sourceEl = cameraVideoElement;
            natW = cameraVideoElement.videoWidth;
            natH = cameraVideoElement.videoHeight;
          } else if (
            cameraOverlay.sourceType === 'url' &&
            cameraUrlImageElement &&
            cameraUrlImageElement.complete &&
            cameraUrlImageElement.naturalWidth > 0
          ) {
            sourceEl = cameraUrlImageElement;
            natW = cameraUrlImageElement.naturalWidth;
            natH = cameraUrlImageElement.naturalHeight;
          }

          if (sourceEl && natW > 0 && natH > 0) {
            const targetX = cameraOverlay.fitToSheet ? bx : homeScreenX;
            const targetY = cameraOverlay.fitToSheet ? by : bedTopScreenY;
            const targetW = cameraOverlay.fitToSheet ? sw : bedW;
            const targetH = cameraOverlay.fitToSheet ? sh : bedH;
            const cx = targetX + targetW / 2 + cameraOverlay.offsetXMm * view.scale;
            const cy = targetY + targetH / 2 + cameraOverlay.offsetYMm * view.scale;

            const aspect = natW / natH;
            let drawW = targetW;
            let drawH = targetW / aspect;
            if (drawH < targetH) {
              drawH = targetH;
              drawW = targetH * aspect;
            }
            drawW *= cameraOverlay.scale;
            drawH *= cameraOverlay.scale;

            ctx.save();
            ctx.beginPath();
            ctx.rect(
              Math.min(bx, homeScreenX),
              Math.min(by, bedTopScreenY),
              Math.max(sw, bedW),
              Math.max(sh, bedH)
            );
            ctx.clip();
            ctx.globalAlpha = Math.max(0.08, Math.min(1, cameraOverlay.opacity));
            ctx.translate(cx, cy);
            ctx.rotate((cameraOverlay.rotationDeg * Math.PI) / 180);
            ctx.scale(cameraOverlay.flipX ? -1 : 1, cameraOverlay.flipY ? -1 : 1);
            try {
              ctx.drawImage(sourceEl, -drawW / 2, -drawH / 2, drawW, drawH);
            } catch {
              // ignore transient video frame decode issues
            }
            ctx.restore();
          }
        }

        // Millimeter Grid aligned from Machine Home (X=0, Y=0) upward (+Y) and rightward (+X)
        const gridMaxW = Math.max(machine.bedWidthMm, sheetConfig.widthMm);
        const gridMaxH = Math.max(machine.bedHeightMm, sheetConfig.heightMm);
        const gridTopScreenY = toScreenY(sheetConfig.heightMm - gridMaxH);
        const minorStep = view.scale > 2.2 ? 5 : 10;
        const majorStep = 50;

        ctx.lineWidth = 1;
        ctx.strokeStyle = gridMinor;
        ctx.beginPath();
        for (let x = 0; x <= gridMaxW; x += minorStep) {
          const sx = Math.round(toScreenX(x)) + 0.5;
          ctx.moveTo(sx, gridTopScreenY);
          ctx.lineTo(sx, homeScreenY);
        }
        for (let my = 0; my <= gridMaxH; my += minorStep) {
          const sy = Math.round(toScreenY(sheetConfig.heightMm - my)) + 0.5;
          ctx.moveTo(homeScreenX, sy);
          ctx.lineTo(homeScreenX + gridMaxW * view.scale, sy);
        }
        ctx.stroke();

        ctx.strokeStyle = gridMajor;
        ctx.beginPath();
        for (let x = 0; x <= gridMaxW; x += majorStep) {
          const sx = Math.round(toScreenX(x)) + 0.5;
          ctx.moveTo(sx, gridTopScreenY);
          ctx.lineTo(sx, homeScreenY);
        }
        for (let my = 0; my <= gridMaxH; my += majorStep) {
          const sy = Math.round(toScreenY(sheetConfig.heightMm - my)) + 0.5;
          ctx.moveTo(homeScreenX, sy);
          ctx.lineTo(homeScreenX + gridMaxW * view.scale, sy);
        }
        ctx.stroke();

        // Physical Machine Bed outer dashed border (anchored to Home 0,0!)
        ctx.strokeStyle = bedBorder;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(homeScreenX, bedTopScreenY, bedW, bedH);
        ctx.setLineDash([]);

        // Active Material Sheet solid highlighted border (aligned directly onto Home 0,0!)
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.65;
        ctx.strokeRect(bx, by, sw, sh);

        // Machine HOME (0,0) Origin Reticle & +X / +Y Axis Arrows right at bottom-left corner
        ctx.save();
        ctx.strokeStyle = '#10b981';
        ctx.fillStyle = '#10b981';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(homeScreenX, homeScreenY);
        ctx.lineTo(homeScreenX + 28, homeScreenY);
        ctx.moveTo(homeScreenX, homeScreenY);
        ctx.lineTo(homeScreenX, homeScreenY - 28);
        ctx.stroke();
        // Axis arrowheads
        ctx.beginPath();
        ctx.moveTo(homeScreenX + 30, homeScreenY);
        ctx.lineTo(homeScreenX + 23, homeScreenY - 3.5);
        ctx.lineTo(homeScreenX + 23, homeScreenY + 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(homeScreenX, homeScreenY - 30);
        ctx.lineTo(homeScreenX - 3.5, homeScreenY - 23);
        ctx.lineTo(homeScreenX + 3.5, homeScreenY - 23);
        ctx.closePath();
        ctx.fill();
        // Origin dot
        ctx.beginPath();
        ctx.arc(homeScreenX, homeScreenY, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = '#052e16';
        ctx.fill();
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2;
        ctx.stroke();
        // HOME (0,0) badge
        ctx.font = '700 10px "JetBrains Mono", monospace';
        const homeTag = machineState.homed ? 'HOME (0,0) · ALINHADO' : 'HOME (0,0)';
        const homeTagW = ctx.measureText(homeTag).width + 10;
        ctx.fillStyle = 'rgba(6, 78, 59, 0.92)';
        ctx.fillRect(homeScreenX, homeScreenY + 6, homeTagW, 16);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1;
        ctx.strokeRect(homeScreenX, homeScreenY + 6, homeTagW, 16);
        ctx.fillStyle = '#6ee7b7';
        ctx.fillText(homeTag, homeScreenX + 5, homeScreenY + 17);
        ctx.restore();

        ctx.fillStyle = accent;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(
          `Chapa ${activeSheetIndex + 1}: ${sheetConfig.widthMm}×${sheetConfig.heightMm} mm (ancorada no Home)`,
          bx + 6,
          by - 5
        );

        ctx.fillStyle = textMuted;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(
          `Limite Mesa ${machine.name}: ${machine.bedWidthMm}×${machine.bedHeightMm} mm`,
          homeScreenX + 6,
          bedTopScreenY - 6
        );

        // Layer lookup
        const layerMap = new Map(layers.map((l) => [l.id, l]));

        const drawHandles = (
          rx: number,
          ry: number,
          rw: number,
          rh: number,
          color: string,
          emphasized = false,
          sizeLabel?: string
        ) => {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = emphasized ? 2.1 : 1.3;
          ctx.setLineDash(emphasized ? [] : [4, 3]);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.setLineDash([]);

          const cornerSize = emphasized ? 9 : 7.5;
          const edgeSize = emphasized ? 7.5 : 6;
          const corners = [
            [rx, ry],
            [rx + rw, ry],
            [rx, ry + rh],
            [rx + rw, ry + rh],
          ];
          const midpoints = [
            [rx + rw / 2, ry],
            [rx + rw / 2, ry + rh],
            [rx, ry + rh / 2],
            [rx + rw, ry + rh / 2],
          ];

          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = color;
          ctx.lineWidth = emphasized ? 2 : 1.5;

          for (const [cx, cy] of corners) {
            ctx.fillRect(cx - cornerSize / 2, cy - cornerSize / 2, cornerSize, cornerSize);
            ctx.strokeRect(cx - cornerSize / 2, cy - cornerSize / 2, cornerSize, cornerSize);
          }

          if (rw > 22 && rh > 22) {
            for (const [mx, my] of midpoints) {
              ctx.beginPath();
              ctx.arc(mx, my, edgeSize / 2, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }

          if (sizeLabel) {
            ctx.font = '600 10px "JetBrains Mono", monospace';
            const padX = 6;
            const tw = ctx.measureText(sizeLabel).width + padX * 2;
            const th = 17;
            const bx = rx + rw / 2 - tw / 2;
            const by = ry - th - 6;
            ctx.fillStyle = emphasized ? color : 'rgba(15, 23, 42, 0.9)';
            ctx.beginPath();
            ctx.roundRect(bx, by, tw, th, 4);
            ctx.fill();
            if (!emphasized) {
              ctx.strokeStyle = color;
              ctx.lineWidth = 1;
              ctx.stroke();
            }
            ctx.fillStyle = '#ffffff';
            ctx.fillText(sizeLabel, bx + padX, by + 12);
          }
          ctx.restore();
        };

        // 3. Render Panels and Vector Paths on active sheet
        const focusedIssueObj = focusedIssueId ? issues.find((i) => i.id === focusedIssueId) : undefined;
        const activeErrorPanelId = focusedIssueObj?.panelId ?? focusedErrorPanelId ?? null;

        for (const panel of panels) {
          if (panel.hidden) continue;
          const isSelected = selectedIdSet.has(panel.id);
          const isErrorPanel = activeErrorPanelId !== null && panel.id === activeErrorPanelId;
          const px = toScreenX(panel.nestedX);
          const py = toScreenY(panel.nestedY);
          const pw = panel.widthMm * view.scale;
          const ph = panel.heightMm * view.scale;

          if (isErrorPanel) {
            ctx.save();
            ctx.fillStyle = 'rgba(236, 72, 153, 0.18)';
            ctx.fillRect(px, py, pw, ph);
            ctx.strokeStyle = '#ec4899';
            ctx.lineWidth = 2.4;
            ctx.setLineDash([6, 4]);
            ctx.strokeRect(px - 2, py - 2, pw + 4, ph + 4);
            ctx.setLineDash([]);
            ctx.restore();
          } else if (isSelected) {
            ctx.fillStyle = 'rgba(249, 115, 22, 0.07)';
            ctx.fillRect(px, py, pw, ph);
          }

          for (const path of panel.paths) {
            if (path.ignored) continue;
            const layer = layerMap.get(path.layerId);
            if (layer && !layer.visible) continue;
            const pts = path.points;
            if (pts.length < 2) continue;

            const stride = lightweightMode && pts.length > 60 ? Math.ceil(pts.length / 45) : 1;
            ctx.beginPath();
            for (let i = 0; i < pts.length; i += stride) {
              const sx = toScreenX(panel.nestedX + pts[i].x);
              const sy = toScreenY(panel.nestedY + pts[i].y);
              if (i === 0) ctx.moveTo(sx, sy);
              else ctx.lineTo(sx, sy);
            }
            if (stride > 1) {
              const last = pts[pts.length - 1];
              ctx.lineTo(toScreenX(panel.nestedX + last.x), toScreenY(panel.nestedY + last.y));
            }
            if (path.closed) ctx.closePath();

            const strokeColor = isErrorPanel
              ? '#ec4899'
              : layer?.color ||
                (path.role === 'cut' ? '#ef4444' : path.role === 'engrave' ? '#3b82f6' : '#10b981');
            ctx.save();
            if (isErrorPanel) {
              ctx.shadowColor = '#ec4899';
              ctx.shadowBlur = 8;
            }
            ctx.strokeStyle = !isErrorPanel && layer && !layer.enabled ? textMuted : strokeColor;
            ctx.lineWidth = isErrorPanel
              ? path.role === 'cut'
                ? 2.6
                : 2.1
              : path.role === 'cut'
                ? 1.5
                : 1.15;
            if (path.role === 'score') ctx.setLineDash([4, 3]);
            else ctx.setLineDash([]);
            ctx.stroke();
            ctx.restore();
          }

          ctx.setLineDash([]);
          if (isErrorPanel) {
            ctx.save();
            const errTag = focusedIssueObj
              ? `ERRO: ${focusedIssueObj.title.slice(0, 34)}`
              : `ERRO NA PEÇA: ${panel.label.slice(0, 26)}`;
            ctx.font = '700 10px "JetBrains Mono", monospace';
            const tagW = ctx.measureText(errTag).width + 12;
            const tagH = 18;
            const tagX = px;
            const tagY = py - tagH - 6;
            ctx.fillStyle = '#500724';
            ctx.beginPath();
            ctx.roundRect(tagX, tagY, tagW, tagH, 4);
            ctx.fill();
            ctx.strokeStyle = '#ec4899';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.fillStyle = '#fbcfe8';
            ctx.fillText(errTag, tagX + 6, tagY + 12.5);
            ctx.restore();
          } else if (showPanelLabels && view.scale >= 0.65 && pw >= 26) {
            ctx.fillStyle = isSelected ? accent : textMuted;
            ctx.font = '10px "JetBrains Mono", monospace';
            const fullText = `${panel.label} (${panel.widthMm.toFixed(0)}×${panel.heightMm.toFixed(0)})`;
            const maxLabelW = Math.max(20, pw - 4);
            let displayText = fullText;
            if (ctx.measureText(displayText).width > maxLabelW) {
              displayText = panel.label;
            }
            while (displayText.length > 3 && ctx.measureText(displayText + '…').width > maxLabelW) {
              displayText = displayText.slice(0, -1);
            }
            if (displayText !== fullText && displayText !== panel.label) {
              displayText = `${displayText}…`;
            }
            ctx.save();
            ctx.beginPath();
            ctx.rect(px, py - 15, pw, 15);
            ctx.clip();
            ctx.fillText(displayText, px + 2, py - 4);
            ctx.restore();
          }

          if (isSelected && toolMode === 'edit' && effectiveSelectedIds.length === 1) {
            const isManualResizing =
              manualResizeTarget?.kind === 'panel' && manualResizeTarget.id === panel.id;
            drawHandles(
              px,
              py,
              pw,
              ph,
              panel.locked ? '#94a3b8' : isManualResizing ? '#f59e0b' : accent,
              isManualResizing,
              isManualResizing
                ? `${panel.widthMm.toFixed(1)} × ${panel.heightMm.toFixed(1)} mm`
                : undefined
            );
          } else if (isSelected && toolMode === 'edit') {
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.2;
            ctx.strokeRect(px, py, pw, ph);
          }
        }

        // 3b. Multi-selection dashed blue bounding box (matches video)
        if (effectiveSelectedIds.length > 1 && toolMode === 'edit') {
          const selList = panels.filter((p) => !p.hidden && selectedIdSet.has(p.id));
          if (selList.length > 1) {
            const minX = Math.min(...selList.map((p) => p.nestedX));
            const minY = Math.min(...selList.map((p) => p.nestedY));
            const maxX = Math.max(...selList.map((p) => p.nestedX + p.widthMm));
            const maxY = Math.max(...selList.map((p) => p.nestedY + p.heightMm));
            ctx.save();
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 4]);
            ctx.strokeRect(
              toScreenX(minX) - 3,
              toScreenY(minY) - 3,
              (maxX - minX) * view.scale + 6,
              (maxY - minY) * view.scale + 6
            );
            ctx.restore();
          }
        }

        // 3c. Render Imported Image / Drawing Artworks natively (draggable & resizable in 2D!)
        for (const art of activeArtworks) {
          const aPaths = buildArtworkElementPaths(art);
          const strokeColor =
            art.role === 'cut' ? '#ef4444' : art.role === 'engrave' ? '#3b82f6' : '#10b981';

          ctx.save();
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = art.role === 'cut' ? 1.5 : 1.1;
          ctx.setLineDash(art.role === 'score' ? [3, 2] : []);

          for (const ap of aPaths) {
            if (ap.points.length < 2) continue;
            ctx.beginPath();
            const stride = lightweightMode && ap.points.length > 40 ? Math.ceil(ap.points.length / 30) : 1;
            for (let i = 0; i < ap.points.length; i += stride) {
              const sx = toScreenX(ap.points[i].x);
              const sy = toScreenY(ap.points[i].y);
              if (i === 0) ctx.moveTo(sx, sy);
              else ctx.lineTo(sx, sy);
            }
            if (stride > 1) {
              const last = ap.points[ap.points.length - 1];
              ctx.lineTo(toScreenX(last.x), toScreenY(last.y));
            }
            if (ap.closed) ctx.closePath();
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.restore();

          const ax = toScreenX(art.x);
          const ay = toScreenY(art.y);
          const aw = art.widthMm * view.scale;
          const ah = art.heightMm * view.scale;

          if (selectedArtworkId === art.id && toolMode === 'edit') {
            const isManualResizing =
              manualResizeTarget?.kind === 'artwork' && manualResizeTarget.id === art.id;
            ctx.fillStyle = isManualResizing
              ? 'rgba(168, 85, 247, 0.12)'
              : 'rgba(168, 85, 247, 0.06)';
            ctx.fillRect(ax, ay, aw, ah);
            drawHandles(
              ax,
              ay,
              aw,
              ah,
              isManualResizing ? '#c084fc' : '#a855f7',
              isManualResizing,
              `${art.widthMm.toFixed(1)} × ${art.heightMm.toFixed(1)} mm`
            );
          } else if (toolMode === 'edit') {
            ctx.save();
            ctx.strokeStyle = 'rgba(168, 85, 247, 0.28)';
            ctx.lineWidth = 0.9;
            ctx.setLineDash([3, 3]);
            ctx.strokeRect(ax, ay, aw, ah);
            ctx.restore();
          }
        }

        // 4. Render Manual Text Elements (vector paths + interactive bounding box)
        for (const txt of activeTexts) {
          const tPaths = buildTextElementPaths(txt);
          const strokeColor =
            txt.role === 'cut' ? '#ef4444' : txt.role === 'engrave' ? '#3b82f6' : '#10b981';

          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = txt.role === 'cut' ? 1.6 : 1.3;
          ctx.setLineDash(txt.role === 'score' ? [3, 2] : []);

          for (const tp of tPaths) {
            if (tp.points.length < 2) continue;
            ctx.beginPath();
            tp.points.forEach((pt, idx) => {
              const sx = toScreenX(pt.x);
              const sy = toScreenY(pt.y);
              if (idx === 0) ctx.moveTo(sx, sy);
              else ctx.lineTo(sx, sy);
            });
            if (tp.closed) ctx.closePath();
            ctx.stroke();
          }
          ctx.setLineDash([]);

          if (selectedTextId === txt.id && toolMode === 'edit') {
            const tx = toScreenX(txt.x);
            const ty = toScreenY(txt.y);
            const tw = txt.widthMm * view.scale;
            const th = txt.heightMm * view.scale;
            const isManualResizing =
              manualResizeTarget?.kind === 'text' && manualResizeTarget.id === txt.id;
            ctx.fillStyle = isManualResizing
              ? 'rgba(59, 130, 246, 0.14)'
              : 'rgba(59, 130, 246, 0.08)';
            ctx.fillRect(tx, ty, tw, th);
            drawHandles(
              tx,
              ty,
              tw,
              th,
              isManualResizing ? '#38bdf8' : '#3b82f6',
              isManualResizing,
              `${txt.widthMm.toFixed(1)} × ${txt.heightMm.toFixed(1)} mm`
            );
          }
        }

        // 5. Validation Issue Markers (only for active sheet — Magenta/Fuchsia focus highlight)
        for (const issue of issues) {
          if (!issue.locationMm) continue;
          if (issue.sheetIndex !== undefined && issue.sheetIndex !== activeSheetIndex) continue;
          const ix = toScreenX(issue.locationMm.x);
          const iy = toScreenY(issue.locationMm.y);
          const isFocused = focusedIssueId === issue.id;

          ctx.save();
          if (isFocused) {
            // High-contrast Magenta/Fuchsia target halo (unmistakable vs red cut & blue engrave lines)
            ctx.beginPath();
            ctx.arc(ix, iy, 17, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(236, 72, 153, 0.28)';
            ctx.fill();
            ctx.strokeStyle = '#f472b6';
            ctx.lineWidth = 1.6;
            ctx.stroke();

            ctx.strokeStyle = '#ec4899';
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            ctx.arc(ix, iy, 10, 0, Math.PI * 2);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(ix - 20, iy);
            ctx.lineTo(ix + 20, iy);
            ctx.moveTo(ix, iy - 20);
            ctx.lineTo(ix, iy + 20);
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(ix, iy, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = '#fdf2f8';
            ctx.fill();

            // Callout pill with error title
            const badgeText = `ERRO: ${issue.title.slice(0, 44)}`;
            ctx.font = '700 10.5px "JetBrains Mono", monospace';
            const padX = 7;
            const tw = ctx.measureText(badgeText).width + padX * 2;
            const th = 20;
            const bxPill = Math.max(36, Math.min(w - tw - 8, ix - tw / 2));
            const byPill = Math.max(26, iy - 38);
            ctx.fillStyle = 'rgba(80, 7, 36, 0.94)';
            ctx.beginPath();
            ctx.roundRect(bxPill, byPill, tw, th, 5);
            ctx.fill();
            ctx.strokeStyle = '#ec4899';
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.fillText(badgeText, bxPill + padX, byPill + 13.5);
          } else {
            const color = issue.severity === 'critical' ? '#ec4899' : '#f59e0b';
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.6;
            const r = 7;
            ctx.beginPath();
            ctx.arc(ix, iy, r, 0, Math.PI * 2);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(ix - r - 3, iy);
            ctx.lineTo(ix + r + 3, iy);
            ctx.moveTo(ix, iy - r - 3);
            ctx.lineTo(ix, iy + r + 3);
            ctx.stroke();
          }
          ctx.restore();
        }

        // 5a. Cut Interruption / Stop Location Marker (Cyan + Amber crosshair)
        if (cutStopMarker && cutStopMarker.sheetIndex === activeSheetIndex) {
          const sx = toScreenX(cutStopMarker.x);
          const sy = toScreenY(cutStopMarker.y);
          ctx.save();
          ctx.beginPath();
          ctx.arc(sx, sy, 16, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
          ctx.fill();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(sx, sy, 9, 0, Math.PI * 2);
          ctx.moveTo(sx - 20, sy);
          ctx.lineTo(sx + 20, sy);
          ctx.moveTo(sx, sy - 20);
          ctx.lineTo(sx, sy + 20);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(sx, sy, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = '#06b6d4';
          ctx.fill();

          const stopLabel = cutStopMarker.label || `PAROU AQUI · L${cutStopMarker.lineNumber}`;
          ctx.font = '700 10.5px "JetBrains Mono", monospace';
          const padX = 8;
          const tw = ctx.measureText(stopLabel).width + padX * 2;
          const th = 20;
          const pillX = Math.max(36, Math.min(w - tw - 8, sx - tw / 2));
          const pillY = Math.max(26, sy - 38);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
          ctx.beginPath();
          ctx.roundRect(pillX, pillY, tw, th, 5);
          ctx.fill();
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = '#67e8f9';
          ctx.fillText(stopLabel, pillX + padX, pillY + 13.5);
          ctx.restore();
        }

        // 5b. Open Cut Vector Endpoints & Active Lasso Weld Selection Loop
        if (openEndpoints.length > 0) {
          const insidePts: Point2D[] = [];
          for (const ep of openEndpoints) {
            const sx = toScreenX(ep.worldPt.x);
            const sy = toScreenY(ep.worldPt.y);
            const isInside =
              lassoPreviewPts.length >= 3 && pointInPolygon(ep.worldPt, lassoPreviewPts);
            if (isInside) insidePts.push(ep.worldPt);

            const radius = toolMode === 'lasso' ? (isInside ? 6.5 : 5) : 3.8;
            ctx.beginPath();
            ctx.arc(sx, sy, radius, 0, Math.PI * 2);
            ctx.fillStyle = isInside ? '#10b981' : '#f59e0b';
            ctx.fill();
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = isInside ? '#ecfdf5' : '#7c2d12';
            ctx.stroke();
          }

          // Preview emerald connecting line between selected endpoints while drawing lasso
          if (insidePts.length >= 2) {
            ctx.save();
            ctx.strokeStyle = '#10b981';
            ctx.lineWidth = 1.8;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            for (let i = 0; i < insidePts.length; i++) {
              const px = toScreenX(insidePts[i].x);
              const py = toScreenY(insidePts[i].y);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
            ctx.restore();
          }
        }

        if (lassoPreviewPts.length >= 2) {
          ctx.save();
          ctx.beginPath();
          lassoPreviewPts.forEach((pt, idx) => {
            const sx = toScreenX(pt.x);
            const sy = toScreenY(pt.y);
            if (idx === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          ctx.closePath();
          ctx.fillStyle = 'rgba(249, 115, 22, 0.16)';
          ctx.fill();
          ctx.strokeStyle = '#f97316';
          ctx.lineWidth = 1.8;
          ctx.setLineDash([6, 4]);
          ctx.stroke();
          ctx.restore();
        }

        // 5c. Interactive Drawing Tool Live Previews (Rect, Ellipse, Arcs, Pen, Pencil)
        if (draftBox) {
          const x0 = Math.min(draftBox.start.x, draftBox.end.x);
          const y0 = Math.min(draftBox.start.y, draftBox.end.y);
          const bw = Math.abs(draftBox.end.x - draftBox.start.x);
          const bh = Math.abs(draftBox.end.y - draftBox.start.y);
          const sx = toScreenX(x0);
          const sy = toScreenY(y0);
          const sw = bw * view.scale;
          const sh = bh * view.scale;
          ctx.save();
          ctx.strokeStyle = accent;
          ctx.fillStyle = 'rgba(249, 115, 22, 0.12)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 3]);
          if (draftBox.shape === 'rect') {
            ctx.fillRect(sx, sy, sw, sh);
            ctx.strokeRect(sx, sy, sw, sh);
          } else {
            ctx.beginPath();
            ctx.ellipse(sx + sw / 2, sy + sh / 2, Math.max(1, sw / 2), Math.max(1, sh / 2), 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.fillStyle = accent;
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.fillText(`${bw.toFixed(1)} × ${bh.toFixed(1)} mm`, sx + 4, sy - 5);
          ctx.restore();
        }

        if (draftPoints.length > 0 && (toolMode === 'pen' || toolMode === 'arc-3pt' || toolMode === 'arc-center')) {
          ctx.save();
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.6;
          if (toolMode === 'pen') {
            ctx.beginPath();
            draftPoints.forEach((pt, idx) => {
              const sx = toScreenX(pt.x);
              const sy = toScreenY(pt.y);
              if (idx === 0) ctx.moveTo(sx, sy);
              else ctx.lineTo(sx, sy);
            });
            if (cursorMm) {
              ctx.lineTo(toScreenX(cursorMm.x), toScreenY(cursorMm.y));
            }
            ctx.stroke();
          } else if (toolMode === 'arc-3pt' && draftPoints.length === 2 && cursorMm) {
            const arcPts = buildThreePointArcPoints(draftPoints[0], draftPoints[1], cursorMm);
            ctx.beginPath();
            arcPts.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(toScreenX(pt.x), toScreenY(pt.y));
              else ctx.lineTo(toScreenX(pt.x), toScreenY(pt.y));
            });
            ctx.stroke();
          } else if (toolMode === 'arc-center' && draftPoints.length === 2 && cursorMm) {
            const arcPts = buildCenterArcPoints(draftPoints[0], draftPoints[1], cursorMm);
            ctx.beginPath();
            arcPts.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(toScreenX(pt.x), toScreenY(pt.y));
              else ctx.lineTo(toScreenX(pt.x), toScreenY(pt.y));
            });
            ctx.stroke();
          } else if (draftPoints.length === 1 && cursorMm) {
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(toScreenX(draftPoints[0].x), toScreenY(draftPoints[0].y));
            ctx.lineTo(toScreenX(cursorMm.x), toScreenY(cursorMm.y));
            ctx.stroke();
            ctx.setLineDash([]);
          }
          // Render anchor vertices
          for (let i = 0; i < draftPoints.length; i++) {
            const sx = toScreenX(draftPoints[i].x);
            const sy = toScreenY(draftPoints[i].y);
            ctx.beginPath();
            ctx.arc(sx, sy, i === 0 ? 5 : 3.5, 0, Math.PI * 2);
            ctx.fillStyle = i === 0 ? '#10b981' : '#ffffff';
            ctx.fill();
            ctx.strokeStyle = accent;
            ctx.stroke();
          }
          ctx.restore();
        }

        if (pencilPreviewPts.length >= 2) {
          ctx.save();
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          pencilPreviewPts.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(toScreenX(pt.x), toScreenY(pt.y));
            else ctx.lineTo(toScreenX(pt.x), toScreenY(pt.y));
          });
          ctx.stroke();
          ctx.restore();
        }

        // 5d. CAD 2D Ruler / Caliper Measurements (visual overlay only — never cut or exported)
        const drawDimensionLine = (
          startPt: Point2D,
          endPt: Point2D,
          metrics: { distanceMm: number; distanceCm: number; dxMm: number; dyMm: number; angleDeg: number },
          isActive: boolean,
          customLabel?: string
        ) => {
          const sx1 = toScreenX(startPt.x);
          const sy1 = toScreenY(startPt.y);
          const sx2 = toScreenX(endPt.x);
          const sy2 = toScreenY(endPt.y);
          const dxPx = sx2 - sx1;
          const dyPx = sy2 - sy1;
          const lenPx = Math.hypot(dxPx, dyPx);

          ctx.save();
          const lineColor = isActive ? '#f59e0b' : '#38bdf8';

          // Subtle ΔX / ΔY projection guides on active measurement
          if (isActive && lenPx > 14 && Math.abs(dxPx) > 6 && Math.abs(dyPx) > 6) {
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(sx1, sy1);
            ctx.lineTo(sx2, sy1);
            ctx.lineTo(sx2, sy2);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = 'rgba(245, 158, 11, 0.9)';
            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.fillText(`ΔX ${metrics.dxMm.toFixed(1)}`, (sx1 + sx2) / 2 - 18, sy1 - 5);
            ctx.fillText(`ΔY ${metrics.dyMm.toFixed(1)}`, sx2 + 6, (sy1 + sy2) / 2 + 3);
          }

          // Main dimension line
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = isActive ? 2 : 1.6;
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
          ctx.stroke();

          // Perpendicular witness ticks at endpoints
          if (lenPx > 2) {
            const nx = -dyPx / lenPx;
            const ny = dxPx / lenPx;
            const tick = 6;
            ctx.beginPath();
            ctx.moveTo(sx1 - nx * tick, sy1 - ny * tick);
            ctx.lineTo(sx1 + nx * tick, sy1 + ny * tick);
            ctx.moveTo(sx2 - nx * tick, sy2 - ny * tick);
            ctx.lineTo(sx2 + nx * tick, sy2 + ny * tick);
            ctx.stroke();
          }

          // Endpoint dots
          for (const [ex, ey] of [
            [sx1, sy1],
            [sx2, sy2],
          ]) {
            ctx.beginPath();
            ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = '#0f172a';
            ctx.fill();
            ctx.strokeStyle = lineColor;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }

          // Centered high-contrast tabular-nums label
          const text =
            customLabel ??
            `${metrics.distanceMm.toFixed(2)} mm${metrics.distanceMm >= 10 ? ` (${metrics.distanceCm.toFixed(2)} cm)` : ''}`;
          ctx.font = '600 10.5px "JetBrains Mono", monospace';
          const tw = ctx.measureText(text).width;
          const padX = 6;
          const boxW = tw + padX * 2;
          const boxH = 18;
          const mx = (sx1 + sx2) / 2;
          const my = (sy1 + sy2) / 2 - 14;
          const bxLabel = Math.max(36, Math.min(w - boxW - 6, mx - boxW / 2));
          const byLabel = Math.max(26, Math.min(h - boxH - 6, my - boxH / 2));

          ctx.fillStyle = theme === 'drafting-light' ? 'rgba(15, 23, 42, 0.92)' : 'rgba(9, 13, 22, 0.92)';
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 1;
          ctx.fillRect(bxLabel, byLabel, boxW, boxH);
          ctx.strokeRect(bxLabel, byLabel, boxW, boxH);

          ctx.fillStyle = isActive ? '#fde68a' : '#e0f2fe';
          ctx.fillText(text, bxLabel + padX, byLabel + 12.5);
          ctx.restore();
        };

        if (showMeasurements && pinnedMeasurements.length > 0) {
          for (const m of pinnedMeasurements) {
            drawDimensionLine(m.start, m.end, m.metrics, false, m.label);
          }
        }

        if (toolMode === 'measure' && measureDraft) {
          const liveM = computeMeasurementMetrics(measureDraft.start, measureDraft.end);
          drawDimensionLine(measureDraft.start, measureDraft.end, liveM, true);
        }

        // Magnetic Snap Reticle when Ruler tool is active
        if (toolMode === 'measure' && hoverSnap) {
          const hsx = toScreenX(hoverSnap.point.x);
          const hsy = toScreenY(hoverSnap.point.y);
          ctx.save();
          const snapColor =
            hoverSnap.kind === 'hole'
              ? '#10b981'
              : hoverSnap.kind === 'vertex'
              ? '#f59e0b'
              : hoverSnap.kind === 'midpoint'
              ? '#38bdf8'
              : '#a78bfa';

          // Highlight edge if hovering a midpoint
          if (hoverSnap.kind === 'midpoint' && hoverSnap.edgeStart && hoverSnap.edgeEnd) {
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(toScreenX(hoverSnap.edgeStart.x), toScreenY(hoverSnap.edgeStart.y));
            ctx.lineTo(toScreenX(hoverSnap.edgeEnd.x), toScreenY(hoverSnap.edgeEnd.y));
            ctx.stroke();
          }

          ctx.strokeStyle = snapColor;
          ctx.lineWidth = 1.6;
          if (hoverSnap.kind === 'hole') {
            ctx.beginPath();
            ctx.arc(hsx, hsy, 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(hsx - 10, hsy);
            ctx.lineTo(hsx + 10, hsy);
            ctx.moveTo(hsx, hsy - 10);
            ctx.lineTo(hsx, hsy + 10);
            ctx.stroke();
          } else if (hoverSnap.kind === 'vertex') {
            ctx.strokeRect(hsx - 5, hsy - 5, 10, 10);
          } else if (hoverSnap.kind === 'midpoint') {
            ctx.beginPath();
            ctx.moveTo(hsx, hsy - 6);
            ctx.lineTo(hsx + 6, hsy + 5);
            ctx.lineTo(hsx - 6, hsy + 5);
            ctx.closePath();
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.moveTo(hsx, hsy - 6);
            ctx.lineTo(hsx + 6, hsy);
            ctx.lineTo(hsx, hsy + 6);
            ctx.lineTo(hsx - 6, hsy);
            ctx.closePath();
            ctx.stroke();
          }

          // Compact snap tag next to crosshair
          const tagText =
            hoverSnap.holeDiameterMm !== undefined
              ? `Furo Ø ${hoverSnap.holeDiameterMm.toFixed(2)} mm`
              : hoverSnap.edgeLengthMm !== undefined
              ? `Aresta ${hoverSnap.edgeLengthMm.toFixed(2)} mm`
              : SNAP_KIND_LABELS[hoverSnap.kind];
          ctx.font = '600 9.5px "JetBrains Mono", monospace';
          const tw = ctx.measureText(tagText).width;
          const tx = Math.min(w - tw - 14, hsx + 11);
          const ty = Math.max(28, hsy - 18);
          ctx.fillStyle = 'rgba(9, 13, 22, 0.9)';
          ctx.fillRect(tx - 4, ty - 11, tw + 8, 15);
          ctx.strokeStyle = snapColor;
          ctx.lineWidth = 1;
          ctx.strokeRect(tx - 4, ty - 11, tw + 8, 15);
          ctx.fillStyle = snapColor;
          ctx.fillText(tagText, tx, ty);
          ctx.restore();
        }

        // 5a. Manual Holding Tabs (always subtle amber ticks; larger badges in tabs-edit mode) & Node-Edit Handles
        for (const panel of panels) {
          if (panel.hidden) continue;
          for (const path of panel.paths) {
            if (path.ignored || !path.closed || path.role !== 'cut') continue;
            const fracs = path.manualTabFractions;
            if (!fracs || fracs.length === 0) continue;
            for (const f of fracs) {
              const sampled = samplePointAtPathFraction(path.points, f);
              const sx = toScreenX(panel.nestedX + sampled.pt.x);
              const sy = toScreenY(panel.nestedY + sampled.pt.y);
              ctx.save();
              ctx.fillStyle = toolMode === 'tabs-edit' ? '#f59e0b' : 'rgba(245, 158, 11, 0.85)';
              ctx.strokeStyle = '#451a03';
              ctx.lineWidth = 1.2;
              const r = toolMode === 'tabs-edit' ? 7 : 3.5;
              ctx.beginPath();
              ctx.arc(sx, sy, r, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              if (toolMode === 'tabs-edit') {
                ctx.fillStyle = '#0f172a';
                ctx.font = 'bold 8px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('T', sx, sy + 0.5);
              }
              ctx.restore();
            }
          }
        }

        if (toolMode === 'node-edit') {
          const targetPanel =
            panels.find((p) => !p.hidden && p.id === selectedPanelId) ??
            panels.find((p) => !p.hidden);
          if (targetPanel) {
            const minEdgeMm = 10 / Math.max(0.35, view.scale);
            for (const path of targetPanel.paths) {
              if (path.ignored || path.source === 'pattern' || path.points.length < 2) continue;
              const pts = path.points;
              // Midpoint '+' dots for node insertion
              for (let i = 0; i < pts.length - 1; i++) {
                const a = pts[i];
                const b = pts[i + 1];
                if (Math.hypot(b.x - a.x, b.y - a.y) >= minEdgeMm) {
                  const mx = toScreenX(targetPanel.nestedX + (a.x + b.x) * 0.5);
                  const my = toScreenY(targetPanel.nestedY + (a.y + b.y) * 0.5);
                  ctx.save();
                  ctx.fillStyle = '#10b981';
                  ctx.strokeStyle = '#064e3b';
                  ctx.lineWidth = 1;
                  ctx.beginPath();
                  ctx.arc(mx, my, 3, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.stroke();
                  ctx.restore();
                }
              }
              // Draggable vertex handles
              const loopEnd = path.closed && pts.length > 2 ? pts.length - 1 : pts.length;
              for (let i = 0; i < loopEnd; i++) {
                const sx = toScreenX(targetPanel.nestedX + pts[i].x);
                const sy = toScreenY(targetPanel.nestedY + pts[i].y);
                const isSel =
                  selectedNode?.panelId === targetPanel.id &&
                  selectedNode?.pathId === path.id &&
                  selectedNode?.pointIdx === i;
                ctx.save();
                ctx.fillStyle = isSel ? '#f59e0b' : '#f8fafc';
                ctx.strokeStyle = isSel ? '#78350f' : '#0284c7';
                ctx.lineWidth = 1.5;
                const s = isSel ? 8 : 6;
                ctx.fillRect(sx - s * 0.5, sy - s * 0.5, s, s);
                ctx.strokeRect(sx - s * 0.5, sy - s * 0.5, s, s);
                ctx.restore();
              }
            }
          }
        }

        // 5b. Real-Time Cutting Trail & Active Line Highlight (shows EXACT line currently being cut!)
        if (
          (machineState.jobRunning || machineState.jobPaused) &&
          gcodeProgram &&
          gcodeProgram.segments.length > 0 &&
          machineState.activeLineIndex >= 0
        ) {
          const activeLineIdx = machineState.activeLineIndex;
          const segs = gcodeProgram.segments;
          let activeSeg = null as (typeof segs)[number] | null;

          // Draw already-cut segments in crisp emerald green
          ctx.save();
          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 2.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          for (let i = 0; i < segs.length; i++) {
            const s = segs[i];
            if (s.lineIndex > activeLineIdx) break;
            if (s.lineIndex === activeLineIdx) {
              activeSeg = s;
              continue;
            }
            if (s.type === 'rapid') continue;
            activeSeg = s;
            ctx.moveTo(toScreenX(s.from.x), toScreenY(sheetConfig.heightMm - s.from.y));
            ctx.lineTo(toScreenX(s.to.x), toScreenY(sheetConfig.heightMm - s.to.y));
          }
          ctx.stroke();

          // Highlight the EXACT active segment currently being cut in glowing cyan + bright core
          if (activeSeg) {
            const ax1 = toScreenX(activeSeg.from.x);
            const ay1 = toScreenY(sheetConfig.heightMm - activeSeg.from.y);
            const ax2 = toScreenX(activeSeg.to.x);
            const ay2 = toScreenY(sheetConfig.heightMm - activeSeg.to.y);

            // Outer glow
            ctx.strokeStyle = activeSeg.type === 'rapid' ? 'rgba(56, 189, 248, 0.55)' : 'rgba(251, 191, 36, 0.45)';
            ctx.lineWidth = 7;
            ctx.setLineDash(activeSeg.type === 'rapid' ? [5, 4] : []);
            ctx.beginPath();
            ctx.moveTo(ax1, ay1);
            ctx.lineTo(ax2, ay2);
            ctx.stroke();

            // Crisp active beam stroke
            ctx.strokeStyle = activeSeg.type === 'rapid' ? '#38bdf8' : '#facc15';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(ax1, ay1);
            ctx.lineTo(ax2, ay2);
            ctx.stroke();
            ctx.setLineDash([]);

            // Endpoint target marker
            ctx.beginPath();
            ctx.arc(ax2, ay2, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = '#fef08a';
            ctx.fill();
            ctx.strokeStyle = '#dc2626';
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
          ctx.restore();
        }

        // 6. Live Laser Head position crosshair if connected (aligned to Home 0,0 at bottom-left of sheet!)
        if (machineState.connected) {
          const hx = toScreenX(machineState.wpos.x);
          const hy = toScreenY(sheetConfig.heightMm - machineState.wpos.y);
          const laserFiring = machineState.jobRunning && (machineState.liveSpindleS > 0 || machineState.status === 'Run');
          ctx.save();
          if (laserFiring) {
            ctx.beginPath();
            ctx.arc(hx, hy, 12, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
            ctx.fill();
          }
          ctx.strokeStyle = laserFiring ? '#ef4444' : '#22d3ee';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(hx, hy, 8, 0, Math.PI * 2);
          ctx.moveTo(hx - 15, hy);
          ctx.lineTo(hx + 15, hy);
          ctx.moveTo(hx, hy - 15);
          ctx.lineTo(hx, hy + 15);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(hx, hy, 2.8, 0, Math.PI * 2);
          ctx.fillStyle = laserFiring ? '#facc15' : '#22d3ee';
          ctx.fill();
          ctx.restore();
        }

        // 7. Top & Left Millimeter Rulers (Machine Coordinates anchored at Home 0,0!)
        const rulerBg = styles.getPropertyValue('--bg-panel').trim() || '#131924';
        const borderHairline = styles.getPropertyValue('--border-hairline').trim() || '#222b3b';
        ctx.fillStyle = rulerBg;
        ctx.fillRect(0, 0, w, 22);
        ctx.fillRect(0, 0, 32, h);
        ctx.strokeStyle = borderHairline;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, 22.5);
        ctx.lineTo(w, 22.5);
        ctx.moveTo(32.5, 0);
        ctx.lineTo(32.5, h);
        ctx.stroke();

        ctx.fillStyle = textMuted;
        ctx.font = '9px "JetBrains Mono", monospace';
        const tickStep = view.scale > 2.2 ? 25 : 50;
        for (let x = 0; x <= gridMaxW; x += tickStep) {
          const sx = toScreenX(x);
          if (sx > 34 && sx < w - 10) ctx.fillText(String(x), sx + 2, 14);
        }
        for (let my = 0; my <= gridMaxH; my += tickStep) {
          const sy = toScreenY(sheetConfig.heightMm - my);
          if (sy > 26 && sy < h - 8) ctx.fillText(String(my), 4, sy + 3);
        }
        ctx.fillText('mm', 8, 14);
      };

      draw();
      const observer = new ResizeObserver(draw);
      observer.observe(container);

      let liveTimer: number | null = null;
      if (cameraOverlay?.enabled && (cameraOverlay.sourceType === 'webcam' || cameraOverlay.sourceType === 'url')) {
        liveTimer = window.setInterval(draw, 110);
      }

      return () => {
        observer.disconnect();
        if (liveTimer !== null) window.clearInterval(liveTimer);
      };
    }, [
      panels,
      activeTexts,
      activeArtworks,
      layers,
      machine,
      sheetConfig,
      activeSheetIndex,
      issues,
      focusedIssueId,
      focusedErrorPanelId,
      cutStopMarker,
      lightweightMode,
      theme,
      view,
      machineState,
      showPanelLabels,
      selectedPanelId,
      selectedIdSet,
      effectiveSelectedIds,
      selectedTextId,
      selectedArtworkId,
      manualResizeTarget,
      toolMode,
      openEndpoints,
      lassoPreviewPts,
      draftBox,
      draftPoints,
      pencilPreviewPts,
      measureDraft,
      pinnedMeasurements,
      showMeasurements,
      hoverSnap,
      cursorMm,
      cameraOverlay,
      cameraVideoElement,
      cameraUrlImageElement,
      snapshotTick,
      gcodeProgram,
      selectedNode,
    ]);

    const screenToMm = (clientX: number, clientY: number): Point2D | null => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return null;
      return {
        x: (clientX - rect.left - view.offsetX) / view.scale,
        y: (clientY - rect.top - view.offsetY) / view.scale,
      };
    };

    const hitTestCorner = (
      mm: Point2D,
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      emphasized = false
    ): HandleCorner | null => {
      const tol = (emphasized ? 11 : 8.5) / Math.max(0.4, view.scale);
      if (Math.hypot(mm.x - rx, mm.y - ry) <= tol) return 'nw';
      if (Math.hypot(mm.x - (rx + rw), mm.y - ry) <= tol) return 'ne';
      if (Math.hypot(mm.x - rx, mm.y - (ry + rh)) <= tol) return 'sw';
      if (Math.hypot(mm.x - (rx + rw), mm.y - (ry + rh)) <= tol) return 'se';
      if (rw * view.scale > 22 && rh * view.scale > 22) {
        if (Math.hypot(mm.x - (rx + rw / 2), mm.y - ry) <= tol) return 'n';
        if (Math.hypot(mm.x - (rx + rw / 2), mm.y - (ry + rh)) <= tol) return 's';
        if (Math.hypot(mm.x - rx, mm.y - (ry + rh / 2)) <= tol) return 'w';
        if (Math.hypot(mm.x - (rx + rw), mm.y - (ry + rh / 2)) <= tol) return 'e';
      }
      return null;
    };

    const cursorForHandle = (handle: HandleCorner): string => {
      if (handle === 'nw' || handle === 'se') return 'nwse-resize';
      if (handle === 'ne' || handle === 'sw') return 'nesw-resize';
      if (handle === 'n' || handle === 's') return 'ns-resize';
      return 'ew-resize';
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const mm = screenToMm(e.clientX, e.clientY);
      e.currentTarget.setPointerCapture(e.pointerId);

      // Middle mouse button or Spacebar-hold always pans cleanly
      if (e.button === 1 || spacePanActive || toolMode === 'pan') {
        dragRef.current = {
          kind: 'pan',
          sx: e.clientX,
          sy: e.clientY,
          ox: view.offsetX,
          oy: view.offsetY,
        };
        return;
      }

      // Manual Holding Tabs Edit Tool (click closed cut contour to toggle bridge)
      if (toolMode === 'tabs-edit' && mm && onUpdatePanelPaths) {
        const tolMm = 12 / Math.max(0.4, view.scale);
        const hit = findNearestEdgeProjection(panels, mm, tolMm, { onlyClosedCuts: true });
        if (hit) {
          const panel = panels.find((p) => p.id === hit.panelId);
          if (panel) {
            onBeginTransform?.();
            const res = toggleManualHoldingTab(panel, hit.pathId, hit.fractionOnPath);
            onUpdatePanelPaths(panel.id, res.panel.paths);
          }
        }
        return;
      }

      // Interactive Node Editor (drag vertex, click edge to insert, double-click smooth, right-click delete)
      if (toolMode === 'node-edit' && mm && onUpdatePanelPaths) {
        const targetPanel =
          panels.find((p) => !p.hidden && p.id === selectedPanelId) ??
          panels.find(
            (p) =>
              !p.hidden &&
              mm.x >= p.nestedX - 8 &&
              mm.x <= p.nestedX + p.widthMm + 8 &&
              mm.y >= p.nestedY - 8 &&
              mm.y <= p.nestedY + p.heightMm + 8
          ) ??
          panels.find((p) => !p.hidden);
        if (targetPanel) {
          const nodeTol = 10 / Math.max(0.4, view.scale);
          const nodeHit = findNearestNode([targetPanel], mm, nodeTol);
          if (nodeHit) {
            if (e.button === 2) {
              onBeginTransform?.();
              const nextPanel = deletePanelNode(targetPanel, nodeHit.pathId, nodeHit.pointIndex);
              onUpdatePanelPaths(targetPanel.id, nextPanel.paths);
              setSelectedNode(null);
              return;
            }
            if (e.detail >= 2) {
              onBeginTransform?.();
              const nextPanel = smoothCornerNode(targetPanel, nodeHit.pathId, nodeHit.pointIndex, 2.5);
              onUpdatePanelPaths(targetPanel.id, nextPanel.paths);
              return;
            }
            onBeginTransform?.();
            setSelectedNode({
              panelId: targetPanel.id,
              pathId: nodeHit.pathId,
              pointIdx: nodeHit.pointIndex,
            });
            dragRef.current = {
              kind: 'drag-node',
              panelId: targetPanel.id,
              pathId: nodeHit.pathId,
              pointIdx: nodeHit.pointIndex,
            };
            return;
          }
          const edgeHit = findNearestEdgeProjection([targetPanel], mm, 8 / Math.max(0.4, view.scale));
          if (edgeHit) {
            onBeginTransform?.();
            const nextPanel = insertPanelNode(
              targetPanel,
              edgeHit.pathId,
              edgeHit.segIndex,
              {
                x: edgeHit.sheetPt.x - targetPanel.nestedX,
                y: edgeHit.sheetPt.y - targetPanel.nestedY,
              }
            );
            onUpdatePanelPaths(targetPanel.id, nextPanel.paths);
            return;
          }
        }
        return;
      }

      // CAD 2D Ruler / Caliper Measurement Tool (click-click, click-drag, or Alt-click edge/hole quick-pin)
      if (toolMode === 'measure' && mm && e.button === 0) {
        const snapRadiusMm = 12 / Math.max(0.35, view.scale);
        const gridStep = view.scale > 2.2 ? 5 : 10;
        const snapped = findBestSnapTarget(mm, snapTargets, snapRadiusMm, measureSnapEnabled, gridStep);
        const pt = snapped ? snapped.point : mm;

        // Alt+Click on an edge midpoint or circular hole pins its exact dimension immediately
        if (e.altKey && snapped && !measureDraft) {
          if (snapped.kind === 'midpoint' && snapped.edgeStart && snapped.edgeEnd) {
            const metrics = computeMeasurementMetrics(snapped.edgeStart, snapped.edgeEnd);
            setPinnedMeasurements((prev) => [
              ...prev,
              {
                id: `m-${Date.now()}`,
                start: snapped.edgeStart!,
                end: snapped.edgeEnd!,
                kind: 'distance',
                metrics,
              },
            ]);
            return;
          }
          if (snapped.kind === 'hole' && snapped.holeDiameterMm) {
            const r = snapped.holeDiameterMm / 2;
            const start = { x: snapped.point.x - r, y: snapped.point.y };
            const end = { x: snapped.point.x + r, y: snapped.point.y };
            const metrics = computeMeasurementMetrics(start, end);
            setPinnedMeasurements((prev) => [
              ...prev,
              {
                id: `m-${Date.now()}`,
                start,
                end,
                kind: 'diameter',
                label: `Ø ${snapped.holeDiameterMm!.toFixed(2)} mm`,
                metrics,
              },
            ]);
            return;
          }
        }

        // Second click completes an active click-click measurement
        if (measureDraft) {
          const finalEnd = e.shiftKey ? applyOrthogonalAngleLock(measureDraft.start, pt) : pt;
          const metrics = computeMeasurementMetrics(measureDraft.start, finalEnd);
          if (metrics.distanceMm >= 0.1) {
            setPinnedMeasurements((prev) => [
              ...prev,
              {
                id: `m-${Date.now()}`,
                start: measureDraft.start,
                end: finalEnd,
                kind: 'distance',
                metrics,
              },
            ]);
          }
          setMeasureDraft(null);
          dragRef.current = { kind: 'none' };
          return;
        }

        // Start a new measurement (works both for click-drag and click-move-click)
        setMeasureDraft({ start: pt, end: pt });
        dragRef.current = { kind: 'measure-drag', startMm: pt, moved: false };
        return;
      }

      // Freehand Lasso Weld selection (left click in lasso mode)
      if (toolMode === 'lasso' && mm && e.button === 0) {
        dragRef.current = { kind: 'lasso', points: [mm] };
        setLassoPreviewPts([mm]);
        return;
      }

      // Vector Drawing Tools (Rect, Ellipse, Arc-3pt, Arc-Center, Pen, Pencil)
      if ((toolMode === 'rect' || toolMode === 'ellipse') && mm && e.button === 0) {
        dragRef.current = { kind: 'draw-box', shape: toolMode, startMm: mm, endMm: mm };
        setDraftBox({ shape: toolMode, start: mm, end: mm });
        return;
      }

      if (toolMode === 'pencil' && mm && e.button === 0) {
        dragRef.current = { kind: 'draw-pencil', points: [mm] };
        setPencilPreviewPts([mm]);
        return;
      }

      if (toolMode === 'pen' && mm && e.button === 0) {
        // Click near first vertex closes polygon
        if (
          draftPoints.length >= 3 &&
          Math.hypot(mm.x - draftPoints[0].x, mm.y - draftPoints[0].y) <= 6 / Math.max(0.4, view.scale)
        ) {
          finishPenPath(true);
          return;
        }
        setDraftPoints((prev) => [...prev, mm]);
        return;
      }

      if ((toolMode === 'arc-3pt' || toolMode === 'arc-center') && mm && e.button === 0) {
        const next = [...draftPoints, mm];
        if (next.length < 3) {
          setDraftPoints(next);
          return;
        }
        const arcPts =
          toolMode === 'arc-3pt'
            ? buildThreePointArcPoints(next[0], next[1], next[2])
            : buildCenterArcPoints(next[0], next[1], next[2]);
        const panel = createDrawnPathPanel(
          arcPts,
          false,
          toolMode === 'arc-3pt' ? 'Arco 3 Pontos' : 'Arco Central',
          activeSheetIndex,
          drawRole
        );
        if (panel) onAddDrawnPanel?.(panel);
        setDraftPoints([]);
        setToolMode('edit');
        return;
      }

      if (toolMode === 'edit' && mm && e.button === 0) {
        const additive = e.shiftKey || e.ctrlKey || e.metaKey;

        // 1. Check resize handle of currently selected Text
        if (selectedTextId) {
          const selTxt = activeTexts.find((t) => t.id === selectedTextId);
          if (selTxt) {
            const isEmph = manualResizeTarget?.kind === 'text' && manualResizeTarget.id === selTxt.id;
            const corner = hitTestCorner(mm, selTxt.x, selTxt.y, selTxt.widthMm, selTxt.heightMm, isEmph);
            if (corner) {
              onBeginTransform?.();
              dragRef.current = {
                kind: 'resize-text',
                id: selTxt.id,
                corner,
                startMm: mm,
                origX: selTxt.x,
                origY: selTxt.y,
                origW: selTxt.widthMm,
                origH: selTxt.heightMm,
              };
              return;
            }
          }
        }

        // 1b. Check resize handle of currently selected Artwork / Image
        if (selectedArtworkId) {
          const selArt = activeArtworks.find((a) => a.id === selectedArtworkId);
          if (selArt) {
            const isEmph = manualResizeTarget?.kind === 'artwork' && manualResizeTarget.id === selArt.id;
            const corner = hitTestCorner(mm, selArt.x, selArt.y, selArt.widthMm, selArt.heightMm, isEmph);
            if (corner) {
              onBeginTransform?.();
              dragRef.current = {
                kind: 'resize-artwork',
                id: selArt.id,
                corner,
                startMm: mm,
                origX: selArt.x,
                origY: selArt.y,
                origW: selArt.widthMm,
                origH: selArt.heightMm,
                aspectRatio: Math.max(0.15, selArt.aspectRatio || selArt.widthMm / Math.max(1, selArt.heightMm)),
              };
              return;
            }
          }
        }

        // 2. Check hit on any Text element (top priority over panels)
        for (let i = activeTexts.length - 1; i >= 0; i--) {
          const txt = activeTexts[i];
          if (
            mm.x >= txt.x - 2 &&
            mm.x <= txt.x + txt.widthMm + 2 &&
            mm.y >= txt.y - 2 &&
            mm.y <= txt.y + txt.heightMm + 2
          ) {
            onSelectText?.(txt.id);
            onSelectArtwork?.(null);
            onSelectPanel?.(null, false);
            if (manualResizeTarget && (manualResizeTarget.kind !== 'text' || manualResizeTarget.id !== txt.id)) {
              setManualResizeTarget(null);
            }
            onBeginTransform?.();
            dragRef.current = {
              kind: 'move-text',
              id: txt.id,
              startMm: mm,
              origX: txt.x,
              origY: txt.y,
            };
            return;
          }
        }

        // 2b. Check hit on any Artwork / Image element (priority over underlying box panels so you can drag freely!)
        for (let i = activeArtworks.length - 1; i >= 0; i--) {
          const art = activeArtworks[i];
          if (
            mm.x >= art.x - 2 &&
            mm.x <= art.x + art.widthMm + 2 &&
            mm.y >= art.y - 2 &&
            mm.y <= art.y + art.heightMm + 2
          ) {
            onSelectArtwork?.(art.id);
            onSelectText?.(null);
            onSelectPanel?.(null, false);
            if (manualResizeTarget && (manualResizeTarget.kind !== 'artwork' || manualResizeTarget.id !== art.id)) {
              setManualResizeTarget(null);
            }
            onBeginTransform?.();
            dragRef.current = {
              kind: 'move-artwork',
              id: art.id,
              startMm: mm,
              origX: art.x,
              origY: art.y,
            };
            return;
          }
        }

        // 3. Check resize handle of single selected unlocked panel
        if (effectiveSelectedIds.length === 1) {
          const selPanel = panels.find((p) => p.id === effectiveSelectedIds[0] && !p.hidden && !p.locked);
          if (selPanel) {
            const isEmph = manualResizeTarget?.kind === 'panel' && manualResizeTarget.id === selPanel.id;
            const corner = hitTestCorner(
              mm,
              selPanel.nestedX,
              selPanel.nestedY,
              selPanel.widthMm,
              selPanel.heightMm,
              isEmph
            );
            if (corner) {
              onBeginTransform?.();
              dragRef.current = {
                kind: 'resize-panel',
                id: selPanel.id,
                corner,
                startMm: mm,
                origX: selPanel.nestedX,
                origY: selPanel.nestedY,
                origW: selPanel.widthMm,
                origH: selPanel.heightMm,
              };
              return;
            }
          }
        }

        // 4. Check hit on any visible Panel -> select (or Shift+add) & drag
        for (let i = panels.length - 1; i >= 0; i--) {
          const p = panels[i];
          if (p.hidden) continue;
          if (
            mm.x >= p.nestedX &&
            mm.x <= p.nestedX + p.widthMm &&
            mm.y >= p.nestedY &&
            mm.y <= p.nestedY + p.heightMm
          ) {
            onSelectText?.(null);
            onSelectArtwork?.(null);
            if (manualResizeTarget && (manualResizeTarget.kind !== 'panel' || manualResizeTarget.id !== p.id)) {
              setManualResizeTarget(null);
            }
            // If clicking an already multi-selected panel without Shift, keep the whole selection to drag together
            const clickingExistingMulti = !additive && selectedIdSet.has(p.id) && effectiveSelectedIds.length > 1;
            if (!clickingExistingMulti) {
              onSelectPanel?.(p.id, additive);
            }
            if (p.locked) return;

            // Gather all movable panels (multi-selection or same groupId)
            const moveIds = new Set<string>();
            if (clickingExistingMulti) {
              effectiveSelectedIds.forEach((id) => moveIds.add(id));
            } else if (!additive && p.groupId) {
              panels.forEach((other) => {
                if (other.groupId === p.groupId && !other.locked && !other.hidden) moveIds.add(other.id);
              });
            } else {
              moveIds.add(p.id);
            }

            if (moveIds.size > 1 && onMovePanelsMulti) {
              onBeginTransform?.();
              const origins = panels
                .filter((item) => moveIds.has(item.id) && !item.locked)
                .map((item) => ({ id: item.id, origX: item.nestedX, origY: item.nestedY }));
              dragRef.current = {
                kind: 'move-panels-multi',
                startMm: mm,
                origins,
              };
            } else {
              onBeginTransform?.();
              dragRef.current = {
                kind: 'move-panel',
                id: p.id,
                startMm: mm,
                origX: p.nestedX,
                origY: p.nestedY,
              };
            }
            return;
          }
        }

        // Clicked empty canvas -> clear selection & exit manual resize mode & pan
        if (!additive) {
          onSelectPanel?.(null, false);
          onSelectText?.(null);
          onSelectArtwork?.(null);
          setManualResizeTarget(null);
        }
      }

      dragRef.current = {
        kind: 'pan',
        sx: e.clientX,
        sy: e.clientY,
        ox: view.offsetX,
        oy: view.offsetY,
      };
    };

    const handlePointerMove = (e: React.PointerEvent) => {
      const mm = screenToMm(e.clientX, e.clientY);
      if (mm) setCursorMm(mm);

      // Update magnetic snap preview and live click-move measurement line when in Ruler mode
      if (toolMode === 'measure' && mm) {
        const snapRadiusMm = 12 / Math.max(0.35, view.scale);
        const gridStep = view.scale > 2.2 ? 5 : 10;
        const snapped = findBestSnapTarget(mm, snapTargets, snapRadiusMm, measureSnapEnabled, gridStep);
        setHoverSnap(snapped);
        const targetPt = snapped ? snapped.point : mm;

        if (dragRef.current.kind === 'measure-drag') {
          const start = dragRef.current.startMm;
          const endPt = e.shiftKey ? applyOrthogonalAngleLock(start, targetPt) : targetPt;
          if (Math.hypot(endPt.x - start.x, endPt.y - start.y) > 1.2) {
            dragRef.current.moved = true;
          }
          setMeasureDraft({ start, end: endPt });
          return;
        }
        if (measureDraft) {
          const endPt = e.shiftKey ? applyOrthogonalAngleLock(measureDraft.start, targetPt) : targetPt;
          setMeasureDraft({ start: measureDraft.start, end: endPt });
        }
      }

      const act = dragRef.current;
      if (act.kind === 'none') {
        if (toolMode === 'edit' && mm && !spacePanActive) {
          let nextCursor = 'default';
          if (selectedTextId) {
            const selTxt = activeTexts.find((t) => t.id === selectedTextId);
            if (selTxt) {
              const h = hitTestCorner(
                mm,
                selTxt.x,
                selTxt.y,
                selTxt.widthMm,
                selTxt.heightMm,
                manualResizeTarget?.kind === 'text' && manualResizeTarget.id === selTxt.id
              );
              if (h) nextCursor = cursorForHandle(h);
            }
          }
          if (nextCursor === 'default' && selectedArtworkId) {
            const selArt = activeArtworks.find((a) => a.id === selectedArtworkId);
            if (selArt) {
              const h = hitTestCorner(
                mm,
                selArt.x,
                selArt.y,
                selArt.widthMm,
                selArt.heightMm,
                manualResizeTarget?.kind === 'artwork' && manualResizeTarget.id === selArt.id
              );
              if (h) nextCursor = cursorForHandle(h);
            }
          }
          if (nextCursor === 'default' && effectiveSelectedIds.length === 1) {
            const selPanel = panels.find((p) => p.id === effectiveSelectedIds[0] && !p.hidden && !p.locked);
            if (selPanel) {
              const h = hitTestCorner(
                mm,
                selPanel.nestedX,
                selPanel.nestedY,
                selPanel.widthMm,
                selPanel.heightMm,
                manualResizeTarget?.kind === 'panel' && manualResizeTarget.id === selPanel.id
              );
              if (h) nextCursor = cursorForHandle(h);
            }
          }
          if (nextCursor === 'default') {
            const overText = activeTexts.some(
              (t) => mm.x >= t.x - 2 && mm.x <= t.x + t.widthMm + 2 && mm.y >= t.y - 2 && mm.y <= t.y + t.heightMm + 2
            );
            const overArt = activeArtworks.some(
              (a) => mm.x >= a.x - 2 && mm.x <= a.x + a.widthMm + 2 && mm.y >= a.y - 2 && mm.y <= a.y + a.heightMm + 2
            );
            const overPanel = panels.some(
              (p) => !p.hidden && !p.locked && mm.x >= p.nestedX && mm.x <= p.nestedX + p.widthMm && mm.y >= p.nestedY && mm.y <= p.nestedY + p.heightMm
            );
            if (overText || overArt || overPanel) nextCursor = 'move';
          }
          if (nextCursor !== hoverCursor) setHoverCursor(nextCursor);
        }
        return;
      }

      if (act.kind === 'pan') {
        setView((prev) => ({
          ...prev,
          offsetX: act.ox + (e.clientX - act.sx),
          offsetY: act.oy + (e.clientY - act.sy),
        }));
        return;
      }

      if (!mm) return;

      if (act.kind === 'drag-node') {
        if (onUpdatePanelPaths) {
          const panel = panels.find((p) => p.id === act.panelId);
          if (panel) {
            const nextPanel = movePanelNode(panel, act.pathId, act.pointIdx, {
              x: mm.x - panel.nestedX,
              y: mm.y - panel.nestedY,
            });
            onUpdatePanelPaths(panel.id, nextPanel.paths);
          }
        }
        return;
      }

      if (act.kind === 'draw-box') {
        let endPt = mm;
        if (e.shiftKey) {
          const dx = mm.x - act.startMm.x;
          const dy = mm.y - act.startMm.y;
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          endPt = {
            x: act.startMm.x + Math.sign(dx || 1) * side,
            y: act.startMm.y + Math.sign(dy || 1) * side,
          };
        }
        act.endMm = endPt;
        setDraftBox({ shape: act.shape, start: act.startMm, end: endPt });
        return;
      }

      if (act.kind === 'draw-pencil') {
        const last = act.points[act.points.length - 1];
        if (!last || Math.hypot(mm.x - last.x, mm.y - last.y) >= Math.max(0.4, 2 / view.scale)) {
          const nextPts = [...act.points, mm];
          act.points = nextPts;
          setPencilPreviewPts(nextPts);
        }
        return;
      }

      if (act.kind === 'lasso') {
        const last = act.points[act.points.length - 1];
        if (!last || Math.hypot(mm.x - last.x, mm.y - last.y) >= Math.max(0.5, 2.5 / view.scale)) {
          const nextPts = [...act.points, mm];
          act.points = nextPts;
          setLassoPreviewPts(nextPts);
        }
        return;
      }

      const dx = mm.x - act.startMm.x;
      const dy = mm.y - act.startMm.y;

      const computeResizedBox = (
        origX: number,
        origY: number,
        origW: number,
        origH: number,
        corner: HandleCorner,
        minW: number,
        minH: number,
        keepAspect: boolean
      ) => {
        let nx = origX;
        let ny = origY;
        let nw = origW;
        let nh = origH;
        const isCorner = corner.length === 2;
        const aspect = Math.max(0.15, origW / Math.max(0.5, origH));

        if (corner.includes('e')) nw = Math.max(minW, origW + dx);
        if (corner.includes('s')) nh = Math.max(minH, origH + dy);
        if (corner.includes('w')) {
          nw = Math.max(minW, origW - dx);
          nx = origX + (origW - nw);
        }
        if (corner.includes('n')) {
          nh = Math.max(minH, origH - dy);
          ny = origY + (origH - nh);
        }

        if (keepAspect && isCorner) {
          const scaleW = nw / Math.max(1, origW);
          const scaleH = nh / Math.max(1, origH);
          const dominantScale = Math.abs(scaleW - 1) >= Math.abs(scaleH - 1) ? scaleW : scaleH;
          nw = Math.max(minW, origW * dominantScale);
          nh = Math.max(minH, nw / aspect);
          if (corner.includes('w')) nx = origX + (origW - nw);
          if (corner.includes('n')) ny = origY + (origH - nh);
        }

        return {
          x: Number(nx.toFixed(1)),
          y: Number(ny.toFixed(1)),
          w: Number(nw.toFixed(1)),
          h: Number(nh.toFixed(1)),
        };
      };

      if (act.kind === 'move-text' && onUpdateText) {
        onUpdateText(act.id, {
          x: Number((act.origX + dx).toFixed(1)),
          y: Number((act.origY + dy).toFixed(1)),
          attachedPanelId: undefined,
        });
      } else if (act.kind === 'resize-text' && onUpdateText) {
        const keepRatio = e.shiftKey ? !resizeLockAspect : false;
        const box = computeResizedBox(act.origX, act.origY, act.origW, act.origH, act.corner, 8, 4, keepRatio);
        onUpdateText(act.id, {
          x: box.x,
          y: box.y,
          widthMm: box.w,
          heightMm: box.h,
        });
      } else if (act.kind === 'move-artwork' && onUpdateArtwork) {
        onUpdateArtwork(act.id, {
          x: Number((act.origX + dx).toFixed(1)),
          y: Number((act.origY + dy).toFixed(1)),
          attachedPanelId: undefined,
        });
      } else if (act.kind === 'resize-artwork' && onUpdateArtwork) {
        // Keep aspect ratio on corner drags by default (toggleable or Shift to temporarily invert)
        const lockNow = e.shiftKey ? !resizeLockAspect : resizeLockAspect;
        const box = computeResizedBox(act.origX, act.origY, act.origW, act.origH, act.corner, 8, 8, lockNow);
        onUpdateArtwork(act.id, {
          x: box.x,
          y: box.y,
          widthMm: box.w,
          heightMm: box.h,
        });
      } else if (act.kind === 'move-panels-multi' && onMovePanelsMulti) {
        onMovePanelsMulti(
          act.origins.map((o) => ({
            id: o.id,
            nextX: Number((o.origX + dx).toFixed(1)),
            nextY: Number((o.origY + dy).toFixed(1)),
          }))
        );
      } else if (act.kind === 'move-panel' && onMovePanel) {
        onMovePanel(act.id, Number((act.origX + dx).toFixed(1)), Number((act.origY + dy).toFixed(1)));
      } else if (act.kind === 'resize-panel' && onResizePanel) {
        const lockNow = e.shiftKey ? !resizeLockAspect : manualResizeTarget?.kind === 'panel' ? resizeLockAspect : false;
        const box = computeResizedBox(act.origX, act.origY, act.origW, act.origH, act.corner, 10, 10, lockNow);
        onResizePanel(act.id, box.x, box.y, box.w, box.h);
      }
    };

    const handlePointerUp = () => {
      const act = dragRef.current;
      dragRef.current = { kind: 'none' };
      if (act.kind === 'measure-drag') {
        // If user dragged > 1.2mm, commit immediately; otherwise keep measureDraft active for 2nd click!
        if (act.moved && measureDraft) {
          const metrics = computeMeasurementMetrics(measureDraft.start, measureDraft.end);
          if (metrics.distanceMm >= 0.1) {
            setPinnedMeasurements((prev) => [
              ...prev,
              {
                id: `m-${Date.now()}`,
                start: measureDraft.start,
                end: measureDraft.end,
                kind: 'distance',
                metrics,
              },
            ]);
          }
          setMeasureDraft(null);
        }
        return;
      }
      if (act.kind === 'lasso') {
        const poly = act.points;
        setLassoPreviewPts([]);
        if (poly.length >= 1 && onLassoWeld) {
          onLassoWeld(poly);
        }
      } else if (act.kind === 'draw-box') {
        setDraftBox(null);
        const x0 = Math.min(act.startMm.x, act.endMm.x);
        const y0 = Math.min(act.startMm.y, act.endMm.y);
        const bw = Math.abs(act.endMm.x - act.startMm.x);
        const bh = Math.abs(act.endMm.y - act.startMm.y);
        if (bw >= 2 && bh >= 2) {
          const panel =
            act.shape === 'rect'
              ? createRectanglePanel(x0, y0, bw, bh, activeSheetIndex, drawRole)
              : createEllipsePanel(x0, y0, bw, bh, activeSheetIndex, drawRole);
          onAddDrawnPanel?.(panel);
          setToolMode('edit');
        }
      } else if (act.kind === 'draw-pencil') {
        const pts = act.points;
        setPencilPreviewPts([]);
        if (pts.length >= 3) {
          const closed = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 5;
          const panel = createDrawnPathPanel(
            pts,
            closed,
            'Traço Lápis',
            activeSheetIndex,
            drawRole,
            0.35
          );
          if (panel) onAddDrawnPanel?.(panel);
          setToolMode('edit');
        }
      }
    };

    return (
      <div className="w-full h-full flex flex-col overflow-hidden">
        {/* Multi-Sheet Switcher & Manual Edit Toolbar */}
        <div className="h-9 shrink-0 px-2.5 border-b border-hairline surface-panel flex items-center justify-between gap-2 text-[11px] overflow-x-auto">
          <div className="flex items-center gap-1 shrink-0">
            {Array.from({ length: sheetCount }).map((_, idx) => {
              const count = allPanelsCountBySheet[idx] ?? 0;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectSheet(idx)}
                  className={`px-2 py-1 rounded font-medium transition-colors whitespace-nowrap ${
                    activeSheetIndex === idx
                      ? 'btn-accent'
                      : 'border border-hairline text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  Chapa {idx + 1} ({count})
                </button>
              );
            })}
            <button
              type="button"
              onClick={onAddSheet}
              className="p-1 rounded border border-hairline text-muted hover:text-[var(--text-primary)]"
              title="Criar nova chapa de corte"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRepackSheets}
              className="px-2 py-1 rounded border border-hairline text-muted hover:text-[var(--text-primary)] flex items-center gap-1 whitespace-nowrap"
              title="Reorganizar peças automaticamente em chapas"
            >
              <LayoutGrid className="w-3 h-3" />
              Auto-Chapas
            </button>
            {clipboardCount > 0 && onPasteClipboard && (
              <button
                type="button"
                onClick={onPasteClipboard}
                className="px-2 py-1 rounded border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-semibold flex items-center gap-1 whitespace-nowrap"
                title={`Colar ${clipboardCount} item(ns) (${clipboardMode === 'cut' ? 'recortados' : 'copiados'}) na Chapa ${activeSheetIndex + 1} (Ctrl+V)`}
              >
                <ClipboardPaste className="w-3 h-3" />
                Colar aqui ({clipboardCount})
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="font-mono text-[10px] text-subtle hidden sm:inline">
              {sheetConfig.widthMm}×{sheetConfig.heightMm}mm
            </span>
            <div className="flex items-center p-0.5 rounded border border-hairline surface-elevated">
              <button
                type="button"
                onClick={() => setToolMode('edit')}
                className={`px-1.5 py-0.5 rounded flex items-center gap-1 ${
                  toolMode === 'edit' ? 'btn-accent' : 'text-muted'
                }`}
                title="Selecionar, mover e redimensionar peças/textos (V)"
              >
                <MousePointer2 className="w-3 h-3" />
                Editar
              </button>
              <button
                type="button"
                onClick={() => setToolMode(toolMode === 'measure' ? 'edit' : 'measure')}
                className={`px-1.5 py-0.5 rounded flex items-center gap-1 whitespace-nowrap ${
                  toolMode === 'measure' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
                }`}
                title="Ferramenta Régua / Paquímetro CAD 2D — medir distâncias, furos e encaixes (M)"
              >
                <Ruler className="w-3 h-3" />
                Régua
                {pinnedMeasurements.length > 0 && (
                  <span className="ml-0.5 px-1 rounded bg-sky-500/20 text-sky-300 text-[10px] font-mono tabular-nums">
                    {pinnedMeasurements.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setToolMode('lasso')}
                className={`px-1.5 py-0.5 rounded flex items-center gap-1 whitespace-nowrap ${
                  toolMode === 'lasso'
                    ? 'btn-accent'
                    : openEndpoints.length > 0
                    ? 'text-amber-400 hover:text-amber-300'
                    : 'text-muted hover:text-[var(--text-primary)]'
                }`}
                title="Ferramenta Laço: contorne vetores de corte abertos para unir automaticamente"
              >
                <Lasso className="w-3 h-3" />
                Laço Unir
                {openEndpoints.length > 0 && (
                  <span className="ml-0.5 px-1 rounded bg-amber-500/20 text-[10px] font-mono">
                    {Math.ceil(openEndpoints.length / 2)}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setToolMode('pan')}
                className={`px-1.5 py-0.5 rounded flex items-center gap-1 ${
                  toolMode === 'pan' ? 'btn-accent' : 'text-muted'
                }`}
                title="Apenas mover a câmera do canvas (H)"
              >
                <Hand className="w-3 h-3" />
                Pan
              </button>
            </div>
            {onUndo && (
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                className="px-1.5 py-1 rounded border border-hairline text-muted hover:text-[var(--text-primary)] disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1 whitespace-nowrap"
                title="Desfazer (Ctrl+Z)"
              >
                <Undo2 className="w-3 h-3" />
                Desfazer
              </button>
            )}
            {onRedo && (
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                className="px-1.5 py-1 rounded border border-hairline text-muted hover:text-[var(--text-primary)] disabled:opacity-35 disabled:cursor-not-allowed flex items-center gap-1 whitespace-nowrap"
                title="Refazer (Ctrl+Y)"
              >
                <Redo2 className="w-3 h-3" />
                Refazer
              </button>
            )}
          </div>
        </div>

        {/* Interactive Canvas Area — pointer events bound directly on <canvas> so overlay buttons always work */}
        <div
          ref={containerRef}
          className="relative flex-1 min-h-0 overflow-hidden select-none"
        >
          <canvas
            ref={canvasRef}
            style={{
              cursor:
                toolMode === 'pan' || spacePanActive
                  ? 'grab'
                  : toolMode !== 'edit'
                  ? 'crosshair'
                  : hoverCursor,
            }}
            className="w-full h-full block"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onDoubleClick={(e) => {
              if (toolMode === 'pen' && draftPoints.length >= 2) {
                finishPenPath(false);
                return;
              }
              const mm = screenToMm(e.clientX, e.clientY);
              if (!mm) return;
              // Double-click any Text, Artwork/Image, or Panel inside 2D -> Enter Manual Resize Mode!
              for (let i = activeTexts.length - 1; i >= 0; i--) {
                const txt = activeTexts[i];
                if (
                  mm.x >= txt.x - 3 &&
                  mm.x <= txt.x + txt.widthMm + 3 &&
                  mm.y >= txt.y - 3 &&
                  mm.y <= txt.y + txt.heightMm + 3
                ) {
                  setToolMode('edit');
                  onSelectText?.(txt.id);
                  onSelectArtwork?.(null);
                  onSelectPanel?.(null, false);
                  setManualResizeTarget({ kind: 'text', id: txt.id });
                  return;
                }
              }
              for (let i = activeArtworks.length - 1; i >= 0; i--) {
                const art = activeArtworks[i];
                if (
                  mm.x >= art.x - 3 &&
                  mm.x <= art.x + art.widthMm + 3 &&
                  mm.y >= art.y - 3 &&
                  mm.y <= art.y + art.heightMm + 3
                ) {
                  setToolMode('edit');
                  onSelectArtwork?.(art.id);
                  onSelectText?.(null);
                  onSelectPanel?.(null, false);
                  setManualResizeTarget({ kind: 'artwork', id: art.id });
                  return;
                }
              }
              for (let i = panels.length - 1; i >= 0; i--) {
                const p = panels[i];
                if (p.hidden || p.locked) continue;
                if (
                  mm.x >= p.nestedX &&
                  mm.x <= p.nestedX + p.widthMm &&
                  mm.y >= p.nestedY &&
                  mm.y <= p.nestedY + p.heightMm
                ) {
                  setToolMode('edit');
                  onSelectPanel?.(p.id, false);
                  onSelectText?.(null);
                  onSelectArtwork?.(null);
                  setManualResizeTarget({ kind: 'panel', id: p.id });
                  return;
                }
              }
            }}
            onPointerLeave={() => {
              if (dragRef.current.kind !== 'lasso' && dragRef.current.kind !== 'draw-pencil') {
                dragRef.current = { kind: 'none' };
              }
              setCursorMm(null);
              setHoverCursor('default');
            }}
          />

          {/* Floating Quick Manual Resize Bar (activated by double-clicking any drawing/image/text in 2D) */}
          {manualResizeTarget &&
            (() => {
              const targetArt =
                manualResizeTarget.kind === 'artwork'
                  ? activeArtworks.find((a) => a.id === manualResizeTarget.id)
                  : undefined;
              const targetTxt =
                manualResizeTarget.kind === 'text'
                  ? activeTexts.find((t) => t.id === manualResizeTarget.id)
                  : undefined;
              const targetPanel =
                manualResizeTarget.kind === 'panel'
                  ? panels.find((p) => p.id === manualResizeTarget.id && !p.hidden && !p.locked)
                  : undefined;

              const label = targetArt
                ? targetArt.name
                : targetTxt
                ? targetTxt.text || 'Texto'
                : targetPanel
                ? targetPanel.label
                : null;
              if (!label) return null;

              const curW = targetArt
                ? targetArt.widthMm
                : targetTxt
                ? targetTxt.widthMm
                : targetPanel!.widthMm;
              const curH = targetArt
                ? targetArt.heightMm
                : targetTxt
                ? targetTxt.heightMm
                : targetPanel!.heightMm;
              const curX = targetArt
                ? targetArt.x
                : targetTxt
                ? targetTxt.x
                : targetPanel!.nestedX;
              const curY = targetArt
                ? targetArt.y
                : targetTxt
                ? targetTxt.y
                : targetPanel!.nestedY;
              const aspect = Math.max(0.15, curW / Math.max(0.5, curH));

              const applySize = (nextW: number, nextH: number) => {
                const wClamped = Number(Math.max(5, Math.min(1200, nextW)).toFixed(1));
                const hClamped = Number(Math.max(4, Math.min(1200, nextH)).toFixed(1));
                const cx = curX + curW / 2;
                const cy = curY + curH / 2;
                const nx = Number((cx - wClamped / 2).toFixed(1));
                const ny = Number((cy - hClamped / 2).toFixed(1));
                onBeginTransform?.();
                if (targetArt && onUpdateArtwork) {
                  onUpdateArtwork(targetArt.id, { x: nx, y: ny, widthMm: wClamped, heightMm: hClamped });
                } else if (targetTxt && onUpdateText) {
                  onUpdateText(targetTxt.id, { x: nx, y: ny, widthMm: wClamped, heightMm: hClamped });
                } else if (targetPanel && onResizePanel) {
                  onResizePanel(targetPanel.id, nx, ny, wClamped, hClamped);
                }
              };

              return (
                <div className="absolute top-8 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-lg border border-purple-400/70 surface-panel shadow-2xl text-[11px]">
                  <span className="flex items-center gap-1.5 font-semibold text-purple-300 max-w-[140px] truncate">
                    <Move className="w-3.5 h-3.5 shrink-0" />
                    {label}
                  </span>

                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-subtle">L:</span>
                    <input
                      type="number"
                      min={5}
                      max={1200}
                      step={1}
                      value={Number(curW.toFixed(1))}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val) || val < 5) return;
                        applySize(val, resizeLockAspect ? val / aspect : curH);
                      }}
                      className="w-16 px-1.5 py-0.5 rounded border border-hairline surface-elevated font-mono tabular-nums text-[11px]"
                    />
                    <span className="text-[10px] text-subtle">× A:</span>
                    <input
                      type="number"
                      min={4}
                      max={1200}
                      step={1}
                      value={Number(curH.toFixed(1))}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val) || val < 4) return;
                        applySize(resizeLockAspect ? val * aspect : curW, val);
                      }}
                      className="w-16 px-1.5 py-0.5 rounded border border-hairline surface-elevated font-mono tabular-nums text-[11px]"
                    />
                    <span className="text-[10px] text-subtle">mm</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setResizeLockAspect((v) => !v)}
                    title={resizeLockAspect ? 'Proporção travada (clique para liberar)' : 'Proporção livre (clique para travar)'}
                    className={`p-1 rounded border transition-colors ${
                      resizeLockAspect
                        ? 'border-purple-400/60 bg-purple-500/20 text-purple-200'
                        : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {resizeLockAspect ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => applySize(curW * 0.9, curH * 0.9)}
                      className="px-1.5 py-0.5 rounded border border-hairline surface-elevated hover:border-[var(--accent)] font-mono text-[10px]"
                    >
                      -10%
                    </button>
                    <button
                      type="button"
                      onClick={() => applySize(curW * 1.1, curH * 1.1)}
                      className="px-1.5 py-0.5 rounded border border-hairline surface-elevated hover:border-[var(--accent)] font-mono text-[10px]"
                    >
                      +10%
                    </button>
                  </div>

                  <span className="hidden md:inline text-[10px] text-subtle">
                    Arraste as alças ou o desenho
                  </span>

                  <button
                    type="button"
                    onClick={() => setManualResizeTarget(null)}
                    className="px-2 py-0.5 rounded bg-[var(--accent)] text-white font-medium text-[10px]"
                  >
                    Concluir
                  </button>
                </div>
              );
            })()}

          {toolMode === 'lasso' && (
            <div className="absolute bottom-3 left-10 z-20 flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--accent)] surface-panel text-[11px] shadow-lg">
              <Lasso className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>
                <strong>Modo Laço:</strong> contorne as pontas abertas (pontos laranja) para unir vetores automaticamente.
              </span>
              <button
                type="button"
                onClick={() => setToolMode('edit')}
                className="ml-1 px-2 py-0.5 rounded border border-hairline text-muted hover:text-[var(--text-primary)]"
              >
                Sair (ESC)
              </button>
            </div>
          )}

          {toolMode === 'measure' && (
            <div className="absolute bottom-3 left-10 z-20 max-w-[calc(100%-260px)] flex flex-col gap-1.5 px-3 py-2 rounded-lg border border-sky-500/60 surface-panel text-[11px] shadow-xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-sky-300">
                  <Ruler className="w-3.5 h-3.5 shrink-0" />
                  Régua CAD
                </span>

                {liveMeasureMetrics ? (
                  <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] px-2 py-0.5 rounded surface-elevated border border-hairline">
                    <span className="text-amber-300 font-semibold">
                      {liveMeasureMetrics.distanceMm.toFixed(2)} mm
                    </span>
                    <span className="text-muted">({liveMeasureMetrics.distanceCm.toFixed(2)} cm)</span>
                    <span className="text-subtle">·</span>
                    <span className="text-muted">ΔX {liveMeasureMetrics.dxMm.toFixed(2)}</span>
                    <span className="text-muted">ΔY {liveMeasureMetrics.dyMm.toFixed(2)}</span>
                    <span className="text-subtle">·</span>
                    <span className="text-sky-300">{liveMeasureMetrics.angleDeg.toFixed(1)}°</span>
                  </div>
                ) : (
                  <span className="text-muted">
                    Clique em 2 pontos ou arraste para medir · <kbd className="font-mono text-[10px]">Shift</kbd> trava 0°/45°/90° · <kbd className="font-mono text-[10px]">Alt+Clique</kbd> fixa aresta/furo
                  </span>
                )}

                <div className="flex items-center gap-1 ml-auto">
                  <button
                    type="button"
                    onClick={() => setMeasureSnapEnabled((v) => !v)}
                    className={`px-2 py-0.5 rounded border flex items-center gap-1 text-[10px] font-medium transition-colors ${
                      measureSnapEnabled
                        ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                        : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                    }`}
                    title="Snap magnético em vértices, centros de furos, meios de aresta e grade"
                  >
                    <Magnet className="w-3 h-3" />
                    Snap {measureSnapEnabled ? 'ON' : 'OFF'}
                  </button>
                  {pinnedMeasurements.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPinnedMeasurements([])}
                      className="px-2 py-0.5 rounded border border-hairline text-muted hover:text-red-300 hover:border-red-500/40 flex items-center gap-1 text-[10px]"
                      title="Remover todas as cotas fixadas"
                    >
                      <Trash2 className="w-3 h-3" />
                      Limpar ({pinnedMeasurements.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setToolMode('edit')}
                    className="px-2 py-0.5 rounded border border-hairline text-muted hover:text-[var(--text-primary)] text-[10px]"
                  >
                    Sair (ESC)
                  </button>
                </div>
              </div>

              {pinnedMeasurements.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-hairline">
                  <span className="text-[10px] text-subtle">Cotas fixadas:</span>
                  {pinnedMeasurements.slice(-5).map((m, idx) => (
                    <span
                      key={m.id}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-hairline surface-elevated font-mono tabular-nums text-[10px] text-sky-200"
                    >
                      #{pinnedMeasurements.length > 5 ? pinnedMeasurements.length - 5 + idx + 1 : idx + 1}{' '}
                      {m.label ?? `${m.metrics.distanceMm.toFixed(2)} mm`}
                      <button
                        type="button"
                        onClick={() =>
                          setPinnedMeasurements((prev) => prev.filter((item) => item.id !== m.id))
                        }
                        className="text-muted hover:text-red-400"
                        title="Remover cota"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {toolMode !== 'measure' && pinnedMeasurements.length > 0 && (
            <div className="absolute bottom-3 left-10 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-sky-500/40 surface-panel text-[11px] shadow-md">
              <Ruler className="w-3.5 h-3.5 text-sky-400" />
              <span className="font-mono tabular-nums text-sky-200">
                {pinnedMeasurements.length} {pinnedMeasurements.length === 1 ? 'cota' : 'cotas'}
              </span>
              <button
                type="button"
                onClick={() => setShowMeasurements((v) => !v)}
                className="p-0.5 rounded text-muted hover:text-[var(--text-primary)]"
                title={showMeasurements ? 'Ocultar cotas' : 'Mostrar cotas'}
              >
                {showMeasurements ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setPinnedMeasurements([])}
                className="p-0.5 rounded text-muted hover:text-red-400"
                title="Limpar todas as cotas"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {(toolMode === 'rect' ||
            toolMode === 'ellipse' ||
            toolMode === 'arc-3pt' ||
            toolMode === 'arc-center' ||
            toolMode === 'pen' ||
            toolMode === 'pencil') && (
            <div className="absolute bottom-3 left-10 z-20 flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--accent)] surface-panel text-[11px] shadow-lg">
              <span>
                {toolMode === 'rect' && 'Retângulo: clique e arraste na chapa (Shift = quadrado).'}
                {toolMode === 'ellipse' && 'Elipse: clique e arraste na chapa (Shift = círculo).'}
                {toolMode === 'arc-3pt' &&
                  `Arco 3 Pontos (${draftPoints.length}/3): clique ponto inicial, intermediário e final.`}
                {toolMode === 'arc-center' &&
                  `Arco Central (${draftPoints.length}/3): clique centro, ponto inicial e ângulo final.`}
                {toolMode === 'pen' &&
                  `Caneta (${draftPoints.length} nós): clique para adicionar nós, clique no nó verde para fechar ou Enter/duplo-clique para finalizar.`}
                {toolMode === 'pencil' && 'Lápis: clique e arraste livremente na chapa para desenhar.'}
              </span>
              {toolMode === 'pen' && draftPoints.length >= 2 && (
                <button
                  type="button"
                  onClick={() => finishPenPath(false)}
                  className="px-2 py-0.5 rounded bg-[var(--accent)] text-slate-950 font-semibold"
                >
                  Finalizar
                </button>
              )}
              <button
                type="button"
                onClick={() => setToolMode('edit')}
                className="px-2 py-0.5 rounded border border-hairline text-muted hover:text-[var(--text-primary)]"
              >
                Sair (ESC)
              </button>
            </div>
          )}

          {/* Real-Time Cutting Line Execution HUD Overlay */}
          {(machineState.jobRunning || machineState.jobPaused) && (
            <div className="absolute top-7 left-10 z-20 max-w-[calc(100%-260px)] flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-lg border border-amber-400/70 bg-slate-950/92 text-[11px] font-mono shadow-xl">
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                {machineState.jobPaused ? 'PAUSADO' : 'CORTANDO'}
              </span>
              <span className="text-emerald-300 tabular-nums font-semibold">
                Linha {machineState.activeLineIndex >= 0 ? machineState.activeLineIndex + 1 : machineState.jobLineCurrent}/
                {gcodeProgram?.lines.length ?? machineState.jobLineTotal}
              </span>
              {machineState.activeLineText && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-amber-200 truncate max-w-[260px]">
                  {machineState.activeLineText}
                </span>
              )}
              <span className="text-sky-300 tabular-nums">
                X {machineState.wpos.x.toFixed(1)} · Y {machineState.wpos.y.toFixed(1)} mm
              </span>
              <span className="text-slate-300 tabular-nums">
                F{machineState.liveFeedMmMin} · S{machineState.liveSpindleS}
              </span>
            </div>
          )}

          {/* Node-Edit / Manual Tabs floating hint */}
          {(toolMode === 'node-edit' || toolMode === 'tabs-edit') && (
            <div className="absolute top-12 left-3 z-20 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-slate-950/90 px-3 py-1.5 text-[11px] text-amber-100 shadow-lg backdrop-blur">
              <span>
                {toolMode === 'node-edit'
                  ? 'Modo Nós: arraste vértices · clique na aresta p/ inserir · duplo clique suaviza · Del/botão direito remove'
                  : 'Modo Pontes: clique no contorno de corte p/ adicionar ou remover pontes de retenção'}
              </span>
              <button
                type="button"
                onClick={() => setToolMode('edit')}
                className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950 hover:bg-amber-400"
              >
                Concluir
              </button>
            </div>
          )}

          {/* Bottom-right precision CAD controls */}
          <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border surface-panel text-xs font-mono shadow-md">
            {cursorMm && (
              <span
                className="text-muted pr-2 border-r border-hairline tabular-nums"
                title="Coordenadas da máquina a partir do Home (0,0)"
              >
                X {cursorMm.x.toFixed(1)} · Y {(sheetConfig.heightMm - cursorMm.y).toFixed(1)} mm
              </span>
            )}
            <span className="text-muted px-1 tabular-nums">{Math.round(view.scale * 100)}%</span>
            <button
              type="button"
              onClick={() => zoomByFactor(1.22)}
              className="p-1 rounded hover:bg-white/10 transition-colors cursor-pointer"
              title="Aproximar (Ctrl +)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => zoomByFactor(1 / 1.22)}
              className="p-1 rounded hover:bg-white/10 transition-colors cursor-pointer"
              title="Afastar (Ctrl -)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitToContent}
              className="p-1 rounded hover:bg-white/10 transition-colors cursor-pointer"
              title="Enquadrar chapa (Ctrl 0)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Layer Legend top-right */}
          <div className="absolute top-7 right-3 z-10 pointer-events-none flex items-center gap-3 px-2.5 py-1 rounded-md border surface-panel text-[11px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-[#ef4444] inline-block" /> Corte
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-[#3b82f6] inline-block" /> Gravação
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-[#10b981] inline-block" /> Risco
            </span>
            {machineState.jobRunning && (
              <span className="flex items-center gap-1.5 text-amber-300 font-medium">
                <span className="w-2.5 h-0.5 bg-[#facc15] inline-block" /> Linha ativa
              </span>
            )}
            {lightweightMode && (
              <span className="flex items-center gap-1 text-[var(--accent)]">
                <Crosshair className="w-3 h-3" /> Modo Leve
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }
);
