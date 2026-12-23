import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowRightLeft,
  CircleDot,
  ClipboardPaste,
  Copy,
  CopyPlus,
  FileSpreadsheet,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  Grid2X2,
  Layers2,
  LayoutGrid,
  Link2,
  Link2Off,
  PanelRight,
  Plus,
  Ruler,
  Scissors,
  Sparkles,
  SquareDashedBottom,
  Wrench,
} from 'lucide-react';
import { CadPanel, LayerRole } from '../types/cad';
import { AlignMode, ZOrderAction } from '../engine/cadToolsEngine';

interface ContextualTransformBarProps {
  selectedPanels: CadPanel[];
  hasAnySelection?: boolean;
  clipboardCount?: number;
  clipboardMode?: 'copy' | 'cut' | null;
  sheetCount?: number;
  activeSheetIndex?: number;
  onCopySelected?: () => void;
  onCutSelected?: () => void;
  onPasteClipboard?: () => void;
  onSendSelectedToSheet?: (targetSheetIdx: number, mode: 'move' | 'copy') => void;
  onMultiplyBatch?: (copies: number, scope: 'all-project' | 'active-sheet') => void;
  onMirror: (axis: 'h' | 'v') => void;
  onAlign: (mode: AlignMode) => void;
  onDistribute: (axis: 'horizontal' | 'vertical') => void;
  onZOrder: (action: ZOrderAction) => void;
  onCreateGridArray: (rows: number, cols: number, gapX: number, gapY: number) => void;
  onCreateCircularArray: (count: number, radiusMm: number, totalAngleDeg: number, rotateCopies: boolean) => void;
  onCreateOutline: (offsetMm: number, role: LayerRole) => void;
  onSimplifyPaths: (toleranceMm: number) => void;
  onResizeSelectedNumeric: (nextW: number, nextH: number) => void;
  onMoveSelectedNumeric: (nextX: number, nextY: number) => void;
  onRotateSelected: (deltaDeg: number) => void;
  onApplyCornerRadius: (radiusMm: number) => void;
  onTrueShapeNest?: () => void;
  onOpenSlotResizer?: () => void;
  onOpenCsvBatch?: () => void;
  onApplyDogbones?: () => void;
  onOpenProjectInfo: () => void;
  showObjectsPanel: boolean;
  onToggleObjectsPanel: () => void;
}

type OpenMenu =
  | 'none'
  | 'send-sheet'
  | 'batch-multiply'
  | 'mirror'
  | 'align'
  | 'distribute'
  | 'zorder'
  | 'array-grid'
  | 'array-circle'
  | 'array-pick'
  | 'outline'
  | 'simplify';

export const ContextualTransformBar: React.FC<ContextualTransformBarProps> = ({
  selectedPanels,
  hasAnySelection,
  clipboardCount = 0,
  clipboardMode = null,
  sheetCount = 1,
  activeSheetIndex = 0,
  onCopySelected,
  onCutSelected,
  onPasteClipboard,
  onSendSelectedToSheet,
  onMultiplyBatch,
  onMirror,
  onAlign,
  onDistribute,
  onZOrder,
  onCreateGridArray,
  onCreateCircularArray,
  onCreateOutline,
  onSimplifyPaths,
  onResizeSelectedNumeric,
  onMoveSelectedNumeric,
  onRotateSelected,
  onApplyCornerRadius,
  onTrueShapeNest,
  onOpenSlotResizer,
  onOpenCsvBatch,
  onApplyDogbones,
  onOpenProjectInfo,
  showObjectsPanel,
  onToggleObjectsPanel,
}) => {
  const [menu, setMenu] = useState<OpenMenu>('none');
  const [lockAspect, setLockAspect] = useState(true);
  const barRef = useRef<HTMLDivElement>(null);

  // Array popover state
  const [gridRows, setGridRows] = useState(2);
  const [gridCols, setGridCols] = useState(3);
  const [gridGapX, setGridGapX] = useState(5);
  const [gridGapY, setGridGapY] = useState(5);

  const [circCount, setCircCount] = useState(6);
  const [circRadius, setCircRadius] = useState(40);
  const [circAngle, setCircAngle] = useState(360);
  const [circRotate, setCircRotate] = useState(true);

  // Outline / Simplify / Batch & Send-to-Sheet popover state
  const [outlineMm, setOutlineMm] = useState(3);
  const [outlineRole, setOutlineRole] = useState<LayerRole>('cut');
  const [simplifyTol, setSimplifyTol] = useState(0.5);
  const [sendSheetMode, setSendSheetMode] = useState<'move' | 'copy'>('move');
  const [batchCopies, setBatchCopies] = useState(2);
  const [batchScope, setBatchScope] = useState<'all-project' | 'active-sheet'>('all-project');

  // Local numeric inputs synced with primary selected panel
  const primary = selectedPanels.length === 1 ? selectedPanels[0] : null;
  const hasSel = selectedPanels.length > 0;
  const canClipboard = hasAnySelection ?? hasSel;
  const [wStr, setWStr] = useState('');
  const [hStr, setHStr] = useState('');
  const [xStr, setXStr] = useState('');
  const [yStr, setYStr] = useState('');
  const [rotStr, setRotStr] = useState('0');
  const [radiusStr, setRadiusStr] = useState('0');

  useEffect(() => {
    if (primary) {
      setWStr(primary.widthMm.toFixed(1));
      setHStr(primary.heightMm.toFixed(1));
      setXStr(primary.nestedX.toFixed(1));
      setYStr(primary.nestedY.toFixed(1));
      setRotStr(String(Math.round(primary.rotationDeg ?? 0)));
      setRadiusStr(String(primary.cornerRadiusMm ?? 0));
    } else {
      setWStr('');
      setHStr('');
      setXStr('');
      setYStr('');
      setRotStr('0');
      setRadiusStr('0');
    }
  }, [
    primary?.id,
    primary?.widthMm,
    primary?.heightMm,
    primary?.nestedX,
    primary?.nestedY,
    primary?.rotationDeg,
    primary?.cornerRadiusMm,
  ]);

  useEffect(() => {
    if (menu === 'none') return;
    const onDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setMenu('none');
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [menu]);

  const commitSize = (changed: 'w' | 'h', raw: string) => {
    if (!primary) return;
    const val = parseFloat(raw);
    if (!Number.isFinite(val) || val < 1) return;
    const ratio = primary.widthMm / Math.max(0.1, primary.heightMm);
    if (changed === 'w') {
      const nextH = lockAspect ? val / ratio : primary.heightMm;
      onResizeSelectedNumeric(val, nextH);
    } else {
      const nextW = lockAspect ? val * ratio : primary.widthMm;
      onResizeSelectedNumeric(nextW, val);
    }
  };

  const commitPos = (changed: 'x' | 'y', raw: string) => {
    if (!primary) return;
    const val = parseFloat(raw);
    if (!Number.isFinite(val)) return;
    if (changed === 'x') onMoveSelectedNumeric(val, primary.nestedY);
    else onMoveSelectedNumeric(primary.nestedX, val);
  };

  const commitRot = (raw: string) => {
    if (!primary) return;
    const target = parseFloat(raw);
    if (!Number.isFinite(target)) return;
    const current = primary.rotationDeg ?? 0;
    const delta = target - current;
    if (Math.abs(delta) > 0.05) onRotateSelected(delta);
  };

  const commitRadius = (raw: string) => {
    if (!primary) return;
    const val = parseFloat(raw);
    if (!Number.isFinite(val) || val < 0) return;
    onApplyCornerRadius(val);
  };

  const toolBtn = (active: boolean, disabled = false) =>
    `px-2 py-1 rounded text-[11px] flex items-center gap-1 transition-colors whitespace-nowrap ${
      disabled
        ? 'opacity-35 cursor-not-allowed text-muted'
        : active
        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
        : 'text-muted hover:text-[var(--text-primary)] hover:bg-white/5'
    }`;

  return (
    <div
      ref={barRef}
      className="h-9 shrink-0 border-b border-hairline surface-panel px-2.5 flex items-center justify-between gap-2 text-[11px] relative z-20 select-none"
    >
      {/* Left: Clipboard, Cross-Sheet, Batch & CAD Action Popovers */}
      <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
        {onCopySelected && (
          <button
            type="button"
            disabled={!canClipboard}
            onClick={onCopySelected}
            className={toolBtn(false, !canClipboard)}
            title="Copiar peça(s), texto ou arte selecionada (Ctrl+C)"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Copiar</span>
          </button>
        )}

        {onCutSelected && (
          <button
            type="button"
            disabled={!canClipboard}
            onClick={onCutSelected}
            className={toolBtn(false, !canClipboard)}
            title="Recortar seleção para colar em outra chapa (Ctrl+X)"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Recortar</span>
          </button>
        )}

        {onPasteClipboard && (
          <button
            type="button"
            disabled={clipboardCount === 0}
            onClick={onPasteClipboard}
            className={
              clipboardCount > 0
                ? 'px-2 py-1 rounded text-[11px] flex items-center gap-1 transition-colors whitespace-nowrap bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25 font-semibold'
                : toolBtn(false, true)
            }
            title={
              clipboardCount > 0
                ? `Colar ${clipboardCount} item(ns) (${clipboardMode === 'cut' ? 'recortados' : 'copiados'}) na Chapa ${activeSheetIndex + 1} (Ctrl+V)`
                : 'Colar na chapa ativa (Ctrl+V)'
            }
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>Colar{clipboardCount > 0 ? ` (${clipboardCount})` : ''}</span>
          </button>
        )}

        {onSendSelectedToSheet && (
          <button
            type="button"
            disabled={!canClipboard}
            onClick={() => setMenu((m) => (m === 'send-sheet' ? 'none' : 'send-sheet'))}
            className={toolBtn(menu === 'send-sheet', !canClipboard)}
            title="Mover ou copiar seleção diretamente para outra chapa"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            Chapa
          </button>
        )}

        {onMultiplyBatch && (
          <button
            type="button"
            onClick={() => setMenu((m) => (m === 'batch-multiply' ? 'none' : 'batch-multiply'))}
            className={
              menu === 'batch-multiply'
                ? 'px-2 py-1 rounded text-[11px] flex items-center gap-1 transition-colors whitespace-nowrap bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                : 'px-2 py-1 rounded text-[11px] flex items-center gap-1 transition-colors whitespace-nowrap text-sky-300 hover:bg-sky-500/15 border border-sky-500/30 font-medium'
            }
            title="Multiplicar projeto ou chapa em lote (2×, 3×, ... 50×) com auto-organização nas chapas"
          >
            <CopyPlus className="w-3.5 h-3.5" />
            Lote ×N
          </button>
        )}

        {(onCopySelected || onMultiplyBatch) && (
          <div className="w-px h-4 bg-white/10 mx-1 shrink-0" />
        )}

        {/* Espelhar */}
        <div className="relative">
          <button
            type="button"
            disabled={!hasSel}
            onClick={() => setMenu((m) => (m === 'mirror' ? 'none' : 'mirror'))}
            className={toolBtn(menu === 'mirror', !hasSel)}
            title="Espelhar objeto horizontal ou verticalmente"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            Espelhar
          </button>
        </div>

        {/* Alinhar */}
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => setMenu((m) => (m === 'align' ? 'none' : 'align'))}
          className={toolBtn(menu === 'align', !hasSel)}
          title="Alinhar objetos selecionados ou centralizar na chapa"
        >
          <AlignCenterHorizontal className="w-3.5 h-3.5" />
          Alinhar
        </button>

        {/* Distribuir */}
        <button
          type="button"
          disabled={selectedPanels.length < 3}
          onClick={() => setMenu((m) => (m === 'distribute' ? 'none' : 'distribute'))}
          className={toolBtn(menu === 'distribute', selectedPanels.length < 3)}
          title="Distribuir uniformemente 3 ou mais objetos selecionados"
        >
          <AlignHorizontalDistributeCenter className="w-3.5 h-3.5" />
          Distribuir
        </button>

        {/* Ordem / Camada */}
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => setMenu((m) => (m === 'zorder' ? 'none' : 'zorder'))}
          className={toolBtn(menu === 'zorder', !hasSel)}
          title="Ordem de empilhamento (Trazer para frente / Enviar para trás)"
        >
          <Layers2 className="w-3.5 h-3.5" />
          Ordem
        </button>

        {/* Variedade (Matriz de Grade / Matriz Circular) */}
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => setMenu((m) => (m === 'array-pick' ? 'none' : 'array-pick'))}
          className={toolBtn(
            menu === 'array-pick' || menu === 'array-grid' || menu === 'array-circle',
            !hasSel
          )}
          title="Variedade — Repetir em Matriz de Grade ou Matriz Circular"
        >
          <Grid2X2 className="w-3.5 h-3.5" />
          Variedade
        </button>

        {/* Esboço: Contorno / Simplificar */}
        <button
          type="button"
          disabled={!hasSel}
          onClick={() => setMenu((m) => (m === 'outline' ? 'none' : 'outline'))}
          className={toolBtn(menu === 'outline', !hasSel)}
          title="Criar contorno externo ou interno (Offset em mm)"
        >
          <SquareDashedBottom className="w-3.5 h-3.5" />
          Contorno
        </button>

        <button
          type="button"
          disabled={!hasSel}
          onClick={() => setMenu((m) => (m === 'simplify' ? 'none' : 'simplify'))}
          className={toolBtn(menu === 'simplify', !hasSel)}
          title="Simplificar o caminho vetorial (reduzir nós redundantes)"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Simplificar
        </button>

        <div className="h-4 w-px bg-[var(--border-hairline)] mx-1 shrink-0" />

        {/* Numeric Dimensions W / H / Rotação / Raio / X / Y */}
        <div className="flex items-center gap-1.5 font-mono text-[10px]">
          <label className="flex items-center gap-1 text-muted">
            W
            <input
              type="number"
              step="0.5"
              disabled={!primary}
              value={wStr}
              onChange={(e) => setWStr(e.target.value)}
              onBlur={() => commitSize('w', wStr)}
              onKeyDown={(e) => e.key === 'Enter' && commitSize('w', wStr)}
              className="w-14 px-1.5 py-0.5 rounded border border-hairline bg-[var(--bg-elevated)] text-[var(--text-primary)] disabled:opacity-40 focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
          <button
            type="button"
            onClick={() => setLockAspect((v) => !v)}
            className={`p-0.5 rounded ${
              lockAspect ? 'text-[var(--accent)]' : 'text-muted hover:text-[var(--text-primary)]'
            }`}
            title={lockAspect ? 'Proporção travada' : 'Proporção livre'}
          >
            {lockAspect ? <Link2 className="w-3 h-3" /> : <Link2Off className="w-3 h-3" />}
          </button>
          <label className="flex items-center gap-1 text-muted">
            H
            <input
              type="number"
              step="0.5"
              disabled={!primary}
              value={hStr}
              onChange={(e) => setHStr(e.target.value)}
              onBlur={() => commitSize('h', hStr)}
              onKeyDown={(e) => e.key === 'Enter' && commitSize('h', hStr)}
              className="w-14 px-1.5 py-0.5 rounded border border-hairline bg-[var(--bg-elevated)] text-[var(--text-primary)] disabled:opacity-40 focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="hidden xl:flex items-center gap-1 text-muted" title="Rotação (graus)">
            ∠
            <input
              type="number"
              step="15"
              disabled={!primary}
              value={rotStr}
              onChange={(e) => setRotStr(e.target.value)}
              onBlur={() => commitRot(rotStr)}
              onKeyDown={(e) => e.key === 'Enter' && commitRot(rotStr)}
              className="w-11 px-1 py-0.5 rounded border border-hairline bg-[var(--bg-elevated)] text-[var(--text-primary)] disabled:opacity-40 focus:outline-none focus:border-[var(--accent)]"
            />
            °
          </label>

          <label className="hidden 2xl:flex items-center gap-1 text-muted" title="Raio do canto (mm)">
            R
            <input
              type="number"
              min="0"
              step="1"
              disabled={!primary}
              value={radiusStr}
              onChange={(e) => setRadiusStr(e.target.value)}
              onBlur={() => commitRadius(radiusStr)}
              onKeyDown={(e) => e.key === 'Enter' && commitRadius(radiusStr)}
              className="w-11 px-1 py-0.5 rounded border border-hairline bg-[var(--bg-elevated)] text-[var(--text-primary)] disabled:opacity-40 focus:outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="hidden lg:flex items-center gap-1 text-muted">
            X
            <input
              type="number"
              step="1"
              disabled={!primary}
              value={xStr}
              onChange={(e) => setXStr(e.target.value)}
              onBlur={() => commitPos('x', xStr)}
              onKeyDown={(e) => e.key === 'Enter' && commitPos('x', xStr)}
              className="w-13 px-1 py-0.5 rounded border border-hairline bg-[var(--bg-elevated)] text-[var(--text-primary)] disabled:opacity-40 focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
          <label className="hidden lg:flex items-center gap-1 text-muted">
            Y
            <input
              type="number"
              step="1"
              disabled={!primary}
              value={yStr}
              onChange={(e) => setYStr(e.target.value)}
              onBlur={() => commitPos('y', yStr)}
              onKeyDown={(e) => e.key === 'Enter' && commitPos('y', yStr)}
              className="w-13 px-1 py-0.5 rounded border border-hairline bg-[var(--bg-elevated)] text-[var(--text-primary)] disabled:opacity-40 focus:outline-none focus:border-[var(--accent)]"
            />
          </label>
        </div>
      </div>

      {/* Right: Project Info & Objects Drawer Toggle */}
      <div className="flex items-center gap-1.5 shrink-0">
        {selectedPanels.length > 1 && (
          <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-mono text-[10px]">
            {selectedPanels.length} sel.
          </span>
        )}
        {onTrueShapeNest && (
          <button
            type="button"
            onClick={onTrueShapeNest}
            className="px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] hover:border-emerald-400 text-[11px] flex items-center gap-1 whitespace-nowrap transition-colors"
            title="True-Shape Nesting (aproveita furos internos e múltiplos ângulos)"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden lg:inline">True-Shape</span>
          </button>
        )}
        {onOpenSlotResizer && (
          <button
            type="button"
            onClick={onOpenSlotResizer}
            className="px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] hover:border-sky-400 text-[11px] flex items-center gap-1 whitespace-nowrap transition-colors"
            title="Redimensionar furos, rasgos e abas para outra espessura de chapa (mm)"
          >
            <Ruler className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden lg:inline">Encaixes</span>
          </button>
        )}
        {onOpenCsvBatch && (
          <button
            type="button"
            onClick={onOpenCsvBatch}
            className="px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] hover:border-amber-400 text-[11px] flex items-center gap-1 whitespace-nowrap transition-colors"
            title="Produção em Lote com dados variáveis (CSV / lista de nomes)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden lg:inline">CSV</span>
          </button>
        )}
        {onApplyDogbones && hasSel && (
          <button
            type="button"
            onClick={onApplyDogbones}
            className="px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] hover:border-purple-400 text-[11px] flex items-center gap-1 whitespace-nowrap transition-colors"
            title="Inserir alívios Dogbone CNC nos cantos internos 90° da peça selecionada"
          >
            <Wrench className="w-3.5 h-3.5 text-purple-400" />
            <span className="hidden xl:inline">Dogbones</span>
          </button>
        )}
        <button
          type="button"
          onClick={onOpenProjectInfo}
          className="px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[11px] flex items-center gap-1 whitespace-nowrap transition-colors"
          title="Informações do projeto (descrição, peças, perfil)"
        >
          <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span className="hidden sm:inline">Informações</span>
        </button>
        <button
          type="button"
          onClick={onToggleObjectsPanel}
          className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 whitespace-nowrap transition-colors ${
            showObjectsPanel
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
              : 'border-hairline text-muted hover:text-[var(--text-primary)]'
          }`}
          title="Mostrar/ocultar painel de Objetos, Agrupar e Booleanos"
        >
          <PanelRight className="w-3.5 h-3.5" />
          Objetos
        </button>
      </div>

      {/* === POPOVERS === */}
      {menu === 'mirror' && (
        <div className="absolute left-2 top-10 w-44 rounded-lg border border-hairline surface-panel shadow-2xl p-1.5 space-y-0.5 z-50">
          <button
            type="button"
            onClick={() => {
              onMirror('h');
              setMenu('none');
            }}
            className="w-full px-2.5 py-1.5 rounded hover:bg-white/5 flex items-center gap-2 text-left"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5 text-[var(--accent)]" />
            Espelhar Horizontal
          </button>
          <button
            type="button"
            onClick={() => {
              onMirror('v');
              setMenu('none');
            }}
            className="w-full px-2.5 py-1.5 rounded hover:bg-white/5 flex items-center gap-2 text-left"
          >
            <FlipVertical2 className="w-3.5 h-3.5 text-[var(--accent)]" />
            Espelhar Vertical
          </button>
        </div>
      )}

      {menu === 'align' && (
        <div className="absolute left-16 top-10 w-52 rounded-lg border border-hairline surface-panel shadow-2xl p-1.5 space-y-0.5 z-50">
          {(
            [
              { id: 'left' as const, label: 'Alinhar à Esquerda', icon: AlignStartVertical },
              { id: 'center-h' as const, label: 'Centralizar Horizontal', icon: AlignCenterVertical },
              { id: 'right' as const, label: 'Alinhar à Direita', icon: AlignEndVertical },
              { id: 'top' as const, label: 'Alinhar ao Topo', icon: AlignStartHorizontal },
              { id: 'middle-v' as const, label: 'Centralizar Vertical', icon: AlignCenterHorizontal },
              { id: 'bottom' as const, label: 'Alinhar à Base', icon: AlignEndHorizontal },
              { id: 'center-sheet' as const, label: 'Centralizar na Chapa', icon: CircleDot },
            ] as const
          ).map((it) => {
            const Icon = it.icon;
            return (
              <button
                key={it.id}
                type="button"
                onClick={() => {
                  onAlign(it.id);
                  setMenu('none');
                }}
                className="w-full px-2.5 py-1.5 rounded hover:bg-white/5 flex items-center gap-2 text-left"
              >
                <Icon className="w-3.5 h-3.5 text-[var(--accent)]" />
                {it.label}
              </button>
            );
          })}
        </div>
      )}

      {menu === 'distribute' && (
        <div className="absolute left-32 top-10 w-52 rounded-lg border border-hairline surface-panel shadow-2xl p-1.5 space-y-0.5 z-50">
          <button
            type="button"
            onClick={() => {
              onDistribute('horizontal');
              setMenu('none');
            }}
            className="w-full px-2.5 py-1.5 rounded hover:bg-white/5 flex items-center gap-2 text-left"
          >
            <AlignHorizontalDistributeCenter className="w-3.5 h-3.5 text-[var(--accent)]" />
            Distribuir Horizontalmente
          </button>
          <button
            type="button"
            onClick={() => {
              onDistribute('vertical');
              setMenu('none');
            }}
            className="w-full px-2.5 py-1.5 rounded hover:bg-white/5 flex items-center gap-2 text-left"
          >
            <AlignVerticalDistributeCenter className="w-3.5 h-3.5 text-[var(--accent)]" />
            Distribuir Verticalmente
          </button>
        </div>
      )}

      {menu === 'zorder' && (
        <div className="absolute left-48 top-10 w-52 rounded-lg border border-hairline surface-panel shadow-2xl p-1.5 space-y-0.5 z-50">
          {(
            [
              { id: 'front' as const, label: 'Trazer para a frente', key: 'Ctrl+Shift+]' },
              { id: 'forward' as const, label: 'Trazer adiante', key: ']' },
              { id: 'backward' as const, label: 'Enviar para trás', key: '[' },
              { id: 'back' as const, label: 'Enviar para o fundo', key: 'Ctrl+Shift+[' },
            ] as const
          ).map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={() => {
                onZOrder(it.id);
                setMenu('none');
              }}
              className="w-full px-2.5 py-1.5 rounded hover:bg-white/5 flex items-center justify-between text-left"
            >
              <span>{it.label}</span>
              <kbd className="text-[9px] font-mono text-muted">{it.key}</kbd>
            </button>
          ))}
        </div>
      )}

      {menu === 'array-pick' && (
        <div className="absolute left-64 top-10 w-48 rounded-lg border border-hairline surface-panel shadow-2xl p-1.5 space-y-0.5 z-50">
          <button
            type="button"
            onClick={() => setMenu('array-grid')}
            className="w-full px-2.5 py-1.5 rounded hover:bg-white/5 flex items-center gap-2 text-left"
          >
            <Grid2X2 className="w-3.5 h-3.5 text-[var(--accent)]" />
            Matriz de grade
          </button>
          <button
            type="button"
            onClick={() => setMenu('array-circle')}
            className="w-full px-2.5 py-1.5 rounded hover:bg-white/5 flex items-center gap-2 text-left"
          >
            <CircleDot className="w-3.5 h-3.5 text-[var(--accent)]" />
            Matriz circular
          </button>
        </div>
      )}

      {menu === 'array-grid' && (
        <div className="absolute left-64 top-10 w-64 rounded-lg border border-hairline surface-panel shadow-2xl p-3 space-y-2.5 z-50">
          <div className="font-semibold text-xs">Matriz de grade</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] text-muted">
              Linhas
              <input
                type="number"
                min={1}
                max={20}
                value={gridRows}
                onChange={(e) => setGridRows(Number(e.target.value) || 1)}
                className="mt-0.5 w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono text-[var(--text-primary)]"
              />
            </label>
            <label className="text-[10px] text-muted">
              Colunas
              <input
                type="number"
                min={1}
                max={20}
                value={gridCols}
                onChange={(e) => setGridCols(Number(e.target.value) || 1)}
                className="mt-0.5 w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono text-[var(--text-primary)]"
              />
            </label>
            <label className="text-[10px] text-muted">
              Espaço X (mm)
              <input
                type="number"
                step={0.5}
                value={gridGapX}
                onChange={(e) => setGridGapX(Number(e.target.value) || 0)}
                className="mt-0.5 w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono text-[var(--text-primary)]"
              />
            </label>
            <label className="text-[10px] text-muted">
              Espaço Y (mm)
              <input
                type="number"
                step={0.5}
                value={gridGapY}
                onChange={(e) => setGridGapY(Number(e.target.value) || 0)}
                className="mt-0.5 w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono text-[var(--text-primary)]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setMenu('none')}
              className="px-2.5 py-1 rounded border border-hairline text-muted"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                onCreateGridArray(gridRows, gridCols, gridGapX, gridGapY);
                setMenu('none');
              }}
              className="px-3 py-1 rounded bg-[var(--accent)] text-slate-950 font-semibold"
            >
              Aplicar ({gridRows * gridCols - 1} cópias)
            </button>
          </div>
        </div>
      )}

      {menu === 'array-circle' && (
        <div className="absolute left-64 top-10 w-64 rounded-lg border border-hairline surface-panel shadow-2xl p-3 space-y-2.5 z-50">
          <div className="font-semibold text-xs">Matriz circular</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] text-muted">
              Total de cópias
              <input
                type="number"
                min={2}
                max={48}
                value={circCount}
                onChange={(e) => setCircCount(Number(e.target.value) || 6)}
                className="mt-0.5 w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono text-[var(--text-primary)]"
              />
            </label>
            <label className="text-[10px] text-muted">
              Raio (mm)
              <input
                type="number"
                min={5}
                max={200}
                value={circRadius}
                onChange={(e) => setCircRadius(Number(e.target.value) || 40)}
                className="mt-0.5 w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono text-[var(--text-primary)]"
              />
            </label>
            <label className="text-[10px] text-muted col-span-2">
              Ângulo total (°)
              <input
                type="number"
                min={30}
                max={360}
                value={circAngle}
                onChange={(e) => setCircAngle(Number(e.target.value) || 360)}
                className="mt-0.5 w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono text-[var(--text-primary)]"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-[11px] cursor-pointer">
            <input
              type="checkbox"
              checked={circRotate}
              onChange={(e) => setCircRotate(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Rotacionar cópias ao longo do círculo
          </label>
          <div className="flex justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setMenu('none')}
              className="px-2.5 py-1 rounded border border-hairline text-muted"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                onCreateCircularArray(circCount, circRadius, circAngle, circRotate);
                setMenu('none');
              }}
              className="px-3 py-1 rounded bg-[var(--accent)] text-slate-950 font-semibold"
            >
              Aplicar
            </button>
          </div>
        </div>
      )}

      {menu === 'outline' && (
        <div className="absolute left-80 top-10 w-64 rounded-lg border border-hairline surface-panel shadow-2xl p-3 space-y-2.5 z-50">
          <div className="font-semibold text-xs">Contorno / Deslocamento (Offset)</div>
          <p className="text-[10px] text-muted">
            Positivo cria contorno externo (ex.: adesivo/chaveiro); negativo cria margem interna.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] text-muted">
              Distância (mm)
              <input
                type="number"
                step={0.5}
                min={-20}
                max={30}
                value={outlineMm}
                onChange={(e) => setOutlineMm(Number(e.target.value) || 0)}
                className="mt-0.5 w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] font-mono text-[var(--text-primary)]"
              />
            </label>
            <label className="text-[10px] text-muted">
              Camada
              <select
                value={outlineRole}
                onChange={(e) => setOutlineRole(e.target.value as LayerRole)}
                className="mt-0.5 w-full px-2 py-1 rounded border border-hairline bg-[var(--bg-elevated)] text-[var(--text-primary)]"
              >
                <option value="cut">Corte</option>
                <option value="score">Marcação</option>
                <option value="engrave">Gravação</option>
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setMenu('none')}
              className="px-2.5 py-1 rounded border border-hairline text-muted"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                onCreateOutline(outlineMm, outlineRole);
                setMenu('none');
              }}
              className="px-3 py-1 rounded bg-[var(--accent)] text-slate-950 font-semibold"
            >
              Criar contorno
            </button>
          </div>
        </div>
      )}

      {menu === 'simplify' && (
        <div className="absolute left-96 top-10 w-64 rounded-lg border border-hairline surface-panel shadow-2xl p-3 space-y-2.5 z-50">
          <div className="font-semibold text-xs">Simplificar o caminho</div>
          <p className="text-[10px] text-muted">
            Remove nós redundantes preservando a forma para um corte mais suave e rápido.
          </p>
          <label className="block text-[10px] text-muted">
            Tolerância (mm): <strong className="font-mono text-[var(--accent)]">{simplifyTol} mm</strong>
            <input
              type="range"
              min={0.1}
              max={3}
              step={0.1}
              value={simplifyTol}
              onChange={(e) => setSimplifyTol(Number(e.target.value))}
              className="mt-1 w-full accent-[var(--accent)]"
            />
          </label>
          <div className="flex justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setMenu('none')}
              className="px-2.5 py-1 rounded border border-hairline text-muted"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                onSimplifyPaths(simplifyTol);
                setMenu('none');
              }}
              className="px-3 py-1 rounded bg-[var(--accent)] text-slate-950 font-semibold"
            >
              Simplificar
            </button>
          </div>
        </div>
      )}

      {menu === 'send-sheet' && onSendSelectedToSheet && (
        <div className="absolute left-32 top-10 w-64 rounded-lg border border-hairline surface-panel shadow-2xl p-3 space-y-2.5 z-50">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-xs">Enviar seleção para chapa</span>
            <span className="text-[10px] font-mono text-muted">
              Atual: Chapa {activeSheetIndex + 1}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded border border-hairline surface-elevated">
            <button
              type="button"
              onClick={() => setSendSheetMode('move')}
              className={`py-1 rounded text-[11px] font-medium ${
                sendSheetMode === 'move' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Mover (Recortar)
            </button>
            <button
              type="button"
              onClick={() => setSendSheetMode('copy')}
              className={`py-1 rounded text-[11px] font-medium ${
                sendSheetMode === 'copy' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Copiar
            </button>
          </div>
          <div className="space-y-1 max-h-44 overflow-y-auto">
            {Array.from({ length: Math.max(1, sheetCount) }).map((_, idx) => {
              const isCurrent = idx === activeSheetIndex;
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={isCurrent && sendSheetMode === 'move'}
                  onClick={() => {
                    onSendSelectedToSheet(idx, sendSheetMode);
                    setMenu('none');
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-hairline hover:bg-white/10 disabled:opacity-40 text-left flex items-center justify-between text-[11px]"
                >
                  <span>Chapa {idx + 1}</span>
                  <span className="text-[10px] text-muted">
                    {isCurrent ? 'Atual' : sendSheetMode === 'move' ? 'Mover →' : 'Copiar →'}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                onSendSelectedToSheet(Math.max(1, sheetCount), sendSheetMode);
                setMenu('none');
              }}
              className="w-full px-2.5 py-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-medium text-left flex items-center justify-between text-[11px]"
            >
              <span className="flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" />
                Nova Chapa (Chapa {Math.max(1, sheetCount) + 1})
              </span>
              <span className="text-[10px]">{sendSheetMode === 'move' ? 'Mover →' : 'Copiar →'}</span>
            </button>
          </div>
        </div>
      )}

      {menu === 'batch-multiply' && onMultiplyBatch && (
        <div className="absolute left-44 top-10 w-72 rounded-lg border border-hairline surface-panel shadow-2xl p-3 space-y-2.5 z-50">
          <div className="font-semibold text-xs flex items-center gap-1.5">
            <CopyPlus className="w-3.5 h-3.5 text-sky-400" />
            Produção em Lote nas Chapas
          </div>
          <p className="text-[10px] text-muted leading-snug">
            Funciona para modelos paramétricos e projetos importados (SVG/DXF/PNG). Multiplica as peças e organiza automaticamente nas chapas com rotação otimizada.
          </p>
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded border border-hairline surface-elevated">
            <button
              type="button"
              onClick={() => setBatchScope('all-project')}
              className={`py-1 rounded text-[10.5px] font-medium ${
                batchScope === 'all-project' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Projeto inteiro
            </button>
            <button
              type="button"
              onClick={() => setBatchScope('active-sheet')}
              className={`py-1 rounded text-[10.5px] font-medium ${
                batchScope === 'active-sheet' ? 'btn-accent' : 'text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              Só Chapa {activeSheetIndex + 1}
            </button>
          </div>
          <div className="space-y-1.5">
            <div className="text-[10px] text-muted">Quantidade total de cópias:</div>
            <div className="flex items-center gap-1">
              {[2, 3, 4, 5, 10].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setBatchCopies(n)}
                  className={`flex-1 py-1 rounded border text-[11px] font-mono font-semibold ${
                    batchCopies === n
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-hairline text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  {n}×
                </button>
              ))}
              <input
                type="number"
                min={2}
                max={50}
                value={batchCopies}
                onChange={(e) =>
                  setBatchCopies(Math.max(2, Math.min(50, Math.round(Number(e.target.value) || 2))))
                }
                className="w-12 px-1.5 py-1 rounded border border-hairline bg-[var(--bg-elevated)] text-center font-mono text-[11px] text-[var(--text-primary)]"
                title="Digite qualquer quantidade entre 2 e 50"
              />
            </div>
          </div>
          <div className="flex justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setMenu('none')}
              className="px-2.5 py-1 rounded border border-hairline text-muted"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                onMultiplyBatch(batchCopies, batchScope);
                setMenu('none');
              }}
              className="px-3 py-1 rounded bg-[var(--accent)] text-slate-950 font-semibold"
            >
              Multiplicar {batchCopies}×
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
