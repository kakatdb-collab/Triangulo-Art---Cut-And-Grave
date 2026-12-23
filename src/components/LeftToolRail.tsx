import React, { useEffect, useRef, useState } from 'react';
import {
  Anchor,
  Circle,
  Grid3X3,
  ImageUp,
  PenTool,
  Pencil,
  QrCode,
  Ruler,
  Shapes,
  Spline,
  Square,
  Type,
  Waypoints,
  X,
} from 'lucide-react';
import { DrawToolMode, LayerRole } from '../types/cad';
import {
  SHAPE_LIBRARY,
  SHAPE_LIBRARY_CATEGORIES,
  ShapePresetDef,
} from '../engine/shapesLibrary';

interface LeftToolRailProps {
  activeTool: DrawToolMode;
  drawRole: LayerRole;
  onChangeDrawRole: (role: LayerRole) => void;
  onSelectTool: (tool: DrawToolMode) => void;
  onTriggerImport: () => void;
  onInsertShape: (preset: ShapePresetDef, role: LayerRole) => void;
  onAddText: () => void;
  onOpenQrModal: () => void;
  onOpenCalibrationModal: () => void;
}

type OpenPopover = 'none' | 'shapes' | 'insert' | 'pen';

export const LeftToolRail: React.FC<LeftToolRailProps> = ({
  activeTool,
  drawRole,
  onChangeDrawRole,
  onSelectTool,
  onTriggerImport,
  onInsertShape,
  onAddText,
  onOpenQrModal,
  onOpenCalibrationModal,
}) => {
  const [popover, setPopover] = useState<OpenPopover>('none');
  const [shapeRole, setShapeRole] = useState<LayerRole>('cut');
  const railRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (popover === 'none') return;
    const onDocDown = (e: MouseEvent) => {
      if (railRef.current && !railRef.current.contains(e.target as Node)) {
        setPopover('none');
      }
    };
    window.addEventListener('mousedown', onDocDown);
    return () => window.removeEventListener('mousedown', onDocDown);
  }, [popover]);

  const isInsertActive =
    activeTool === 'rect' ||
    activeTool === 'ellipse' ||
    activeTool === 'arc-3pt' ||
    activeTool === 'arc-center';
  const isPenActive = activeTool === 'pen' || activeTool === 'pencil';

  const railBtnClass = (active: boolean) =>
    `w-full py-2 px-1 rounded-md flex flex-col items-center justify-center gap-0.5 text-[9px] leading-tight transition-colors ${
      active
        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
        : 'text-muted hover:text-[var(--text-primary)] hover:bg-white/5'
    }`;

  return (
    <div
      ref={railRef}
      className="relative w-[56px] shrink-0 border-r border-hairline surface-panel flex flex-col items-center py-2 px-1 gap-1 z-30 select-none"
    >
      <button
        type="button"
        onClick={() => {
          setPopover('none');
          onTriggerImport();
        }}
        className={railBtnClass(false)}
        title="Importar SVG, DXF, 3MF, .LAC ou Imagem"
      >
        <ImageUp className="w-4 h-4" />
        <span>Importar</span>
      </button>

      <button
        type="button"
        onClick={() => setPopover((p) => (p === 'shapes' ? 'none' : 'shapes'))}
        className={railBtnClass(popover === 'shapes')}
        title="Biblioteca de Formas e Ícones Vetoriais"
      >
        <Shapes className="w-4 h-4" />
        <span>Formas</span>
      </button>

      <button
        type="button"
        onClick={() => setPopover((p) => (p === 'insert' ? 'none' : 'insert'))}
        className={railBtnClass(popover === 'insert' || isInsertActive)}
        title="Inserir Retângulo (R), Elipse (O), Arco 3 Pontos (A), Arco Central (Alt+A)"
      >
        <Square className="w-4 h-4" />
        <span>Inserir</span>
      </button>

      <button
        type="button"
        onClick={() => setPopover((p) => (p === 'pen' ? 'none' : 'pen'))}
        className={railBtnClass(popover === 'pen' || isPenActive)}
        title="Caneta Vetorial (P) e Lápis à Mão Livre (Shift+P)"
      >
        <PenTool className="w-4 h-4" />
        <span>Caneta</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setPopover('none');
          onAddText();
        }}
        className={railBtnClass(false)}
        title="Adicionar Texto Vetorial (T)"
      >
        <Type className="w-4 h-4" />
        <span>Texto</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setPopover('none');
          onSelectTool(activeTool === 'measure' ? 'edit' : 'measure');
        }}
        className={railBtnClass(activeTool === 'measure')}
        title="Régua / Paquímetro CAD 2D — medir peças, furos e encaixes (M)"
      >
        <Ruler className="w-4 h-4" />
        <span>Régua</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setPopover('none');
          onSelectTool(activeTool === 'node-edit' ? 'edit' : 'node-edit');
        }}
        className={railBtnClass(activeTool === 'node-edit')}
        title="Editor de Nós — arrastar vértices, inserir (+), suavizar (duplo clique) e remover"
      >
        <Waypoints className="w-4 h-4" />
        <span>Nós</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setPopover('none');
          onSelectTool(activeTool === 'tabs-edit' ? 'edit' : 'tabs-edit');
        }}
        className={railBtnClass(activeTool === 'tabs-edit')}
        title="Pontes / Tabs Manuais — clique no contorno de corte p/ adicionar ou remover pontes"
      >
        <Anchor className="w-4 h-4" />
        <span>Pontes</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setPopover('none');
          onOpenQrModal();
        }}
        className={railBtnClass(false)}
        title="Gerar Código QR (URL, Wi-Fi, Contato) ou Código de Barras"
      >
        <QrCode className="w-4 h-4" />
        <span>Cód. QR</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setPopover('none');
          onOpenCalibrationModal();
        }}
        className={railBtnClass(false)}
        title="Calibração de Materiais — Matriz Potência × Velocidade"
      >
        <Grid3X3 className="w-4 h-4" />
        <span className="text-center">Calibrar</span>
      </button>

      {/* Active Drawing Role Pill when in Draw Mode */}
      {(isInsertActive || isPenActive) && (
        <div className="mt-auto pt-2 border-t border-hairline w-full flex flex-col items-center gap-1">
          <span className="text-[8px] uppercase text-muted">Camada</span>
          {(['cut', 'engrave', 'score'] as LayerRole[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onChangeDrawRole(r)}
              className={`w-full py-0.5 rounded text-[8px] font-semibold border transition-colors ${
                drawRole === r
                  ? r === 'cut'
                    ? 'border-red-500 bg-red-500/20 text-red-300'
                    : r === 'engrave'
                    ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                    : 'border-sky-500 bg-sky-500/20 text-sky-300'
                  : 'border-transparent text-muted hover:bg-white/5'
              }`}
              title={`Desenhar na camada ${r === 'cut' ? 'Corte' : r === 'engrave' ? 'Gravação' : 'Marcação'}`}
            >
              {r === 'cut' ? 'Corte' : r === 'engrave' ? 'Grava' : 'Marca'}
            </button>
          ))}
        </div>
      )}

      {/* === POPOVER: Biblioteca de Formas === */}
      {popover === 'shapes' && (
        <div className="absolute left-[60px] top-2 w-[280px] max-h-[76vh] rounded-xl border border-hairline surface-panel shadow-2xl flex flex-col overflow-hidden z-40">
          <div className="px-3 py-2 border-b border-hairline flex items-center justify-between">
            <span className="text-xs font-semibold">Formas e Ícones</span>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Camada da forma"
                value={shapeRole}
                onChange={(e) => setShapeRole(e.target.value as LayerRole)}
                className="text-[10px] px-1.5 py-0.5 rounded border border-hairline bg-[var(--bg-elevated)]"
              >
                <option value="cut">Corte</option>
                <option value="engrave">Gravação</option>
                <option value="score">Marcação</option>
              </select>
              <button
                type="button"
                onClick={() => setPopover('none')}
                className="p-0.5 rounded hover:bg-white/10 text-muted"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3 overflow-y-auto space-y-3.5">
            {SHAPE_LIBRARY_CATEGORIES.map((cat) => {
              const items = SHAPE_LIBRARY.filter((s) => s.category === cat);
              return (
                <div key={cat}>
                  <div className="text-[11px] font-semibold text-muted mb-1.5">{cat}</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {items.map((preset) => {
                      const raw = preset.buildPaths();
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            onInsertShape(preset, shapeRole);
                            setPopover('none');
                          }}
                          title={`${preset.name} (${preset.defaultSizeMm}mm)`}
                          className="aspect-square rounded-md border border-hairline bg-[var(--bg-elevated)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] p-1.5 flex items-center justify-center transition-colors group"
                        >
                          <svg viewBox="0 0 1 1" className="w-full h-full">
                            {raw.map((rp, idx) => {
                              const d = rp.points
                                .map((pt, pi) => `${pi === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`)
                                .join(' ');
                              return (
                                <path
                                  key={idx}
                                  d={rp.closed ? `${d} Z` : d}
                                  fill={rp.closed && !rp.isHole ? 'currentColor' : 'none'}
                                  fillOpacity={rp.closed && !rp.isHole ? 0.18 : 0}
                                  stroke="currentColor"
                                  strokeWidth={0.055}
                                  strokeLinejoin="round"
                                  strokeLinecap="round"
                                  className="text-slate-200 group-hover:text-[var(--accent)]"
                                />
                              );
                            })}
                          </svg>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* === POPOVER: Inserir Primitivas === */}
      {popover === 'insert' && (
        <div className="absolute left-[60px] top-[98px] w-[215px] rounded-lg border border-hairline surface-panel shadow-2xl p-1.5 space-y-0.5 z-40 text-xs">
          {(
            [
              { tool: 'rect' as const, label: 'Retângulo', key: 'R', icon: Square },
              { tool: 'ellipse' as const, label: 'Elipse / Círculo', key: 'O', icon: Circle },
              { tool: 'arc-3pt' as const, label: 'Arco de Três Pontos', key: 'A', icon: Spline },
              { tool: 'arc-center' as const, label: 'Arco de Ponto Central', key: 'Alt+A', icon: Spline },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.tool}
                type="button"
                onClick={() => {
                  onSelectTool(item.tool);
                  setPopover('none');
                }}
                className={`w-full px-2.5 py-2 rounded-md flex items-center justify-between transition-colors ${
                  activeTool === item.tool
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                    : 'hover:bg-white/5 text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </span>
                <kbd className="text-[10px] font-mono text-muted">{item.key}</kbd>
              </button>
            );
          })}
        </div>
      )}

      {/* === POPOVER: Caneta & Lápis === */}
      {popover === 'pen' && (
        <div className="absolute left-[60px] top-[148px] w-[195px] rounded-lg border border-hairline surface-panel shadow-2xl p-1.5 space-y-0.5 z-40 text-xs">
          <button
            type="button"
            onClick={() => {
              onSelectTool('pen');
              setPopover('none');
            }}
            className={`w-full px-2.5 py-2 rounded-md flex items-center justify-between transition-colors ${
              activeTool === 'pen'
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                : 'hover:bg-white/5'
            }`}
          >
            <span className="flex items-center gap-2">
              <PenTool className="w-3.5 h-3.5" />
              Caneta (Polilinha)
            </span>
            <kbd className="text-[10px] font-mono text-muted">P</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectTool('pencil');
              setPopover('none');
            }}
            className={`w-full px-2.5 py-2 rounded-md flex items-center justify-between transition-colors ${
              activeTool === 'pencil'
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                : 'hover:bg-white/5'
            }`}
          >
            <span className="flex items-center gap-2">
              <Pencil className="w-3.5 h-3.5" />
              Lápis (Mão Livre)
            </span>
            <kbd className="text-[10px] font-mono text-muted">Shift+P</kbd>
          </button>
        </div>
      )}
    </div>
  );
};
