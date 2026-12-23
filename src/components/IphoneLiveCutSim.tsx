import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Maximize2, Pause, Play, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { LiveCutMeta, RemoteCutJob } from '../types/cad';

interface ParsedSegment {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  type: 'rapid' | 'cut' | 'engrave';
  powerS: number;
  lineIndex: number; // 1-based executable line index matching job.currentLine
  lineText: string;
  partLabel?: string;
  layerName?: string;
}

interface ExecutableGcodeLine {
  execNum: number; // 1-based executable line number matching GRBL jobLineCurrent
  text: string;
}

interface ParsedGcodeToolpath {
  segments: ParsedSegment[];
  execLines: ExecutableGcodeLine[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  totalLines: number;
}

function parseGcodeToToolpath(gcodeText: string): ParsedGcodeToolpath {
  const rawLines = gcodeText.split(/\r?\n/);
  const segments: ParsedSegment[] = [];
  const execLines: ExecutableGcodeLine[] = [];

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
  let currentPart: string | undefined;
  let currentLayer: string | undefined;
  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('; @PART:')) {
      const payload = trimmed.slice('; @PART:'.length).trim();
      const sep = payload.indexOf('|');
      if (sep >= 0) {
        currentPart = payload.slice(0, sep).trim() || undefined;
        currentLayer = payload.slice(sep + 1).trim() || undefined;
      } else {
        currentPart = payload || undefined;
      }
      continue;
    }
    const clean = trimmed.split(';')[0].replace(/\(.*?\)/g, '').trim();
    if (!clean) continue;
    execLineIdx++;
    execLines.push({ execNum: execLineIdx, text: clean });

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
          partLabel: currentPart,
          layerName: currentLayer,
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
    execLines,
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
    activeLineIndex?: number;
    activeLineText?: string;
    jobLineCurrent?: number;
    jobLineTotal?: number;
  } | null;
  liveCutMeta?: LiveCutMeta | null;
}

export const IphoneLiveCutSim: React.FC<IphoneLiveCutSimProps> = ({
  job,
  liveTelemetry,
  liveCutMeta,
}) => {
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

  // Target segment index synchronized accurately with job.currentLine & job.progressPct (never drifts on decimated feeds!)
  const liveTargetSegIdx = useMemo(() => {
    const segs = toolpath.segments;
    if (segs.length === 0) return 0;
    if (job.status === 'completed') return segs.length;
    if (job.currentLine <= 0 && job.progressPct <= 0) return 0;

    // Exact executable line match when toolpath line count matches GRBL totalLines
    const totalsMatch =
      job.totalLines > 0 &&
      Math.abs(toolpath.totalLines - job.totalLines) <= Math.max(4, job.totalLines * 0.05);

    if (totalsMatch && job.currentLine > 0) {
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

    // Proportional mapping guarantees 0..100% progress synchronization even when live feed is decimated
    const ratio =
      job.totalLines > 0 && job.currentLine > 0
        ? Math.max(0, Math.min(1, job.currentLine / job.totalLines))
        : Math.max(0, Math.min(1, job.progressPct / 100));
    return Math.round(ratio * segs.length);
  }, [toolpath.segments, toolpath.totalLines, job.currentLine, job.totalLines, job.progressPct, job.status]);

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

  const activePartLabel =
    (!replayMode ? liveCutMeta?.activePartLabel : undefined) || activeSegment?.partLabel || undefined;
  const activeLayerName =
    (!replayMode ? liveCutMeta?.activeLayerName : undefined) || activeSegment?.layerName || undefined;

  const headPos = useMemo(() => {
    if (activeSegment) {
      const total = toolpath.segments.length;
      const frac = activeIdx >= total ? 1 : Math.max(0, Math.min(1, activeProgressFloat - activeIdx));
      return {
        x: activeSegment.fromX + (activeSegment.toX - activeSegment.fromX) * frac,
        y: activeSegment.fromY + (activeSegment.toY - activeSegment.fromY) * frac,
        firing:
          activeIdx < total &&
          (activeSegment.type !== 'rapid' ||
            Boolean(!replayMode && liveTelemetry && liveTelemetry.liveSpindleS > 0)),
      };
    }
    if (liveTelemetry) {
      return {
        x: Number.isFinite(liveTelemetry.wposX) ? liveTelemetry.wposX : 0,
        y: Number.isFinite(liveTelemetry.wposY) ? liveTelemetry.wposY : 0,
        firing: liveTelemetry.liveSpindleS > 0,
      };
    }
    return { x: 0, y: 0, firing: false };
  }, [replayMode, liveTelemetry, activeSegment, activeIdx, activeProgressFloat, toolpath.segments.length]);

  const droDisplayPos = useMemo(() => {
    if (
      !replayMode &&
      liveTelemetry &&
      liveTelemetry.jobRunning &&
      Number.isFinite(liveTelemetry.wposX) &&
      Number.isFinite(liveTelemetry.wposY)
    ) {
      return { x: liveTelemetry.wposX, y: liveTelemetry.wposY };
    }
    return { x: headPos.x, y: headPos.y };
  }, [replayMode, liveTelemetry, headPos.x, headPos.y]);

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

      // 1) Draw all paths, highlighting the exact part currently being cut!
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const segs = toolpath.segments;
      const cutIdx = Math.floor(activeProgressFloat);
      const currentPart = activePartLabel;

      let partMinX = Infinity;
      let partMinY = Infinity;
      let partMaxX = -Infinity;
      let partMaxY = -Infinity;

      if (segs.length > 3500) {
        // High-performance batched rendering for dense wood photo rasters (>3500 segments)
        if (showRapids) {
          ctx.setLineDash([3, 4]);
          ctx.strokeStyle = 'rgba(148,163,184,0.16)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          for (let i = 0; i < segs.length; i++) {
            const seg = segs[i];
            if (seg.type !== 'rapid') continue;
            ctx.moveTo(toX(seg.fromX), toY(seg.fromY));
            ctx.lineTo(toX(seg.toX), toY(seg.toY));
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Pending (all non-rapid >= cutIdx)
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        for (let i = Math.max(0, cutIdx); i < segs.length; i++) {
          const seg = segs[i];
          if (seg.type === 'rapid') continue;
          ctx.moveTo(toX(seg.fromX), toY(seg.fromY));
          ctx.lineTo(toX(seg.toX), toY(seg.toY));
          if (currentPart && seg.partLabel === currentPart) {
            partMinX = Math.min(partMinX, seg.fromX, seg.toX);
            partMinY = Math.min(partMinY, seg.fromY, seg.toY);
            partMaxX = Math.max(partMaxX, seg.fromX, seg.toX);
            partMaxY = Math.max(partMaxY, seg.fromY, seg.toY);
          }
        }
        ctx.stroke();

        // Done engrave
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        const doneEnd = Math.min(cutIdx, segs.length);
        for (let i = 0; i < doneEnd; i++) {
          const seg = segs[i];
          if (seg.type !== 'engrave') continue;
          ctx.moveTo(toX(seg.fromX), toY(seg.fromY));
          ctx.lineTo(toX(seg.toX), toY(seg.toY));
        }
        ctx.stroke();

        // Done cut
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        for (let i = 0; i < doneEnd; i++) {
          const seg = segs[i];
          if (seg.type !== 'cut') continue;
          ctx.moveTo(toX(seg.fromX), toY(seg.fromY));
          ctx.lineTo(toX(seg.toX), toY(seg.toY));
        }
        ctx.stroke();
      } else {
        for (let i = 0; i < segs.length; i++) {
          const seg = segs[i];
          if (seg.type === 'rapid' && !showRapids) continue;

          const done = i < cutIdx;
          const isActivePart = Boolean(currentPart) && seg.partLabel === currentPart && seg.type !== 'rapid';
          if (isActivePart) {
            partMinX = Math.min(partMinX, seg.fromX, seg.toX);
            partMinY = Math.min(partMinY, seg.fromY, seg.toY);
            partMaxX = Math.max(partMaxX, seg.fromX, seg.toX);
            partMaxY = Math.max(partMaxY, seg.fromY, seg.toY);
          }

          ctx.beginPath();
          ctx.moveTo(toX(seg.fromX), toY(seg.fromY));
          ctx.lineTo(toX(seg.toX), toY(seg.toY));

          if (seg.type === 'rapid') {
            ctx.setLineDash([3, 4]);
            ctx.strokeStyle = done ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.12)';
            ctx.lineWidth = 0.9;
          } else {
            ctx.setLineDash([]);
            if (isActivePart && !done) {
              ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
              ctx.lineWidth = 2.1;
            } else if (done) {
              ctx.strokeStyle = isActivePart ? '#fb923c' : seg.type === 'cut' ? '#f43f5e' : '#38bdf8';
              ctx.lineWidth = isActivePart ? 2.5 : seg.type === 'cut' ? 2.1 : 1.5;
            } else {
              ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
              ctx.lineWidth = 1.05;
            }
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      if (currentPart && Number.isFinite(partMinX) && partMaxX > partMinX && partMaxY > partMinY) {
        const bx = toX(partMinX) - 4;
        const by = toY(partMaxY) - 4;
        const bw = (partMaxX - partMinX) * scale + 8;
        const bh = (partMaxY - partMinY) * scale + 8;
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
        ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeRect(bx, by, bw, bh);
        ctx.restore();
      }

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
    activePartLabel,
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

  // Exact executing G-Code line number & 5-line scrolling live code context window
  const liveGcodeContext = useMemo(() => {
    const execLines = toolpath.execLines;
    const totalExec = Math.max(
      1,
      (!replayMode && (liveTelemetry?.jobLineTotal || job.totalLines)) || execLines.length
    );

    const exactLineNum = replayMode
      ? activeSegment?.lineIndex ?? 0
      : Math.max(
          0,
          liveTelemetry?.jobLineCurrent ??
            job.currentLine ??
            activeSegment?.lineIndex ??
            0
        );

    // Map exact GRBL line into our parsed execLines array (handles both full & compacted G-Code seamlessly)
    let matchedArrIdx = -1;
    if (execLines.length > 0) {
      if (exactLineNum > 0) {
        const totalsClose = Math.abs(execLines.length - totalExec) <= Math.max(4, totalExec * 0.06);
        matchedArrIdx = totalsClose
          ? Math.min(execLines.length - 1, Math.max(0, exactLineNum - 1))
          : Math.min(
              execLines.length - 1,
              Math.max(0, Math.round((exactLineNum / totalExec) * (execLines.length - 1)))
            );
      } else if (activeSegment) {
        matchedArrIdx = Math.min(execLines.length - 1, Math.max(0, activeSegment.lineIndex - 1));
      } else {
        matchedArrIdx = 0;
      }
    }

    const activeCommandText =
      (!replayMode && liveTelemetry?.activeLineText?.trim()) ||
      (matchedArrIdx >= 0 ? execLines[matchedArrIdx]?.text : '') ||
      activeSegment?.lineText ||
      'Aguardando início do corte...';

    // Build compact 5-line window centered on the exact executing line
    const windowRows: Array<{ lineNum: number; text: string; isCurrent: boolean; isDone: boolean }> = [];
    if (execLines.length > 0 && matchedArrIdx >= 0) {
      const start = Math.max(0, matchedArrIdx - 2);
      const end = Math.min(execLines.length - 1, start + 4);
      const adjStart = Math.max(0, end - 4);
      const scaleFactor = totalExec / Math.max(1, execLines.length);
      const totalsClose = Math.abs(execLines.length - totalExec) <= Math.max(4, totalExec * 0.06);

      for (let i = adjStart; i <= end; i++) {
        const isCurrent = i === matchedArrIdx;
        const displayNum =
          isCurrent && exactLineNum > 0
            ? exactLineNum
            : totalsClose
              ? execLines[i].execNum
              : Math.max(1, Math.round(execLines[i].execNum * scaleFactor));
        const displayText =
          isCurrent && !replayMode && liveTelemetry?.activeLineText?.trim()
            ? liveTelemetry.activeLineText.trim()
            : execLines[i].text;
        windowRows.push({
          lineNum: displayNum,
          text: displayText,
          isCurrent,
          isDone: i < matchedArrIdx,
        });
      }
    }

    return {
      exactLineNum,
      totalExec,
      activeCommandText,
      windowRows,
    };
  }, [
    toolpath.execLines,
    replayMode,
    liveTelemetry?.jobLineCurrent,
    liveTelemetry?.jobLineTotal,
    liveTelemetry?.activeLineText,
    job.currentLine,
    job.totalLines,
    activeSegment,
  ]);

  return (
    <div className="space-y-2.5">
      {/* Canvas Container */}
      <div
        ref={containerRef}
        className="relative w-full h-64 rounded-2xl overflow-hidden border border-slate-700/80 bg-[#070b12]"
      >
        <canvas ref={canvasRef} className="w-full h-full block" />

        {/* Top-left Status Badge + Sheet Number */}
        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 max-w-[65%]">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/85 border border-slate-800 backdrop-blur-sm text-[10px] font-mono">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                !replayMode && job.status === 'running'
                  ? 'bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse'
                  : !replayMode && job.status === 'paused'
                    ? 'bg-amber-400'
                    : 'bg-sky-400'
              }`}
            />
            <span className="font-bold text-slate-200 truncate">
              {!replayMode
                ? job.status === 'running'
                  ? 'AO VIVO'
                  : job.status === 'paused'
                    ? 'PAUSADO'
                    : 'NA FILA'
                : 'REPLAY'}
              {liveCutMeta && liveCutMeta.sheetCount > 0
                ? ` · CHAPA ${liveCutMeta.sheetIndex + 1}/${liveCutMeta.sheetCount}`
                : ''}
            </span>
          </div>
          {activePartLabel && (
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-950/90 border border-cyan-500/50 text-[10px] text-cyan-200 font-medium truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0 animate-pulse" />
              <span className="truncate">
                Cortando: <strong className="text-white">{activePartLabel}</strong>
                {activeLayerName ? ` · ${activeLayerName}` : ''}
              </span>
            </div>
          )}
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

        {/* Bottom Live Coordinates & Active Part/G-Code Line */}
        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/85 border border-slate-800/90 backdrop-blur-sm text-[10px] font-mono">
          <span className="text-emerald-300 font-semibold shrink-0 tabular-nums">
            X:{droDisplayPos.x.toFixed(1)} Y:{droDisplayPos.y.toFixed(1)} mm
          </span>
          <span className="text-slate-300 truncate">
            {activePartLabel
              ? `${activePartLabel}${activeLayerName ? ` (${activeLayerName})` : ''}`
              : activeSegment
                ? activeSegment.lineText
                : 'Aguardando movimento...'}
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
              Linha {liveGcodeContext.exactLineNum} / {liveGcodeContext.totalExec}
            </span>
            <span className="text-emerald-300 font-bold">{pctShown}%</span>
          </div>
        </div>
      )}

      {/* Exact Live G-Code Executing Line Inspector (5-line scrolling window) */}
      <div className="rounded-xl bg-[#070b13] border border-slate-800/95 overflow-hidden">
        <div className="px-2.5 py-1.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5 truncate">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                !replayMode && job.status === 'running'
                  ? 'bg-orange-400 animate-pulse'
                  : 'bg-emerald-400'
              }`}
            />
            {!replayMode && job.status === 'running'
              ? `Executando Linha #${liveGcodeContext.exactLineNum}`
              : !replayMode && job.status === 'paused'
                ? `Pausado na Linha #${liveGcodeContext.exactLineNum}`
                : `Prévia G-Code (${liveGcodeContext.totalExec} linhas)`}
          </span>
          <span className="text-[10px] font-mono text-emerald-300 font-semibold truncate max-w-[48%]">
            {liveGcodeContext.activeCommandText}
          </span>
        </div>

        {liveGcodeContext.windowRows.length > 0 ? (
          <div className="py-1 font-mono text-[10.5px] leading-snug">
            {liveGcodeContext.windowRows.map((row) => (
              <div
                key={`${row.lineNum}-${row.text}`}
                className={`px-2.5 py-0.5 flex items-center gap-2 ${
                  row.isCurrent
                    ? 'bg-orange-500/18 border-l-2 border-orange-400 text-white font-bold'
                    : row.isDone
                      ? 'text-slate-500 border-l-2 border-transparent'
                      : 'text-slate-400 border-l-2 border-transparent'
                }`}
              >
                <span
                  className={`w-12 shrink-0 tabular-nums text-right ${
                    row.isCurrent ? 'text-orange-300' : 'text-slate-600'
                  }`}
                >
                  {row.isCurrent ? `▶ ${row.lineNum}` : row.lineNum}
                </span>
                <span className="truncate flex-1">{row.text}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="px-3 py-2 font-mono text-[11px] text-slate-400">
            {liveGcodeContext.activeCommandText}
          </div>
        )}
      </div>
    </div>
  );
};
