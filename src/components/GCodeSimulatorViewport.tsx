import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  Layers,
  Lock,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Timer,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  GCodeProgram,
  GrblMachineState,
  LiveCutMeta,
  LiveCutSheetSummary,
  MachineProfile,
  ThemeId,
} from '../types/cad';

export interface GCodeSimHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
}

interface GCodeSimulatorViewportProps {
  program: GCodeProgram;
  machine: MachineProfile;
  theme: ThemeId;
  machineState?: GrblMachineState;
  activeCutProgram?: GCodeProgram | null;
  activeCutSheetIndex?: number | null;
  liveCutMeta?: LiveCutMeta | null;
  sheetCount?: number;
  activeSheetIndex?: number;
  sheetPanelCounts?: number[];
  completedSheetIndices?: number[];
  onSelectSheet?: (idx: number) => void;
  remoteStationName?: string | null;
}

function formatDuration(totalSec: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(totalSec) ? totalSec : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const GCodeSimulatorViewport = forwardRef<GCodeSimHandle, GCodeSimulatorViewportProps>(
  function GCodeSimulatorViewport(
    {
      program,
      machine,
      theme,
      machineState,
      activeCutProgram,
      activeCutSheetIndex,
      liveCutMeta,
      sheetCount = 1,
      activeSheetIndex = 0,
      sheetPanelCounts,
      completedSheetIndices = [],
      onSelectSheet,
      remoteStationName,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const [playing, setPlaying] = useState(false);
    const [progress, setProgress] = useState(0); // 0 .. displayProgram.segments.length (preview mode)
    const [speedMult, setSpeedMult] = useState(15);
    const [zoom, setZoom] = useState(1);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [showHeatMap, setShowHeatMap] = useState(false);

    const isLiveCutting = Boolean(machineState?.jobRunning || machineState?.jobPaused);
    const isLivePaused = Boolean(machineState?.jobPaused);

    // LOCK simulation onto the exact sheet being cut while a job is running!
    const displayProgram = useMemo(() => {
      if (isLiveCutting && activeCutProgram && activeCutProgram.segments.length > 0) {
        return activeCutProgram;
      }
      return program;
    }, [isLiveCutting, activeCutProgram, program]);

    const displaySheetIndex = useMemo(() => {
      if (isLiveCutting) {
        if (typeof activeCutSheetIndex === 'number') return activeCutSheetIndex;
        if (typeof liveCutMeta?.sheetIndex === 'number') return liveCutMeta.sheetIndex;
      }
      return activeSheetIndex;
    }, [isLiveCutting, activeCutSheetIndex, liveCutMeta?.sheetIndex, activeSheetIndex]);

    const totalSegs = displayProgram.segments.length;

    useImperativeHandle(ref, () => ({
      zoomIn: () => setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(2)))),
      zoomOut: () => setZoom((z) => Math.max(0.4, Number((z / 1.25).toFixed(2)))),
      resetZoom: () => setZoom(1),
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        setZoom((z) => Math.max(0.4, Math.min(8, Number((z * factor).toFixed(3)))));
      };
      canvas.addEventListener('wheel', onWheel, { passive: false });
      return () => canvas.removeEventListener('wheel', onWheel);
    }, []);

    // Live 1-second clock while cutting so elapsed/remaining counters tick smoothly
    useEffect(() => {
      if (!isLiveCutting) return;
      setNowMs(Date.now());
      const id = window.setInterval(() => setNowMs(Date.now()), 1000);
      return () => window.clearInterval(id);
    }, [isLiveCutting]);

    // Reset manual preview scrubber only when NOT live-cutting and the viewed sheet changes
    useEffect(() => {
      if (isLiveCutting) return;
      setPlaying(false);
      setProgress(totalSegs);
    }, [displayProgram, totalSegs, isLiveCutting]);

    // Offline preview playback animation loop
    useEffect(() => {
      if (isLiveCutting || !playing || totalSegs === 0) return;
      let rafId = 0;
      let last = performance.now();

      const step = (now: number) => {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        setProgress((prev) => {
          const next = prev + dt * speedMult * 2.5;
          if (next >= totalSegs) {
            setPlaying(false);
            return totalSegs;
          }
          return next;
        });
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
      return () => cancelAnimationFrame(rafId);
    }, [isLiveCutting, playing, speedMult, totalSegs]);

    // Compute exact live progress segment index synchronized 1:1 with GRBL executable line counter
    const liveProgressState = useMemo(() => {
      if (!isLiveCutting || !machineState) {
        const pct = totalSegs > 0 ? Math.min(100, Math.max(0, (progress / totalSegs) * 100)) : 0;
        const idx = Math.min(Math.floor(progress), Math.max(0, totalSegs - 1));
        return {
          segFloat: progress,
          segIdx: idx,
          progressPct: pct,
        };
      }

      const jobTotal = Math.max(
        1,
        machineState.jobLineTotal ||
          liveCutMeta?.execLineTotal ||
          displayProgram.executableLineCount ||
          displayProgram.lines.length
      );
      const jobCur = Math.max(0, Math.min(jobTotal, machineState.jobLineCurrent || 0));
      const ratio = Math.max(0, Math.min(1, jobCur / jobTotal));
      const pct = Math.round(ratio * 1000) / 10;

      if (totalSegs === 0) {
        return { segFloat: 0, segIdx: 0, progressPct: pct };
      }

      // 1) Exact match via activeLineIndex (local Host PC)
      if (
        typeof machineState.activeLineIndex === 'number' &&
        machineState.activeLineIndex >= 0 &&
        displayProgram.segments[0]?.lineIndex !== undefined
      ) {
        const segs = displayProgram.segments;
        let lo = 0;
        let hi = segs.length - 1;
        let found = 0;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (segs[mid].lineIndex <= machineState.activeLineIndex) {
            found = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        return { segFloat: found, segIdx: found, progressPct: pct };
      }

      // 2) Exact match via execLineIndex (when program execLineTotal matches GRBL jobLineTotal)
      const progExecTotal = displayProgram.executableLineCount ?? 0;
      const execTotalMatches =
        progExecTotal > 0 && Math.abs(progExecTotal - jobTotal) <= Math.max(4, jobTotal * 0.05);
      if (execTotalMatches && displayProgram.segments[0]?.execLineIndex !== undefined) {
        const segs = displayProgram.segments;
        let lo = 0;
        let hi = segs.length - 1;
        let found = 0;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if ((segs[mid].execLineIndex ?? 0) <= jobCur) {
            found = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        return { segFloat: found, segIdx: found, progressPct: pct };
      }

      // 3) Guaranteed proportional mapping (never drifts even on decimated remote feeds!)
      const segFloat = ratio * (totalSegs - 1);
      const segIdx = Math.min(totalSegs - 1, Math.max(0, Math.floor(segFloat)));
      return { segFloat, segIdx, progressPct: pct };
    }, [isLiveCutting, machineState, liveCutMeta?.execLineTotal, displayProgram, progress, totalSegs]);

    const activeSeg = displayProgram.segments[liveProgressState.segIdx];
    const activePartLabel =
      (isLiveCutting ? liveCutMeta?.activePartLabel : undefined) ||
      activeSeg?.panelLabel ||
      undefined;
    const activeLayerName =
      (isLiveCutting ? liveCutMeta?.activeLayerName : undefined) ||
      activeSeg?.layerName ||
      undefined;

    // Elapsed & Estimated time calculation
    const timeMetrics = useMemo(() => {
      const estTotal = Math.max(
        1,
        (isLiveCutting ? liveCutMeta?.estimatedSeconds : undefined) ??
          displayProgram.estimatedSeconds ??
          1
      );
      if (!isLiveCutting) {
        const previewElapsed = Math.round((liveProgressState.progressPct / 100) * estTotal);
        return {
          elapsedSec: previewElapsed,
          estimatedSec: estTotal,
          remainingSec: Math.max(0, estTotal - previewElapsed),
        };
      }
      let elapsedSec = liveCutMeta?.elapsedSeconds ?? 0;
      if (liveCutMeta?.startedAtMs && !isLivePaused) {
        elapsedSec = Math.max(elapsedSec, Math.floor((nowMs - liveCutMeta.startedAtMs) / 1000));
      }
      // Refine ETA dynamically once cut passes 5% while avoiding wild spikes
      let remainingSec = Math.max(0, estTotal - elapsedSec);
      if (liveProgressState.progressPct >= 5 && elapsedSec >= 4) {
        const paceTotal = Math.round(elapsedSec / (liveProgressState.progressPct / 100));
        const blendedTotal = Math.round(paceTotal * 0.65 + estTotal * 0.35);
        remainingSec = Math.max(0, blendedTotal - elapsedSec);
      }
      return {
        elapsedSec,
        estimatedSec: estTotal,
        remainingSec,
      };
    }, [
      isLiveCutting,
      isLivePaused,
      liveCutMeta?.estimatedSeconds,
      liveCutMeta?.elapsedSeconds,
      liveCutMeta?.startedAtMs,
      displayProgram.estimatedSeconds,
      liveProgressState.progressPct,
      nowMs,
    ]);

    // Build complete list of all sheets (done / cutting / pending)
    const allSheets: LiveCutSheetSummary[] = useMemo(() => {
      if (liveCutMeta?.sheets && liveCutMeta.sheets.length > 0) {
        return liveCutMeta.sheets.map((s) => ({
          ...s,
          status:
            isLiveCutting && s.index === displaySheetIndex
              ? 'cutting'
              : completedSheetIndices.includes(s.index)
                ? 'done'
                : s.status,
          progressPct:
            isLiveCutting && s.index === displaySheetIndex
              ? Math.round(liveProgressState.progressPct)
              : s.status === 'done' || completedSheetIndices.includes(s.index)
                ? 100
                : s.progressPct ?? 0,
        }));
      }

      const count = Math.max(1, sheetCount, liveCutMeta?.sheetCount ?? 1);
      const list: LiveCutSheetSummary[] = [];
      for (let i = 0; i < count; i++) {
        const isCurrentCut = isLiveCutting && i === displaySheetIndex;
        const isDone = completedSheetIndices.includes(i);
        list.push({
          index: i,
          label: `Chapa ${i + 1}`,
          panelCount: sheetPanelCounts?.[i] ?? 0,
          status: isCurrentCut ? 'cutting' : isDone ? 'done' : 'pending',
          progressPct: isCurrentCut
            ? Math.round(liveProgressState.progressPct)
            : isDone
              ? 100
              : 0,
        });
      }
      return list;
    }, [
      liveCutMeta?.sheets,
      liveCutMeta?.sheetCount,
      sheetCount,
      sheetPanelCounts,
      isLiveCutting,
      displaySheetIndex,
      completedSheetIndices,
      liveProgressState.progressPct,
    ]);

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
        const textMuted = styles.getPropertyValue('--text-muted').trim() || '#64748b';
        const accent = styles.getPropertyValue('--accent').trim() || '#f97316';

        ctx.fillStyle = bgCanvas;
        ctx.fillRect(0, 0, w, h);

        const topReserve = isLiveCutting ? 124 : 96;
        const bottomReserve = isLiveCutting ? 74 : 92;
        const padX = 36;
        const availW = Math.max(80, w - padX * 2);
        const availH = Math.max(80, h - topReserve - bottomReserve);
        const baseScale = Math.min(availW / machine.bedWidthMm, availH / machine.bedHeightMm);
        const scale = baseScale * zoom;
        const ox = (w - machine.bedWidthMm * scale) / 2;
        const oy = topReserve + (availH - machine.bedHeightMm * scale) / 2;

        // In GRBL machine coordinates, Y=0 is bottom-left!
        const toX = (mx: number) => ox + mx * scale;
        const toY = (my: number) => oy + (machine.bedHeightMm - my) * scale;

        // Machine bed
        ctx.fillStyle = bedFill;
        ctx.fillRect(ox, oy, machine.bedWidthMm * scale, machine.bedHeightMm * scale);
        ctx.strokeStyle = isLiveCutting ? 'rgba(249, 115, 22, 0.55)' : bedBorder;
        ctx.lineWidth = isLiveCutting ? 2 : 1.5;
        ctx.strokeRect(ox, oy, machine.bedWidthMm * scale, machine.bedHeightMm * scale);

        const currentIdx = liveProgressState.segIdx;
        const currentPart = activeSeg?.panelLabel || activePartLabel;

        // Pass 1: Draw all toolpath segments (pending dimly, completed solid, active part highlighted!)
        let partMinX = Infinity;
        let partMinY = Infinity;
        let partMaxX = -Infinity;
        let partMaxY = -Infinity;

        for (let i = 0; i < displayProgram.segments.length; i++) {
          const seg = displayProgram.segments[i];
          const done = i < currentIdx;
          const isPartMatch =
            Boolean(currentPart) && seg.panelLabel === currentPart && seg.type !== 'rapid';

          if (isPartMatch) {
            partMinX = Math.min(partMinX, seg.from.x, seg.to.x);
            partMinY = Math.min(partMinY, seg.from.y, seg.to.y);
            partMaxX = Math.max(partMaxX, seg.from.x, seg.to.x);
            partMaxY = Math.max(partMaxY, seg.from.y, seg.to.y);
          }

          ctx.beginPath();
          ctx.moveTo(toX(seg.from.x), toY(seg.from.y));
          ctx.lineTo(toX(seg.to.x), toY(seg.to.y));

          if (seg.type === 'rapid') {
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = done ? 'rgba(148,163,184,0.34)' : 'rgba(148,163,184,0.12)';
            ctx.lineWidth = 1;
          } else {
            ctx.setLineDash([]);
            if (showHeatMap) {
              const h = Math.max(0, Math.min(1, seg.heatIntensity ?? 0.5));
              // Cyan (0) -> Amber (0.5) -> Crimson (1.0)
              const r = h < 0.5 ? Math.round(56 + (245 - 56) * (h * 2)) : Math.round(245 + (239 - 245) * ((h - 0.5) * 2));
              const g = h < 0.5 ? Math.round(189 + (158 - 189) * (h * 2)) : Math.round(158 + (68 - 158) * ((h - 0.5) * 2));
              const b = h < 0.5 ? Math.round(248 + (11 - 248) * (h * 2)) : Math.round(11 + (68 - 11) * ((h - 0.5) * 2));
              ctx.strokeStyle = done ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},0.35)`;
              ctx.lineWidth = done ? 2.1 : 1.2;
            } else if (isPartMatch && !done) {
              // Highlight the exact part currently being cut (pending contour of active part)
              ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
              ctx.lineWidth = 2.0;
            } else if (done) {
              const baseColor =
                seg.type === 'cut' ? '#ef4444' : seg.type === 'engrave' ? '#3b82f6' : '#10b981';
              ctx.strokeStyle = isPartMatch ? '#fb923c' : baseColor;
              ctx.lineWidth = isPartMatch ? 2.4 : 1.8;
            } else {
              ctx.strokeStyle = 'rgba(148,163,184,0.22)';
              ctx.lineWidth = 1;
            }
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Pass 2: Subtle glowing bounding box around the active part currently being cut
        if (
          currentPart &&
          Number.isFinite(partMinX) &&
          partMaxX > partMinX &&
          partMaxY > partMinY &&
          (isLiveCutting || playing)
        ) {
          const bx = toX(partMinX) - 5;
          const by = toY(partMaxY) - 5;
          const bw = (partMaxX - partMinX) * scale + 10;
          const bh = (partMaxY - partMinY) * scale + 10;
          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
          ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([5, 3]);
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeRect(bx, by, bw, bh);
          ctx.setLineDash([]);

          // Floating active part tag
          const tagText = `Cortando: ${currentPart}`;
          ctx.font = '600 10px "Inter", system-ui, sans-serif';
          const tw = ctx.measureText(tagText).width + 12;
          const tx = Math.max(ox + 4, Math.min(ox + machine.bedWidthMm * scale - tw - 4, bx));
          const ty = Math.max(oy + 4, by - 20);
          ctx.fillStyle = 'rgba(8, 12, 19, 0.9)';
          ctx.fillRect(tx, ty, tw, 17);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
          ctx.strokeRect(tx, ty, tw, 17);
          ctx.fillStyle = '#7dd3fc';
          ctx.fillText(tagText, tx + 6, ty + 12);
          ctx.restore();
        }

        // Pass 3: Active segment & real-time laser head
        if (activeSeg) {
          let hx = activeSeg.to.x;
          let hy = activeSeg.to.y;

          if (isLiveCutting && machineState) {
            const wx = machineState.wpos.x;
            const wy = machineState.wpos.y;
            const validWpos =
              Number.isFinite(wx) &&
              Number.isFinite(wy) &&
              (Math.abs(wx) > 0.05 || Math.abs(wy) > 0.05) &&
              wx >= -10 &&
              wx <= machine.bedWidthMm + 10 &&
              wy >= -10 &&
              wy <= machine.bedHeightMm + 10;
            if (validWpos) {
              hx = wx;
              hy = wy;
            }
          } else {
            const frac =
              currentIdx >= totalSegs ? 1 : Math.max(0, Math.min(1, liveProgressState.segFloat - currentIdx));
            hx = activeSeg.from.x + (activeSeg.to.x - activeSeg.from.x) * frac;
            hy = activeSeg.from.y + (activeSeg.to.y - activeSeg.from.y) * frac;
          }

          if (activeSeg.type !== 'rapid') {
            ctx.beginPath();
            ctx.moveTo(toX(activeSeg.from.x), toY(activeSeg.from.y));
            ctx.lineTo(toX(hx), toY(hy));
            ctx.strokeStyle = accent;
            ctx.lineWidth = 2.6;
            ctx.stroke();
          }

          const sx = toX(hx);
          const sy = toY(hy);
          const laserFiring = isLiveCutting
            ? (machineState?.liveSpindleS ?? 0) > 0 || activeSeg.powerPct > 0
            : activeSeg.powerPct > 0;

          // Outer pulsing halo when laser is firing
          if (laserFiring) {
            ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
            ctx.beginPath();
            ctx.arc(sx, sy, 15, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.strokeStyle = laserFiring ? '#f97316' : '#94a3b8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sx, sy, 8, 0, Math.PI * 2);
          ctx.stroke();

          if (laserFiring) {
            ctx.fillStyle = '#38bdf8'; // 450nm blue diode spot
            ctx.beginPath();
            ctx.arc(sx, sy, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Origin indicator (0,0 bottom-left GRBL)
        ctx.fillStyle = textMuted;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(
          `Origem GRBL (0,0) · Chapa ${displaySheetIndex + 1} de ${allSheets.length}`,
          ox,
          oy + machine.bedHeightMm * scale + 14
        );
      };

      draw();
      const obs = new ResizeObserver(draw);
      obs.observe(container);
      return () => obs.disconnect();
    }, [
      displayProgram,
      machine,
      theme,
      totalSegs,
      zoom,
      isLiveCutting,
      playing,
      machineState,
      liveProgressState,
      activeSeg,
      activePartLabel,
      displaySheetIndex,
      allSheets.length,
      showHeatMap,
    ]);

    const criticalLint = displayProgram.lintIssues.filter((i) => i.severity === 'critical');
    const displayX =
      isLiveCutting && machineState ? machineState.wpos.x : (activeSeg?.to.x ?? 0);
    const displayY =
      isLiveCutting && machineState ? machineState.wpos.y : (activeSeg?.to.y ?? 0);
    const displayZ =
      isLiveCutting && machineState ? machineState.wpos.z : (activeSeg?.z ?? 0);

    return (
      <div ref={containerRef} className="relative w-full h-full overflow-hidden">
        <canvas ref={canvasRef} className="w-full h-full block" />

        {/* TOP TELEMETRY HUD: Live Cut Progress, Elapsed/Estimated Time, Active Part & All Sheets */}
        <div
          className="absolute top-2.5 left-3 right-3 rounded-xl border shadow-lg px-3 py-2 space-y-2 backdrop-blur-md"
          style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-hairline)' }}
        >
          {/* Row 1: Mode + Active Part + DRO + Linter */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {isLiveCutting ? (
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-bold text-[11px] border ${
                    isLivePaused
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                      : 'bg-orange-500/20 text-orange-300 border-orange-500/50 animate-pulse'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" />
                  {isLivePaused ? 'PAUSADO' : 'CORTANDO AO VIVO'} · CHAPA {displaySheetIndex + 1}/
                  {allSheets.length}
                  {remoteStationName ? ` · ${remoteStationName}` : ''}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-semibold text-[11px] bg-sky-500/10 text-sky-300 border border-sky-500/30">
                  <Layers className="w-3.5 h-3.5" />
                  Simulação Chapa {displaySheetIndex + 1} de {allSheets.length}
                </span>
              )}

              <button
                type="button"
                onClick={() => setShowHeatMap((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border transition-colors ${
                  showHeatMap
                    ? 'bg-rose-500/20 border-rose-500/60 text-rose-200'
                    : 'bg-slate-800/50 border-slate-700 text-muted hover:text-ink'
                }`}
                title="Exibir risco térmico M4 (ciano → âmbar → vermelho) considerando desaceleração em cantos"
              >
                <Flame className="w-3 h-3" />
                Mapa de Calor M4
              </button>

              {activePartLabel && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 font-medium text-[11px] truncate max-w-[260px]">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
                  Peça: <strong className="text-white truncate">{activePartLabel}</strong>
                  {activeLayerName && (
                    <span className="text-cyan-300/80 text-[10px] shrink-0">({activeLayerName})</span>
                  )}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 font-mono tabular-nums text-[11px]">
              <span>
                X <strong className="text-[var(--text-primary)]">{displayX.toFixed(1)}</strong>
              </span>
              <span>
                Y <strong className="text-[var(--text-primary)]">{displayY.toFixed(1)}</strong>
              </span>
              <span>
                Z <strong className="text-[var(--text-primary)]">{displayZ.toFixed(1)}</strong>
              </span>
              <span className="text-subtle">·</span>
              {criticalLint.length === 0 ? (
                <span className="hidden md:inline-flex items-center gap-1 text-[var(--success)]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  OK
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[var(--danger)] font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {criticalLint[0].message}
                </span>
              )}
            </div>
          </div>

          {/* Row 2: Percentage Bar + Elapsed Time + Estimated Total + Remaining Time */}
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <div className="flex-1 min-w-[160px] flex items-center gap-2.5">
              <div className="flex-1 h-2.5 rounded-full bg-slate-800/90 overflow-hidden border border-slate-700/70">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isLivePaused
                      ? 'bg-amber-400'
                      : isLiveCutting
                        ? 'bg-gradient-to-r from-orange-500 via-amber-400 to-cyan-400'
                        : 'bg-[var(--accent)]'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, liveProgressState.progressPct))}%` }}
                />
              </div>
              <span className="font-mono font-bold text-xs tabular-nums text-[var(--text-primary)] w-12 text-right">
                {liveProgressState.progressPct.toFixed(1)}%
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px] text-muted">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
                Decorrido:{' '}
                <strong className="text-[var(--text-primary)]">
                  {formatDuration(timeMetrics.elapsedSec)}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Timer className="w-3.5 h-3.5 text-amber-400" />
                Estimado:{' '}
                <strong className="text-[var(--text-primary)]">
                  {formatDuration(timeMetrics.estimatedSec)}
                </strong>
              </span>
              {typeof displayProgram.kinematicSeconds === 'number' && displayProgram.kinematicSeconds > 0 && (
                <span className="inline-flex items-center gap-1 text-rose-300/90" title="Tempo real considerando aceleração GRBL $120/$121">
                  Real ($120/$121):{' '}
                  <strong>{formatDuration(displayProgram.kinematicSeconds)}</strong>
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                Restante:{' '}
                <strong className="text-emerald-300">
                  ~{formatDuration(timeMetrics.remainingSec)}
                </strong>
              </span>
              {isLiveCutting && machineState && (
                <span className="hidden sm:inline text-subtle">
                  Linha {machineState.jobLineCurrent}/{machineState.jobLineTotal}
                </span>
              )}
            </div>
          </div>

          {/* Row 3: All Project Sheets Status Bar (Completed / Cutting / Pending) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted shrink-0 mr-1">
              Chapas ({allSheets.filter((s) => s.status === 'done').length}/{allSheets.length} concluídas):
            </span>
            {allSheets.map((s) => {
              const isSelected = s.index === displaySheetIndex;
              const statusClasses =
                s.status === 'cutting'
                  ? 'bg-orange-500/20 border-orange-500/60 text-orange-200 ring-1 ring-orange-400/40'
                  : s.status === 'done'
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                    : isSelected
                      ? 'bg-sky-500/15 border-sky-400/60 text-sky-200'
                      : 'bg-slate-900/60 border-slate-700/70 text-slate-400 hover:text-slate-200';

              return (
                <button
                  key={s.index}
                  type="button"
                  disabled={isLiveCutting}
                  onClick={() => !isLiveCutting && onSelectSheet?.(s.index)}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium shrink-0 transition-colors ${statusClasses} ${
                    isLiveCutting ? 'cursor-default' : 'cursor-pointer'
                  }`}
                  title={
                    isLiveCutting
                      ? 'Simulação travada na chapa atualmente em corte'
                      : `Visualizar simulação da ${s.label}`
                  }
                >
                  {s.status === 'done' && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
                  {s.status === 'cutting' && <Flame className="w-3 h-3 text-orange-400 animate-pulse" />}
                  <span>{s.label}</span>
                  {s.panelCount > 0 && (
                    <span className="text-[10px] opacity-75">({s.panelCount}p)</span>
                  )}
                  <span className="text-[10px] font-mono">
                    {s.status === 'done'
                      ? '100%'
                      : s.status === 'cutting'
                        ? `${Math.round(s.progressPct ?? liveProgressState.progressPct)}%`
                        : 'Pendente'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* BOTTOM CONTROLS DOCK */}
        <div
          className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 px-4 py-2 rounded-xl border shadow-lg text-xs max-w-[94%]"
          style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-hairline)' }}
        >
          {isLiveCutting ? (
            <div className="flex items-center gap-2 text-orange-200 font-medium whitespace-nowrap">
              <Lock className="w-3.5 h-3.5 text-orange-400" />
              <span>
                Acompanhando corte real na <strong>Chapa {displaySheetIndex + 1}</strong> (travada até concluir)
              </span>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  if (progress >= totalSegs) setProgress(0);
                  setPlaying((p) => !p);
                }}
                className="px-3 py-1.5 rounded-md btn-accent flex items-center gap-1.5 font-medium whitespace-nowrap"
              >
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {playing ? 'Pausar' : 'Simular Percurso'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setProgress(0);
                }}
                className="p-1.5 rounded-md border border-hairline text-muted hover:text-[var(--text-primary)]"
                title="Reiniciar simulação"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <input
                type="range"
                min={0}
                max={Math.max(1, totalSegs)}
                step={1}
                value={Math.round(progress)}
                onChange={(e) => {
                  setPlaying(false);
                  setProgress(parseInt(e.target.value, 10));
                }}
                className="w-36 sm:w-52 accent-[var(--accent)]"
              />

              <span className="font-mono tabular-nums text-muted whitespace-nowrap">
                {Math.round(progress)}/{totalSegs}
              </span>

              <select
                value={speedMult}
                onChange={(e) => setSpeedMult(Number(e.target.value))}
                className="px-2 py-1 rounded-md border border-hairline surface-elevated font-mono text-xs"
              >
                <option value={4}>1×</option>
                <option value={15}>5×</option>
                <option value={45}>20×</option>
                <option value={120}>50×</option>
              </select>
            </>
          )}

          <span className="h-4 w-px bg-[var(--border-hairline)]" />

          <div className="flex items-center gap-1 font-mono">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(2))))}
              className="p-1 rounded hover:bg-white/10 transition-colors"
              title="Aproximar (Ctrl +)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] text-muted tabular-nums w-9 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z / 1.25).toFixed(2))))}
              className="p-1 rounded hover:bg-white/10 transition-colors"
              title="Afastar (Ctrl -)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="p-1 rounded hover:bg-white/10 transition-colors"
              title="Resetar zoom (Ctrl 0)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }
);
