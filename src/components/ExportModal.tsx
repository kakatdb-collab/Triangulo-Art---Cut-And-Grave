import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileJson,
  FileText,
  Layers,
  Lock,
  Package,
  Receipt,
  Wrench,
  X,
} from 'lucide-react';
import {
  CadArtworkElement,
  CadPanel,
  CadTextElement,
  CostAndTimeMetrics,
  CutLayerConfig,
  JobOriginAnchor,
  MachineProfile,
  MaterialPreset,
  ParametricBoxSpec,
  PatternOverlayConfig,
  PostProcessorId,
  SheetConfig,
  StartFromMode,
  ValidationIssue,
} from '../types/cad';
import {
  buildEditableProjectJson,
  downloadBlob,
  downloadTextFile,
  exportToDxf,
  exportToSvg,
  exportToVectorPdfBlob,
  generateGCodeProgram,
} from '../engine/exporters';
import { exportToLacBlob } from '../engine/lacParser';
import { filterPanelsBySheet } from '../engine/sheetEngine';
import { evaluatePreCutSafetyGate } from '../engine/validator';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  projectName: string;
  panels: CadPanel[];
  layers: CutLayerConfig[];
  material: MaterialPreset;
  machine: MachineProfile;
  boxSpec?: ParametricBoxSpec;
  sheetConfig: SheetConfig;
  sheetCount: number;
  activeSheetIndex: number;
  patternConfig: PatternOverlayConfig;
  textElements: CadTextElement[];
  artworkElements?: CadArtworkElement[];
  metrics: CostAndTimeMetrics;
  startFrom: StartFromMode;
  jobOrigin: JobOriginAnchor;
  onChangePostProcessor: (pp: PostProcessorId) => void;
  onOpenQuoteModal?: () => void;
  validationIssues?: ValidationIssue[];
  onAutoFixIssues?: () => void;
  onFocusIssue?: (id: string) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  projectName,
  panels,
  layers,
  material,
  machine,
  boxSpec,
  sheetConfig,
  sheetCount,
  activeSheetIndex,
  patternConfig,
  textElements,
  artworkElements,
  metrics,
  startFrom,
  jobOrigin,
  onChangePostProcessor,
  onOpenQuoteModal,
  validationIssues = [],
  onAutoFixIssues,
  onFocusIssue,
}) => {
  const [includeFrameMacro, setIncludeFrameMacro] = useState(false);
  const [previewTab, setPreviewTab] = useState<'gcode' | 'svg'>('gcode');
  const [exportSheetIdx, setExportSheetIdx] = useState<number>(activeSheetIndex);

  const safeFileBase =
    (projectName || 'cut-and-grave')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'projeto';

  const clampedSheetIdx = Math.min(exportSheetIdx, Math.max(0, sheetCount - 1));
  const sheetSuffix = sheetCount > 1 ? `_chapa${clampedSheetIdx + 1}` : '';

  const sheetPanels = useMemo(
    () => filterPanelsBySheet(panels, clampedSheetIdx),
    [panels, clampedSheetIdx]
  );

  const gcodeProgram = useMemo(
    () =>
      generateGCodeProgram(sheetPanels, layers, machine, {
        startFrom,
        jobOrigin,
        includeFrameMacro,
        sheetHeightMm: sheetConfig.heightMm,
      }),
    [sheetPanels, layers, machine, startFrom, jobOrigin, includeFrameMacro, sheetConfig.heightMm]
  );

  const svgText = useMemo(() => exportToSvg(sheetPanels, layers), [sheetPanels, layers]);

  const sheetGate = useMemo(
    () =>
      evaluatePreCutSafetyGate({
        validationIssues,
        gcodeProgram,
        activeSheetIndex: clampedSheetIdx,
        material,
        machine,
      }),
    [validationIssues, gcodeProgram, clampedSheetIdx, material, machine]
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-3xl rounded-xl border border-hairline surface-panel shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-hairline">
          <div>
            <h2 className="font-display font-semibold text-base">Exportar Projeto — Escala Real 1:1 mm</h2>
            <p className="text-xs text-muted mt-0.5">
              {projectName} · {material.name} ({material.thicknessMm} mm) · Chapa {sheetConfig.widthMm}×
              {sheetConfig.heightMm} mm ({sheetCount} chapa{sheetCount > 1 ? 's' : ''})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-muted hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Pre-Export Quality Gate Banner */}
          <div
            className={`p-3 rounded-lg border space-y-2 ${
              !sheetGate.canCut
                ? 'border-red-500/55 bg-red-500/12 text-red-100'
                : sheetGate.warnings.length > 0
                  ? 'border-amber-500/45 bg-amber-500/10 text-amber-100'
                  : 'border-emerald-500/45 bg-emerald-500/10 text-emerald-100'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold">
                {!sheetGate.canCut ? (
                  <AlertOctagon className="w-4 h-4 text-red-400 shrink-0" />
                ) : sheetGate.warnings.length > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span>
                  {!sheetGate.canCut
                    ? `Validação Pré-Corte: ${sheetGate.blockers.length} bloqueio(s) na Chapa ${clampedSheetIdx + 1}`
                    : sheetGate.warnings.length > 0
                      ? `Validação Pré-Corte: liberado com ${sheetGate.warnings.length} aviso(s)`
                      : `Chapa ${clampedSheetIdx + 1} aprovada: fechamentos e encaixes verificados`}
                </span>
              </div>
              {sheetGate.autoFixableCount > 0 && onAutoFixIssues && (
                <button
                  type="button"
                  onClick={onAutoFixIssues}
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center gap-1"
                >
                  <Wrench className="w-3 h-3" />
                  Auto-Corrigir ({sheetGate.autoFixableCount})
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {sheetGate.pillars.map((pillar) => (
                <div
                  key={pillar.id}
                  className={`px-2 py-1 rounded border text-[10px] ${
                    pillar.status === 'fail'
                      ? 'border-red-500/50 bg-red-950/50 text-red-200'
                      : pillar.status === 'warning'
                        ? 'border-amber-500/40 bg-amber-950/40 text-amber-200'
                        : 'border-emerald-500/35 bg-emerald-950/35 text-emerald-200'
                  }`}
                >
                  <div className="font-semibold flex items-center justify-between gap-1">
                    <span className="truncate">{pillar.label}</span>
                    <span>
                      {pillar.status === 'fail' ? '✕' : pillar.status === 'warning' ? '!' : '✓'}
                    </span>
                  </div>
                  <div className="opacity-85 truncate mt-0.5" title={pillar.detail}>
                    {pillar.detail}
                  </div>
                </div>
              ))}
            </div>

            {!sheetGate.canCut && (
              <div className="space-y-1 pt-0.5">
                {sheetGate.blockers.slice(0, 3).map((blk) => (
                  <div key={blk.id} className="text-[11px] flex items-start justify-between gap-2">
                    <span>
                      <strong>{blk.title}:</strong> {blk.message}{' '}
                      <span className="text-amber-200">{blk.suggestedFix}</span>
                    </span>
                    {blk.issueId && onFocusIssue && (
                      <button
                        type="button"
                        onClick={() => {
                          onFocusIssue(blk.issueId!);
                          onClose();
                        }}
                        className="px-2 py-0.5 rounded border border-white/25 hover:bg-white/10 text-[10px] shrink-0"
                      >
                        Ver no 2D
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          {/* Multi-Sheet Export Picker */}
          {sheetCount > 1 && (
            <div className="p-3 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium">
                <Layers className="w-4 h-4 text-[var(--accent)]" />
                <span>Projeto dividido em {sheetCount} chapas ({sheetConfig.widthMm}×{sheetConfig.heightMm} mm):</span>
              </div>
              <div className="flex items-center gap-1">
                {Array.from({ length: sheetCount }).map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setExportSheetIdx(idx)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                      clampedSheetIdx === idx
                        ? 'btn-accent'
                        : 'border border-hairline surface-panel text-muted hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Chapa {idx + 1}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Summary metrics strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg border border-hairline surface-elevated font-mono tabular-nums">
            <div>
              <div className="text-[10px] text-subtle font-sans">Chapas / Peças</div>
              <div className="text-sm font-semibold">
                {sheetCount} chapa{sheetCount > 1 ? 's' : ''} · {metrics.panelCount} peças
              </div>
            </div>
            <div>
              <div className="text-[10px] text-subtle font-sans">Percurso Corte</div>
              <div className="text-sm font-semibold">{(metrics.totalCutLengthMm / 1000).toFixed(2)} m</div>
            </div>
            <div>
              <div className="text-[10px] text-subtle font-sans">Tempo Estimado</div>
              <div className="text-sm font-semibold">
                {Math.floor(metrics.estimatedSeconds / 60)}m {metrics.estimatedSeconds % 60}s
              </div>
            </div>
            <div>
              <div className="text-[10px] text-subtle font-sans">Custo Estimado</div>
              <div className="text-sm font-semibold">R$ {metrics.totalCostBRL.toFixed(2)}</div>
            </div>
          </div>

          {/* 4 Vector/Project Export Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => downloadTextFile(svgText, `${safeFileBase}${sheetSuffix}.svg`, 'image/svg+xml')}
              className="p-3 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-left flex items-start justify-between gap-2 transition-colors"
            >
              <div>
                <div className="font-semibold text-sm flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-[var(--accent)]" /> SVG — Chapa {clampedSheetIdx + 1}
                </div>
                <p className="text-[11px] text-muted mt-1">
                  Escala 1:1 mm para LightBurn/RDWorks (#FF0000 corte vazado, #0000FF gravação, #00AA00 risco).
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                const dxf = exportToDxf(sheetPanels, layers);
                downloadTextFile(dxf, `${safeFileBase}${sheetSuffix}.dxf`, 'application/dxf');
              }}
              className="p-3 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-left flex items-start justify-between gap-2 transition-colors"
            >
              <div>
                <div className="font-semibold text-sm flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-[var(--accent)]" /> DXF R12 — Chapa {clampedSheetIdx + 1}
                </div>
                <p className="text-[11px] text-muted mt-1">
                  Polilinhas LWPOLYLINE em milímetros ($INSUNITS=4) com padrões e textos vetoriais inclusos.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                const blob = exportToVectorPdfBlob(panels, layers, projectName, sheetConfig);
                downloadBlob(blob, `${safeFileBase}.pdf`);
              }}
              className="p-3 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-left flex items-start justify-between gap-2 transition-colors"
            >
              <div>
                <div className="font-semibold text-sm flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[var(--accent)]" /> PDF Vetorial ({sheetCount} pág. 1:1 mm)
                </div>
                <p className="text-[11px] text-muted mt-1">
                  Exporta todas as {sheetCount} chapa(s) em páginas separadas de {sheetConfig.widthMm}×{sheetConfig.heightMm} mm reais.
                </p>
              </div>
            </button>

            {onOpenQuoteModal && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenQuoteModal();
                }}
                className="p-3 rounded-lg border border-emerald-500/45 bg-emerald-500/10 hover:border-emerald-400 text-left flex items-start justify-between gap-2 transition-colors"
              >
                <div>
                  <div className="font-semibold text-sm flex items-center gap-1.5 text-emerald-300">
                    <Receipt className="w-4 h-4 text-emerald-400" /> Orçamento Comercial (.PDF)
                  </div>
                  <p className="text-[11px] text-muted mt-1">
                    Gera proposta em PDF para clientes com material, hora-laser, setup e margem de lucro.
                  </p>
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={async () => {
                const blob = await exportToLacBlob({
                  name: projectName,
                  panels,
                  layers,
                  material,
                  machine,
                  sheetConfig,
                  boxSpec,
                  patternConfig,
                  textElements,
                  artworkElements,
                });
                downloadBlob(blob, `${safeFileBase}.lac`);
              }}
              className="p-3 rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] hover:border-[var(--accent)] text-left flex items-start justify-between gap-2 transition-colors sm:col-span-2"
            >
              <div>
                <div className="font-semibold text-sm flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[var(--accent)]" /> Projeto Laser Editável (.lac)
                </div>
                <p className="text-[11px] text-muted mt-1">
                  Salva todas as chapas, vetores corrigidos (SVGs 1:1 mm), camadas, potência/velocidade e textos em um pacote .LAC pronto para reabrir e editar.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                const json = buildEditableProjectJson({
                  name: projectName,
                  material,
                  machine,
                  layers,
                  boxSpec,
                  sheetConfig,
                  patternConfig,
                  textElements,
                  artworkElements,
                  panels,
                });
                downloadTextFile(json, `${safeFileBase}.lasercraft.json`, 'application/json');
              }}
              className="p-3 rounded-lg border border-hairline surface-elevated hover:border-[var(--accent)] text-left flex items-start justify-between gap-2 transition-colors sm:col-span-2"
            >
              <div>
                <div className="font-semibold text-sm flex items-center gap-1.5">
                  <FileJson className="w-4 h-4 text-[var(--accent)]" /> Projeto Editável (.lasercraft.json)
                </div>
                <p className="text-[11px] text-muted mt-1">
                  Salva caixa, padrões, textos manuais, chapas e camadas em JSON leve para reabrir depois.
                </p>
              </div>
            </button>
          </div>

          {/* G-Code Post-Processor Section */}
          <div className="p-3.5 rounded-lg border border-hairline space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-sm flex items-center gap-1.5">
                <FileCode2 className="w-4 h-4 text-[var(--accent)]" />
                G-Code — Chapa {clampedSheetIdx + 1} (.nc)
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={machine.postProcessor}
                  onChange={(e) => onChangePostProcessor(e.target.value as PostProcessorId)}
                  className="px-2 py-1 rounded border border-hairline surface-elevated text-xs font-mono"
                >
                  <option value="grbl-laser">GRBL 1.1 Laser ($32=1 · M4)</option>
                  <option value="grblhal">grblHAL Laser</option>
                  <option value="fluidnc">FluidNC (ESP32)</option>
                  <option value="marlin">Marlin Laser (M106/M107)</option>
                </select>
                <button
                  type="button"
                  disabled={!sheetGate.canCut}
                  onClick={() =>
                    downloadTextFile(
                      gcodeProgram.lines.join('\n'),
                      `${safeFileBase}${sheetSuffix}.nc`,
                      'text/plain'
                    )
                  }
                  className="px-3 py-1.5 rounded-md btn-accent font-medium flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
                  title={
                    !sheetGate.canCut
                      ? 'Corrija os bloqueios críticos acima antes de gerar G-Code para corte'
                      : 'Baixar G-Code validado'
                  }
                >
                  {!sheetGate.canCut ? <Lock className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                  {!sheetGate.canCut
                    ? 'G-Code Bloqueado (Corrija Falhas)'
                    : `Baixar .nc (${gcodeProgram.lines.length} linhas)`}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <label className="flex items-center gap-2 cursor-pointer text-muted">
                <input
                  type="checkbox"
                  checked={includeFrameMacro}
                  onChange={(e) => setIncludeFrameMacro(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Incluir macro de enquadramento (Frame) no cabeçalho
              </label>

              <span
                className={`flex items-center gap-1 font-mono ${
                  !sheetGate.canCut
                    ? 'text-[var(--danger)]'
                    : sheetGate.warnings.length > 0
                      ? 'text-[var(--warning)]'
                      : 'text-[var(--success)]'
                }`}
              >
                {!sheetGate.canCut ? (
                  <AlertOctagon className="w-3.5 h-3.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                {!sheetGate.canCut
                  ? `${sheetGate.blockers.length} bloqueio(s) crítico(s)`
                  : gcodeProgram.lintIssues.length === 0
                    ? 'Escudo CAD + GRBL: 0 erros'
                    : `${gcodeProgram.lintIssues.length} alerta(s) de linter`}
              </span>
            </div>

            {/* Code preview */}
            <div>
              <div className="flex gap-2 mb-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPreviewTab('gcode')}
                  className={previewTab === 'gcode' ? 'text-[var(--accent)] font-medium' : 'text-muted'}
                >
                  Prévia G-Code (Chapa {clampedSheetIdx + 1})
                </button>
                <span className="text-subtle">·</span>
                <button
                  type="button"
                  onClick={() => setPreviewTab('svg')}
                  className={previewTab === 'svg' ? 'text-[var(--accent)] font-medium' : 'text-muted'}
                >
                  Prévia SVG
                </button>
              </div>
              <pre className="h-36 overflow-auto p-2.5 rounded-md border border-hairline bg-[var(--bg-canvas)] font-mono text-[10px] text-muted">
                {previewTab === 'gcode'
                  ? gcodeProgram.lines.slice(0, 90).join('\n') +
                    (gcodeProgram.lines.length > 90 ? `\n... (+${gcodeProgram.lines.length - 90} linhas)` : '')
                  : svgText.slice(0, 2800) + (svgText.length > 2800 ? '\n... (truncado na prévia)' : '')}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
