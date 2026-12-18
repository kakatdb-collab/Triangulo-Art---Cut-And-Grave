import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Maximize2, Pause, Play, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { RemoteCutJob } from '../types/cad';

interface ParsedSegment {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  type: 'rapid' | 'cut' | 'engrave';
  powerS: number;
  lineIndex: number; // 1-based executable line index matching job.currentLine
  lineText: string;
}

interface ParsedGcodeToolpath {
  segments: ParsedSegment[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  totalLines: number;
}

function parseGcodeToToolpath(gcodeText: string): ParsedGcodeToolpath {
  const rawLines = gcodeText.split(/\r?\n/);
  const segments: ParsedSegment[] = [];

  let x = 0;
  let y = 0;
  let absoluteMode = true; // G90 default
  let motionMode: 0 | 1 = 0; // G0 rapid, G1 feed
  let laserArmed = false; // M3 or M4
  let currentS = 0;
  let maxSSeen = 0;

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const touchBounds = (px: number, py: number) => {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  };

  let execLineIdx = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const clean = rawLines[i].split(';')[0].replace(/\(.*?\)/g, '').trim();
    if (!clean) continue;
    execLineIdx++;

    const upper = clean.toUpperCase();
    if (/\bG90\b/.test(upper)) absoluteMode = true;
    if (/\bG91\b/.test(upper)) absoluteMode = false;
    if (/\bM0?[34]\b/.test(upper)) laserArmed = true;
    if (/\bM0?5\b/.test(upper)) {
      laserArmed = false;
      currentS = 0;
    }

    if (/\bG0?0\b/.test(upper)) motionMode = 0;
    else if (/\bG0?1\b/.test(upper)) motionMode = 1;

    const sMatch = upper.match(/S(\d+(?:\.\d+)?)/);
    if (sMatch) {
      currentS = Number(sMatch[1]);
      if (currentS > maxSSeen) maxSSeen = currentS;
    }

    const xMatch = upper.match(/X(-?\d+(?:\.\d+)?)/);
    const yMatch = upper.match(/Y(-?\d+(?:\.\d+)?)/);

    if (xMatch || yMatch) {
      const nx = xMatch ? (absoluteMode ? Number(xMatch[1]) : x + Number(xMatch[1])) : x;
      const ny = yMatch ? (absoluteMode ? Number(yMatch[1]) : y + Number(yMatch[1])) : y;

      if (Number.isFinite(nx) && Number.isFinite(ny) && (nx !== x || ny !== y)) {
        const isFiring = motionMode === 1 && (laserArmed || currentS > 0) && currentS > 0;
        const segType: ParsedSegment['type'] = !isFiring
          ? 'rapid'
          : currentS >= 450
            ? 'cut'
            : 'engrave';

        touchBounds(x, y);
        touchBounds(nx, ny);

        segments.push({
          fromX: x,
          fromY: y,
          toX: nx,
          toY: ny,
          type: segType,
          powerS: isFiring ? currentS : 0,
          lineIndex: execLineIdx,
          lineText: clean,
        });
      }

      if (Number.isFinite(nx)) x = nx;
      if (Number.isFinite(ny)) y = ny;
    }
  }

  // Re-classify cut vs engrave relative to job's peak power if S scale isn't 0..1000
  if (maxSSeen > 0 && maxSSeen !== 1000) {
    const cutThreshold = maxSSeen * 0.55;
    for (const seg of segments) {
      if (seg.type !== 'rapid') {
        seg.type = seg.powerS >= cutThreshold ? 'cut' : 'engrave';
      }
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 200;
    minY = 0;
    maxY = 200;
  }

  return {
    segments,
    minX,
    maxX,
    minY,
    maxY,
    totalLines: Math.max(1, execLineIdx),
  };
}

interface IphoneLiveCutSimProps {
  job: RemoteCutJob;
  liveTelemetry?: {
    wposX: number;
    wposY: number;
    jobRunning: boolean;
    liveSpindleS: number;
  } | null;
}

export const IphoneLiveCutSim: React.FC<IphoneLiveCutSimProps> = ({ job, liveTelemetry }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const isLiveJob =
    job.status === 'running' ||
    job.status === 'paused' ||
    job.status === 'queued' ||
    Boolean(liveTelemetry?.jobRunning);

  const [zoom, setZoom] = useState(1);
  const [showRapids, setShowRapids] = useState(true);
  const [replayMode, setReplayMode] = useState(!isLiveJob);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySegFloat, setReplaySegFloat] = useState(0);

  // Smoothly animated segment cursor for live tracking
  const smoothCursorRef = useRef(0);
  const [renderTick, setRenderTick] = useState(0);

  const toolpath = useMemo(() => parseGcodeToToolpath(job.gcodeText || ''), [job.gcodeText]);

  // Switch automatically back to Live mode when a live job becomes active
  useEffect(() => {
    if (isLiveJob) {
      setReplayMode(false);
      setReplayPlaying(false);
    } else {
      setReplayMode(true);
      setReplaySegFloat(toolpath.segments.length);
    }
  }, [job.id, isLiveJob, toolpath.segments.length]);

  // Target segment index from real-time job.currentLine / progressPct
  const liveTargetSegIdx = useMemo(() => {
    const segs = toolpath.segments;
    if (segs.length === 0) return 0;
    if (job.status === 'completed') return segs.length;
    if (job.currentLine <= 0 && job.progressPct <= 0) return 0;

    // Binary search for last segment with lineIndex <= job.currentLine
    if (job.currentLine > 0) {
      let lo = 0;
      let hi = segs.length - 1;
      let best = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (segs[mid].lineIndex <= job.currentLine) {
          best = mid + 1;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      return best;
    }

    return Math.round((Math.max(0, Math.min(100, job.progressPct)) / 100) * segs.length);
  }, [toolpath.segments, job.currentLine, job.progressPct, job.status]);

  // Smooth interpolation loop in Live Mode so the laser dot glides fluidly between Firestore syncs
  useEffect(() => {
    if (replayMode) return;
    let rafId = 0;
    const animate = () => {
      const target = liveTargetSegIdx;
      const cur = smoothCursorRef.current;
      const diff = target - cur;
      if (Math.abs(diff) < 0.08) {
        smoothCursorRef.current = target;
        setRenderTick((t) => t + 1);
        return;
      }
      smoothCursorRef.current = cur + diff * 0.14;
      setRenderTick((t) => t + 1);
      rafId = requestAnimationFrame(animate);
    };
    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [liveTargetSegIdx, replayMode]);

  // Replay animation loop when user previews/replays a job on iPhone
  useEffect(() => {
    if (!replayMode || !replayPlaying || toolpath.segments.length === 0) return;
    let rafId = 0;
    let last = performance.now();
    const total = toolpath.segments.length;
    const segsPerSec = Math.max(12, total / 14);

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setReplaySegFloat((prev) => {
        const next = prev + dt * segsPerSec;
        if (next >= total) {
          setReplayPlaying(false);
          return total;
        }
        return next;
      });
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [replayMode, replayPlaying, toolpath.segments.length]);

  const activeProgressFloat = replayMode ? replaySegFloat : smoothCursorRef.current;
  const activeIdx = Math.floor(activeProgressFloat);
  const activeSegment =
    toolpath.segments.length > 0
      ? toolpath.segments[Math.min(Math.max(0, activeIdx), toolpath.segments.length - 1)]
      : null;

  const headPos = useMemo(() => {
    if (!replayMode && liveTelemetry && liveTelemetry.jobRunning) {
      return {
        x: liveTelemetry.wposX,
        y: liveTelemetry.wposY,
        firing: liveTelemetry.liveSpindleS > 0 || (activeSegment ? activeSegment.type !== 'rapid' : false),
      };
    }
    if (!activeSegment) {
      if (liveTelemetry) {
        return { x: liveTelemetry.wposX, y: liveTelemetry.wposY, firing: liveTelemetry.liveSpindleS > 0 };
      }
      return { x: 0, y: 0, firing: false };
    }
    const total = toolpath.segments.length;
    const frac = activeIdx >= total ? 1 : Math.max(0, Math.min(1, activeProgressFloat - activeIdx));
    return {
      x: activeSegment.fromX + (activeSegment.toX - activeSegment.fromX) * frac,
      y: activeSegment.fromY + (activeSegment.toY - activeSegment.fromY) * frac,
      firing: activeSegment.type !== 'rapid' && activeIdx < total,
    };
  }, [replayMode, liveTelemetry, activeSegment, activeIdx, activeProgressFloat, toolpath.segments.length]);

  // Draw live cutting simulation canvas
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

      // Background
      ctx.fillStyle = '#070b12';
      ctx.fillRect(0, 0, w, h);

      // Subtle precision grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 24) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      const spanX = Math.max(10, toolpath.maxX - toolpath.minX);
      const spanY = Math.max(10, toolpath.maxY - toolpath.minY);
      const pad = 26;
      const availW = Math.max(40, w - pad * 2);
      const availH = Math.max(40, h - pad * 2);
      const scale = Math.min(availW / spanX, availH / spanY) * zoom;

      const ox = (w - spanX * scale) / 2 - toolpath.minX * scale;
      // Flip Y so GRBL origin (0,0) is bottom-left
      const oy = (h + spanY * scale) / 2 + toolpath.minY * scale;

      const toX = (mx: number) => ox + mx * scale;
      const toY = (my: number) => oy - my * scale;

      // Bounding sheet outline
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.fillRect(
        toX(toolpath.minX) - 6,
        toY(toolpath.maxY) - 6,
        spanX * scale + 12,
        spanY * scale + 12
      );
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(
        toX(toolpath.minX) - 6,
        toY(toolpath.maxY) - 6,
        spanX * scale + 12,
        spanY * scale + 12
      );

      // 1) Draw all remaining (upcoming) cutting/engraving paths first
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const segs = toolpath.segments;
      const cutIdx = Math.floor(activeProgressFloat);

      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        if (seg.type === 'rapid' && !showRapids) continue;

        const done = i < cutIdx;
        ctx.beginPath();
        ctx.moveTo(toX(seg.fromX), toY(seg.fromY));
        ctx.lineTo(toX(seg.toX), toY(seg.toY));

        if (seg.type === 'rapid') {
          ctx.setLineDash([3, 4]);
          ctx.strokeStyle = done ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.12)';
          ctx.lineWidth = 0.9;
        } else {
          ctx.setLineDash([]);
          if (done) {
            ctx.strokeStyle = seg.type === 'cut' ? '#f43f5e' : '#38bdf8';
            ctx.lineWidth = seg.type === 'cut' ? 2.1 : 1.5;
          } else {
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
            ctx.lineWidth = 1.05;
          }
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // 2) Active segment highlight + Laser Head Crosshair
      if (activeSegment) {
        const sx = toX(headPos.x);
        const sy = toY(headPos.y);

        if (activeSegment.type !== 'rapid') {
          ctx.beginPath();
          ctx.moveTo(toX(activeSegment.fromX), toY(activeSegment.fromY));
          ctx.lineTo(sx, sy);
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 2.8;
          ctx.stroke();
        }

        // Laser glow halo when firing
        if (headPos.firing && (job.status === 'running' || replayPlaying)) {
          const glow = ctx.createRadialGradient(sx, sy, 1, sx, sy, 18);
          glow.addColorStop(0, 'rgba(56, 189, 248, 0.95)');
          glow.addColorStop(0.45, 'rgba(249, 115, 22, 0.45)');
          glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(sx, sy, 18, 0, Math.PI * 2);
          ctx.fill();
        }

        // Outer crosshair ring
        ctx.strokeStyle = headPos.firing ? '#f97316' : '#94a3b8';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sx, sy, 8, 0, Math.PI * 2);
        ctx.stroke();

        // Crosshair ticks
        ctx.beginPath();
        ctx.moveTo(sx - 12, sy);
        ctx.lineTo(sx - 5, sy);
        ctx.moveTo(sx + 5, sy);
        ctx.lineTo(sx + 12, sy);
        ctx.moveTo(sx, sy - 12);
        ctx.lineTo(sx, sy - 5);
        ctx.moveTo(sx, sy + 5);
        ctx.lineTo(sx, sy + 12);
        ctx.stroke();

        // Center diode spot
        ctx.fillStyle = headPos.firing ? '#38bdf8' : '#e2e8f0';
        ctx.beginPath();
        ctx.arc(sx, sy, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(container);
    return () => ro.disconnect();
  }, [
    toolpath,
    zoom,
    showRapids,
    activeProgressFloat,
    activeSegment,
    headPos,
    job.status,
    replayPlaying,
    renderTick,
  ]);

  const totalSegs = toolpath.segments.length;
  const pctShown = replayMode
    ? totalSegs > 0
      ? Math.round((replaySegFloat / totalSegs) * 100)
      : 0
    : Math.max(0, Math.min(100, job.progressPct));

  return (
    <div className="space-y-2.5">
      {/* Canvas Container */}
      <div
        ref={containerRef}
        className="relative w-full h-64 rounded-2xl overflow-hidden border border-slate-700/80 bg-[#070b12]"
      >
        <canvas ref={canvasRef} className="w-full h-full block" />

        {/* Top-left Status Badge */}
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/85 border border-slate-800 backdrop-blur-sm text-[10px] font-mono">
          <span
            className={`w-2 h-2 rounded-full ${
              !replayMode && job.status === 'running'
                ? 'bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse'
                : !replayMode && job.status === 'paused'
                  ? 'bg-amber-400'
                  : 'bg-sky-400'
            }`}
          />
          <span className="font-bold text-slate-200">
            {!replayMode
              ? job.status === 'running'
                ? 'SIMULAÇÃO AO VIVO'
                : job.status === 'paused'
                  ? 'PAUSADO'
                  : 'NA FILA'
              : 'REPLAY DO PERCURSO'}
          </span>
        </div>

        {/* Top-right Zoom & Rapids Controls */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowRapids((v) => !v)}
            className={`p-1.5 rounded-lg bg-slate-950/85 border text-slate-300 active:scale-95 ${
              showRapids ? 'border-slate-700' : 'border-slate-800 text-slate-500'
            }`}
            title={showRapids ? 'Ocultar deslocamentos G0' : 'Mostrar deslocamentos G0'}
          >
            {showRapids ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, Number((z * 1.25).toFixed(2))))}
            className="p-1.5 rounded-lg bg-slate-950/85 border border-slate-700 text-slate-300 active:scale-95"
            title="Aproximar"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z / 1.25).toFixed(2))))}
            className="p-1.5 rounded-lg bg-slate-950/85 border border-slate-700 text-slate-300 active:scale-95"
            title="Afastar"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          {zoom !== 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="p-1.5 rounded-lg bg-slate-950/85 border border-slate-700 text-slate-300 active:scale-95"
              title="Ajustar à tela"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Bottom Live Coordinates & Active G-Code Line */}
        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/85 border border-slate-800/90 backdrop-blur-sm text-[10px] font-mono">
          <span className="text-emerald-300 font-semibold shrink-0 tabular-nums">
            X:{headPos.x.toFixed(1)} Y:{headPos.y.toFixed(1)} mm
          </span>
          <span className="text-slate-400 truncate">
            {activeSegment ? activeSegment.lineText : 'Aguardando movimento...'}
          </span>
        </div>

        {totalSegs === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400 px-6 text-center">
            Nenhum vetor G-Code carregado para simulação neste trabalho.
          </div>
        )}
      </div>

      {/* Legend + Replay / Live Mode Controls */}
      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400 px-1">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-rose-500 rounded-full" /> Corte
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-sky-400 rounded-full" /> Gravação
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-slate-500 rounded-full" /> Restante
          </span>
        </div>

        {isLiveJob && (
          <button
            type="button"
            onClick={() => {
              if (replayMode) {
                setReplayMode(false);
                setReplayPlaying(false);
              } else {
                setReplayMode(true);
                setReplaySegFloat(0);
                setReplayPlaying(true);
              }
            }}
            className="text-emerald-300 font-semibold underline"
          >
            {replayMode ? 'Voltar ao Ao Vivo' : 'Rever Percurso'}
          </button>
        )}
      </div>

      {/* Interactive Scrub Bar (in Replay Mode) or Live Progress Strip */}
      {replayMode && totalSegs > 0 ? (
        <div className="flex items-center gap-2 bg-slate-900/80 border border-slate-800 rounded-xl px-2.5 py-2">
          <button
            type="button"
            onClick={() => {
              if (replaySegFloat >= totalSegs) setReplaySegFloat(0);
              setReplayPlaying((p) => !p);
            }}
            className="p-1.5 rounded-lg bg-emerald-500 text-slate-950 active:scale-95 shrink-0"
            title={replayPlaying ? 'Pausar replay' : 'Simular corte'}
          >
            {replayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setReplayPlaying(false);
              setReplaySegFloat(0);
            }}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-300 active:scale-95 shrink-0"
            title="Reiniciar"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={0}
            max={totalSegs}
            step={1}
            value={Math.min(totalSegs, Math.round(replaySegFloat))}
            onChange={(e) => {
              setReplayPlaying(false);
              setReplaySegFloat(Number(e.target.value));
            }}
            className="flex-1 accent-emerald-400"
          />
          <span className="font-mono text-[11px] font-bold text-emerald-300 w-9 text-right tabular-nums">
            {pctShown}%
          </span>
        </div>
      ) : (
        <div className="space-y-1">
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                job.status === 'paused' ? 'bg-amber-400' : 'bg-emerald-400'
              }`}
              style={{ width: `${pctShown}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>
              Linha {job.currentLine} / {job.totalLines}
            </span>
            <span className="text-emerald-300 font-bold">{pctShown}%</span>
          </div>
        </div>
      )}
    </div>
  );
};
