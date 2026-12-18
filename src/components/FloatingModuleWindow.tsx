import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, GripHorizontal, Minimize2, X } from 'lucide-react';
import {
  buildDetachedModuleUrl,
  DETACHABLE_MODULE_MAP,
  DetachableModuleId,
} from '../engine/dualMonitorSync';

interface FloatingModuleWindowProps {
  moduleId: DetachableModuleId;
  zIndex: number;
  initialX: number;
  initialY: number;
  onFocus: () => void;
  onDockBack: () => void;
  children: React.ReactNode;
}

export const FloatingModuleWindow: React.FC<FloatingModuleWindowProps> = ({
  moduleId,
  zIndex,
  initialX,
  initialY,
  onFocus,
  onDockBack,
  children,
}) => {
  const meta = DETACHABLE_MODULE_MAP[moduleId];
  const [pos, setPos] = useState(() => ({
    x: Math.max(16, Math.min(window.innerWidth - Math.min(meta.defaultWidth, window.innerWidth - 32), initialX)),
    y: Math.max(56, Math.min(window.innerHeight - 240, initialY)),
  }));
  const [size, setSize] = useState(() => ({
    w: Math.min(meta.defaultWidth, Math.max(340, window.innerWidth - 48)),
    h: Math.min(meta.defaultHeight, Math.max(260, window.innerHeight - 120)),
  }));
  const [minimized, setMinimized] = useState(false);

  const interactionRef = useRef<
    | null
    | {
        mode: 'drag';
        startMouseX: number;
        startMouseY: number;
        origX: number;
        origY: number;
      }
    | {
        mode: 'resize';
        startMouseX: number;
        startMouseY: number;
        origW: number;
        origH: number;
      }
  >(null);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const active = interactionRef.current;
      if (!active) return;
      if (active.mode === 'drag') {
        const dx = e.clientX - active.startMouseX;
        const dy = e.clientY - active.startMouseY;
        setPos({
          x: Math.max(8, Math.min(window.innerWidth - 180, active.origX + dx)),
          y: Math.max(48, Math.min(window.innerHeight - 52, active.origY + dy)),
        });
      } else {
        const dx = e.clientX - active.startMouseX;
        const dy = e.clientY - active.startMouseY;
        setSize({
          w: Math.max(320, Math.min(window.innerWidth - 24, active.origW + dx)),
          h: Math.max(240, Math.min(window.innerHeight - 72, active.origH + dy)),
        });
      }
    };

    const handlePointerUp = () => {
      interactionRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  const secondMonitorUrl = buildDetachedModuleUrl(moduleId);

  return (
    <div
      onPointerDown={onFocus}
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.w}px`,
        height: minimized ? '40px' : `${size.h}px`,
        zIndex,
      }}
      className="fixed flex flex-col rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl overflow-hidden select-none"
    >
      {/* Draggable Window Title Bar */}
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button, a')) return;
          onFocus();
          interactionRef.current = {
            mode: 'drag',
            startMouseX: e.clientX,
            startMouseY: e.clientY,
            origX: pos.x,
            origY: pos.y,
          };
        }}
        className="h-10 shrink-0 px-3 border-b border-hairline bg-[var(--bg-elevated)] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-4 h-4 text-subtle shrink-0" />
          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
            {meta.label}
          </span>
          <span className="text-[10px] text-subtle hidden sm:inline">Flutuante</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <a
            href={secondMonitorUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir este módulo em nova janela para arrastar ao 2º monitor"
            className="h-7 px-2 rounded-md border border-hairline bg-[var(--bg-panel)] hover:bg-[var(--bg-app)] text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-3 h-3 text-[var(--accent)]" />
            <span>2º Monitor</span>
          </a>
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            title={minimized ? 'Expandir janela' : 'Recolher janela'}
            className="h-7 w-7 rounded-md hover:bg-[var(--bg-panel)] text-muted hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDockBack}
            title="Acoplar novamente no estúdio"
            className="h-7 w-7 rounded-md hover:bg-red-500/15 text-muted hover:text-red-400 inline-flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Module Body */}
      {!minimized && (
        <div className="flex-1 min-h-0 relative overflow-auto select-text bg-[var(--bg-app)]">
          {children}
        </div>
      )}

      {/* Bottom-Right Resize Grip */}
      {!minimized && (
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            onFocus();
            interactionRef.current = {
              mode: 'resize',
              startMouseX: e.clientX,
              startMouseY: e.clientY,
              origW: size.w,
              origH: size.h,
            };
          }}
          title="Arraste para redimensionar"
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-subtle hover:text-[var(--accent)]"
        >
          <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M11 3L3 11M11 7L7 11" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </div>
  );
};
