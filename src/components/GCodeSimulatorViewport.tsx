import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Maximize2, Pause, Play, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { GCodeProgram, MachineProfile, ThemeId } from '../types/cad';

export interface GCodeSimHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
}

interface GCodeSimulatorViewportProps {
  program: GCodeProgram;
  machine: MachineProfile;
  theme: ThemeId;
}

export const GCodeSimulatorViewport = forwardRef<GCodeSimHandle, GCodeSimulatorViewportProps>(
  function GCodeSimulatorViewport({ program, machine, theme }, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const [playing, setPlaying] = useState(false);
    const [progress, setProgress] = useState(0); // 0 .. program.segments.length
    const [speedMult, setSpeedMult] = useState(15);
    const [zoom, setZoom] = useState(1);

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

  const totalSegs = program.segments.length;

  useEffect(() => {
    setPlaying(false);
    setProgress(totalSegs);
  }, [program, totalSegs]);

  useEffect(() => {
    if (!playing || totalSegs === 0) return;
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
  }, [playing, speedMult, totalSegs]);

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

      const pad = 42;
      const bottomReserve = 82;
      const availW = Math.max(80, w - pad * 2);
      const availH = Math.max(80, h - pad - bottomReserve);
      const baseScale = Math.min(availW / machine.bedWidthMm, availH / machine.bedHeightMm);
      const scale = baseScale * zoom;
      const ox = (w - machine.bedWidthMm * scale) / 2;
      const oy = pad * 0.6 + (availH - machine.bedHeightMm * scale) / 2;

      // In GRBL machine coordinates, Y=0 is bottom-left!
      const toX = (mx: number) => ox + mx * scale;
      const toY = (my: number) => oy + (machine.bedHeightMm - my) * scale;

      // Machine bed
      ctx.fillStyle = bedFill;
      ctx.fillRect(ox, oy, machine.bedWidthMm * scale, machine.bedHeightMm * scale);
      ctx.strokeStyle = bedBorder;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(ox, oy, machine.bedWidthMm * scale, machine.bedHeightMm * scale);

      // Draw remaining toolpath dimly
      const currentIdx = Math.floor(progress);
      for (let i = 0; i < program.segments.length; i++) {
        const seg = program.segments[i];
        const done = i < currentIdx;

        ctx.beginPath();
        ctx.moveTo(toX(seg.from.x), toY(seg.from.y));
        ctx.lineTo(toX(seg.to.x), toY(seg.to.y));

        if (seg.type === 'rapid') {
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = done ? 'rgba(148,163,184,0.38)' : 'rgba(148,163,184,0.14)';
          ctx.lineWidth = 1;
        } else {
          ctx.setLineDash([]);
          const baseColor =
            seg.type === 'cut' ? '#ef4444' : seg.type === 'engrave' ? '#3b82f6' : '#10b981';
          ctx.strokeStyle = done ? baseColor : 'rgba(148,163,184,0.22)';
          ctx.lineWidth = done ? 1.8 : 1;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw active segment & animated laser head
      const activeSeg = program.segments[Math.min(currentIdx, Math.max(0, totalSegs - 1))];
      if (activeSeg) {
        const frac = currentIdx >= totalSegs ? 1 : progress - currentIdx;
        const hx = activeSeg.from.x + (activeSeg.to.x - activeSeg.from.x) * frac;
        const hy = activeSeg.from.y + (activeSeg.to.y - activeSeg.from.y) * frac;

        if (activeSeg.type !== 'rapid') {
          ctx.beginPath();
          ctx.moveTo(toX(activeSeg.from.x), toY(activeSeg.from.y));
          ctx.lineTo(toX(hx), toY(hy));
          ctx.strokeStyle = accent;
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }

        // Virtual TC20 laser head crosshair
        const sx = toX(hx);
        const sy = toY(hy);
        ctx.strokeStyle = activeSeg.powerPct > 0 ? '#f97316' : '#94a3b8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 8, 0, Math.PI * 2);
        ctx.stroke();

        if (activeSeg.powerPct > 0) {
          ctx.fillStyle = '#38bdf8'; // 450nm blue diode spot
          ctx.beginPath();
          ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Origin indicator (0,0 bottom-left GRBL)
      ctx.fillStyle = textMuted;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText('Origem GRBL (0,0)', ox, oy + machine.bedHeightMm * scale + 14);
    };

    draw();
    const obs = new ResizeObserver(draw);
    obs.observe(container);
    return () => obs.disconnect();
  }, [program, machine, progress, theme, totalSegs, zoom]);

  const activeSeg = program.segments[Math.min(Math.floor(progress), Math.max(0, totalSegs - 1))];
  const criticalLint = program.lintIssues.filter((i) => i.severity === 'critical');

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden">
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Top status bar: Live DRO & UGS Linter verdict */}
      <div
        className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border text-xs"
        style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-center gap-3 font-mono tabular-nums">
          <span>
            X <strong className="text-[var(--text-primary)]">{(activeSeg?.to.x ?? 0).toFixed(1)}</strong>
          </span>
          <span>
            Y <strong className="text-[var(--text-primary)]">{(activeSeg?.to.y ?? 0).toFixed(1)}</strong>
          </span>
          <span>
            Z <strong className="text-[var(--text-primary)]">{(activeSeg?.z ?? 0).toFixed(1)}</strong>
          </span>
          <span className="text-subtle">·</span>
          <span className="text-muted">F {activeSeg?.feedMmMin ?? 0} mm/min</span>
          <span className="text-subtle">·</span>
          <span className={activeSeg && activeSeg.powerPct > 0 ? 'text-[var(--accent)] font-medium' : 'text-muted'}>
            Laser {activeSeg?.powerPct ?? 0}%
          </span>
        </div>

        <div className="flex items-center gap-2">
          {criticalLint.length === 0 ? (
            <span className="flex items-center gap-1.5 text-[var(--success)]">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Linter G-Code Aprovado ({program.lines.length} linhas)
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-[var(--danger)] font-medium">
              <AlertTriangle className="w-3.5 h-3.5" />
              {criticalLint[0].message}
            </span>
          )}
        </div>
      </div>

      {/* Bottom playback controls dock */}
      <div
        className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 px-4 py-2 rounded-xl border shadow-lg text-xs max-w-[94%]"
        style={{ backgroundColor: 'var(--bg-panel)', borderColor: 'var(--border-hairline)' }}
      >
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
          className="w-40 sm:w-56 accent-[var(--accent)]"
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
          <span className="text-[11px] text-muted tabular-nums w-9 text-center">{Math.round(zoom * 100)}%</span>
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
});
